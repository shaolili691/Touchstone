using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>当前用户：身份、权限点、可切换的组织与项目、个人偏好。design.md §5.1.3 / §5.1.8 / §8.1.1</summary>
[ApiController]
[Authorize]
[Route("api/v1")]
public class MeController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;

  public MeController(AppDbContext db, PlatformAccess access) { _db = db; _access = access; }

  public record ProjectOption(int Id, string Name, string[] EnabledModules, IEnumerable<string> Permissions);
  public record OrganizationOption(int Id, string Name, bool IsAdmin, IEnumerable<string> Permissions, List<ProjectOption> Projects);

  /// <summary>
  /// 当前用户能进入的组织及其下可进入的项目（均为已启用、未删除），连同在每一处的权限点。
  /// 有系统级"组织与项目"查询权限的人能看到全部组织（用于管理），但只有成员或上级管理员才能进入项目。
  /// </summary>
  private async Task<List<OrganizationOption>> LoadOrganizationsAsync()
  {
    var organizations = await _db.Organizations.AsNoTracking().Where(w => w.DeletedAt == null && w.Enabled).OrderBy(w => w.Id).ToListAsync();
    var projects = await _db.Projects.AsNoTracking().Where(p => p.DeletedAt == null && p.Enabled).OrderBy(p => p.Id).ToListAsync();
    var result = new List<OrganizationOption>();
    foreach (var w in organizations)
    {
      var wsPermissions = await _access.OrganizationPermissionsAsync(w.Id);
      var visible = new List<ProjectOption>();
      foreach (var p in projects.Where(p => p.OrganizationId == w.Id))
      {
        if (!await _access.CanEnterProjectAsync(p)) continue;
        visible.Add(new ProjectOption(p.Id, p.Name, ProjectModules.Parse(p.EnabledModules), (await _access.ProjectPermissionsAsync(p))!.OrderBy(x => x)));
      }
      // 不是组织成员、但被直接加进了其中某个项目的人，也要能看到这个组织
      if (wsPermissions == null && visible.Count == 0) continue;
      result.Add(new OrganizationOption(w.Id, w.Name, await _access.IsOrganizationAdminAsync(w.Id), (wsPermissions ?? new()).OrderBy(x => x), visible));
    }
    return result;
  }

  private async Task<string> SystemDefaultLocaleAsync() =>
    await _db.SystemConfigs.Where(c => c.Name == PlatformConst.DefaultLocaleConfig).Select(c => c.Value).FirstOrDefaultAsync()
    ?? PlatformConst.FallbackLocale;

  /// <summary>登录后前端取一次：身份、偏好、权限点、可切换的组织与项目。</summary>
  [HttpGet("me/context")]
  public async Task<IActionResult> Context()
  {
    var uid = _access.UserId;
    var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == uid);
    if (user == null && !_access.IsSuperAdmin) return Unauthorized();
    if (user != null && !user.IsActive) return Unauthorized();
    var pref = await _db.UserPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid);
    Dictionary<string, int>? lastProjects = null;
    if (!string.IsNullOrEmpty(pref?.LastProjectsJson))
    {
      try { lastProjects = JsonSerializer.Deserialize<Dictionary<string, int>>(pref.LastProjectsJson); } catch (JsonException) { }
    }
    return Ok(new
    {
      userId = uid,
      username = _access.Username,
      name = user?.Name,
      isSystemAdmin = await _access.IsSystemAdminAsync(),
      systemPermissions = (await _access.SystemPermissionsAsync()).OrderBy(x => x),
      locale = pref?.Locale,
      timeZone = pref?.TimeZone,
      systemDefaultLocale = await SystemDefaultLocaleAsync(),
      fileSizeLimitMb = (await SystemSettings.FileSizeLimitBytesAsync(_db)) / 1024 / 1024,
      lastOrganizationId = pref?.LastOrganizationId,
      lastProjectId = pref?.LastProjectId,
      lastProjects = lastProjects ?? new Dictionary<string, int>(),
      organizations = await LoadOrganizationsAsync(),
    });
  }

  /// <summary>权限点清单，供"用户组"页画勾选矩阵。</summary>
  [HttpGet("permissions/catalog")]
  public IActionResult Catalog() => Ok(Permissions.Catalog.Select(d => new { d.Scope, d.Feature, d.Resource, d.Actions, d.Module }));

  public class PreferenceDto
  {
    public string? Locale { get; set; }
    public string? TimeZone { get; set; }
    public int? LastOrganizationId { get; set; }
    public int? LastProjectId { get; set; }
  }

  /// <summary>保存个人偏好。只更新传入的字段；记录位置时同时记下"该组织里上次用的项目"。</summary>
  [HttpPut("me/preference")]
  public async Task<IActionResult> SavePreference([FromBody] PreferenceDto dto)
  {
    var uid = _access.UserId;
    if (dto.Locale != null && (dto.Locale.Length is < 2 or > 20 || !dto.Locale.All(c => char.IsLetterOrDigit(c) || c == '-')))
      return ApiError.BadRequest("preference.invalidLocale", "Invalid locale.");
    if (dto.TimeZone != null && dto.TimeZone.Length > 64)
      return ApiError.BadRequest("preference.invalidTimeZone", "Invalid time zone.");

    var pref = await _db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == uid);
    if (pref == null) { pref = new UserPreference { UserId = uid }; _db.UserPreferences.Add(pref); }
    if (dto.Locale != null) pref.Locale = dto.Locale;
    if (dto.TimeZone != null) pref.TimeZone = dto.TimeZone;

    if (dto.LastProjectId != null)
    {
      var project = await _db.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == dto.LastProjectId && p.DeletedAt == null);
      if (project != null && await _access.CanEnterProjectAsync(project))
      {
        pref.LastProjectId = project.Id;
        pref.LastOrganizationId = project.OrganizationId;
        Dictionary<string, int> map;
        try { map = JsonSerializer.Deserialize<Dictionary<string, int>>(pref.LastProjectsJson ?? "{}") ?? new(); }
        catch (JsonException) { map = new(); }
        map[project.OrganizationId.ToString()] = project.Id;
        pref.LastProjectsJson = JsonSerializer.Serialize(map);
      }
    }
    else if (dto.LastOrganizationId != null && await _access.OrganizationPermissionsAsync(dto.LastOrganizationId.Value) != null)
    {
      pref.LastOrganizationId = dto.LastOrganizationId;
    }
    await _db.SaveChangesAsync();
    return Ok(new { pref.Locale, pref.TimeZone, pref.LastOrganizationId, pref.LastProjectId });
  }

  /// <summary>登录前可用：系统默认语言（用户还没选过语言、浏览器语言又不在支持范围时使用）。</summary>
  [AllowAnonymous]
  [HttpGet("system/locale")]
  public async Task<IActionResult> SystemLocale() => Ok(new { defaultLocale = await SystemDefaultLocaleAsync() });
}
