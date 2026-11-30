using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 系统设置 › 用户（design.md §5.1.8）：创建、编辑、启用/停用、重置密码、解锁、删除，以及系统级用户组的分配。
/// 密码沿用现有登录约定：客户端先做 SHA-256，这里收到的是摘要，再用 BCrypt 存储。
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1/system/users")]
public class UsersController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;
  private readonly IPasswordPolicyService _passwordPolicy;
  private readonly IAuditLogService _audit;

  public UsersController(AppDbContext db, PlatformAccess access, IPasswordPolicyService passwordPolicy, IAuditLogService audit)
  {
    _db = db; _access = access; _passwordPolicy = passwordPolicy; _audit = audit;
  }

  public class UserDto
  {
    public string Username { get; set; } = string.Empty;
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    /// <summary>SHA-256 摘要（64 位十六进制）。创建时必填；编辑时不处理（重置密码走单独接口）。</summary>
    public string? Password { get; set; }
    public bool IsActive { get; set; } = true;
    /// <summary>系统级用户组；不传时创建为"系统成员"。</summary>
    public List<int>? GroupIds { get; set; }
  }
  public class PasswordDto { public string Password { get; set; } = string.Empty; }

  private async Task<IActionResult?> RequireAsync(string action)
  {
    var needed = Permissions.Of("system.user", action);
    return await _access.HasSystemAsync(needed) ? null : ApiError.Denied(needed);
  }

  private static bool IsDigest(string? value) => value != null && value.Length == 64 && value.All(Uri.IsHexDigit);

  private static IActionResult? ValidateProfile(UserDto dto)
  {
    var username = dto.Username?.Trim() ?? string.Empty;
    if (username.Length is < 2 or > 64 || username.Any(char.IsWhiteSpace))
      return ApiError.BadRequest("user.usernameInvalid", "Username must be 2-64 characters without spaces.");
    if (!string.IsNullOrWhiteSpace(dto.Email) && (dto.Email.Length > 200 || !dto.Email.Contains('@')))
      return ApiError.BadRequest("user.emailInvalid", "Email address is not valid.");
    if (dto.Name?.Length > 100 || dto.Phone?.Length > 30)
      return ApiError.BadRequest("user.fieldTooLong", "Name or phone number is too long.");
    return null;
  }

  private async Task<List<int>> SystemGroupIdsAsync(List<int>? requested)
  {
    if (requested == null || requested.Count == 0)
      return await _db.UserGroups.Where(g => g.Code == BuiltinGroups.SystemMember).Select(g => g.Id).ToListAsync();
    return await _db.UserGroups.Where(g => g.Scope == Scopes.System && g.OwnerId == null && requested.Contains(g.Id)).Select(g => g.Id).ToListAsync();
  }

  /// <summary>只有系统管理员才能把人加进（或移出）"系统管理员"组，避免有用户管理权限的人给自己提权。</summary>
  private async Task<IActionResult?> GuardAdminGroupAsync(int? userId, List<int> newGroupIds)
  {
    if (await _access.IsSystemAdminAsync()) return null;
    var adminGroupId = await _db.UserGroups.Where(g => g.Code == BuiltinGroups.SystemAdmin).Select(g => g.Id).FirstAsync();
    var wasAdmin = userId != null && await _db.UserGroupMembers.AnyAsync(m => m.UserId == userId && m.GroupId == adminGroupId);
    return wasAdmin != newGroupIds.Contains(adminGroupId)
      ? ApiError.Forbidden("user.adminGroupRestricted", "Only system administrators can change membership of the system administrator group.")
      : null;
  }

  private async Task<int> ActiveSystemAdminCountAsync(int? excludingUserId = null) =>
    await (from m in _db.UserGroupMembers
           join g in _db.UserGroups on m.GroupId equals g.Id
           join u in _db.Users on m.UserId equals u.Id
           where g.Code == BuiltinGroups.SystemAdmin && u.IsActive && u.Id != excludingUserId
           select u.Id).Distinct().CountAsync();

  private async Task<bool> IsSystemAdminUserAsync(int userId) =>
    await (from m in _db.UserGroupMembers join g in _db.UserGroups on m.GroupId equals g.Id
           where m.UserId == userId && g.Code == BuiltinGroups.SystemAdmin select m.Id).AnyAsync();

  private static ObjectResult LastAdmin() => ApiError.BadRequest("user.lastSystemAdmin", "This is the last active system administrator; the change would lock everyone out of system settings.");

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] string? q)
  {
    var denied = await RequireAsync(Permissions.Read); if (denied != null) return denied;
    var query = _db.Users.AsNoTracking();
    if (!string.IsNullOrWhiteSpace(q))
      query = query.Where(u => u.Username.Contains(q) || (u.Name != null && u.Name.Contains(q)) || (u.Email != null && u.Email.Contains(q)));
    var users = await query.OrderBy(u => u.Id).ToListAsync();
    var ids = users.Select(u => u.Id).ToList();
    var memberships = await (from m in _db.UserGroupMembers
                             join g in _db.UserGroups on m.GroupId equals g.Id
                             where ids.Contains(m.UserId) && (m.Scope == Scopes.System || m.Scope == Scopes.Organization)
                             select new { m.UserId, m.Scope, m.ScopeId, g.Id, g.Name, g.Code }).ToListAsync();
    var wsNames = await _db.Organizations.Where(w => w.DeletedAt == null).ToDictionaryAsync(w => w.Id, w => w.Name);
    return Ok(users.Select(u => new
    {
      u.Id, u.Username, u.Name, u.Email, u.Phone, u.IsActive, u.IsLocked, u.MustChangePassword, u.CreatedAt,
      groups = memberships.Where(m => m.UserId == u.Id && m.Scope == Scopes.System).Select(m => new { id = m.Id, name = m.Name, code = m.Code }),
      organizations = memberships.Where(m => m.UserId == u.Id && m.Scope == Scopes.Organization && wsNames.ContainsKey(m.ScopeId))
        .Select(m => m.ScopeId).Distinct().Select(id => new { id, name = wsNames[id] }),
    }));
  }

  /// <summary>可分配的系统级用户组。</summary>
  [HttpGet("group-options")]
  public async Task<IActionResult> GroupOptions()
  {
    var denied = await RequireAsync(Permissions.Read); if (denied != null) return denied;
    return Ok(await _db.UserGroups.Where(g => g.Scope == Scopes.System && g.OwnerId == null).OrderBy(g => g.Id)
      .Select(g => new { id = g.Id, name = g.Name, code = g.Code }).ToListAsync());
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] UserDto dto)
  {
    var denied = await RequireAsync(Permissions.Add); if (denied != null) return denied;
    var invalid = ValidateProfile(dto); if (invalid != null) return invalid;
    if (!IsDigest(dto.Password)) return ApiError.BadRequest("user.passwordRequired", "A password is required.");
    var username = dto.Username.Trim();
    if (await _db.Users.AnyAsync(u => u.Username == username)) return ApiError.Conflict("user.usernameExists", "This username is already taken.");
    var groupIds = await SystemGroupIdsAsync(dto.GroupIds);
    var guard = await GuardAdminGroupAsync(null, groupIds); if (guard != null) return guard;

    var user = new AppUser
    {
      Username = username, Name = dto.Name?.Trim(), Email = dto.Email?.Trim(), Phone = dto.Phone?.Trim(), IsActive = dto.IsActive,
      PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.Password), PasswordChangedAt = DateTime.UtcNow,
      MustChangePassword = true, // 管理员设的初始密码，首次登录必须修改
    };
    _db.Users.Add(user);
    await _db.SaveChangesAsync();
    foreach (var gid in groupIds) _db.UserGroupMembers.Add(new UserGroupMember { UserId = user.Id, GroupId = gid, Scope = Scopes.System, ScopeId = 0 });
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Create", "Users", "AppUser", user.Id.ToString(), oldData: null,
      newData: new { user.Id, user.Username, user.Name, user.Email, user.IsActive, GroupIds = groupIds }, description: $"Created user '{user.Username}'");
    return Ok(new { user.Id, user.Username });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] UserDto dto)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
    if (user == null) return ApiError.NotFound("user.notFound", "User does not exist.");
    var invalid = ValidateProfile(dto); if (invalid != null) return invalid;
    var username = dto.Username.Trim();
    if (await _db.Users.AnyAsync(u => u.Username == username && u.Id != id)) return ApiError.Conflict("user.usernameExists", "This username is already taken.");

    var old = new { user.Username, user.Name, user.Email, user.Phone, user.IsActive };
    if (dto.GroupIds != null)
    {
      var groupIds = await SystemGroupIdsAsync(dto.GroupIds);
      var guard = await GuardAdminGroupAsync(id, groupIds); if (guard != null) return guard;
      var adminGroupId = await _db.UserGroups.Where(g => g.Code == BuiltinGroups.SystemAdmin).Select(g => g.Id).FirstAsync();
      if (!groupIds.Contains(adminGroupId) && await IsSystemAdminUserAsync(id) && await ActiveSystemAdminCountAsync(id) == 0) return LastAdmin();
      var current = await _db.UserGroupMembers.Where(m => m.UserId == id && m.Scope == Scopes.System).ToListAsync();
      _db.UserGroupMembers.RemoveRange(current.Where(m => !groupIds.Contains(m.GroupId)));
      foreach (var gid in groupIds.Except(current.Select(m => m.GroupId)))
        _db.UserGroupMembers.Add(new UserGroupMember { UserId = id, GroupId = gid, Scope = Scopes.System, ScopeId = 0 });
    }
    if (!dto.IsActive && user.IsActive)
    {
      if (id == _access.UserId) return ApiError.BadRequest("user.cannotDisableSelf", "You cannot disable your own account.");
      if (await IsSystemAdminUserAsync(id) && await ActiveSystemAdminCountAsync(id) == 0) return LastAdmin();
    }
    user.Username = username; user.Name = dto.Name?.Trim(); user.Email = dto.Email?.Trim(); user.Phone = dto.Phone?.Trim(); user.IsActive = dto.IsActive;
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Update", "Users", "AppUser", id.ToString(), oldData: old,
      newData: new { user.Username, user.Name, user.Email, user.Phone, user.IsActive }, description: $"Updated user '{user.Username}'");
    return Ok();
  }

  [HttpPost("{id:int}/{op:regex(^(enable|disable|unlock)$)}")]
  public async Task<IActionResult> Op(int id, string op)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
    if (user == null) return ApiError.NotFound("user.notFound", "User does not exist.");
    if (op == "disable")
    {
      if (id == _access.UserId) return ApiError.BadRequest("user.cannotDisableSelf", "You cannot disable your own account.");
      if (await IsSystemAdminUserAsync(id) && await ActiveSystemAdminCountAsync(id) == 0) return LastAdmin();
      user.IsActive = false;
    }
    else if (op == "enable") user.IsActive = true;
    else { user.IsLocked = false; user.FailedLoginAttempts = 0; }
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Update", "Users", "AppUser", id.ToString(), oldData: null, newData: new { op }, description: $"{op} user '{user.Username}'");
    return Ok();
  }

  /// <summary>管理员重置密码：同时解锁，并要求该用户下次登录时修改。</summary>
  [HttpPost("{id:int}/reset-password")]
  public async Task<IActionResult> ResetPassword(int id, [FromBody] PasswordDto dto)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
    if (user == null) return ApiError.NotFound("user.notFound", "User does not exist.");
    if (!IsDigest(dto.Password)) return ApiError.BadRequest("user.passwordRequired", "A password is required.");
    // 重置系统管理员的密码等于接管其账号，只允许系统管理员做
    if (await IsSystemAdminUserAsync(id) && !await _access.IsSystemAdminAsync())
      return ApiError.Forbidden("user.adminGroupRestricted", "Only system administrators can reset a system administrator's password.");
    try { await _passwordPolicy.ValidateNewPasswordAsync(dto.Password, user.PasswordHash); }
    catch (PasswordPolicyException) { return ApiError.BadRequest("user.passwordReused", "The new password must be different from the previous one."); }
    user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.Password);
    user.PasswordChangedAt = DateTime.UtcNow;
    user.MustChangePassword = id != _access.UserId;
    user.IsLocked = false; user.FailedLoginAttempts = 0;
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Update", "Users", "AppUser", id.ToString(), oldData: null, newData: null, description: $"Reset password of user '{user.Username}'");
    return Ok();
  }

  // ---- 批量操作（基线用户列表的批量启用 / 禁用 / 删除 / 添加至用户组、组织、项目） ----

  public class BatchDto { public string Action { get; set; } = string.Empty; public List<int> UserIds { get; set; } = new(); }
  public class BatchAddDto
  {
    public List<int> UserIds { get; set; } = new();
    /// <summary>group（系统级用户组）/ organization / project</summary>
    public string Target { get; set; } = string.Empty;
    public List<int> TargetIds { get; set; } = new();
  }

  private static bool Failed(IActionResult r, out object? error)
  {
    error = r is ObjectResult o && (o.StatusCode ?? 200) >= 400 ? o.Value : null;
    return error != null;
  }

  /// <summary>逐个执行，单个失败不影响其它；返回成功数与失败明细。</summary>
  [HttpPost("batch")]
  public async Task<IActionResult> Batch([FromBody] BatchDto dto)
  {
    if (dto.Action is not ("enable" or "disable" or "delete")) return ApiError.BadRequest("batch.invalidAction", "Unknown batch action.");
    var denied = await RequireAsync(dto.Action == "delete" ? Permissions.Delete : Permissions.Update); if (denied != null) return denied;
    var ok = 0;
    var failures = new List<object>();
    foreach (var id in dto.UserIds.Distinct())
    {
      var r = dto.Action == "delete" ? await Delete(id) : await Op(id, dto.Action);
      if (Failed(r, out var error)) failures.Add(new { userId = id, error }); else ok++;
    }
    return Ok(new { succeeded = ok, failures });
  }

  [HttpPost("batch-add")]
  public async Task<IActionResult> BatchAdd([FromBody] BatchAddDto dto)
  {
    var userIds = await _db.Users.Where(u => dto.UserIds.Contains(u.Id) && u.IsActive).Select(u => u.Id).ToListAsync();
    var targets = dto.TargetIds.Distinct().ToList();
    if (userIds.Count == 0 || targets.Count == 0) return ApiError.BadRequest("batch.empty", "Choose at least one user and one target.");
    var added = 0;

    void Ensure(int uid, int gid, string scope, int scopeId)
    {
      var exists = _db.UserGroupMembers.Local.Any(m => m.UserId == uid && m.GroupId == gid && m.Scope == scope && m.ScopeId == scopeId)
        || _db.UserGroupMembers.Any(m => m.UserId == uid && m.GroupId == gid && m.Scope == scope && m.ScopeId == scopeId);
      if (exists) return;
      _db.UserGroupMembers.Add(new UserGroupMember { UserId = uid, GroupId = gid, Scope = scope, ScopeId = scopeId });
      added++;
    }
    async Task<int> GroupIdAsync(string code) => await _db.UserGroups.Where(g => g.Code == code).Select(g => g.Id).FirstAsync();

    switch (dto.Target)
    {
      case "group":
      {
        var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
        var groupIds = await _db.UserGroups.Where(g => g.Scope == Scopes.System && g.OwnerId == null && targets.Contains(g.Id)).Select(g => g.Id).ToListAsync();
        if (groupIds.Contains(await GroupIdAsync(BuiltinGroups.SystemAdmin)) && !await _access.IsSystemAdminAsync())
          return ApiError.Forbidden("user.adminGroupRestricted", "Only system administrators can change membership of the system administrator group.");
        foreach (var uid in userIds) foreach (var gid in groupIds) Ensure(uid, gid, Scopes.System, 0);
        break;
      }
      case "organization":
      {
        if (!await _access.HasSystemAsync(Permissions.Of("system.org", Permissions.AddMember))) return ApiError.Denied(Permissions.Of("system.org", Permissions.AddMember));
        var orgIds = await _db.Organizations.Where(o => targets.Contains(o.Id) && o.DeletedAt == null).Select(o => o.Id).ToListAsync();
        var gid = await GroupIdAsync(BuiltinGroups.OrganizationMember);
        foreach (var uid in userIds) foreach (var oid in orgIds) Ensure(uid, gid, Scopes.Organization, oid);
        break;
      }
      case "project":
      {
        if (!await _access.HasSystemAsync(Permissions.Of("system.org", Permissions.AddMember))) return ApiError.Denied(Permissions.Of("system.org", Permissions.AddMember));
        var projects = await _db.Projects.Where(p => targets.Contains(p.Id) && p.DeletedAt == null).Select(p => new { p.Id, p.OrganizationId }).ToListAsync();
        var pg = await GroupIdAsync(BuiltinGroups.ProjectMember);
        var og = await GroupIdAsync(BuiltinGroups.OrganizationMember);
        foreach (var uid in userIds)
          foreach (var p in projects)
          {
            Ensure(uid, pg, Scopes.Project, p.Id);
            // 加入项目前必须是组织成员
            if (!_db.UserGroupMembers.Local.Any(m => m.UserId == uid && m.Scope == Scopes.Organization && m.ScopeId == p.OrganizationId)
                && !await _db.UserGroupMembers.AnyAsync(m => m.UserId == uid && m.Scope == Scopes.Organization && m.ScopeId == p.OrganizationId))
              Ensure(uid, og, Scopes.Organization, p.OrganizationId);
          }
        break;
      }
      default:
        return ApiError.BadRequest("batch.invalidTarget", "Unknown batch target.");
    }
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Update", "Users", "AppUser", string.Join(",", userIds), oldData: null, newData: new { dto.Target, targets }, description: $"Added {userIds.Count} user(s) to {dto.Target}");
    return Ok(new { added });
  }

  /// <summary>删除用户：移除其全部成员关系和个人偏好；他创建的数据保留。</summary>
  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var denied = await RequireAsync(Permissions.Delete); if (denied != null) return denied;
    var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
    if (user == null) return ApiError.NotFound("user.notFound", "User does not exist.");
    if (id == _access.UserId) return ApiError.BadRequest("user.cannotDeleteSelf", "You cannot delete your own account.");
    if (await IsSystemAdminUserAsync(id))
    {
      if (!await _access.IsSystemAdminAsync())
        return ApiError.Forbidden("user.adminGroupRestricted", "Only system administrators can delete a system administrator.");
      if (await ActiveSystemAdminCountAsync(id) == 0) return LastAdmin();
    }
    _db.UserGroupMembers.RemoveRange(_db.UserGroupMembers.Where(m => m.UserId == id));
    _db.UserPreferences.RemoveRange(_db.UserPreferences.Where(p => p.UserId == id));
    _db.Users.Remove(user);
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Delete", "Users", "AppUser", id.ToString(), oldData: new { user.Username, user.Name, user.Email }, newData: null, description: $"Deleted user '{user.Username}'");
    return Ok();
  }
}
