using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 系统设置 › 用户：邮件邀请（system.user:invite）与批量导入（system.user:import），基线用户页顶部的"邮件邀请""导入用户"。
/// 受邀人打开邮件里的链接（#/invite/{token}），填写姓名与密码完成注册，用户名为邮箱。
/// 密码与登录一致：客户端先做 SHA-256，这里收到摘要，再用 BCrypt 存储。
/// </summary>
[ApiController]
[Authorize]
public class UserInviteController : ControllerBase
{
  public const int InviteHours = 24;
  private static readonly Regex EmailPattern = new(@"^[^@\s]+@[^@\s]+\.[^@\s]+$");
  private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;
  private readonly IAuditLogService _audit;
  private readonly ILogger<UserInviteController> _log;
  public UserInviteController(AppDbContext db, PlatformAccess access, IAuditLogService audit, ILogger<UserInviteController> log) { _db = db; _access = access; _audit = audit; _log = log; }

  public class InviteDto { public List<string> Emails { get; set; } = new(); public List<int> GroupIds { get; set; } = new(); }
  public class AcceptDto { public string Name { get; set; } = string.Empty; public string Password { get; set; } = string.Empty; public string? Phone { get; set; } }
  public class ImportRow
  {
    public string? Name { get; set; } public string? Email { get; set; } public string? Phone { get; set; } public string? Username { get; set; }
    /// <summary>该行"用户组"列解析出的系统用户组（前端按显示名 / 编码匹配）；空 = 用 dto.GroupIds，再空 = 系统成员。</summary>
    public List<int>? GroupIds { get; set; }
    /// <summary>"用户组"列里匹配不到的组名（前端带上来，由这里作为行错误返回）。</summary>
    public string? UnknownGroup { get; set; }
  }
  /// <summary>Password 为空时每个用户的初始密码 = 其邮箱（与基线一致），首次登录必须修改。</summary>
  public class ImportDto { public List<ImportRow> Users { get; set; } = new(); public string? Password { get; set; } public List<int> GroupIds { get; set; } = new(); }

  private static bool IsDigest(string? value) => value != null && value.Length == 64 && value.All(Uri.IsHexDigit);

  private async Task<IActionResult?> RequireAsync(string action)
  {
    var needed = Permissions.Of("system.user", action);
    return await _access.HasSystemAsync(needed) ? null : ApiError.Denied(needed);
  }

  /// <summary>系统级用户组；空 = 系统成员。只有系统管理员能分配"系统管理员"组。</summary>
  private async Task<(List<int> ids, IActionResult? error)> GroupsAsync(List<int> requested)
  {
    var ids = requested.Count == 0
      ? await _db.UserGroups.Where(g => g.Code == BuiltinGroups.SystemMember).Select(g => g.Id).ToListAsync()
      : await _db.UserGroups.Where(g => g.Scope == Scopes.System && g.OwnerId == null && requested.Contains(g.Id)).Select(g => g.Id).ToListAsync();
    if (ids.Count == 0) return (ids, ApiError.BadRequest("user.groupRequired", "Choose at least one user group."));
    var adminId = await _db.UserGroups.Where(g => g.Code == BuiltinGroups.SystemAdmin).Select(g => g.Id).FirstAsync();
    if (ids.Contains(adminId) && !await _access.IsSystemAdminAsync())
      return (ids, ApiError.Forbidden("user.adminGroupRestricted", "Only system administrators can change membership of the system administrator group."));
    return (ids, null);
  }

  private string LinkBase(string? siteUrl)
  {
    if (!string.IsNullOrWhiteSpace(siteUrl)) return siteUrl.TrimEnd('/');
    var origin = Request.Headers.Origin.ToString();
    if (Uri.TryCreate(origin, UriKind.Absolute, out var o)) return o.GetLeftPart(UriPartial.Authority);
    return $"{Request.Scheme}://{Request.Host}";
  }

  /// <summary>发送邀请邮件。已有账号（用户名或邮箱相同）的地址跳过；单个发送失败不影响其它。</summary>
  [HttpPost("api/v1/system/users/invite")]
  public async Task<IActionResult> Invite([FromBody] InviteDto dto)
  {
    var denied = await RequireAsync(Permissions.Invite); if (denied != null) return denied;
    var emails = dto.Emails.Select(e => e.Trim().ToLowerInvariant()).Where(e => e.Length > 0).Distinct().ToList();
    if (emails.Count == 0) return ApiError.BadRequest("invite.emailRequired", "Enter at least one email address.");
    if (emails.Count > 100) return ApiError.BadRequest("invite.tooMany", "At most 100 addresses at a time.");
    var bad = emails.FirstOrDefault(e => e.Length > 200 || !EmailPattern.IsMatch(e));
    if (bad != null) return ApiError.BadRequest("invite.emailInvalid", $"'{bad}' is not a valid email address.");
    var (groupIds, gErr) = await GroupsAsync(dto.GroupIds); if (gErr != null) return gErr;
    var smtp = await SmtpSettings.LoadAsync(_db);
    if (!smtp.Configured) return ApiError.BadRequest("invite.mailNotConfigured", "Configure the mail settings (System parameters) before sending invitations.");

    var existing = await _db.Users.Where(u => emails.Contains(u.Username) || (u.Email != null && emails.Contains(u.Email))).Select(u => new { u.Username, u.Email }).ToListAsync();
    var taken = existing.SelectMany(u => new[] { u.Username.ToLowerInvariant(), u.Email?.ToLowerInvariant() }).Where(x => x != null).ToHashSet();
    var linkBase = LinkBase(await SystemSettings.SiteUrlAsync(_db));
    var inviter = await _db.Users.Where(u => u.Id == _access.UserId).Select(u => u.Name ?? u.Username).FirstOrDefaultAsync() ?? _access.Username;
    var sent = new List<string>();
    var skipped = new List<object>();
    foreach (var email in emails)
    {
      if (taken.Contains(email)) { skipped.Add(new { email, reason = "exists" }); continue; }
      var invite = new UserInvite
      {
        Token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant(), Email = email, GroupIdsJson = JsonSerializer.Serialize(groupIds, Json),
        InviterId = _access.UserId, InviterName = inviter, ExpiresAt = DateTime.UtcNow.AddHours(InviteHours),
      };
      _db.UserInvites.Add(invite);
      await _db.SaveChangesAsync();
      var link = $"{linkBase}/#/invite/{invite.Token}";
      var body = $"<p>{WebUtility.HtmlEncode(inviter)} invited you to join TestTools.</p>"
        + $"<p><a href=\"{WebUtility.HtmlEncode(link)}\">Accept the invitation</a> (valid for {InviteHours} hours)</p>"
        + $"<p>{WebUtility.HtmlEncode(inviter)} 邀请你加入 TestTools，请在 {InviteHours} 小时内<a href=\"{WebUtility.HtmlEncode(link)}\">点击这里</a>完成注册。</p>";
      try
      {
        await smtp.SendAsync(new[] { email }, "TestTools invitation / 邀请", body, html: true);
        sent.Add(email);
      }
      catch (Exception ex)
      {
        _log.LogWarning(ex, "Invitation mail to {Email} failed", email);
        _db.UserInvites.Remove(invite);
        await _db.SaveChangesAsync();
        skipped.Add(new { email, reason = "mail", message = ex.Message });
      }
    }
    if (sent.Count > 0)
      await _audit.LogCrudAsync("Create", "Users", "UserInvite", null, null, new { emails = sent, groupIds }, $"Invited {sent.Count} user(s) by email");
    return Ok(new { sent, skipped });
  }

  /// <summary>打开邀请链接：返回受邀邮箱与邀请人（无需登录）。</summary>
  [AllowAnonymous]
  [HttpGet("api/v1/invites/{token}")]
  public async Task<IActionResult> GetInvite(string token)
  {
    var invite = await FindAsync(token);
    if (invite == null) return ApiError.NotFound("invite.notFound", "The invitation link is not valid.");
    if (invite.AcceptedAt != null) return ApiError.BadRequest("invite.used", "This invitation has already been used.");
    if (invite.ExpiresAt < DateTime.UtcNow) return ApiError.BadRequest("invite.expired", "This invitation has expired. Ask for a new one.");
    return Ok(new { invite.Email, inviter = invite.InviterName, invite.ExpiresAt });
  }

  private async Task<UserInvite?> FindAsync(string token) =>
    token.Length is < 16 or > 64 ? null : await _db.UserInvites.FirstOrDefaultAsync(i => i.Token == token);

  /// <summary>接受邀请：建账号（用户名 = 邮箱），加入邀请时选的系统用户组。</summary>
  [AllowAnonymous]
  [HttpPost("api/v1/invites/{token}/accept")]
  public async Task<IActionResult> Accept(string token, [FromBody] AcceptDto dto)
  {
    var invite = await FindAsync(token);
    if (invite == null) return ApiError.NotFound("invite.notFound", "The invitation link is not valid.");
    if (invite.AcceptedAt != null) return ApiError.BadRequest("invite.used", "This invitation has already been used.");
    if (invite.ExpiresAt < DateTime.UtcNow) return ApiError.BadRequest("invite.expired", "This invitation has expired. Ask for a new one.");
    var name = dto.Name?.Trim() ?? "";
    if (name.Length is 0 or > 100) return ApiError.BadRequest("invite.nameRequired", "Enter your name (up to 100 characters).");
    if (dto.Phone?.Trim().Length > 30) return ApiError.BadRequest("user.fieldTooLong", "Name or phone number is too long.");
    if (!IsDigest(dto.Password)) return ApiError.BadRequest("user.passwordRequired", "A password is required.");
    if (await _db.Users.AnyAsync(u => u.Username == invite.Email || u.Email == invite.Email))
      return ApiError.Conflict("user.usernameExists", "An account with this email already exists.");
    var user = new AppUser
    {
      Username = invite.Email, Name = name, Email = invite.Email, Phone = string.IsNullOrWhiteSpace(dto.Phone) ? null : dto.Phone.Trim(), IsActive = true,
      PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.Password), PasswordChangedAt = DateTime.UtcNow, MustChangePassword = false,
    };
    _db.Users.Add(user);
    invite.AcceptedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();
    var groups = JsonSerializer.Deserialize<List<int>>(invite.GroupIdsJson, Json) ?? new();
    var valid = await _db.UserGroups.Where(g => g.Scope == Scopes.System && g.OwnerId == null && groups.Contains(g.Id)).Select(g => g.Id).ToListAsync();
    if (valid.Count == 0) valid = await _db.UserGroups.Where(g => g.Code == BuiltinGroups.SystemMember).Select(g => g.Id).ToListAsync();
    foreach (var gid in valid) _db.UserGroupMembers.Add(new UserGroupMember { UserId = user.Id, GroupId = gid, Scope = Scopes.System, ScopeId = 0 });
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Create", "Users", "AppUser", user.Id.ToString(), null, new { user.Username, invitedBy = invite.InviterName }, $"User '{user.Username}' registered from an invitation");
    return Ok(new { user.Username });
  }

  /// <summary>
  /// 批量导入（前端解析 Excel 模板后提交）：每行 姓名、邮箱、手机、用户组（用户名可选，空 = 邮箱）；初始密码 = 邮箱（或请求里统一指定），首次登录必须修改。
  /// 逐行校验，已存在的用户名跳过；返回成功数与每行的失败原因。
  /// </summary>
  [HttpPost("api/v1/system/users/import")]
  public async Task<IActionResult> Import([FromBody] ImportDto dto)
  {
    var denied = await RequireAsync(Permissions.Import); if (denied != null) return denied;
    if (dto.Users.Count == 0) return ApiError.BadRequest("import.empty", "The file contains no users.");
    if (dto.Users.Count > 1000) return ApiError.BadRequest("import.tooMany", "At most 1000 users at a time.");
    if (!string.IsNullOrEmpty(dto.Password) && !IsDigest(dto.Password)) return ApiError.BadRequest("user.passwordRequired", "A password is required.");
    var (groupIds, gErr) = await GroupsAsync(dto.GroupIds); if (gErr != null) return gErr;
    var systemGroups = await _db.UserGroups.Where(g => g.Scope == Scopes.System && g.OwnerId == null).Select(g => new { g.Id, g.Code }).ToListAsync();
    var adminGroupId = systemGroups.First(g => g.Code == BuiltinGroups.SystemAdmin).Id;
    var isAdmin = await _access.IsSystemAdminAsync();
    var rowGroups = new Dictionary<AppUser, List<int>>();
    var names = dto.Users.Select(u => (string.IsNullOrWhiteSpace(u.Username) ? u.Email : u.Username)?.Trim() ?? "").ToList();
    var existing = (await _db.Users.Where(u => names.Contains(u.Username)).Select(u => u.Username).ToListAsync()).ToHashSet(StringComparer.OrdinalIgnoreCase);
    var shared = string.IsNullOrEmpty(dto.Password) ? null : BCrypt.Net.BCrypt.HashPassword(dto.Password);
    var errors = new List<object>();
    var created = new List<AppUser>();
    for (var i = 0; i < dto.Users.Count; i++)
    {
      var r = dto.Users[i];
      var row = i + 2; // Excel 行号（第 1 行是表头）
      var email = r.Email?.Trim();
      var username = names[i];
      string? error =
        string.IsNullOrWhiteSpace(r.Name) || r.Name.Trim().Length > 100 ? "name" :
        string.IsNullOrWhiteSpace(email) || email.Length > 200 || !EmailPattern.IsMatch(email) ? "email" :
        r.Phone?.Trim().Length > 30 ? "phone" :
        username.Length is < 2 or > 64 || username.Any(char.IsWhiteSpace) ? "username" :
        existing.Contains(username) ? "exists" :
        !string.IsNullOrWhiteSpace(r.UnknownGroup) ? "group" : null;
      var groups = r.GroupIds is { Count: > 0 } ? r.GroupIds.Distinct().ToList() : groupIds;
      if (error == null && groups.Any(id => systemGroups.All(g => g.Id != id))) error = "group";
      if (error == null && groups.Contains(adminGroupId) && !isAdmin) error = "adminGroup";
      if (error != null) { errors.Add(new { row, username, reason = error, detail = error == "group" ? r.UnknownGroup : null }); continue; }
      existing.Add(username);
      var user = new AppUser
      {
        Username = username, Name = r.Name!.Trim(), Email = email, Phone = string.IsNullOrWhiteSpace(r.Phone) ? null : r.Phone.Trim(), IsActive = true,
        PasswordHash = shared ?? "", PasswordChangedAt = DateTime.UtcNow, MustChangePassword = true,
      };
      _db.Users.Add(user);
      created.Add(user);
      rowGroups[user] = groups;
    }
    // 初始密码 = 邮箱：客户端登录时提交 SHA-256(明文)，这里按同样的摘要再做 BCrypt（并行，BCrypt 较慢）
    if (shared == null)
      Parallel.ForEach(created, u => u.PasswordHash = BCrypt.Net.BCrypt.HashPassword(Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(u.Email!))).ToLowerInvariant()));
    await _db.SaveChangesAsync();
    foreach (var u in created)
      foreach (var gid in rowGroups[u]) _db.UserGroupMembers.Add(new UserGroupMember { UserId = u.Id, GroupId = gid, Scope = Scopes.System, ScopeId = 0 });
    await _db.SaveChangesAsync();
    if (created.Count > 0)
      await _audit.LogCrudAsync("Create", "Users", "AppUser", null, null, new { usernames = created.Select(u => u.Username) }, $"Imported {created.Count} user(s)");
    return Ok(new { created = created.Count, errors });
  }
}
