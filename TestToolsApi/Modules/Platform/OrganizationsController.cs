using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 组织、项目及其成员的管理（design.md §5.1.2 / §5.1.4 / §5.1.6）。每个操作由权限点把关：
/// 组织看 system.org:*，项目看 org.project:*，项目信息看 project.info:*，成员看 *.member:*。
/// 删除先进入"待删除"，保留 PlatformConst.PurgeAfterDays 天，期间可撤销。
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1")]
public class OrganizationsController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;

  public OrganizationsController(AppDbContext db, PlatformAccess access) { _db = db; _access = access; }

  private static ObjectResult OrganizationNotFound() => ApiError.NotFound("organization.notFound", "Organization does not exist.");
  private static ObjectResult ProjectNotFound() => ApiError.NotFound("project.notFound", "Project does not exist.");
  private static DateTime? PurgeAt(DateTime? deletedAt) => deletedAt?.AddDays(PlatformConst.PurgeAfterDays);
  private static string P(string resource, string action) => Permissions.Of(resource, action);

  private async Task<IActionResult?> RequireSystemAsync(string action) =>
    await _access.HasSystemAsync(P("system.org", action)) ? null : ApiError.Denied(P("system.org", action));

  /// <summary>组织存在（未删除）且当前用户在其中有指定权限点。</summary>
  private async Task<(Organization? ws, IActionResult? error)> RequireOrganizationAsync(int organizationId, string permission)
  {
    var ws = await _db.Organizations.AsNoTracking().FirstOrDefaultAsync(w => w.Id == organizationId && w.DeletedAt == null);
    if (ws == null) return (null, OrganizationNotFound());
    var permissions = await _access.OrganizationPermissionsAsync(organizationId);
    if (permissions == null) return (null, ApiError.Forbidden("organization.forbidden", "You are not a member of this organization."));
    if (!permissions.Contains(permission)) return (null, ApiError.Denied(permission));
    return (ws, null);
  }

  /// <summary>项目存在且当前用户在其中有指定权限点（permission 为空表示只要求能看到它）。</summary>
  private async Task<(Project? project, IActionResult? error)> RequireProjectAsync(int projectId, string? permission, bool includeDeleted = false)
  {
    var project = await _db.Projects.FirstOrDefaultAsync(p => p.Id == projectId);
    if (project == null || (!includeDeleted && project.DeletedAt != null)) return (null, ProjectNotFound());
    if (!await _db.Organizations.AnyAsync(w => w.Id == project.OrganizationId && w.DeletedAt == null)) return (null, ProjectNotFound());
    var permissions = await _access.ProjectPermissionsAsync(project);
    if (permissions == null) return (null, ApiError.Forbidden("project.forbidden", "You are not a member of this project."));
    if (permission != null && !permissions.Contains(permission)) return (null, ApiError.Denied(permission));
    return (project, null);
  }

  private async Task<int> BuiltinGroupIdAsync(string code) => await _db.UserGroups.Where(g => g.Code == code).Select(g => g.Id).FirstAsync();

  private async Task<List<int>> ValidUserIdsAsync(IEnumerable<int>? ids)
  {
    var list = (ids ?? Enumerable.Empty<int>()).Distinct().ToList();
    return list.Count == 0 ? list : await _db.Users.Where(u => list.Contains(u.Id) && u.IsActive).Select(u => u.Id).ToListAsync();
  }

  /// <summary>某一级可以分配的用户组：全局的同作用域用户组 + 在这里创建的自定义用户组。</summary>
  private IQueryable<UserGroup> AssignableGroups(string scope, int scopeId) =>
    _db.UserGroups.Where(g => g.Scope == scope && (g.OwnerId == null || g.OwnerId == scopeId));

  /// <summary>把用户在某一级所属的用户组设置为 groupIds（已有的保留加入时间，多的删、少的加）。</summary>
  private async Task SetGroupsAsync(int userId, string scope, int scopeId, IEnumerable<int> groupIds)
  {
    var wanted = groupIds.Distinct().ToList();
    var current = await _db.UserGroupMembers.Where(m => m.UserId == userId && m.Scope == scope && m.ScopeId == scopeId).ToListAsync();
    _db.UserGroupMembers.RemoveRange(current.Where(m => !wanted.Contains(m.GroupId)));
    foreach (var gid in wanted.Except(current.Select(m => m.GroupId)))
      _db.UserGroupMembers.Add(new UserGroupMember { UserId = userId, GroupId = gid, Scope = scope, ScopeId = scopeId });
  }

  private async Task EnsureGroupAsync(int userId, string scope, int scopeId, int groupId)
  {
    var exists = await _db.UserGroupMembers.AnyAsync(m => m.UserId == userId && m.Scope == scope && m.ScopeId == scopeId && m.GroupId == groupId)
      || _db.UserGroupMembers.Local.Any(m => m.UserId == userId && m.Scope == scope && m.ScopeId == scopeId && m.GroupId == groupId);
    if (!exists) _db.UserGroupMembers.Add(new UserGroupMember { UserId = userId, GroupId = groupId, Scope = scope, ScopeId = scopeId });
  }

  /// <summary>加入项目的人必须先是组织成员，不是的话自动补加为"组织成员"。</summary>
  private async Task EnsureOrganizationMemberAsync(int userId, int organizationId)
  {
    var inOrganization = await _db.UserGroupMembers.AnyAsync(m => m.UserId == userId && m.Scope == Scopes.Organization && m.ScopeId == organizationId)
      || _db.UserGroupMembers.Local.Any(m => m.UserId == userId && m.Scope == Scopes.Organization && m.ScopeId == organizationId);
    if (!inOrganization) await EnsureGroupAsync(userId, Scopes.Organization, organizationId, await BuiltinGroupIdAsync(BuiltinGroups.OrganizationMember));
  }

  // ============================== 组织 ==============================

  public class OrganizationDto
  {
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool Enabled { get; set; } = true;
    public List<int>? AdminUserIds { get; set; }
  }

  private record AdminRef(int ScopeId, int Id, string Username);

  private async Task<List<AdminRef>> AdminsAsync(string scope, string adminCode, List<int> scopeIds) =>
    await (from m in _db.UserGroupMembers
           join g in _db.UserGroups on m.GroupId equals g.Id
           join u in _db.Users on m.UserId equals u.Id
           where m.Scope == scope && scopeIds.Contains(m.ScopeId) && g.Code == adminCode
           select new AdminRef(m.ScopeId, u.Id, u.Username)).ToListAsync();

  private async Task<Dictionary<int, int>> MemberCountsAsync(string scope, List<int> scopeIds) =>
    (await _db.UserGroupMembers.Where(m => m.Scope == scope && scopeIds.Contains(m.ScopeId))
      .Select(m => new { m.ScopeId, m.UserId }).Distinct().ToListAsync())
    .GroupBy(x => x.ScopeId).ToDictionary(g => g.Key, g => g.Count());

  private async Task<List<object>> OrganizationRowsAsync(IQueryable<Organization> query)
  {
    var list = await query.AsNoTracking().OrderBy(w => w.Id).ToListAsync();
    var ids = list.Select(w => w.Id).ToList();
    var memberCounts = await MemberCountsAsync(Scopes.Organization, ids);
    var projectCounts = await _db.Projects.Where(p => ids.Contains(p.OrganizationId) && p.DeletedAt == null)
      .GroupBy(p => p.OrganizationId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var admins = await AdminsAsync(Scopes.Organization, BuiltinGroups.OrganizationAdmin, ids);
    return list.Select(w => (object)new
    {
      w.Id, w.Name, w.Description, w.Enabled, w.IsDefault, w.DeletedAt, purgeAt = PurgeAt(w.DeletedAt), w.CreatedBy, w.CreatedAt,
      memberCount = memberCounts.GetValueOrDefault(w.Id),
      projectCount = projectCounts.GetValueOrDefault(w.Id),
      admins = admins.Where(a => a.ScopeId == w.Id).Select(a => new { id = a.Id, username = a.Username }),
    }).ToList();
  }

  /// <summary>全部组织（含已停用与待删除）。</summary>
  [HttpGet("system/organizations")]
  public async Task<IActionResult> ListOrganizations()
  {
    var denied = await RequireSystemAsync(Permissions.Read); if (denied != null) return denied;
    return Ok(await OrganizationRowsAsync(_db.Organizations));
  }

  [HttpPost("system/organizations")]
  public async Task<IActionResult> CreateOrganization([FromBody] OrganizationDto dto)
  {
    var denied = await RequireSystemAsync(Permissions.Add); if (denied != null) return denied;
    var name = dto.Name?.Trim() ?? string.Empty;
    if (name.Length is 0 or > 100) return ApiError.BadRequest("organization.nameRequired", "Organization name is required (up to 100 characters).");
    if (await _db.Organizations.AnyAsync(w => w.Name == name && w.DeletedAt == null))
      return ApiError.Conflict("organization.nameExists", "A organization with this name already exists.");

    var ws = new Organization { Name = name, Description = dto.Description, Enabled = dto.Enabled, CreatedBy = _access.Username };
    _db.Organizations.Add(ws);
    await _db.SaveChangesAsync();

    var adminIds = await ValidUserIdsAsync(dto.AdminUserIds);
    if (adminIds.Count == 0 && _access.UserId > 0) adminIds.Add(_access.UserId);
    var adminGroupId = await BuiltinGroupIdAsync(BuiltinGroups.OrganizationAdmin);
    foreach (var uid in adminIds) await EnsureGroupAsync(uid, Scopes.Organization, ws.Id, adminGroupId);
    await _db.SaveChangesAsync();
    return Ok((await OrganizationRowsAsync(_db.Organizations.Where(w => w.Id == ws.Id)))[0]);
  }

  [HttpPut("system/organizations/{id:int}")]
  public async Task<IActionResult> UpdateOrganization(int id, [FromBody] OrganizationDto dto)
  {
    var denied = await RequireSystemAsync(Permissions.Update); if (denied != null) return denied;
    var ws = await _db.Organizations.FirstOrDefaultAsync(w => w.Id == id && w.DeletedAt == null);
    if (ws == null) return OrganizationNotFound();
    var name = dto.Name?.Trim() ?? string.Empty;
    if (name.Length is 0 or > 100) return ApiError.BadRequest("organization.nameRequired", "Organization name is required (up to 100 characters).");
    if (await _db.Organizations.AnyAsync(w => w.Name == name && w.Id != id && w.DeletedAt == null))
      return ApiError.Conflict("organization.nameExists", "A organization with this name already exists.");
    ws.Name = name; ws.Description = dto.Description; ws.Enabled = dto.Enabled;
    await _db.SaveChangesAsync();
    return Ok((await OrganizationRowsAsync(_db.Organizations.Where(w => w.Id == id)))[0]);
  }

  [HttpPost("system/organizations/{id:int}/{op:regex(^(enable|disable|restore)$)}")]
  public async Task<IActionResult> OrganizationOp(int id, string op)
  {
    var denied = await RequireSystemAsync(op == "restore" ? Permissions.Recover : Permissions.Update); if (denied != null) return denied;
    var ws = await _db.Organizations.FirstOrDefaultAsync(w => w.Id == id);
    if (ws == null) return OrganizationNotFound();
    if (op == "restore")
    {
      if (ws.DeletedAt == null) return Ok();
      if (await _db.Organizations.AnyAsync(w => w.Name == ws.Name && w.Id != id && w.DeletedAt == null))
        return ApiError.Conflict("organization.nameExists", "A organization with this name already exists.");
      ws.DeletedAt = null;
    }
    else
    {
      if (ws.DeletedAt != null) return OrganizationNotFound();
      ws.Enabled = op == "enable";
    }
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>删除组织：进入待删除状态；需要回传名称做二次确认。默认组织不可删除。</summary>
  [HttpDelete("system/organizations/{id:int}")]
  public async Task<IActionResult> DeleteOrganization(int id, [FromQuery] string? confirmName)
  {
    var denied = await RequireSystemAsync(Permissions.Delete); if (denied != null) return denied;
    var ws = await _db.Organizations.FirstOrDefaultAsync(w => w.Id == id && w.DeletedAt == null);
    if (ws == null) return OrganizationNotFound();
    if (ws.IsDefault) return ApiError.BadRequest("organization.defaultUndeletable", "The default organization cannot be deleted.");
    if (confirmName != ws.Name) return ApiError.BadRequest("platform.confirmNameMismatch", "The confirmation name does not match.");
    ws.DeletedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();
    return Ok(new { ws.Id, ws.DeletedAt, purgeAt = PurgeAt(ws.DeletedAt) });
  }

  // ============================== 项目 ==============================

  public class ProjectDto
  {
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool Enabled { get; set; } = true;
    public List<string>? EnabledModules { get; set; }
    public List<int>? AdminUserIds { get; set; }
    /// <summary>true / 不传 = 全部资源池；false = 只用 ResourcePoolIds。</summary>
    public bool? AllResourcePools { get; set; }
    public List<int>? ResourcePoolIds { get; set; }
  }

  /// <summary>校验项目的资源池设置：指定资源池时至少一个，且都对该组织可用。返回 (全部?, JSON, 错误)。</summary>
  private async Task<(bool All, string? Json, IActionResult? Error)> PoolsOfAsync(int organizationId, ProjectDto dto)
  {
    if (dto.AllResourcePools != false) return (true, null, null);
    var ids = (dto.ResourcePoolIds ?? new()).Distinct().ToList();
    if (ids.Count == 0) return (false, null, ApiError.BadRequest("project.poolRequired", "Choose at least one resource pool."));
    var usable = (await ResourcePools.UsableAsync(_db, organizationId)).Select(p => p.Id).ToHashSet();
    if (ids.Any(id => !usable.Contains(id))) return (false, null, ApiError.BadRequest("project.poolUnavailable", "A resource pool is not available to this organization."));
    return (false, ResourcePools.ToJson(ids), null);
  }

  /// <summary>把项目管理员设为给定的用户（加入项目管理员组；不在列表里的移出该组，仍是项目成员）。</summary>
  private async Task SetProjectAdminsAsync(Project project, List<int> adminIds)
  {
    var adminGroupId = await BuiltinGroupIdAsync(BuiltinGroups.ProjectAdmin);
    var current = await _db.UserGroupMembers.Where(m => m.Scope == Scopes.Project && m.ScopeId == project.Id && m.GroupId == adminGroupId).ToListAsync();
    var removed = current.Where(m => !adminIds.Contains(m.UserId)).ToList();
    foreach (var m in removed) _db.UserGroupMembers.Remove(m);
    // a former admin stays in the project: give them the member group when they had no other group there
    var memberGroupId = await BuiltinGroupIdAsync(BuiltinGroups.ProjectMember);
    foreach (var m in removed)
      if (!await _db.UserGroupMembers.AnyAsync(x => x.Scope == Scopes.Project && x.ScopeId == project.Id && x.UserId == m.UserId && x.GroupId != adminGroupId))
        await EnsureGroupAsync(m.UserId, Scopes.Project, project.Id, memberGroupId);
    foreach (var uid in adminIds)
    {
      await EnsureGroupAsync(uid, Scopes.Project, project.Id, adminGroupId);
      await EnsureOrganizationMemberAsync(uid, project.OrganizationId);
    }
  }

  private async Task<List<object>> ProjectRowsAsync(IQueryable<Project> query)
  {
    var list = await query.AsNoTracking().OrderBy(p => p.Id).ToListAsync();
    var ids = list.Select(p => p.Id).ToList();
    var wsIds = list.Select(p => p.OrganizationId).Distinct().ToList();
    var wsNames = await _db.Organizations.Where(w => wsIds.Contains(w.Id)).ToDictionaryAsync(w => w.Id, w => w.Name);
    var memberCounts = await MemberCountsAsync(Scopes.Project, ids);
    var admins = await AdminsAsync(Scopes.Project, BuiltinGroups.ProjectAdmin, ids);
    return list.Select(p => (object)new
    {
      p.Id, p.OrganizationId, organizationName = wsNames.GetValueOrDefault(p.OrganizationId), p.Name, p.Description, p.Enabled, p.IsDefault,
      enabledModules = ProjectModules.Parse(p.EnabledModules), p.DeletedAt, purgeAt = PurgeAt(p.DeletedAt), p.CreatedBy, p.CreatedAt,
      allResourcePools = p.AllResourcePools, resourcePoolIds = p.AllResourcePools ? new List<int>() : ResourcePools.OrgIdsOf(p.ResourcePoolIdsJson ?? "[]"),
      memberCount = memberCounts.GetValueOrDefault(p.Id),
      admins = admins.Where(a => a.ScopeId == p.Id).Select(a => new { id = a.Id, username = a.Username }),
    }).ToList();
  }

  /// <summary>全部项目（跨组织），用于系统设置里的总览。</summary>
  [HttpGet("system/projects")]
  public async Task<IActionResult> ListAllProjects()
  {
    var denied = await RequireSystemAsync(Permissions.Read); if (denied != null) return denied;
    var liveWs = _db.Organizations.Where(w => w.DeletedAt == null).Select(w => w.Id);
    return Ok(await ProjectRowsAsync(_db.Projects.Where(p => liveWs.Contains(p.OrganizationId))));
  }

  /// <summary>本组织的项目（含已停用与待删除）。</summary>
  [HttpGet("organizations/{organizationId:int}/projects")]
  public async Task<IActionResult> ListProjects(int organizationId)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.project", Permissions.Read));
    if (error != null) return error;
    return Ok(await ProjectRowsAsync(_db.Projects.Where(p => p.OrganizationId == organizationId)));
  }

  [HttpPost("organizations/{organizationId:int}/projects")]
  public async Task<IActionResult> CreateProject(int organizationId, [FromBody] ProjectDto dto)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.project", Permissions.Add));
    if (error != null) return error;
    var name = dto.Name?.Trim() ?? string.Empty;
    if (name.Length is 0 or > 100) return ApiError.BadRequest("project.nameRequired", "Project name is required (up to 100 characters).");
    if (await _db.Projects.AnyAsync(p => p.OrganizationId == organizationId && p.Name == name && p.DeletedAt == null))
      return ApiError.Conflict("project.nameExists", "A project with this name already exists in the organization.");
    var (allPools, poolsJson, poolError) = await PoolsOfAsync(organizationId, dto);
    if (poolError != null) return poolError;

    var project = new Project
    {
      OrganizationId = organizationId, Name = name, Description = dto.Description, Enabled = dto.Enabled,
      EnabledModules = ProjectModules.Normalize(dto.EnabledModules), CreatedBy = _access.Username,
      AllResourcePools = allPools, ResourcePoolIdsJson = poolsJson,
    };
    _db.Projects.Add(project);
    await _db.SaveChangesAsync();

    var adminIds = await ValidUserIdsAsync(dto.AdminUserIds);
    if (adminIds.Count == 0 && _access.UserId > 0) adminIds.Add(_access.UserId);
    await SetProjectAdminsAsync(project, adminIds);
    await _db.SaveChangesAsync();
    return Ok((await ProjectRowsAsync(_db.Projects.Where(p => p.Id == project.Id)))[0]);
  }

  [HttpGet("projects/{id:int}")]
  public async Task<IActionResult> GetProject(int id)
  {
    var (project, error) = await RequireProjectAsync(id, P("project.info", Permissions.Read));
    if (error != null) return error;
    return Ok(new
    {
      project = (await ProjectRowsAsync(_db.Projects.Where(p => p.Id == id)))[0],
      permissions = (await _access.ProjectPermissionsAsync(project!))!.OrderBy(x => x),
    });
  }

  [HttpPut("projects/{id:int}")]
  public async Task<IActionResult> UpdateProject(int id, [FromBody] ProjectDto dto)
  {
    var (project, error) = await RequireProjectAsync(id, P("project.info", Permissions.Update));
    if (error != null) return error;
    var name = dto.Name?.Trim() ?? string.Empty;
    if (name.Length is 0 or > 100) return ApiError.BadRequest("project.nameRequired", "Project name is required (up to 100 characters).");
    if (await _db.Projects.AnyAsync(p => p.OrganizationId == project!.OrganizationId && p.Name == name && p.Id != id && p.DeletedAt == null))
      return ApiError.Conflict("project.nameExists", "A project with this name already exists in the organization.");
    project!.Name = name; project.Description = dto.Description;
    if (dto.EnabledModules != null) project.EnabledModules = ProjectModules.Normalize(dto.EnabledModules);
    if (dto.AllResourcePools != null)
    {
      var (allPools, poolsJson, poolError) = await PoolsOfAsync(project.OrganizationId, dto);
      if (poolError != null) return poolError;
      project.AllResourcePools = allPools; project.ResourcePoolIdsJson = poolsJson;
    }
    // 项目管理员（基线编辑项目可改）：需要组织一级的项目编辑权限
    if (dto.AdminUserIds is { Count: > 0 })
    {
      var orgPermissions = await _access.OrganizationPermissionsAsync(project.OrganizationId);
      if (orgPermissions != null && orgPermissions.Contains(P("org.project", Permissions.Update)))
      {
        var adminIds = await ValidUserIdsAsync(dto.AdminUserIds);
        if (adminIds.Count == 0) return ApiError.BadRequest("project.adminRequired", "Choose at least one project administrator.");
        await SetProjectAdminsAsync(project, adminIds);
      }
    }
    // 启停属于"停用项目"，需要组织一级的项目编辑权限
    if (project.Enabled != dto.Enabled)
    {
      var wsPermissions = await _access.OrganizationPermissionsAsync(project.OrganizationId);
      if (wsPermissions != null && wsPermissions.Contains(P("org.project", Permissions.Update))) project.Enabled = dto.Enabled;
    }
    await _db.SaveChangesAsync();
    return Ok((await ProjectRowsAsync(_db.Projects.Where(p => p.Id == id)))[0]);
  }

  [HttpPost("projects/{id:int}/{op:regex(^(enable|disable|restore)$)}")]
  public async Task<IActionResult> ProjectOp(int id, string op)
  {
    var project = await _db.Projects.FirstOrDefaultAsync(p => p.Id == id);
    if (project == null) return ProjectNotFound();
    var (_, error) = await RequireOrganizationAsync(project.OrganizationId, P("org.project", op == "restore" ? Permissions.Recover : Permissions.Update));
    if (error != null) return error;
    if (op == "restore")
    {
      if (project.DeletedAt == null) return Ok();
      if (await _db.Projects.AnyAsync(p => p.OrganizationId == project.OrganizationId && p.Name == project.Name && p.Id != id && p.DeletedAt == null))
        return ApiError.Conflict("project.nameExists", "A project with this name already exists in the organization.");
      project.DeletedAt = null;
    }
    else
    {
      if (project.DeletedAt != null) return ProjectNotFound();
      project.Enabled = op == "enable";
    }
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>删除项目：进入待删除状态；需要回传名称做二次确认。</summary>
  [HttpDelete("projects/{id:int}")]
  public async Task<IActionResult> DeleteProject(int id, [FromQuery] string? confirmName)
  {
    var project = await _db.Projects.FirstOrDefaultAsync(p => p.Id == id && p.DeletedAt == null);
    if (project == null) return ProjectNotFound();
    var (_, error) = await RequireOrganizationAsync(project.OrganizationId, P("org.project", Permissions.Delete));
    if (error != null) return error;
    if (project.IsDefault) return ApiError.BadRequest("project.defaultUndeletable", "The default project cannot be deleted.");
    if (confirmName != project.Name) return ApiError.BadRequest("platform.confirmNameMismatch", "The confirmation name does not match.");
    project.DeletedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();
    return Ok(new { project.Id, project.DeletedAt, purgeAt = PurgeAt(project.DeletedAt) });
  }

  // ============================== 成员 ==============================

  public class AddMembersDto { public List<int> UserIds { get; set; } = new(); public List<int> GroupIds { get; set; } = new(); }
  public class GroupsDto { public List<int> GroupIds { get; set; } = new(); }

  private async Task<List<object>> MemberRowsAsync(string scope, int scopeId)
  {
    var rows = await (from m in _db.UserGroupMembers
                      join u in _db.Users on m.UserId equals u.Id
                      join g in _db.UserGroups on m.GroupId equals g.Id
                      where m.Scope == scope && m.ScopeId == scopeId
                      select new { u.Id, u.Username, u.Name, u.Email, u.Phone, u.IsActive, GroupId = g.Id, GroupName = g.Name, g.Code, m.CreatedAt }).ToListAsync();
    // 组织成员页同时列出其所在的项目（基线组织成员列表的"项目"列）
    var projectsByUser = new Dictionary<int, List<object>>();
    if (scope == Scopes.Organization)
    {
      var userIds = rows.Select(r => r.Id).Distinct().ToList();
      var inProjects = await (from m in _db.UserGroupMembers
                              join p in _db.Projects on m.ScopeId equals p.Id
                              where m.Scope == Scopes.Project && p.OrganizationId == scopeId && p.DeletedAt == null && userIds.Contains(m.UserId)
                              select new { m.UserId, p.Id, p.Name }).Distinct().ToListAsync();
      projectsByUser = inProjects.GroupBy(x => x.UserId).ToDictionary(g => g.Key, g => g.OrderBy(x => x.Id).Select(x => (object)new { id = x.Id, name = x.Name }).ToList());
    }
    return rows.GroupBy(r => r.Id).OrderBy(g => g.First().Username).Select(g => (object)new
    {
      userId = g.Key, username = g.First().Username, name = g.First().Name, email = g.First().Email, phone = g.First().Phone,
      isActive = g.First().IsActive, joinedAt = g.Min(x => x.CreatedAt),
      groups = g.OrderBy(x => x.GroupId).Select(x => new { id = x.GroupId, name = x.GroupName, code = x.Code }),
      projects = projectsByUser.GetValueOrDefault(g.Key) ?? new List<object>(),
    }).ToList();
  }

  /// <summary>校验要分配的用户组都属于这一级；一个都没有时返回错误。</summary>
  private async Task<(List<int> ids, IActionResult? error)> ValidGroupIdsAsync(string scope, int scopeId, List<int> groupIds)
  {
    var groups = await AssignableGroups(scope, scopeId).Where(g => groupIds.Contains(g.Id)).ToListAsync();
    var ids = groups.Select(g => g.Id).ToList();
    if (ids.Count == 0 || ids.Count != groupIds.Distinct().Count())
      return (ids, ApiError.BadRequest("member.invalidGroup", "Choose at least one user group that belongs to this level."));

    // 不能把人放进权限比自己还大的用户组，否则有"编辑成员"权限的人可以给自己或别人提权。
    // 例外：有系统级"组织与项目-编辑"权限的人本来就负责给任意项目配人，不受此限。
    if (await _access.HasSystemAsync(P("system.org", Permissions.UpdateMember))) return (ids, null);
    HashSet<string> own;
    if (scope == Scopes.Organization) own = await _access.OrganizationPermissionsAsync(scopeId) ?? new();
    else own = await _access.ProjectPermissionsAsync(await _db.Projects.AsNoTracking().FirstAsync(p => p.Id == scopeId)) ?? new();
    var stored = await _db.UserGroupPermissions.Where(p => ids.Contains(p.GroupId)).ToListAsync();
    foreach (var g in groups)
    {
      var granted = BuiltinGroups.IsAdmin(g.Code) ? Permissions.All(scope) : stored.Where(p => p.GroupId == g.Id).Select(p => p.Permission).ToHashSet();
      if (!granted.All(own.Contains))
        return (ids, ApiError.Forbidden("member.groupExceedsOwnPermissions", "You cannot assign a user group that has more permissions than you have."));
    }
    return (ids, null);
  }

  private async Task<object> GroupOptionsAsync(string scope, int scopeId) =>
    await AssignableGroups(scope, scopeId).OrderBy(g => g.Id).Select(g => new { id = g.Id, name = g.Name, code = g.Code }).ToListAsync();

  [HttpGet("organizations/{organizationId:int}/members")]
  public async Task<IActionResult> OrganizationMembers(int organizationId)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.member", Permissions.Read));
    if (error != null) return error;
    return Ok(new { members = await MemberRowsAsync(Scopes.Organization, organizationId), groups = await GroupOptionsAsync(Scopes.Organization, organizationId) });
  }

  /// <summary>可加入本组织的用户（启用中、尚未加入）。</summary>
  /// <summary>
  /// 创建 / 编辑项目弹窗的选项：可选的项目管理员（全部启用用户）和该组织可用的资源池。
  /// 需要组织里的项目创建或编辑权限。
  /// </summary>
  [HttpGet("organizations/{organizationId:int}/project-form-options")]
  public async Task<IActionResult> ProjectFormOptions(int organizationId)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.project", Permissions.Add));
    if (error != null)
    {
      var (_, updateError) = await RequireOrganizationAsync(organizationId, P("org.project", Permissions.Update));
      if (updateError != null) return error;
    }
    var users = await _db.Users.Where(u => u.IsActive).OrderBy(u => u.Username)
      .Select(u => new { id = u.Id, username = u.Username, name = u.Name, email = u.Email }).Take(5000).ToListAsync();
    var pools = (await ResourcePools.UsableAsync(_db, organizationId)).Select(p => new { p.Id, p.Name, p.IsDefault });
    return Ok(new { users, pools });
  }

  [HttpGet("organizations/{organizationId:int}/user-options")]
  public async Task<IActionResult> OrganizationUserOptions(int organizationId)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.member", Permissions.Add));
    if (error != null) return error;
    var existing = _db.UserGroupMembers.Where(m => m.Scope == Scopes.Organization && m.ScopeId == organizationId).Select(m => m.UserId);
    return Ok(await _db.Users.Where(u => u.IsActive && !existing.Contains(u.Id)).OrderBy(u => u.Username)
      .Select(u => new { userId = u.Id, username = u.Username, name = u.Name }).ToListAsync());
  }

  [HttpPost("organizations/{organizationId:int}/members")]
  public async Task<IActionResult> AddOrganizationMembers(int organizationId, [FromBody] AddMembersDto dto)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.member", Permissions.Add));
    if (error != null) return error;
    var (groupIds, groupError) = await ValidGroupIdsAsync(Scopes.Organization, organizationId, dto.GroupIds);
    if (groupError != null) return groupError;
    var ids = await ValidUserIdsAsync(dto.UserIds);
    foreach (var uid in ids) foreach (var gid in groupIds) await EnsureGroupAsync(uid, Scopes.Organization, organizationId, gid);
    await _db.SaveChangesAsync();
    return Ok(new { added = ids.Count });
  }

  public class AddToProjectsDto { public List<int> UserIds { get; set; } = new(); public List<int> ProjectIds { get; set; } = new(); }

  /// <summary>把组织成员批量加入本组织的若干项目（以"项目成员"身份；已在项目里的不变）。</summary>
  [HttpPost("organizations/{organizationId:int}/members/add-to-projects")]
  public async Task<IActionResult> AddMembersToProjects(int organizationId, [FromBody] AddToProjectsDto dto)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.project", Permissions.AddMember));
    if (error != null) return error;
    var members = await _db.UserGroupMembers.Where(m => m.Scope == Scopes.Organization && m.ScopeId == organizationId && dto.UserIds.Contains(m.UserId))
      .Select(m => m.UserId).Distinct().ToListAsync();
    var projectIds = await _db.Projects.Where(p => p.OrganizationId == organizationId && p.DeletedAt == null && dto.ProjectIds.Contains(p.Id)).Select(p => p.Id).ToListAsync();
    if (members.Count == 0 || projectIds.Count == 0) return ApiError.BadRequest("batch.empty", "Choose at least one member and one project.");
    var groupId = await BuiltinGroupIdAsync(BuiltinGroups.ProjectMember);
    var added = 0;
    foreach (var pid in projectIds)
    {
      var inProject = await _db.UserGroupMembers.Where(m => m.Scope == Scopes.Project && m.ScopeId == pid).Select(m => m.UserId).Distinct().ToListAsync();
      foreach (var uid in members.Except(inProject))
      {
        _db.UserGroupMembers.Add(new UserGroupMember { UserId = uid, GroupId = groupId, Scope = Scopes.Project, ScopeId = pid });
        added++;
      }
    }
    await _db.SaveChangesAsync();
    return Ok(new { added });
  }

  [HttpPut("organizations/{organizationId:int}/members/{userId:int}")]
  public async Task<IActionResult> SetOrganizationMemberGroups(int organizationId, int userId, [FromBody] GroupsDto dto)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.member", Permissions.Update));
    if (error != null) return error;
    if (!await _db.UserGroupMembers.AnyAsync(m => m.UserId == userId && m.Scope == Scopes.Organization && m.ScopeId == organizationId))
      return ApiError.NotFound("member.notFound", "Member does not exist.");
    var (groupIds, groupError) = await ValidGroupIdsAsync(Scopes.Organization, organizationId, dto.GroupIds);
    if (groupError != null) return groupError;
    await SetGroupsAsync(userId, Scopes.Organization, organizationId, groupIds);
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>移出组织：同时移除其在该组织所有项目里的成员身份；创建的数据保留。</summary>
  [HttpDelete("organizations/{organizationId:int}/members/{userId:int}")]
  public async Task<IActionResult> RemoveOrganizationMember(int organizationId, int userId)
  {
    var (_, error) = await RequireOrganizationAsync(organizationId, P("org.member", Permissions.Delete));
    if (error != null) return error;
    var own = await _db.UserGroupMembers.Where(m => m.UserId == userId && m.Scope == Scopes.Organization && m.ScopeId == organizationId).ToListAsync();
    if (own.Count == 0) return ApiError.NotFound("member.notFound", "Member does not exist.");
    var projectIds = await _db.Projects.Where(p => p.OrganizationId == organizationId).Select(p => p.Id).ToListAsync();
    _db.UserGroupMembers.RemoveRange(_db.UserGroupMembers.Where(m => m.UserId == userId && m.Scope == Scopes.Project && projectIds.Contains(m.ScopeId)));
    _db.UserGroupMembers.RemoveRange(own);
    await _db.SaveChangesAsync();
    return Ok();
  }

  [HttpGet("projects/{projectId:int}/members")]
  public async Task<IActionResult> ProjectMembers(int projectId)
  {
    var (_, error) = await RequireProjectAsync(projectId, P("project.member", Permissions.Read));
    if (error != null) return error;
    return Ok(new { members = await MemberRowsAsync(Scopes.Project, projectId), groups = await GroupOptionsAsync(Scopes.Project, projectId) });
  }

  /// <summary>
  /// 可加入本项目的用户：有组织"添加成员"权限的人可选全部启用用户（不在组织的会自动补加），
  /// 否则只能选已经在组织里的人。
  /// </summary>
  [HttpGet("projects/{projectId:int}/user-options")]
  public async Task<IActionResult> ProjectUserOptions(int projectId)
  {
    var (project, error) = await RequireProjectAsync(projectId, P("project.member", Permissions.Add));
    if (error != null) return error;
    var existing = _db.UserGroupMembers.Where(m => m.Scope == Scopes.Project && m.ScopeId == projectId).Select(m => m.UserId);
    var users = _db.Users.Where(u => u.IsActive && !existing.Contains(u.Id));
    if (!await CanAddToOrganizationAsync(project!.OrganizationId))
    {
      var wsMembers = _db.UserGroupMembers.Where(m => m.Scope == Scopes.Organization && m.ScopeId == project.OrganizationId).Select(m => m.UserId);
      users = users.Where(u => wsMembers.Contains(u.Id));
    }
    return Ok(await users.OrderBy(u => u.Username).Select(u => new { userId = u.Id, username = u.Username, name = u.Name }).ToListAsync());
  }

  private async Task<bool> CanAddToOrganizationAsync(int organizationId) =>
    (await _access.OrganizationPermissionsAsync(organizationId))?.Contains(P("org.member", Permissions.Add)) == true;

  [HttpPost("projects/{projectId:int}/members")]
  public async Task<IActionResult> AddProjectMembers(int projectId, [FromBody] AddMembersDto dto)
  {
    var (project, error) = await RequireProjectAsync(projectId, P("project.member", Permissions.Add));
    if (error != null) return error;
    var (groupIds, groupError) = await ValidGroupIdsAsync(Scopes.Project, projectId, dto.GroupIds);
    if (groupError != null) return groupError;
    var ids = await ValidUserIdsAsync(dto.UserIds);
    if (!await CanAddToOrganizationAsync(project!.OrganizationId))
    {
      // 没有组织"添加成员"权限的人，不能把组织以外的人拉进项目
      var wsMembers = await _db.UserGroupMembers.Where(m => m.Scope == Scopes.Organization && m.ScopeId == project.OrganizationId).Select(m => m.UserId).ToListAsync();
      ids = ids.Intersect(wsMembers).ToList();
    }
    foreach (var uid in ids)
    {
      foreach (var gid in groupIds) await EnsureGroupAsync(uid, Scopes.Project, projectId, gid);
      await EnsureOrganizationMemberAsync(uid, project.OrganizationId);
    }
    await _db.SaveChangesAsync();
    return Ok(new { added = ids.Count });
  }

  [HttpPut("projects/{projectId:int}/members/{userId:int}")]
  public async Task<IActionResult> SetProjectMemberGroups(int projectId, int userId, [FromBody] GroupsDto dto)
  {
    var (_, error) = await RequireProjectAsync(projectId, P("project.member", Permissions.Update));
    if (error != null) return error;
    if (!await _db.UserGroupMembers.AnyAsync(m => m.UserId == userId && m.Scope == Scopes.Project && m.ScopeId == projectId))
      return ApiError.NotFound("member.notFound", "Member does not exist.");
    var (groupIds, groupError) = await ValidGroupIdsAsync(Scopes.Project, projectId, dto.GroupIds);
    if (groupError != null) return groupError;
    await SetGroupsAsync(userId, Scopes.Project, projectId, groupIds);
    await _db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("projects/{projectId:int}/members/{userId:int}")]
  public async Task<IActionResult> RemoveProjectMember(int projectId, int userId)
  {
    var (_, error) = await RequireProjectAsync(projectId, P("project.member", Permissions.Delete));
    if (error != null) return error;
    var own = await _db.UserGroupMembers.Where(m => m.UserId == userId && m.Scope == Scopes.Project && m.ScopeId == projectId).ToListAsync();
    if (own.Count == 0) return ApiError.NotFound("member.notFound", "Member does not exist.");
    _db.UserGroupMembers.RemoveRange(own);
    await _db.SaveChangesAsync();
    return Ok();
  }
}
