using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 系统设置 › 日志（基线 /setting/system/log，logCards mode=SYSTEM）：整个平台的操作日志。
/// 数据来自全局审计：AuditLogActionFilter 的请求记录（"METHOD 路径"）和控制器显式写的记录（用户、资源池、插件、登录）。
/// 操作范围由路径决定：/projects/{id}/ = 项目，/organizations/{id}/ = 组织，其余 = 系统。
/// 有显式记录的控制器（Plugins、ResourcePools、UserInvite）去掉它们的请求记录，避免一次操作两条。
/// </summary>
[Route("api/v1/system/logs")]
public class SystemLogsController : QaControllerBase
{
  private readonly PlatformAccess _access;
  public SystemLogsController(AppDbContext db, PlatformAccess access) : base(db) { _access = access; }

  public class LogQuery : PageQuery
  {
    public int? OperatorId { get; set; }
    public DateTime? From { get; set; }
    public DateTime? To { get; set; }
    /// <summary>逗号分隔：system（= 全部）、org:{id}（组织及其项目）、project:{id}</summary>
    public string? Ranges { get; set; }
    public string? Type { get; set; }
    /// <summary>逗号分隔的操作对象键</summary>
    public string? Modules { get; set; }
    /// <summary>desc（默认）/ asc</summary>
    public string? Sort { get; set; }
  }

  public static readonly string[] SystemModules = { "login", "systemUser", "systemGroup", "systemOrgProject", "systemParameter", "systemPool", "systemPlugin" };
  public static readonly string[] OrgModules = { "orgMember", "orgGroup", "orgProject", "orgTemplate" };
  private static readonly string[] HttpVerbs = { "GET ", "POST ", "PUT ", "DELETE ", "PATCH " };
  private static readonly string[] Noise = { "Workstation", "Notifications" };
  private static readonly string[] ExplicitlyLogged = { "Plugins", "ResourcePools", "UserInvite" };
  private static readonly Regex ProjectPath = new(@"^/api/v1/projects/(\d+)(/|$)", RegexOptions.IgnoreCase);
  private static readonly Regex OrgPath = new(@"^/api/v1/organizations/(\d+)(/|$)", RegexOptions.IgnoreCase);
  private static readonly Regex Quoted = new(@"'([^']{1,255})'");

  private async Task<IActionResult?> DenyAsync()
  {
    var needed = Permissions.Of("system.log", Permissions.Read);
    return await _access.HasSystemAsync(needed) ? null : ApiError.Denied(needed);
  }

  private static string PathOnly(string? url) { var p = url ?? ""; var q = p.IndexOf('?'); return q >= 0 ? p[..q] : p; }

  private static string SystemModuleOf(string path)
  {
    var p = path.ToLowerInvariant();
    if (p.StartsWith("/api/auth")) return "login";
    if (p.StartsWith("/api/v1/system/users") || p.StartsWith("/api/v1/invites")) return "systemUser";
    if (p.StartsWith("/api/v1/system/user-groups")) return "systemGroup";
    if (p.StartsWith("/api/v1/system/organizations") || p.StartsWith("/api/v1/system/projects")) return "systemOrgProject";
    if (p.StartsWith("/api/v1/system/mail") || p.StartsWith("/api/systemconf") || p.StartsWith("/api/v1/system/parameters") || p.Contains("password-polic")) return "systemParameter";
    if (p.StartsWith("/api/v1/system/resource-pools")) return "systemPool";
    if (p.StartsWith("/api/v1/system/plugins")) return "systemPlugin";
    return "other";
  }

  private static string OrgModuleOf(string path)
  {
    var p = path.ToLowerInvariant();
    if (p.Contains("/members")) return "orgMember";
    if (p.Contains("/user-groups")) return "orgGroup";
    if (p.Contains("/projects")) return "orgProject";
    if (p.Contains("template")) return "orgTemplate";
    return "other";
  }

  /// <summary>显式记录里批量操作的对象名（NewData 的 usernames / emails 数组），如"导入 3 个用户"。</summary>
  private static string? NamesIn(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return null;
    try
    {
      using var doc = System.Text.Json.JsonDocument.Parse(json);
      if (doc.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object) return null;
      foreach (var key in new[] { "usernames", "emails" })
        if (doc.RootElement.TryGetProperty(key, out var arr) && arr.ValueKind == System.Text.Json.JsonValueKind.Array)
        {
          var names = arr.EnumerateArray().Where(e => e.ValueKind == System.Text.Json.JsonValueKind.String).Select(e => e.GetString()!).ToList();
          if (names.Count > 0) { var text = string.Join(", ", names); return text.Length > 255 ? text[..252] + "..." : text; }
        }
    }
    catch (System.Text.Json.JsonException) { }
    return null;
  }

  private record Row(long Id, int? UserId, string? UserName, string Module, string Type, string Content, string Path, DateTime CreatedAt, int? OrgId, int? ProjectId);

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] LogQuery q)
  {
    var denied = await DenyAsync(); if (denied != null) return denied;
    var from = q.From ?? DateTime.UtcNow.AddMonths(-1);
    var to = q.To ?? DateTime.UtcNow.AddMinutes(1);
    var query = Db.SystemAuditLogs.AsNoTracking()
      .Where(l => l.Operation != "View" && l.Result == "Success" && l.LogTime >= from && l.LogTime <= to && !Noise.Contains(l.Module));
    if (q.OperatorId != null) query = query.Where(l => l.UserId == q.OperatorId);
    var asc = string.Equals(q.Sort, "asc", StringComparison.OrdinalIgnoreCase);
    query = asc ? query.OrderBy(l => l.LogTime).ThenBy(l => l.Id) : query.OrderByDescending(l => l.LogTime).ThenByDescending(l => l.Id);
    // 类型、对象、名称要从路径和请求体推导：在时间范围内最多取 10000 条再筛
    var raw = await query.Take(10000)
      .Select(l => new { l.Id, l.UserId, l.UserName, l.Module, l.Operation, l.Description, l.RequestBody, l.RequestUrl, l.EntityId, l.LogTime, l.NewData }).ToListAsync();

    var projectOrg = await Db.Projects.AsNoTracking().ToDictionaryAsync(p => p.Id, p => p.OrganizationId);
    var rows = new List<Row>(raw.Count);
    foreach (var l in raw)
    {
      var desc = l.Description ?? "";
      var isRequest = HttpVerbs.Any(v => desc.StartsWith(v, StringComparison.Ordinal));
      if (isRequest && ExplicitlyLogged.Contains(l.Module)) continue;
      var path = isRequest ? PathOnly(desc[(desc.IndexOf(' ') + 1)..]) : PathOnly(l.RequestUrl);
      int? orgId = null, projectId = null;
      string module;
      var pm = ProjectPath.Match(path);
      var om = OrgPath.Match(path);
      if (pm.Success)
      {
        projectId = int.Parse(pm.Groups[1].Value);
        orgId = projectOrg.TryGetValue(projectId.Value, out var o) ? o : null;
        module = ProjectLogsController.ModuleOf(l.Module);
      }
      else if (om.Success) { orgId = int.Parse(om.Groups[1].Value); module = OrgModuleOf(path); }
      else module = SystemModuleOf(path);

      string type = l.Operation switch
      {
        "Login" => "LOGIN",
        "Logout" => "LOGOUT",
        _ => path.Contains("/import", StringComparison.OrdinalIgnoreCase) ? "IMPORT" : ProjectLogsController.TypeOf(l.Operation, path),
      };
      string content;
      if (type is "LOGIN" or "LOGOUT") content = l.UserName ?? "";
      else if (isRequest) content = ProjectLogsController.ContentOf(l.RequestBody, l.EntityId, path);
      else { var m = Quoted.Match(desc); content = m.Success ? m.Groups[1].Value : NamesIn(l.NewData) ?? desc; }
      rows.Add(new Row(l.Id, l.UserId, l.UserName, module, type, content, path, l.LogTime, orgId, projectId));
    }

    IEnumerable<Row> items = rows;
    var ranges = (q.Ranges ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
    if (ranges.Count > 0 && !ranges.Contains("system"))
    {
      var orgs = ranges.Where(r => r.StartsWith("org:")).Select(r => int.TryParse(r[4..], out var i) ? i : -1).ToHashSet();
      var projects = ranges.Where(r => r.StartsWith("project:")).Select(r => int.TryParse(r[8..], out var i) ? i : -1).ToHashSet();
      items = items.Where(i => (i.OrgId != null && orgs.Contains(i.OrgId.Value)) || (i.ProjectId != null && projects.Contains(i.ProjectId.Value)));
    }
    if (!string.IsNullOrEmpty(q.Type)) items = items.Where(i => i.Type == q.Type);
    var modules = (q.Modules ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToHashSet();
    if (modules.Count > 0) items = items.Where(i => modules.Contains(i.Module));
    if (!string.IsNullOrWhiteSpace(q.Keyword)) { var kw = q.Keyword.Trim(); items = items.Where(i => i.Content.Contains(kw, StringComparison.OrdinalIgnoreCase)); }
    var list = items.ToList();
    var (skip, take) = Paging(q);
    var page = list.Skip(skip).Take(take).ToList();

    var names = await UserNamesAsync(page.Where(i => i.UserId != null).Select(i => i.UserId!.Value));
    var orgIds = page.Where(i => i.OrgId != null).Select(i => i.OrgId!.Value).Distinct().ToList();
    var pids = page.Where(i => i.ProjectId != null).Select(i => i.ProjectId!.Value).Distinct().ToList();
    var orgNames = await Db.Organizations.AsNoTracking().Where(o => orgIds.Contains(o.Id)).ToDictionaryAsync(o => o.Id, o => o.Name);
    var projectNames = await Db.Projects.AsNoTracking().Where(p => pids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.Name);
    return Ok(new
    {
      total = list.Count,
      items = page.Select(i => new
      {
        i.Id,
        operatorName = i.UserId != null ? names.GetValueOrDefault(i.UserId.Value, i.UserName ?? "") : i.UserName,
        organizationId = i.OrgId, organizationName = i.OrgId != null ? orgNames.GetValueOrDefault(i.OrgId.Value) : null,
        projectId = i.ProjectId, projectName = i.ProjectId != null ? projectNames.GetValueOrDefault(i.ProjectId.Value) : null,
        module = i.Module, type = i.Type, content = i.Content, path = i.Path, createdAt = i.CreatedAt,
      }),
    });
  }

  /// <summary>筛选项：操作人（全部用户，按用户名 / 邮箱搜索）、操作范围（组织 › 项目）、操作类型、操作对象（系统 / 组织 / 项目三组）。</summary>
  [HttpGet("options")]
  public async Task<IActionResult> Options()
  {
    var denied = await DenyAsync(); if (denied != null) return denied;
    var users = await Db.Users.AsNoTracking().OrderBy(u => u.Username)
      .Select(u => new { id = u.Id, name = string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name, u.Username, u.Email }).Take(2000).ToListAsync();
    var orgs = await Db.Organizations.AsNoTracking().Where(o => o.DeletedAt == null).OrderBy(o => o.Id).Select(o => new { o.Id, o.Name }).ToListAsync();
    var projects = await Db.Projects.AsNoTracking().Where(p => p.DeletedAt == null).OrderBy(p => p.Id).Select(p => new { p.Id, p.Name, p.OrganizationId }).ToListAsync();
    return Ok(new
    {
      operators = users,
      organizations = orgs.Select(o => new { o.Id, o.Name, projects = projects.Where(p => p.OrganizationId == o.Id).Select(p => new { p.Id, p.Name }) }),
      types = ProjectLogsController.Types.Concat(new[] { "LOGIN", "LOGOUT" }),
      modules = new { system = SystemModules, organization = OrgModules, project = ProjectLogsController.ModuleKeys },
    });
  }
}
