using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 模板管理：自定义字段、模板、缺陷状态与状态流。同一套接口服务两处（基线组织模板 / 项目模板）：
///   组织设置 › 模板     /organizations/{orgId}/qa-templates   权限 org.template:*
///   项目管理 › 模板管理 /projects/{projectId}/project-templates 权限 project.template:*
/// 组织可按场景"启用项目模板"：启用后项目维护自己的副本（QaTemplateService.EnsureProjectCopyAsync）；
/// 未启用时项目页只读展示组织模板。
/// </summary>
[ApiController]
[Authorize]
public abstract class TemplateAdminController : ControllerBase
{
  protected readonly AppDbContext _db;
  protected readonly PlatformAccess _access;
  protected TemplateAdminController(AppDbContext db, PlatformAccess access) { _db = db; _access = access; }

  protected string CurrentUser => User?.Identity?.Name ?? "unknown";
  protected static bool ValidScene(string? s) => s != null && TemplateScenes.All.Contains(s);

  /// <summary>校验权限并给出归属。项目路由返回项目归属（是否启用另由 ForRead / ForWrite 判断）。</summary>
  protected abstract Task<(QaTemplateService.Owner? owner, IActionResult? denied)> AccessAsync(int key, string action);

  /// <summary>读：项目未启用该场景的项目模板时，读组织的。</summary>
  protected async Task<QaTemplateService.Owner> ForReadAsync(QaTemplateService.Owner o, string scene)
  {
    if (o.ProjectId == null) return o;
    if (!await QaTemplateService.ProjectTemplatesEnabledAsync(_db, o.OrgId, scene)) return o with { ProjectId = null };
    await QaTemplateService.EnsureProjectCopyAsync(_db, o.OrgId, o.ProjectId.Value, scene);
    return o;
  }

  /// <summary>写：项目未启用项目模板时拒绝（组织模板只能在组织设置里改）。</summary>
  protected async Task<IActionResult?> ForWriteAsync(QaTemplateService.Owner o, string scene)
  {
    if (o.ProjectId == null) return null;
    if (!await QaTemplateService.ProjectTemplatesEnabledAsync(_db, o.OrgId, scene))
      return ApiError.BadRequest("template.projectDisabled", "This project uses the organization's templates; enable project templates in organization settings first.");
    await QaTemplateService.EnsureProjectCopyAsync(_db, o.OrgId, o.ProjectId.Value, scene);
    return null;
  }

  private async Task<List<int>> ProjectIdsAsync(QaTemplateService.Owner o) =>
    o.ProjectId != null ? new List<int> { o.ProjectId.Value } : await _db.Projects.Where(p => p.OrganizationId == o.OrgId).Select(p => p.Id).ToListAsync();

  // ---------------- 状态（是否启用项目模板） ----------------

  /// <summary>各场景是否启用了项目模板（组织页显示开关，项目页据此决定能否编辑）。</summary>
  [HttpGet("status")]
  public async Task<IActionResult> Status(int key)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Read); if (denied != null) return denied;
    var enabled = await _db.OrgTemplateSettings.Where(s => s.OrganizationId == o!.OrgId && s.ProjectEnabled).Select(s => s.Scene).ToListAsync();
    return Ok(TemplateScenes.All.ToDictionary(s => s, s => enabled.Contains(s)));
  }

  // ---------------- 字段 ----------------

  public class FieldDto
  {
    public string Scene { get; set; } = TemplateScenes.Case;
    public string Name { get; set; } = string.Empty;
    public string Type { get; set; } = FieldTypes.Input;
    public List<OptionInput>? Options { get; set; }
    public string? Remark { get; set; }
  }
  /// <summary>选项：Value 为空表示新选项，由服务端生成；已有选项回传原值。</summary>
  public class OptionInput { public string? Value { get; set; } public string Text { get; set; } = string.Empty; }

  [HttpGet("fields")]
  public async Task<IActionResult> Fields(int key, [FromQuery] string scene)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Read); if (denied != null) return denied;
    if (!ValidScene(scene)) return ApiError.BadRequest("template.invalidScene", "Invalid scene.");
    var owner = await ForReadAsync(o!, scene);
    var fields = await _db.CustomFields.Owned(owner).Where(f => f.Scene == scene).OrderBy(f => f.Id).ToListAsync();
    var ids = fields.Select(f => f.Id).ToList();
    var usage = await _db.QaTemplateFields.Where(x => ids.Contains(x.FieldId)).GroupBy(x => x.FieldId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return Ok(fields.Select(f => new { f.Id, f.Scene, f.Name, f.Type, options = QaTemplateService.OptionsOf(f.OptionsJson), f.Remark, f.CreatedBy, f.CreatedAt, templateCount = usage.GetValueOrDefault(f.Id) }));
  }

  private async Task<IActionResult?> ValidateFieldAsync(QaTemplateService.Owner owner, FieldDto d, int? selfId)
  {
    if (!ValidScene(d.Scene)) return ApiError.BadRequest("template.invalidScene", "Invalid scene.");
    var name = d.Name?.Trim() ?? "";
    if (name.Length is 0 or > 100) return ApiError.BadRequest("field.nameRequired", "Field name is required (up to 100 characters).");
    if (!FieldTypes.All.Contains(d.Type)) return ApiError.BadRequest("field.invalidType", "Invalid field type.");
    if (await _db.CustomFields.Owned(owner).AnyAsync(f => f.Scene == d.Scene && f.Name == name && f.Id != selfId))
      return ApiError.Conflict("field.nameExists", "A field with this name already exists.");
    if (FieldTypes.WithOptions.Contains(d.Type))
    {
      var opts = d.Options ?? new();
      if (opts.Count == 0 || opts.Any(o => string.IsNullOrWhiteSpace(o.Text)) || opts.Select(o => o.Text.Trim()).Distinct().Count() != opts.Count)
        return ApiError.BadRequest("field.optionsRequired", "Options are required and must be unique.");
    }
    return null;
  }

  /// <summary>选项值缺省时按显示名生成；已有选项保留原值，避免已填写的数据失效。</summary>
  private static string? OptionsJson(FieldDto d) => FieldTypes.WithOptions.Contains(d.Type)
    ? JsonSerializer.Serialize((d.Options ?? new()).Select((o, i) => new QaTemplateService.Option(string.IsNullOrWhiteSpace(o.Value) ? $"opt{i + 1}_{Guid.NewGuid():N}"[..12] : o.Value.Trim(), o.Text.Trim())), new JsonSerializerOptions(JsonSerializerDefaults.Web))
    : null;

  [HttpPost("fields")]
  public async Task<IActionResult> CreateField(int key, [FromBody] FieldDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Add); if (denied != null) return denied;
    if (!ValidScene(dto.Scene)) return ApiError.BadRequest("template.invalidScene", "Invalid scene.");
    var off = await ForWriteAsync(o!, dto.Scene); if (off != null) return off;
    var err = await ValidateFieldAsync(o!, dto, null); if (err != null) return err;
    var f = new CustomField { OrganizationId = o!.OrgId, ProjectId = o.ProjectId, Scene = dto.Scene, Name = dto.Name.Trim(), Type = dto.Type, OptionsJson = OptionsJson(dto), Remark = dto.Remark, CreatedBy = CurrentUser };
    _db.CustomFields.Add(f);
    await _db.SaveChangesAsync();
    return Ok(new { f.Id });
  }

  /// <summary>字段类型创建后不可修改（与基线一致），只能改名称、选项、备注。</summary>
  [HttpPut("fields/{id:int}")]
  public async Task<IActionResult> UpdateField(int key, int id, [FromBody] FieldDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Update); if (denied != null) return denied;
    var f = await _db.CustomFields.Owned(o!).FirstOrDefaultAsync(x => x.Id == id);
    if (f == null) return ApiError.NotFound("field.notFound", "Field does not exist.");
    var off = await ForWriteAsync(o!, f.Scene); if (off != null) return off;
    dto.Scene = f.Scene; dto.Type = f.Type;
    var err = await ValidateFieldAsync(o!, dto, id); if (err != null) return err;
    f.Name = dto.Name.Trim(); f.OptionsJson = OptionsJson(dto); f.Remark = dto.Remark;
    await _db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("fields/{id:int}")]
  public async Task<IActionResult> DeleteField(int key, int id)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Delete); if (denied != null) return denied;
    var f = await _db.CustomFields.Owned(o!).FirstOrDefaultAsync(x => x.Id == id);
    if (f == null) return ApiError.NotFound("field.notFound", "Field does not exist.");
    var off = await ForWriteAsync(o!, f.Scene); if (off != null) return off;
    await _db.QaTemplateFields.Where(x => x.FieldId == id).ExecuteDeleteAsync();
    await _db.QaFieldValues.IgnoreQueryFilters().Where(x => x.FieldId == id).ExecuteDeleteAsync();
    // 项目副本引用了这个组织字段：断开来源（副本本身保留）
    await _db.CustomFields.Where(x => x.SourceId == id).ExecuteUpdateAsync(x => x.SetProperty(c => c.SourceId, (int?)null));
    _db.CustomFields.Remove(f);
    await _db.SaveChangesAsync();
    return Ok();
  }

  // ---------------- 模板 ----------------

  public class TemplateFieldDto { public int FieldId { get; set; } public bool Required { get; set; } public JsonElement? DefaultValue { get; set; } }
  public class TemplateDto
  {
    public string Scene { get; set; } = TemplateScenes.Case;
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public List<TemplateFieldDto> Fields { get; set; } = new();
  }

  [HttpGet("templates")]
  public async Task<IActionResult> Templates(int key, [FromQuery] string scene)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Read); if (denied != null) return denied;
    if (!ValidScene(scene)) return ApiError.BadRequest("template.invalidScene", "Invalid scene.");
    var owner = await ForReadAsync(o!, scene);
    var list = await QaTemplateService.TemplatesAsync(_db, owner, scene);
    var ids = list.Select(t => t.Id).ToList();
    var caseUse = await _db.FunctionalCases.IgnoreQueryFilters().Where(c => c.TemplateId != null && ids.Contains(c.TemplateId.Value)).GroupBy(c => c.TemplateId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var bugUse = await _db.Bugs.IgnoreQueryFilters().Where(c => c.TemplateId != null && ids.Contains(c.TemplateId.Value)).GroupBy(c => c.TemplateId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return Ok(list.Select(t => new { t.Id, t.Name, t.Description, t.IsDefault, t.Internal, t.Fields, usage = caseUse.GetValueOrDefault(t.Id) + bugUse.GetValueOrDefault(t.Id) }));
  }

  private async Task<IActionResult?> ValidateTemplateAsync(QaTemplateService.Owner owner, TemplateDto d, int? selfId)
  {
    if (!ValidScene(d.Scene)) return ApiError.BadRequest("template.invalidScene", "Invalid scene.");
    var name = d.Name?.Trim() ?? "";
    if (name.Length is 0 or > 100) return ApiError.BadRequest("template.nameRequired", "Template name is required (up to 100 characters).");
    if (await _db.QaTemplates.Owned(owner).AnyAsync(t => t.Scene == d.Scene && t.Name == name && t.Id != selfId))
      return ApiError.Conflict("template.nameExists", "A template with this name already exists.");
    var ids = d.Fields.Select(f => f.FieldId).ToList();
    if (ids.Distinct().Count() != ids.Count) return ApiError.BadRequest("template.duplicateField", "A field can be used only once in a template.");
    var valid = await _db.CustomFields.Owned(owner).CountAsync(f => f.Scene == d.Scene && ids.Contains(f.Id));
    return valid == ids.Count ? null : ApiError.BadRequest("field.notFound", "Field does not exist.");
  }

  private async Task SaveFieldsAsync(int templateId, List<TemplateFieldDto> fields)
  {
    await _db.QaTemplateFields.Where(x => x.TemplateId == templateId).ExecuteDeleteAsync();
    var pos = 0;
    foreach (var f in fields)
      _db.QaTemplateFields.Add(new QaTemplateField
      {
        TemplateId = templateId, FieldId = f.FieldId, Required = f.Required, Pos = ++pos,
        DefaultValue = f.DefaultValue == null || f.DefaultValue.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined ? null : f.DefaultValue.Value.GetRawText(),
      });
  }

  [HttpPost("templates")]
  public async Task<IActionResult> CreateTemplate(int key, [FromBody] TemplateDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Add); if (denied != null) return denied;
    if (!ValidScene(dto.Scene)) return ApiError.BadRequest("template.invalidScene", "Invalid scene.");
    var off = await ForWriteAsync(o!, dto.Scene); if (off != null) return off;
    await QaTemplateService.EnsureDefaultsAsync(_db, o!);
    var err = await ValidateTemplateAsync(o!, dto, null); if (err != null) return err;
    var t = new QaTemplate { OrganizationId = o!.OrgId, ProjectId = o.ProjectId, Scene = dto.Scene, Name = dto.Name.Trim(), Description = dto.Description, CreatedBy = CurrentUser };
    _db.QaTemplates.Add(t);
    await _db.SaveChangesAsync();
    await SaveFieldsAsync(t.Id, dto.Fields);
    await _db.SaveChangesAsync();
    return Ok(new { t.Id });
  }

  [HttpPut("templates/{id:int}")]
  public async Task<IActionResult> UpdateTemplate(int key, int id, [FromBody] TemplateDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Update); if (denied != null) return denied;
    var t = await _db.QaTemplates.Owned(o!).FirstOrDefaultAsync(x => x.Id == id);
    if (t == null) return ApiError.NotFound("template.notFound", "Template does not exist.");
    var off = await ForWriteAsync(o!, t.Scene); if (off != null) return off;
    dto.Scene = t.Scene;
    if (t.Internal) dto.Name = t.Name; // 内置模板不改名
    var err = await ValidateTemplateAsync(o!, dto, id); if (err != null) return err;
    t.Name = dto.Name.Trim(); t.Description = dto.Description;
    await SaveFieldsAsync(id, dto.Fields);
    await _db.SaveChangesAsync();
    return Ok();
  }

  [HttpPost("templates/{id:int}/default")]
  public async Task<IActionResult> SetDefault(int key, int id)
  {
    var (o, denied) = await AccessAsync(key, EnableAction); if (denied != null) return denied;
    var t = await _db.QaTemplates.Owned(o!).FirstOrDefaultAsync(x => x.Id == id);
    if (t == null) return ApiError.NotFound("template.notFound", "Template does not exist.");
    var off = await ForWriteAsync(o!, t.Scene); if (off != null) return off;
    foreach (var x in await _db.QaTemplates.Owned(o!).Where(x => x.Scene == t.Scene).ToListAsync()) x.IsDefault = x.Id == id;
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>设默认模板用的权限：组织 org.template:enable；项目没有 enable 操作，用 update。</summary>
  protected abstract string EnableAction { get; }

  /// <summary>删除模板：内置与默认模板不可删；用过它的用例 / 缺陷改用默认模板（字段值保留）。</summary>
  [HttpDelete("templates/{id:int}")]
  public async Task<IActionResult> DeleteTemplate(int key, int id)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Delete); if (denied != null) return denied;
    var t = await _db.QaTemplates.Owned(o!).FirstOrDefaultAsync(x => x.Id == id);
    if (t == null) return ApiError.NotFound("template.notFound", "Template does not exist.");
    var off = await ForWriteAsync(o!, t.Scene); if (off != null) return off;
    if (t.Internal || t.IsDefault) return ApiError.BadRequest("template.defaultUndeletable", "The default template cannot be deleted.");
    await _db.FunctionalCases.IgnoreQueryFilters().Where(c => c.TemplateId == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.TemplateId, (int?)null));
    await _db.Bugs.IgnoreQueryFilters().Where(c => c.TemplateId == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.TemplateId, (int?)null));
    await _db.QaTemplateFields.Where(x => x.TemplateId == id).ExecuteDeleteAsync();
    await _db.QaTemplates.Where(x => x.SourceId == id).ExecuteUpdateAsync(x => x.SetProperty(c => c.SourceId, (int?)null));
    _db.QaTemplates.Remove(t);
    await _db.SaveChangesAsync();
    return Ok();
  }

  // ---------------- 缺陷状态与状态流 ----------------

  public class StatusDto { public string Name { get; set; } = string.Empty; public bool IsEnd { get; set; } }
  public class OrderDto { public List<string> Codes { get; set; } = new(); }
  public class FlowDto { public Dictionary<string, List<string>> Flow { get; set; } = new(); }

  [HttpGet("bug-statuses")]
  public async Task<IActionResult> BugStatuses(int key)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Read); if (denied != null) return denied;
    var owner = await ForReadAsync(o!, TemplateScenes.Bug);
    var statuses = await QaTemplateService.BugStatusesAsync(_db, owner);
    var projectIds = await ProjectIdsAsync(o!);
    var usage = await _db.Bugs.IgnoreQueryFilters().Where(b => projectIds.Contains(b.ProjectId)).GroupBy(b => b.Status).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return Ok(new
    {
      statuses = statuses.Select(s => new { s.Code, s.Name, s.Pos, s.Internal, s.IsEnd, usage = usage.GetValueOrDefault(s.Code) }),
      flow = await QaTemplateService.BugFlowAsync(_db, owner),
    });
  }

  [HttpPost("bug-statuses")]
  public async Task<IActionResult> AddStatus(int key, [FromBody] StatusDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Update); if (denied != null) return denied;
    var off = await ForWriteAsync(o!, TemplateScenes.Bug); if (off != null) return off;
    var name = dto.Name?.Trim() ?? "";
    if (name.Length is 0 or > 50) return ApiError.BadRequest("status.nameRequired", "Status name is required (up to 50 characters).");
    var all = await QaTemplateService.BugStatusesAsync(_db, o!);
    if (all.Any(s => s.Name == name)) return ApiError.Conflict("status.nameExists", "A status with this name already exists.");
    var s = new BugStatusDef { OrganizationId = o!.OrgId, ProjectId = o.ProjectId, Code = "S_" + Guid.NewGuid().ToString("N")[..10].ToUpperInvariant(), Name = name, IsEnd = dto.IsEnd, Pos = (all.Max(x => (int?)x.Pos) ?? 0) + 1 };
    _db.BugStatusDefs.Add(s);
    await _db.SaveChangesAsync();
    return Ok(new { s.Code });
  }

  [HttpPut("bug-statuses/{code}")]
  public async Task<IActionResult> UpdateStatus(int key, string code, [FromBody] StatusDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Update); if (denied != null) return denied;
    var off = await ForWriteAsync(o!, TemplateScenes.Bug); if (off != null) return off;
    var s = await _db.BugStatusDefs.Owned(o!).FirstOrDefaultAsync(x => x.Code == code);
    if (s == null) return ApiError.NotFound("status.notFound", "Status does not exist.");
    if (!s.Internal)
    {
      var name = dto.Name?.Trim() ?? "";
      if (name.Length is 0 or > 50) return ApiError.BadRequest("status.nameRequired", "Status name is required (up to 50 characters).");
      if (await _db.BugStatusDefs.Owned(o!).AnyAsync(x => x.Name == name && x.Id != s.Id)) return ApiError.Conflict("status.nameExists", "A status with this name already exists.");
      s.Name = name;
    }
    s.IsEnd = dto.IsEnd;
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>删除自定义状态：仍有缺陷处于该状态时不可删；它参与的流转一并删除。排在最前（初始状态）的不可删。</summary>
  [HttpDelete("bug-statuses/{code}")]
  public async Task<IActionResult> DeleteStatus(int key, string code)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Update); if (denied != null) return denied;
    var off = await ForWriteAsync(o!, TemplateScenes.Bug); if (off != null) return off;
    var all = await QaTemplateService.BugStatusesAsync(_db, o!);
    var s = all.FirstOrDefault(x => x.Code == code);
    if (s == null) return ApiError.NotFound("status.notFound", "Status does not exist.");
    if (s.Internal) return ApiError.BadRequest("status.internalLocked", "Built-in statuses cannot be deleted.");
    if (all.First().Code == code) return ApiError.BadRequest("status.initialLocked", "The initial status cannot be deleted.");
    var projectIds = await ProjectIdsAsync(o!);
    if (await _db.Bugs.IgnoreQueryFilters().AnyAsync(b => projectIds.Contains(b.ProjectId) && b.Status == code))
      return ApiError.Conflict("status.inUse", "Some bugs are still in this status.");
    await _db.BugStatusFlows.Owned(o!).Where(f => f.FromCode == code || f.ToCode == code).ExecuteDeleteAsync();
    _db.BugStatusDefs.Remove(s);
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>调整顺序；排第一的是新建缺陷的初始状态。</summary>
  [HttpPut("bug-statuses/order")]
  public async Task<IActionResult> Order(int key, [FromBody] OrderDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Update); if (denied != null) return denied;
    var off = await ForWriteAsync(o!, TemplateScenes.Bug); if (off != null) return off;
    var all = await QaTemplateService.BugStatusesAsync(_db, o!);
    if (dto.Codes.Count != all.Count || dto.Codes.Except(all.Select(s => s.Code)).Any()) return ApiError.BadRequest("status.invalidOrder", "The order must list every status once.");
    for (var i = 0; i < dto.Codes.Count; i++) all.First(s => s.Code == dto.Codes[i]).Pos = i + 1;
    await _db.SaveChangesAsync();
    return Ok();
  }

  [HttpPut("bug-flow")]
  public async Task<IActionResult> SaveFlow(int key, [FromBody] FlowDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Update); if (denied != null) return denied;
    var off = await ForWriteAsync(o!, TemplateScenes.Bug); if (off != null) return off;
    var codes = (await QaTemplateService.BugStatusesAsync(_db, o!)).Select(s => s.Code).ToHashSet();
    var pairs = dto.Flow.SelectMany(kv => kv.Value.Select(to => (from: kv.Key, to))).Where(p => p.from != p.to).Distinct().ToList();
    if (pairs.Any(p => !codes.Contains(p.from) || !codes.Contains(p.to))) return ApiError.BadRequest("status.notFound", "Status does not exist.");
    await _db.BugStatusFlows.Owned(o!).ExecuteDeleteAsync();
    foreach (var (from, to) in pairs) _db.BugStatusFlows.Add(new BugStatusFlow { OrganizationId = o!.OrgId, ProjectId = o.ProjectId, FromCode = from, ToCode = to });
    await _db.SaveChangesAsync();
    return Ok();
  }
}

/// <summary>组织设置 › 模板（基线 /setting/organization/template），权限 org.template:*。另有"启用项目模板"开关。</summary>
[Route("api/v1/organizations/{key:int}/qa-templates")]
public class QaTemplatesController : TemplateAdminController
{
  public QaTemplatesController(AppDbContext db, PlatformAccess access) : base(db, access) { }
  protected override string EnableAction => Permissions.Enable;

  protected override async Task<(QaTemplateService.Owner?, IActionResult?)> AccessAsync(int key, string action)
  {
    if (!await _db.Organizations.AnyAsync(o => o.Id == key && o.DeletedAt == null)) return (null, ApiError.NotFound("organization.notFound", "Organization does not exist."));
    var perms = await _access.OrganizationPermissionsAsync(key);
    var needed = Permissions.Of("org.template", action);
    if (perms == null) return (null, ApiError.Forbidden("organization.forbidden", "You are not a member of this organization."));
    return perms.Contains(needed) ? (new QaTemplateService.Owner(key, null), null) : (null, ApiError.Denied(needed));
  }

  public class ProjectTemplateDto { public string Scene { get; set; } = TemplateScenes.Case; public bool Enabled { get; set; } }

  /// <summary>
  /// 启用 / 停用某个场景的项目模板（基线"启用项目模板"，权限 org.template:enable）。
  /// 启用：每个项目复制一份组织的字段、模板（缺陷还有工作流），已有数据改指向副本；停用：改回组织的。
  /// </summary>
  [HttpPut("project-template")]
  public async Task<IActionResult> SetProjectTemplate(int key, [FromBody] ProjectTemplateDto dto)
  {
    var (o, denied) = await AccessAsync(key, Permissions.Enable); if (denied != null) return denied;
    if (!ValidScene(dto.Scene)) return ApiError.BadRequest("template.invalidScene", "Invalid scene.");
    var setting = await _db.OrgTemplateSettings.FirstOrDefaultAsync(s => s.OrganizationId == key && s.Scene == dto.Scene);
    if (setting == null) { setting = new OrgTemplateSetting { OrganizationId = key, Scene = dto.Scene }; _db.OrgTemplateSettings.Add(setting); }
    if (setting.ProjectEnabled == dto.Enabled) return Ok();
    var projectIds = await _db.Projects.Where(p => p.OrganizationId == key).Select(p => p.Id).ToListAsync();
    foreach (var pid in projectIds)
    {
      if (dto.Enabled) await QaTemplateService.ApplyProjectAsync(_db, key, pid, dto.Scene);
      else await QaTemplateService.RevertProjectAsync(_db, key, pid, dto.Scene);
    }
    setting.ProjectEnabled = dto.Enabled;
    await _db.SaveChangesAsync();
    return Ok();
  }
}

/// <summary>项目管理 › 模板管理（基线 /project-management/projectManagementTemplate），权限 project.template:*。</summary>
[Route("api/v1/projects/{key:int}/project-templates")]
public class ProjectTemplatesController : TemplateAdminController
{
  public ProjectTemplatesController(AppDbContext db, PlatformAccess access) : base(db, access) { }
  protected override string EnableAction => Permissions.Update;

  protected override async Task<(QaTemplateService.Owner?, IActionResult?)> AccessAsync(int key, string action)
  {
    var project = await _db.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == key && p.DeletedAt == null);
    if (project == null) return (null, ApiError.NotFound("project.notFound", "Project does not exist or has been deleted."));
    var perms = await _access.ProjectPermissionsAsync(project);
    if (perms == null) return (null, ApiError.Forbidden("project.forbidden", "You are not a member of this project."));
    var needed = Permissions.Of("project.template", action);
    return perms.Contains(needed) ? (new QaTemplateService.Owner(project.OrganizationId, project.Id), null) : (null, ApiError.Denied(needed));
  }
}

/// <summary>项目里读取当前生效的模板与缺陷状态（用例 / 缺陷表单、列表用）：启用了项目模板就是项目的，否则是组织的。</summary>
[Route("api/v1/projects/{projectId:int}/qa-templates")]
[ProjectScope(null, "project.info")]
public class ProjectQaTemplatesController : QaControllerBase
{
  public ProjectQaTemplatesController(AppDbContext db) : base(db) { }

  [HttpGet("{scene}")]
  public async Task<IActionResult> Templates(string scene)
  {
    if (!TemplateScenes.All.Contains(scene)) return Invalid("template.invalidScene", "Invalid scene.");
    return Ok(await QaTemplateService.TemplatesAsync(Db, await QaTemplateService.OwnerForProjectAsync(Db, Db.CurrentProjectId, scene), scene));
  }

  [HttpGet("bug-statuses")]
  public async Task<IActionResult> BugStatuses()
  {
    var statuses = await QaTemplateService.ProjectBugStatusesAsync(Db, Db.CurrentProjectId);
    return Ok(new { statuses = statuses.Select(s => new { s.Code, s.Name, s.Internal, s.IsEnd }), flow = await QaTemplateService.ProjectBugFlowAsync(Db, Db.CurrentProjectId) });
  }
}
