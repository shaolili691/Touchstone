using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

/// <summary>当前请求所在的项目。由 ProjectScope 过滤器写入，AppDbContext 的全局过滤器读取。</summary>
public interface ITenantContext
{
  int? ProjectId { get; set; }
  int? OrganizationId { get; set; }
}

public class TenantContext : ITenantContext
{
  public int? ProjectId { get; set; }
  public int? OrganizationId { get; set; }
}

/// <summary>统一的错误响应：code 为稳定的英文标识，前端按语言渲染文案；message 是英文兜底。</summary>
public static class ApiError
{
  public static ObjectResult Of(int status, string code, string message, object? details = null) =>
    new(new { code, message, details }) { StatusCode = status };
  public static ObjectResult BadRequest(string code, string message, object? details = null) => Of(400, code, message, details);
  public static ObjectResult NotFound(string code, string message) => Of(404, code, message);
  public static ObjectResult Forbidden(string code, string message, object? details = null) => Of(403, code, message, details);
  public static ObjectResult Conflict(string code, string message) => Of(409, code, message);
  public static ObjectResult Denied(string permission) =>
    Forbidden("permission.denied", $"You do not have the permission required for this operation ({permission}).", new { permission });
}

/// <summary>
/// 当前用户的身份与权限点（design.md §5.1.8）。
/// 权限 = 用户在该作用域所属全部用户组的权限点并集；上级管理员向下隐含。
/// </summary>
public class PlatformAccess
{
  private readonly AppDbContext _db;
  private readonly ClaimsPrincipal? _user;
  private List<Membership>? _memberships;

  private record Membership(int GroupId, string Scope, int ScopeId, string? Code, HashSet<string> Permissions);

  public PlatformAccess(AppDbContext db, IHttpContextAccessor http)
  {
    _db = db;
    _user = http.HttpContext?.User;
  }

  public int UserId => int.TryParse(_user?.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var id) ? id : -1;
  public string Username => _user?.Identity?.Name ?? "unknown";
  /// <summary>配置文件里的内置超级管理员：应急入口，视同系统管理员，不在用户表里。</summary>
  public bool IsSuperAdmin => _user?.IsSuperAdmin() == true;

  private async Task<List<Membership>> MembershipsAsync()
  {
    if (_memberships != null) return _memberships;
    var uid = UserId;
    // 停用的账号即使令牌未过期也不再拥有任何权限
    if (IsSuperAdmin || !await _db.Users.AnyAsync(u => u.Id == uid && u.IsActive)) return _memberships = new();
    var rows = await (from m in _db.UserGroupMembers
                      join g in _db.UserGroups on m.GroupId equals g.Id
                      where m.UserId == uid && g.Scope == m.Scope
                      select new { m.GroupId, m.Scope, m.ScopeId, g.Code }).ToListAsync();
    var groupIds = rows.Select(r => r.GroupId).Distinct().ToList();
    var perms = (await _db.UserGroupPermissions.Where(p => groupIds.Contains(p.GroupId)).ToListAsync())
      .GroupBy(p => p.GroupId).ToDictionary(g => g.Key, g => g.Select(p => p.Permission).ToHashSet());
    return _memberships = rows.Select(r => new Membership(r.GroupId, r.Scope, r.ScopeId, r.Code,
      BuiltinGroups.IsAdmin(r.Code) ? Permissions.All(r.Scope).ToHashSet() : perms.GetValueOrDefault(r.GroupId) ?? new())).ToList();
  }

  public async Task<bool> IsSystemAdminAsync() =>
    IsSuperAdmin || (await MembershipsAsync()).Any(m => m.Scope == Scopes.System && m.Code == BuiltinGroups.SystemAdmin);

  public async Task<HashSet<string>> SystemPermissionsAsync()
  {
    if (await IsSystemAdminAsync()) return Permissions.All(Scopes.System).ToHashSet();
    return (await MembershipsAsync()).Where(m => m.Scope == Scopes.System).SelectMany(m => m.Permissions).ToHashSet();
  }

  public async Task<bool> HasSystemAsync(string permission) => (await SystemPermissionsAsync()).Contains(permission);

  public async Task<bool> IsOrganizationAdminAsync(int organizationId) =>
    await IsSystemAdminAsync()
    || (await MembershipsAsync()).Any(m => m.Scope == Scopes.Organization && m.ScopeId == organizationId && m.Code == BuiltinGroups.OrganizationAdmin);

  public async Task<bool> IsOrganizationMemberAsync(int organizationId) =>
    (await MembershipsAsync()).Any(m => m.Scope == Scopes.Organization && m.ScopeId == organizationId);

  /// <summary>在某个组织的权限点。既不是成员、也没有系统级的组织权限时返回 null（无权进入）。</summary>
  public async Task<HashSet<string>?> OrganizationPermissionsAsync(int organizationId)
  {
    if (await IsOrganizationAdminAsync(organizationId)) return Permissions.All(Scopes.Organization).ToHashSet();
    var own = (await MembershipsAsync()).Where(m => m.Scope == Scopes.Organization && m.ScopeId == organizationId).ToList();
    var granted = (await SystemPermissionsAsync()).Where(Permissions.SystemOrganizationGrants.ContainsKey)
      .SelectMany(p => Permissions.SystemOrganizationGrants[p].Organization).ToList();
    if (own.Count == 0 && granted.Count == 0) return null;
    return own.SelectMany(m => m.Permissions).Concat(granted).ToHashSet();
  }

  /// <summary>在某个项目的权限点。无权进入返回 null。组织管理员在其下所有项目里视同项目管理员。</summary>
  public async Task<HashSet<string>?> ProjectPermissionsAsync(Project project)
  {
    if (await IsOrganizationAdminAsync(project.OrganizationId)) return Permissions.All(Scopes.Project).ToHashSet();
    var own = (await MembershipsAsync()).Where(m => m.Scope == Scopes.Project && m.ScopeId == project.Id).ToList();
    var granted = (await SystemPermissionsAsync()).Where(Permissions.SystemOrganizationGrants.ContainsKey)
      .SelectMany(p => Permissions.SystemOrganizationGrants[p].Project).ToList();
    if (own.Count == 0 && granted.Count == 0) return null;
    return own.SelectMany(m => m.Permissions).Concat(granted).ToHashSet();
  }

  /// <summary>是项目的成员（或上级管理员），即可以把它当作"当前项目"进入。只有系统级管理权限的人不算。</summary>
  public async Task<bool> CanEnterProjectAsync(Project project) =>
    await IsOrganizationAdminAsync(project.OrganizationId)
    || (await MembershipsAsync()).Any(m => m.Scope == Scopes.Project && m.ScopeId == project.Id);
}

/// <summary>声明某个接口需要的权限点，覆盖 ProjectScope 按 HTTP 方法推导出的默认值。</summary>
[AttributeUsage(AttributeTargets.Method)]
public class RequirePermissionAttribute : Attribute
{
  public string Permission { get; }
  public RequirePermissionAttribute(string permission) { Permission = permission; }
}

/// <summary>
/// 标在项目级控制器上：从路由取 projectId，校验项目可用、功能模块已开启、当前用户有所需权限点，
/// 然后把项目写入 ITenantContext。此后该请求里所有 IProjectScoped 数据自动只读写这个项目。
/// 所需权限点默认按 HTTP 方法推导：GET → resource:read，POST → add，PUT/PATCH → update，DELETE → delete；
/// 名为 BatchDelete 的接口算 delete；其它情况用 [RequirePermission] 显式声明。
/// </summary>
[AttributeUsage(AttributeTargets.Class)]
public class ProjectScopeAttribute : Attribute, IAsyncActionFilter
{
  private readonly string? _module;
  private readonly string _resource;

  public ProjectScopeAttribute(string? module, string resource) { _module = module; _resource = resource; }

  public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
  {
    var sp = context.HttpContext.RequestServices;
    var db = sp.GetRequiredService<AppDbContext>();
    var access = sp.GetRequiredService<PlatformAccess>();
    var tenant = sp.GetRequiredService<ITenantContext>();

    if (!int.TryParse(context.RouteData.Values["projectId"]?.ToString(), out var projectId))
    {
      context.Result = ApiError.BadRequest("project.required", "Project id is required.");
      return;
    }
    var project = await db.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == projectId);
    var organization = project == null ? null : await db.Organizations.AsNoTracking().FirstOrDefaultAsync(w => w.Id == project.OrganizationId);
    if (project == null || organization == null || project.DeletedAt != null || organization.DeletedAt != null)
    {
      context.Result = ApiError.NotFound("project.notFound", "Project does not exist or has been deleted.");
      return;
    }
    if (!await access.CanEnterProjectAsync(project))
    {
      context.Result = ApiError.Forbidden("project.forbidden", "You are not a member of this project.");
      return;
    }
    if (!project.Enabled || !organization.Enabled)
    {
      context.Result = ApiError.Forbidden("project.disabled", "Project or its organization is disabled.");
      return;
    }
    if (_module != null && !ProjectModules.Parse(project.EnabledModules).Contains(_module))
    {
      context.Result = ApiError.Forbidden("project.moduleDisabled", "This module is turned off for the project.");
      return;
    }

    var needed = RequiredPermission(context);
    var permissions = await access.ProjectPermissionsAsync(project) ?? new HashSet<string>();
    if (!permissions.Contains(needed))
    {
      context.Result = ApiError.Denied(needed);
      return;
    }

    tenant.ProjectId = project.Id;
    tenant.OrganizationId = project.OrganizationId;
    await next();
  }

  private string RequiredPermission(ActionExecutingContext context)
  {
    var explicitPermission = context.ActionDescriptor.EndpointMetadata.OfType<RequirePermissionAttribute>().FirstOrDefault();
    if (explicitPermission != null) return explicitPermission.Permission;
    var method = context.HttpContext.Request.Method;
    var actionName = context.ActionDescriptor.RouteValues.TryGetValue("action", out var name) ? name : null;
    var action = string.Equals(actionName, "BatchDelete", StringComparison.OrdinalIgnoreCase) ? Permissions.Delete
      : HttpMethods.IsGet(method) || HttpMethods.IsHead(method) ? Permissions.Read
      : HttpMethods.IsPost(method) ? Permissions.Add
      : HttpMethods.IsDelete(method) ? Permissions.Delete
      : Permissions.Update;
    return Permissions.Of(_resource, action);
  }
}
