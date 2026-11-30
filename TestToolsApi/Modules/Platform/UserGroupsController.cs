using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 用户组与权限点（design.md §5.1.8）。三处入口共用一套逻辑：
///   系统设置 › 用户组        api/v1/system/user-groups                管理全局用户组（三种作用域都在这里定义）
///   组织 › 用户组        api/v1/organizations/{id}/user-groups       查看全局的组织用户组，管理本组织自定义的
///   项目设置 › 用户组        api/v1/projects/{id}/user-groups         查看全局的项目用户组，管理本项目自定义的
/// 内置组不能删除、不能改名；三个管理员组固定拥有全部权限，权限不可编辑。
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1")]
public class UserGroupsController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;

  public UserGroupsController(AppDbContext db, PlatformAccess access) { _db = db; _access = access; }

  public class GroupDto
  {
    public string Name { get; set; } = string.Empty;
    public string? Scope { get; set; }
    public string? Description { get; set; }
  }
  public class PermissionsDto { public List<string> Permissions { get; set; } = new(); }

  /// <summary>一次请求所处的入口：哪一级、哪一个组织/项目，以及当前用户在这一级对"用户组"的权限。</summary>
  private record Level(string Scope, int? OwnerId, string Resource, HashSet<string> Permissions);

  private async Task<(Level? level, IActionResult? error)> ResolveAsync(string scope, int? id)
  {
    if (scope == Scopes.System) return (new Level(scope, null, "system.group", await _access.SystemPermissionsAsync()), null);
    if (scope == Scopes.Organization)
    {
      if (!await _db.Organizations.AnyAsync(w => w.Id == id && w.DeletedAt == null)) return (null, ApiError.NotFound("organization.notFound", "Organization does not exist."));
      var permissions = await _access.OrganizationPermissionsAsync(id!.Value);
      return permissions == null
        ? (null, ApiError.Forbidden("organization.forbidden", "You are not a member of this organization."))
        : (new Level(scope, id, "org.group", permissions), null);
    }
    var project = await _db.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id && p.DeletedAt == null);
    if (project == null) return (null, ApiError.NotFound("project.notFound", "Project does not exist."));
    var projectPermissions = await _access.ProjectPermissionsAsync(project);
    return projectPermissions == null
      ? (null, ApiError.Forbidden("project.forbidden", "You are not a member of this project."))
      : (new Level(scope, id, "project.group", projectPermissions), null);
  }

  private static IActionResult? Check(Level level, string action)
  {
    var needed = Permissions.Of(level.Resource, action);
    return level.Permissions.Contains(needed) ? null : ApiError.Denied(needed);
  }

  /// <summary>这一级能看到的用户组：系统入口看全部全局组；组织/项目入口看全局的同作用域组 + 自己创建的。</summary>
  private IQueryable<UserGroup> Visible(Level level) => level.Scope == Scopes.System
    ? _db.UserGroups.Where(g => g.OwnerId == null)
    : _db.UserGroups.Where(g => g.Scope == level.Scope && (g.OwnerId == null || g.OwnerId == level.OwnerId));

  /// <summary>这一级能修改的用户组：系统入口改全局组；组织/项目入口只能改自己创建的。</summary>
  private static bool Owns(Level level, UserGroup g) => level.Scope == Scopes.System ? g.OwnerId == null : g.OwnerId == level.OwnerId && g.Scope == level.Scope;

  private async Task<IActionResult> ListAsync(Level level)
  {
    var denied = Check(level, Permissions.Read); if (denied != null) return denied;
    var groups = await Visible(level).AsNoTracking().OrderBy(g => g.Id).ToListAsync();
    var ids = groups.Select(g => g.Id).ToList();
    var perms = (await _db.UserGroupPermissions.Where(p => ids.Contains(p.GroupId)).ToListAsync())
      .GroupBy(p => p.GroupId).ToDictionary(g => g.Key, g => g.Select(p => p.Permission).OrderBy(x => x).ToList());
    // 成员数：系统入口统计全局；组织/项目入口只统计本处
    var memberQuery = _db.UserGroupMembers.Where(m => ids.Contains(m.GroupId));
    if (level.Scope != Scopes.System) memberQuery = memberQuery.Where(m => m.ScopeId == level.OwnerId);
    var counts = (await memberQuery.Select(m => new { m.GroupId, m.UserId }).Distinct().ToListAsync())
      .GroupBy(x => x.GroupId).ToDictionary(g => g.Key, g => g.Count());
    return Ok(groups.Select(g => new
    {
      g.Id, g.Name, g.Code, g.Scope, g.IsBuiltin, g.OwnerId, g.Description,
      isAdminGroup = BuiltinGroups.IsAdmin(g.Code),
      // 能否在当前入口修改它（改名/删除看 isBuiltin，改权限看 isAdminGroup）
      editable = Owns(level, g),
      permissions = BuiltinGroups.IsAdmin(g.Code) ? Permissions.All(g.Scope).OrderBy(x => x).ToList() : perms.GetValueOrDefault(g.Id) ?? new List<string>(),
      memberCount = counts.GetValueOrDefault(g.Id),
    }));
  }

  private async Task<IActionResult> CreateAsync(Level level, GroupDto dto)
  {
    var denied = Check(level, Permissions.Add); if (denied != null) return denied;
    var name = dto.Name?.Trim() ?? string.Empty;
    if (name.Length is 0 or > 100) return ApiError.BadRequest("group.nameRequired", "User group name is required (up to 100 characters).");
    // 系统入口可以创建三种作用域的全局组；其它入口只能创建本作用域的
    var scope = level.Scope == Scopes.System ? (dto.Scope ?? Scopes.System) : level.Scope;
    if (!Scopes.All.Contains(scope)) return ApiError.BadRequest("group.invalidScope", "Invalid user group scope.");
    if (await _db.UserGroups.AnyAsync(g => g.Name == name && g.Scope == scope && (g.OwnerId == null || g.OwnerId == level.OwnerId)))
      return ApiError.Conflict("group.nameExists", "A user group with this name already exists.");
    var group = new UserGroup { Name = name, Scope = scope, OwnerId = level.OwnerId, Description = dto.Description };
    _db.UserGroups.Add(group);
    await _db.SaveChangesAsync();
    return Ok(new { group.Id, group.Name, group.Scope, group.OwnerId, group.Description });
  }

  private async Task<(UserGroup? group, IActionResult? error)> LoadOwnedAsync(Level level, int groupId)
  {
    var group = await Visible(level).FirstOrDefaultAsync(g => g.Id == groupId);
    if (group == null) return (null, ApiError.NotFound("group.notFound", "User group does not exist."));
    if (!Owns(level, group)) return (null, ApiError.Forbidden("group.notEditableHere", "This user group is defined at the system level and can only be changed there."));
    return (group, null);
  }

  private async Task<IActionResult> UpdateAsync(Level level, int groupId, GroupDto dto)
  {
    var denied = Check(level, Permissions.Update); if (denied != null) return denied;
    var (group, error) = await LoadOwnedAsync(level, groupId);
    if (error != null) return error;
    if (group!.IsBuiltin) return ApiError.BadRequest("group.builtinLocked", "Built-in user groups cannot be renamed or deleted.");
    var name = dto.Name?.Trim() ?? string.Empty;
    if (name.Length is 0 or > 100) return ApiError.BadRequest("group.nameRequired", "User group name is required (up to 100 characters).");
    if (await _db.UserGroups.AnyAsync(g => g.Id != groupId && g.Name == name && g.Scope == group.Scope && (g.OwnerId == null || g.OwnerId == group.OwnerId)))
      return ApiError.Conflict("group.nameExists", "A user group with this name already exists.");
    group.Name = name; group.Description = dto.Description;
    await _db.SaveChangesAsync();
    return Ok();
  }

  private async Task<IActionResult> DeleteAsync(Level level, int groupId)
  {
    var denied = Check(level, Permissions.Delete); if (denied != null) return denied;
    var (group, error) = await LoadOwnedAsync(level, groupId);
    if (error != null) return error;
    if (group!.IsBuiltin) return ApiError.BadRequest("group.builtinLocked", "Built-in user groups cannot be renamed or deleted.");
    if (await _db.UserGroupMembers.AnyAsync(m => m.GroupId == groupId))
      return ApiError.Conflict("group.inUse", "The user group still has members. Move them to another group first.");
    _db.UserGroupPermissions.RemoveRange(_db.UserGroupPermissions.Where(p => p.GroupId == groupId));
    _db.UserGroups.Remove(group);
    await _db.SaveChangesAsync();
    return Ok();
  }

  private async Task<IActionResult> SetPermissionsAsync(Level level, int groupId, PermissionsDto dto)
  {
    var denied = Check(level, Permissions.Update); if (denied != null) return denied;
    var (group, error) = await LoadOwnedAsync(level, groupId);
    if (error != null) return error;
    if (BuiltinGroups.IsAdmin(group!.Code)) return ApiError.BadRequest("group.adminLocked", "Administrator groups always have every permission.");
    var invalid = dto.Permissions.Distinct().Where(p => !Permissions.IsValid(group.Scope, p)).ToList();
    if (invalid.Count > 0) return ApiError.BadRequest("group.invalidPermission", "Unknown permission for this scope.", new { invalid });
    var wanted = Permissions.WithImpliedRead(group.Scope, dto.Permissions);
    var current = await _db.UserGroupPermissions.Where(p => p.GroupId == groupId).ToListAsync();
    _db.UserGroupPermissions.RemoveRange(current.Where(p => !wanted.Contains(p.Permission)));
    foreach (var p in wanted.Except(current.Select(c => c.Permission))) _db.UserGroupPermissions.Add(new UserGroupPermission { GroupId = groupId, Permission = p });
    await _db.SaveChangesAsync();
    return Ok(new { permissions = wanted.OrderBy(x => x) });
  }

  // ---- 用户组成员（基线用户组页的"成员"页签） ----

  public class UserIdsDto { public List<int> UserIds { get; set; } = new(); }

  /// <summary>
  /// 成员所在的位置：系统入口只管理系统级用户组的成员（组织、项目级的成员在各自的成员页分配）；
  /// 组织/项目入口管理本组织/本项目内的成员关系。
  /// </summary>
  private async Task<(UserGroup? group, int scopeId, IActionResult? error)> MemberTargetAsync(Level level, int groupId)
  {
    var group = await Visible(level).AsNoTracking().FirstOrDefaultAsync(g => g.Id == groupId);
    if (group == null) return (null, 0, ApiError.NotFound("group.notFound", "User group does not exist."));
    if (group.Scope != level.Scope)
      return (null, 0, ApiError.BadRequest("group.membersElsewhere", "Members of this user group are assigned on the organization or project member pages."));
    return (group, level.OwnerId ?? 0, null);
  }

  /// <summary>成员候选人：系统级为全部启用用户；组织级为本组织成员；项目级为本项目成员。</summary>
  private IQueryable<AppUser> Candidates(Level level)
  {
    var users = _db.Users.Where(u => u.IsActive);
    if (level.Scope == Scopes.System) return users;
    var inScope = _db.UserGroupMembers.Where(m => m.Scope == level.Scope && m.ScopeId == level.OwnerId).Select(m => m.UserId);
    return users.Where(u => inScope.Contains(u.Id));
  }

  private async Task<IActionResult> MembersAsync(Level level, int groupId)
  {
    var denied = Check(level, Permissions.Read); if (denied != null) return denied;
    var (group, scopeId, error) = await MemberTargetAsync(level, groupId);
    if (error != null) return error;
    var rows = await (from m in _db.UserGroupMembers
                      join u in _db.Users on m.UserId equals u.Id
                      where m.GroupId == @group!.Id && m.Scope == level.Scope && m.ScopeId == scopeId
                      orderby u.Username
                      select new { userId = u.Id, u.Username, u.Name, u.Email, u.Phone, u.IsActive, joinedAt = m.CreatedAt }).ToListAsync();
    return Ok(rows);
  }

  private async Task<IActionResult> MemberOptionsAsync(Level level, int groupId)
  {
    var denied = Check(level, Permissions.Update); if (denied != null) return denied;
    var (group, scopeId, error) = await MemberTargetAsync(level, groupId);
    if (error != null) return error;
    var existing = _db.UserGroupMembers.Where(m => m.GroupId == group!.Id && m.Scope == level.Scope && m.ScopeId == scopeId).Select(m => m.UserId);
    return Ok(await Candidates(level).Where(u => !existing.Contains(u.Id)).OrderBy(u => u.Username)
      .Select(u => new { userId = u.Id, username = u.Username, name = u.Name, email = u.Email }).ToListAsync());
  }

  /// <summary>
  /// 防提权：把人放进管理员组需要是这一级的管理员；放进其它组需要自己已拥有该组的全部权限
  /// （系统管理员不受限）。
  /// </summary>
  private async Task<IActionResult?> GuardGrantAsync(Level level, UserGroup group)
  {
    if (await _access.IsSystemAdminAsync()) return null;
    var granted = BuiltinGroups.IsAdmin(group.Code)
      ? Permissions.All(group.Scope)
      : (await _db.UserGroupPermissions.Where(p => p.GroupId == group.Id).Select(p => p.Permission).ToListAsync()).ToHashSet();
    return granted.All(level.Permissions.Contains) && (!BuiltinGroups.IsAdmin(group.Code) || level.Scope != Scopes.System)
      ? null
      : ApiError.Forbidden("member.groupExceedsOwnPermissions", "You cannot assign a user group that has more permissions than you have.");
  }

  private async Task<IActionResult> AddMembersAsync(Level level, int groupId, UserIdsDto dto)
  {
    var denied = Check(level, Permissions.Update); if (denied != null) return denied;
    var (group, scopeId, error) = await MemberTargetAsync(level, groupId);
    if (error != null) return error;
    var guard = await GuardGrantAsync(level, group!); if (guard != null) return guard;
    var wanted = dto.UserIds.Distinct().ToList();
    var ids = await Candidates(level).Where(u => wanted.Contains(u.Id)).Select(u => u.Id).ToListAsync();
    var existing = await _db.UserGroupMembers.Where(m => m.GroupId == group!.Id && m.Scope == level.Scope && m.ScopeId == scopeId).Select(m => m.UserId).ToListAsync();
    foreach (var uid in ids.Except(existing))
      _db.UserGroupMembers.Add(new UserGroupMember { UserId = uid, GroupId = group!.Id, Scope = level.Scope, ScopeId = scopeId });
    await _db.SaveChangesAsync();
    return Ok(new { added = ids.Except(existing).Count() });
  }

  /// <summary>移出用户组。用户在这一级至少要留一个用户组（否则就不再是成员，应在成员页移除）；最后一个系统管理员不可移出。</summary>
  private async Task<IActionResult> RemoveMemberAsync(Level level, int groupId, int userId)
  {
    var denied = Check(level, Permissions.Update); if (denied != null) return denied;
    var (group, scopeId, error) = await MemberTargetAsync(level, groupId);
    if (error != null) return error;
    var guard = await GuardGrantAsync(level, group!); if (guard != null) return guard;
    var row = await _db.UserGroupMembers.FirstOrDefaultAsync(m => m.GroupId == group!.Id && m.UserId == userId && m.Scope == level.Scope && m.ScopeId == scopeId);
    if (row == null) return ApiError.NotFound("member.notFound", "Member does not exist.");
    if (!await _db.UserGroupMembers.AnyAsync(m => m.UserId == userId && m.Scope == level.Scope && m.ScopeId == scopeId && m.Id != row.Id))
      return ApiError.BadRequest("member.lastGroup", "A member must belong to at least one user group here. Remove the member instead.");
    if (group!.Code == BuiltinGroups.SystemAdmin)
    {
      var others = await (from m in _db.UserGroupMembers join u in _db.Users on m.UserId equals u.Id
                          where m.GroupId == @group.Id && u.IsActive && u.Id != userId select u.Id).AnyAsync();
      if (!others) return ApiError.BadRequest("user.lastSystemAdmin", "This is the last active system administrator; the change would lock everyone out of system settings.");
    }
    _db.UserGroupMembers.Remove(row);
    await _db.SaveChangesAsync();
    return Ok();
  }

  // ---- 三处入口：路由不同，逻辑相同 ----

  private async Task<IActionResult> Run(string scope, int? id, Func<Level, Task<IActionResult>> action)
  {
    var (level, error) = await ResolveAsync(scope, id);
    return error ?? await action(level!);
  }

  [HttpGet("system/user-groups")] public Task<IActionResult> SysList() => Run(Scopes.System, null, ListAsync);
  [HttpPost("system/user-groups")] public Task<IActionResult> SysCreate([FromBody] GroupDto dto) => Run(Scopes.System, null, l => CreateAsync(l, dto));
  [HttpPut("system/user-groups/{groupId:int}")] public Task<IActionResult> SysUpdate(int groupId, [FromBody] GroupDto dto) => Run(Scopes.System, null, l => UpdateAsync(l, groupId, dto));
  [HttpDelete("system/user-groups/{groupId:int}")] public Task<IActionResult> SysDelete(int groupId) => Run(Scopes.System, null, l => DeleteAsync(l, groupId));
  [HttpPut("system/user-groups/{groupId:int}/permissions")] public Task<IActionResult> SysPermissions(int groupId, [FromBody] PermissionsDto dto) => Run(Scopes.System, null, l => SetPermissionsAsync(l, groupId, dto));

  [HttpGet("system/user-groups/{groupId:int}/members")] public Task<IActionResult> SysMembers(int groupId) => Run(Scopes.System, null, l => MembersAsync(l, groupId));
  [HttpGet("system/user-groups/{groupId:int}/member-options")] public Task<IActionResult> SysMemberOptions(int groupId) => Run(Scopes.System, null, l => MemberOptionsAsync(l, groupId));
  [HttpPost("system/user-groups/{groupId:int}/members")] public Task<IActionResult> SysAddMembers(int groupId, [FromBody] UserIdsDto dto) => Run(Scopes.System, null, l => AddMembersAsync(l, groupId, dto));
  [HttpDelete("system/user-groups/{groupId:int}/members/{userId:int}")] public Task<IActionResult> SysRemoveMember(int groupId, int userId) => Run(Scopes.System, null, l => RemoveMemberAsync(l, groupId, userId));

  [HttpGet("organizations/{id:int}/user-groups/{groupId:int}/members")] public Task<IActionResult> WsMembers(int id, int groupId) => Run(Scopes.Organization, id, l => MembersAsync(l, groupId));
  [HttpGet("organizations/{id:int}/user-groups/{groupId:int}/member-options")] public Task<IActionResult> WsMemberOptions(int id, int groupId) => Run(Scopes.Organization, id, l => MemberOptionsAsync(l, groupId));
  [HttpPost("organizations/{id:int}/user-groups/{groupId:int}/members")] public Task<IActionResult> WsAddMembers(int id, int groupId, [FromBody] UserIdsDto dto) => Run(Scopes.Organization, id, l => AddMembersAsync(l, groupId, dto));
  [HttpDelete("organizations/{id:int}/user-groups/{groupId:int}/members/{userId:int}")] public Task<IActionResult> WsRemoveMember(int id, int groupId, int userId) => Run(Scopes.Organization, id, l => RemoveMemberAsync(l, groupId, userId));

  [HttpGet("projects/{id:int}/user-groups/{groupId:int}/members")] public Task<IActionResult> PjMembers(int id, int groupId) => Run(Scopes.Project, id, l => MembersAsync(l, groupId));
  [HttpGet("projects/{id:int}/user-groups/{groupId:int}/member-options")] public Task<IActionResult> PjMemberOptions(int id, int groupId) => Run(Scopes.Project, id, l => MemberOptionsAsync(l, groupId));
  [HttpPost("projects/{id:int}/user-groups/{groupId:int}/members")] public Task<IActionResult> PjAddMembers(int id, int groupId, [FromBody] UserIdsDto dto) => Run(Scopes.Project, id, l => AddMembersAsync(l, groupId, dto));
  [HttpDelete("projects/{id:int}/user-groups/{groupId:int}/members/{userId:int}")] public Task<IActionResult> PjRemoveMember(int id, int groupId, int userId) => Run(Scopes.Project, id, l => RemoveMemberAsync(l, groupId, userId));

  [HttpGet("organizations/{id:int}/user-groups")] public Task<IActionResult> WsList(int id) => Run(Scopes.Organization, id, ListAsync);
  [HttpPost("organizations/{id:int}/user-groups")] public Task<IActionResult> WsCreate(int id, [FromBody] GroupDto dto) => Run(Scopes.Organization, id, l => CreateAsync(l, dto));
  [HttpPut("organizations/{id:int}/user-groups/{groupId:int}")] public Task<IActionResult> WsUpdate(int id, int groupId, [FromBody] GroupDto dto) => Run(Scopes.Organization, id, l => UpdateAsync(l, groupId, dto));
  [HttpDelete("organizations/{id:int}/user-groups/{groupId:int}")] public Task<IActionResult> WsDelete(int id, int groupId) => Run(Scopes.Organization, id, l => DeleteAsync(l, groupId));
  [HttpPut("organizations/{id:int}/user-groups/{groupId:int}/permissions")] public Task<IActionResult> WsPermissions(int id, int groupId, [FromBody] PermissionsDto dto) => Run(Scopes.Organization, id, l => SetPermissionsAsync(l, groupId, dto));

  [HttpGet("projects/{id:int}/user-groups")] public Task<IActionResult> PjList(int id) => Run(Scopes.Project, id, ListAsync);
  [HttpPost("projects/{id:int}/user-groups")] public Task<IActionResult> PjCreate(int id, [FromBody] GroupDto dto) => Run(Scopes.Project, id, l => CreateAsync(l, dto));
  [HttpPut("projects/{id:int}/user-groups/{groupId:int}")] public Task<IActionResult> PjUpdate(int id, int groupId, [FromBody] GroupDto dto) => Run(Scopes.Project, id, l => UpdateAsync(l, groupId, dto));
  [HttpDelete("projects/{id:int}/user-groups/{groupId:int}")] public Task<IActionResult> PjDelete(int id, int groupId) => Run(Scopes.Project, id, l => DeleteAsync(l, groupId));
  [HttpPut("projects/{id:int}/user-groups/{groupId:int}/permissions")] public Task<IActionResult> PjPermissions(int id, int groupId, [FromBody] PermissionsDto dto) => Run(Scopes.Project, id, l => SetPermissionsAsync(l, groupId, dto));
}
