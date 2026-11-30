using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>功能用例（design.md §8.2；基线 /functional/case）。</summary>
[Route("api/v1/projects/{projectId:int}/functional-cases")]
[ProjectScope(ProjectModules.Case, "case")]
public class FunctionalCasesController : QaControllerBase
{
  public FunctionalCasesController(AppDbContext db) : base(db) { }

  public class CaseQuery : PageQuery
  {
    public int? ModuleId { get; set; }
    /// <summary>true：只看未规划（没有模块）的用例</summary>
    public bool Unplanned { get; set; }
    public string? Priority { get; set; }
    public string? ReviewStatus { get; set; }
    public string? ExecResult { get; set; }
    public string? Tag { get; set; }
    public bool Deleted { get; set; }
    /// <summary>排除这些 ID（关联弹窗里排除已关联的）</summary>
    public string? ExcludeReviewId { get; set; }
    /// <summary>只要这个评审里的用例（评审脑图）</summary>
    public string? ReviewId { get; set; }
    public string? ExcludePlanId { get; set; }
    /// <summary>视图：myCreated 我创建的 / myFollow 我关注的；空 = 全部数据</summary>
    public string? View { get; set; }
    /// <summary>排序字段 num / name / updatedAt / createdAt；空 = 自定义顺序（拖拽）</summary>
    public string? Sort { get; set; }
    public string? Order { get; set; }
    // 列头筛选与高级筛选（多值用逗号分隔；Priority / ReviewStatus / ExecResult 也接受多值）
    public string? CreatedBy { get; set; }
    public string? UpdatedBy { get; set; }
    public string? Name { get; set; }
    public string? Num { get; set; }
    public string? ModuleIds { get; set; }
    public string? Tags { get; set; }
    public DateTime? CreatedFrom { get; set; }
    public DateTime? CreatedTo { get; set; }
    public DateTime? UpdatedFrom { get; set; }
    public DateTime? UpdatedTo { get; set; }
  }

  private static List<string> Multi(string? v) => (v ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();

  public class StepDto { public string? Description { get; set; } public string? Expected { get; set; } }
  public class CaseDto
  {
    public string Name { get; set; } = string.Empty;
    public int? ModuleId { get; set; }
    public string Priority { get; set; } = "P2";
    public string EditMode { get; set; } = QaCodes.EditStep;
    public string? Precondition { get; set; }
    public List<StepDto>? Steps { get; set; }
    public string? TextDescription { get; set; }
    public string? TextExpected { get; set; }
    public string? Remark { get; set; }
    public List<string>? Tags { get; set; }
    public int? TemplateId { get; set; }
    /// <summary>自定义字段值：字段 ID → 值</summary>
    public Dictionary<string, System.Text.Json.JsonElement>? Fields { get; set; }
  }
  public class MoveDto { public List<int> Ids { get; set; } = new(); public int? ModuleId { get; set; } }

  private async Task<List<int>> SubtreeAsync(int rootId)
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).Select(m => new { m.Id, m.ParentId }).ToListAsync();
    var result = new List<int> { rootId };
    for (var i = 0; i < result.Count; i++) result.AddRange(all.Where(m => m.ParentId == result[i]).Select(m => m.Id));
    return result;
  }

  private async Task<Dictionary<int, string>> ModulePathsAsync()
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).Select(m => new { m.Id, m.Name, m.ParentId }).ToListAsync();
    var byId = all.ToDictionary(m => m.Id);
    return all.ToDictionary(m => m.Id, m =>
    {
      var parts = new List<string>(); var cur = m; var guard = 0;
      while (cur != null && guard++ < 50) { parts.Insert(0, cur.Name); cur = cur.ParentId != null && byId.TryGetValue(cur.ParentId.Value, out var p) ? p : null; }
      return "/" + string.Join("/", parts);
    });
  }

  private async Task<IQueryable<FunctionalCase>> FilterAsync(CaseQuery q)
  {
    var query = Db.FunctionalCases.Where(c => c.Deleted == q.Deleted);
    if (!string.IsNullOrWhiteSpace(q.Keyword))
    {
      var kw = q.Keyword.Trim();
      query = query.Where(c => c.Name.Contains(kw) || c.Num.ToString() == kw || (c.TagsJson != null && c.TagsJson.Contains(kw)));
    }
    if (q.Unplanned) query = query.Where(c => c.ModuleId == null);
    else if (q.ModuleId != null)
    {
      var ids = await SubtreeAsync(q.ModuleId.Value);
      query = query.Where(c => c.ModuleId != null && ids.Contains(c.ModuleId.Value));
    }
    var priorities = Multi(q.Priority); if (priorities.Count > 0) query = query.Where(c => priorities.Contains(c.Priority));
    var reviews = Multi(q.ReviewStatus); if (reviews.Count > 0) query = query.Where(c => reviews.Contains(c.ReviewStatus));
    var execs = Multi(q.ExecResult); if (execs.Count > 0) query = query.Where(c => execs.Contains(c.LastExecuteResult));
    var creators = Multi(q.CreatedBy); if (creators.Count > 0) query = query.Where(c => creators.Contains(c.CreatedBy));
    var updaters = Multi(q.UpdatedBy); if (updaters.Count > 0) query = query.Where(c => c.UpdatedBy != null && updaters.Contains(c.UpdatedBy));
    if (!string.IsNullOrWhiteSpace(q.Name)) { var n = q.Name.Trim(); query = query.Where(c => c.Name.Contains(n)); }
    if (!string.IsNullOrWhiteSpace(q.Num)) { var n = q.Num.Trim(); query = query.Where(c => c.Num.ToString().Contains(n)); }
    var moduleIds = Multi(q.ModuleIds).Select(x => int.TryParse(x, out var i) ? i : 0).Where(i => i > 0).ToList();
    if (moduleIds.Count > 0)
    {
      var inModules = new HashSet<int>();
      foreach (var m in moduleIds) inModules.UnionWith(await SubtreeAsync(m));
      query = query.Where(c => c.ModuleId != null && inModules.Contains(c.ModuleId.Value));
    }
    if (!string.IsNullOrWhiteSpace(q.Tags)) { var t = q.Tags.Trim(); query = query.Where(c => c.TagsJson != null && c.TagsJson.Contains(t)); }
    if (q.CreatedFrom != null) query = query.Where(c => c.CreatedAt >= q.CreatedFrom);
    if (q.CreatedTo != null) query = query.Where(c => c.CreatedAt <= q.CreatedTo);
    if (q.UpdatedFrom != null) query = query.Where(c => c.UpdatedAt >= q.UpdatedFrom);
    if (q.UpdatedTo != null) query = query.Where(c => c.UpdatedAt <= q.UpdatedTo);
    if (q.View == "myCreated") query = query.Where(c => c.CreatedBy == CurrentUser);
    else if (q.View == "myFollow")
    {
      var uid = CurrentUserId;
      var followed = Db.QaFollowers.Where(f => f.ResourceType == "case" && f.UserId == uid).Select(f => f.ResourceId);
      query = query.Where(c => followed.Contains(c.Id));
    }
    if (!string.IsNullOrWhiteSpace(q.Tag)) { var needle = TagNeedle(q.Tag); query = query.Where(c => c.TagsJson != null && c.TagsJson.Contains(needle)); }
    if (int.TryParse(q.ReviewId, out var inRid)) { var inReview = Db.CaseReviewItems.Where(i => i.ReviewId == inRid).Select(i => i.CaseId); query = query.Where(c => inReview.Contains(c.Id)); }
    if (int.TryParse(q.ExcludeReviewId, out var rid)) { var inReview = Db.CaseReviewItems.Where(i => i.ReviewId == rid).Select(i => i.CaseId); query = query.Where(c => !inReview.Contains(c.Id)); }
    if (int.TryParse(q.ExcludePlanId, out var pid)) { var inPlan = Db.PlanFunctionalCases.Where(i => i.PlanId == pid).Select(i => i.CaseId); query = query.Where(c => !inPlan.Contains(c.Id)); }
    return query;
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] CaseQuery q)
  {
    var query = await FilterAsync(q);
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var list = await Sorted(query, q).Skip(skip).Take(take).ToListAsync();
    var paths = await ModulePathsAsync();
    var ids = list.Select(c => c.Id).ToList();
    var bugCounts = await Db.BugCases.Where(b => ids.Contains(b.CaseId)).Join(Db.Bugs.Where(b => !b.Deleted), r => r.BugId, b => b.Id, (r, b) => r.CaseId)
      .GroupBy(x => x).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var name = await DisplayNamesAsync(list.SelectMany(c => new[] { c.CreatedBy, c.UpdatedBy, c.DeletedBy }));
    var fieldValues = await QaTemplateService.LoadValuesAsync(Db, "case", ids);
    return Ok(new
    {
      total,
      items = list.Select(c => new
      {
        c.Id, c.Num, c.Name, c.ModuleId, modulePath = c.ModuleId != null ? paths.GetValueOrDefault(c.ModuleId.Value) : null, c.Priority,
        c.ReviewStatus, execResult = c.LastExecuteResult, tags = TagsOf(c.TagsJson), bugCount = bugCounts.GetValueOrDefault(c.Id),
        createdBy = name(c.CreatedBy), c.CreatedAt, updatedBy = name(c.UpdatedBy), c.UpdatedAt, c.DeletedAt, deletedBy = name(c.DeletedBy),
        createUser = c.CreatedBy, updateUser = c.UpdatedBy,
        fields = (fieldValues.GetValueOrDefault(c.Id) ?? new()).ToDictionary(kv => kv.Key.ToString(), kv => QaTemplateService.ParseJson(kv.Value)),
      }),
    });
  }

  /// <summary>排序：指定字段，否则自定义顺序（Pos 大的在前），再按编号。</summary>
  private static IQueryable<FunctionalCase> Sorted(IQueryable<FunctionalCase> query, CaseQuery q)
  {
    var asc = string.Equals(q.Order, "asc", StringComparison.OrdinalIgnoreCase);
    return q.Sort switch
    {
      "num" => asc ? query.OrderBy(c => c.Num) : query.OrderByDescending(c => c.Num),
      "name" => asc ? query.OrderBy(c => c.Name).ThenBy(c => c.Num) : query.OrderByDescending(c => c.Name).ThenByDescending(c => c.Num),
      "updatedAt" => asc ? query.OrderBy(c => c.UpdatedAt).ThenBy(c => c.Num) : query.OrderByDescending(c => c.UpdatedAt).ThenByDescending(c => c.Num),
      "createdAt" => asc ? query.OrderBy(c => c.CreatedAt).ThenBy(c => c.Num) : query.OrderByDescending(c => c.CreatedAt).ThenByDescending(c => c.Num),
      _ => query.OrderByDescending(c => c.Pos).ThenByDescending(c => c.Num),
    };
  }

  /// <summary>当前筛选条件下的全部用例 ID（"全选所有页"后做批量操作；最多 5000 条）。</summary>
  [HttpGet("ids")]
  public async Task<IActionResult> Ids([FromQuery] CaseQuery q)
  {
    var query = await FilterAsync(q);
    return Ok(await Sorted(query, q).Select(c => c.Id).Take(5000).ToListAsync());
  }

  /// <summary>
  /// 关联弹窗用：当前筛选（通常只带"排除已关联"）下每条用例的 ID 与模块，前端据此算出各模块"已选 / 总数"、勾选模块即选中其用例。
  /// 返回 [ID, 模块 ID 或 0（未规划）] 的二元组，最多 20000 条。
  /// </summary>
  [HttpGet("id-modules")]
  public async Task<IActionResult> IdModules([FromQuery] CaseQuery q)
  {
    var query = await FilterAsync(q);
    var rows = await query.OrderByDescending(c => c.Num).Select(c => new { c.Id, c.ModuleId }).Take(20000).ToListAsync();
    return Ok(rows.Select(r => new[] { r.Id, r.ModuleId ?? 0 }));
  }

  /// <summary>新用例的顺序值：排在最前面。</summary>
  private async Task<long> NextPosAsync() => (await Db.FunctionalCases.MaxAsync(c => (long?)c.Pos) ?? 0) + PosStep;
  private const long PosStep = 1024;

  public class DragDto
  {
    public int Id { get; set; }
    /// <summary>放在这条用例旁边</summary>
    public int TargetId { get; set; }
    /// <summary>true：放在目标之后（列表里更靠下）；false：之前</summary>
    public bool After { get; set; }
  }

  /// <summary>拖拽排序（自定义顺序）：把用例放到目标用例的前 / 后；间隔用完时整体重排。</summary>
  [HttpPost("drag")]
  [RequirePermission("case:update")]
  public async Task<IActionResult> Drag([FromBody] DragDto dto)
  {
    if (dto.Id == dto.TargetId) return Ok();
    var moving = await Db.FunctionalCases.FirstOrDefaultAsync(c => c.Id == dto.Id && !c.Deleted);
    var target = await Db.FunctionalCases.FirstOrDefaultAsync(c => c.Id == dto.TargetId && !c.Deleted);
    if (moving == null || target == null) return Missing("case.notFound", "Case does not exist.");
    // 列表按 Pos 降序：放在目标"之后" = Pos 比目标小、比下一条大
    var next = dto.After
      ? await Db.FunctionalCases.Where(c => !c.Deleted && c.Id != moving.Id && (c.Pos < target.Pos || (c.Pos == target.Pos && c.Num < target.Num))).OrderByDescending(c => c.Pos).ThenByDescending(c => c.Num).FirstOrDefaultAsync()
      : await Db.FunctionalCases.Where(c => !c.Deleted && c.Id != moving.Id && (c.Pos > target.Pos || (c.Pos == target.Pos && c.Num > target.Num))).OrderBy(c => c.Pos).ThenBy(c => c.Num).FirstOrDefaultAsync();
    long pos;
    if (next == null) pos = dto.After ? target.Pos - PosStep : target.Pos + PosStep;
    else pos = (target.Pos + next.Pos) / 2;
    if (next != null && (pos == target.Pos || pos == next.Pos))
    {
      // 没有间隔了：按当前顺序重新编号后再放
      var all = await Db.FunctionalCases.Where(c => !c.Deleted && c.Id != moving.Id).OrderBy(c => c.Pos).ThenBy(c => c.Num).ToListAsync();
      long p = 0;
      foreach (var c in all) { p += PosStep; c.Pos = p; }
      pos = dto.After ? target.Pos - PosStep / 2 : target.Pos + PosStep / 2;
    }
    moving.Pos = pos;
    await Db.SaveChangesAsync();
    return Ok(new { pos });
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var c = await Db.FunctionalCases.FirstOrDefaultAsync(x => x.Id == id);
    if (c == null) return Missing("case.notFound", "Case does not exist.");
    var steps = await Db.CaseSteps.Where(s => s.CaseId == id).OrderBy(s => s.Num).Select(s => new { s.Num, s.Description, s.Expected }).ToListAsync();
    var paths = await ModulePathsAsync();
    var name = await DisplayNamesAsync(new[] { c.CreatedBy, c.UpdatedBy });
    var fieldValues = (await QaTemplateService.LoadValuesAsync(Db, "case", new[] { id })).GetValueOrDefault(id) ?? new();
    return Ok(new
    {
      c.TemplateId, fields = fieldValues.ToDictionary(kv => kv.Key.ToString(), kv => QaTemplateService.ParseJson(kv.Value)),
      attachments = await Db.QaAttachments.CountAsync(a => a.ResourceType == "case" && a.ResourceId == id),
      c.Id, c.Num, c.Name, c.ModuleId, modulePath = c.ModuleId != null ? paths.GetValueOrDefault(c.ModuleId.Value) : null, c.Priority, c.EditMode,
      c.Precondition, steps, c.TextDescription, c.TextExpected, c.Remark, tags = TagsOf(c.TagsJson), c.ReviewStatus, execResult = c.LastExecuteResult,
      c.Deleted, createdBy = name(c.CreatedBy), c.CreatedAt, updatedBy = name(c.UpdatedBy), c.UpdatedAt,
      counts = new
      {
        bugs = await Db.BugCases.CountAsync(b => b.CaseId == id),
        reviews = await Db.CaseReviewItems.CountAsync(i => i.CaseId == id),
        plans = await Db.PlanFunctionalCases.CountAsync(p => p.CaseId == id),
        comments = await Db.QaComments.CountAsync(x => x.ResourceType == "case" && x.ResourceId == id),
      },
    });
  }

  private async Task<IActionResult?> ValidateAsync(CaseDto d)
  {
    if (string.IsNullOrWhiteSpace(d.Name) || d.Name.Trim().Length > 255) return Invalid("case.nameRequired", "Case name is required (up to 255 characters).");
    if (!QaCodes.Priorities.Contains(d.Priority)) return Invalid("case.invalidPriority", "Priority must be one of P0-P3.");
    if (d.EditMode is not (QaCodes.EditStep or QaCodes.EditText)) return Invalid("case.invalidEditMode", "Edit mode must be STEP or TEXT.");
    if (d.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == d.ModuleId && m.Kind == ModuleKinds.Case)) return Invalid("case.moduleNotFound", "The module does not exist in this project.");
    return null;
  }

  private void Apply(FunctionalCase c, CaseDto d)
  {
    c.Name = d.Name.Trim(); c.ModuleId = d.ModuleId; c.Priority = d.Priority; c.EditMode = d.EditMode; c.Precondition = d.Precondition;
    c.TextDescription = d.TextDescription; c.TextExpected = d.TextExpected; c.Remark = d.Remark; c.TagsJson = TagsJson(d.Tags);
    c.UpdatedBy = CurrentUser; c.UpdatedAt = DateTime.UtcNow;
  }

  /// <summary>用例在未归档的评审里已有结论时，结论作废、状态改为重新提审，所有评审人重新评审。</summary>
  private async Task MarkReReviewAsync(FunctionalCase c)
  {
    var items = await (from i in Db.CaseReviewItems.Where(i => i.CaseId == c.Id && i.Status != QaCodes.UnReviewed && i.Status != QaCodes.ReReviewed)
                       join r in Db.CaseReviews.Where(r => r.Status != QaCodes.Archived) on i.ReviewId equals r.Id
                       select i).ToListAsync();
    if (items.Count == 0) return;
    var itemIds = items.Select(i => i.Id).ToList();
    foreach (var u in await Db.CaseReviewItemUsers.Where(u => itemIds.Contains(u.ItemId)).ToListAsync()) u.Status = QaCodes.UnReviewed;
    foreach (var i in items)
    {
      i.Status = QaCodes.ReReviewed;
      Db.CaseReviewHistories.Add(new CaseReviewHistory { ReviewId = i.ReviewId, CaseId = c.Id, UserId = CurrentUserId, Username = CurrentUser, Status = QaCodes.ReReviewed, Content = "auto: case changed" });
    }
    c.ReviewStatus = QaCodes.ReReviewed;
  }

  private async Task SaveStepsAsync(int caseId, List<StepDto>? steps)
  {
    Db.CaseSteps.RemoveRange(await Db.CaseSteps.Where(s => s.CaseId == caseId).ToListAsync());
    var n = 0;
    foreach (var s in (steps ?? new()).Where(s => !string.IsNullOrWhiteSpace(s.Description) || !string.IsNullOrWhiteSpace(s.Expected)))
      Db.CaseSteps.Add(new CaseStep { CaseId = caseId, Num = ++n, Description = s.Description, Expected = s.Expected });
  }

  /// <summary>按模板校验自定义字段。返回 (模板 ID, 字段值) 或错误。</summary>
  private async Task<(int templateId, Dictionary<int, string?> values, IActionResult? error)> FieldsAsync(CaseDto dto, bool isCreate)
  {
    var owner = await QaTemplateService.OwnerForProjectAsync(Db, Db.CurrentProjectId, TemplateScenes.Case);
    var template = await QaTemplateService.ResolveAsync(Db, owner, TemplateScenes.Case, dto.TemplateId);
    var (values, error, field) = QaTemplateService.Validate(template, dto.Fields, await ProjectMemberIdsAsync(), isCreate);
    return error == null ? (template.Id, values, null) : (template.Id, values, ApiError.BadRequest(error, $"Invalid value for field '{field}'.", new { field }));
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] CaseDto dto)
  {
    var err = await ValidateAsync(dto); if (err != null) return err;
    var (templateId, values, fieldErr) = await FieldsAsync(dto, true); if (fieldErr != null) return fieldErr;
    var c = new FunctionalCase { Num = await NextNumAsync(Db.FunctionalCases.Select(x => x.Num)), Pos = await NextPosAsync(), CreatedBy = CurrentUser };
    Apply(c, dto);
    c.TemplateId = templateId;
    Db.FunctionalCases.Add(c);
    await Db.SaveChangesAsync();
    await SaveStepsAsync(c.Id, dto.Steps);
    await QaTemplateService.SaveValuesAsync(Db, "case", c.Id, values);
    Log("case", c.Id, "create");
    await Db.SaveChangesAsync();
    return Ok(new { c.Id, c.Num });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] CaseDto dto)
  {
    var c = await Db.FunctionalCases.FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (c == null) return Missing("case.notFound", "Case does not exist.");
    var err = await ValidateAsync(dto); if (err != null) return err;
    var (templateId, values, fieldErr) = await FieldsAsync(dto, false); if (fieldErr != null) return fieldErr;
    c.TemplateId = templateId;
    await QaTemplateService.SaveValuesAsync(Db, "case", id, values);
    var changes = new List<string>();
    if (c.Name != dto.Name.Trim()) changes.Add("name");
    if (c.Priority != dto.Priority) changes.Add($"priority={dto.Priority}");
    if (c.ModuleId != dto.ModuleId) changes.Add("module");
    // 应用设置"重新提审"：评审中的用例改了名称或步骤，自动切换为重新提审（基线规则）
    var oldSteps = await Db.CaseSteps.Where(s => s.CaseId == id).OrderBy(s => s.Num).Select(s => (s.Description ?? "") + "\u0001" + (s.Expected ?? "")).ToListAsync();
    var newSteps = (dto.Steps ?? new()).Where(s => !string.IsNullOrWhiteSpace(s.Description) || !string.IsNullOrWhiteSpace(s.Expected)).Select(s => (s.Description ?? "") + "\u0001" + (s.Expected ?? "")).ToList();
    var contentChanged = c.Name != dto.Name.Trim() || !oldSteps.SequenceEqual(newSteps) || c.TextDescription != dto.TextDescription || c.TextExpected != dto.TextExpected;
    Apply(c, dto);
    await SaveStepsAsync(id, dto.Steps);
    if (contentChanged && await ProjectAppSettings.IsOnAsync(Db, Db.CurrentProjectId, AppSettingKeys.CaseReReview)) await MarkReReviewAsync(c);
    Log("case", id, "update", changes.Count > 0 ? string.Join("; ", changes) : null);
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPost("{id:int}/copy")]
  [RequirePermission("case:add")]
  public async Task<IActionResult> Copy(int id)
  {
    var src = await Db.FunctionalCases.FirstOrDefaultAsync(x => x.Id == id);
    if (src == null) return Missing("case.notFound", "Case does not exist.");
    var c = new FunctionalCase
    {
      Num = await NextNumAsync(Db.FunctionalCases.Select(x => x.Num)), Pos = await NextPosAsync(), Name = ("copy_" + src.Name)[..Math.Min(255, src.Name.Length + 5)], ModuleId = src.ModuleId,
      Priority = src.Priority, EditMode = src.EditMode, Precondition = src.Precondition, TextDescription = src.TextDescription, TextExpected = src.TextExpected,
      Remark = src.Remark, TagsJson = src.TagsJson, TemplateId = src.TemplateId, CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
    };
    Db.FunctionalCases.Add(c);
    await Db.SaveChangesAsync();
    foreach (var s in await Db.CaseSteps.Where(s => s.CaseId == id).OrderBy(s => s.Num).ToListAsync())
      Db.CaseSteps.Add(new CaseStep { CaseId = c.Id, Num = s.Num, Description = s.Description, Expected = s.Expected });
    foreach (var v in await Db.QaFieldValues.Where(v => v.ResourceType == "case" && v.ResourceId == id).ToListAsync())
      Db.QaFieldValues.Add(new QaFieldValue { ResourceType = "case", ResourceId = c.Id, FieldId = v.FieldId, Value = v.Value });
    Log("case", c.Id, "create", $"copied from {src.Num}");
    await Db.SaveChangesAsync();
    return Ok(new { c.Id, c.Num });
  }

  // ---- 删除与回收站 ----

  private async Task<int> MoveToTrashAsync(IEnumerable<int> ids)
  {
    var list = await Db.FunctionalCases.Where(c => ids.Contains(c.Id) && !c.Deleted).ToListAsync();
    foreach (var c in list) { c.Deleted = true; c.DeletedAt = DateTime.UtcNow; c.DeletedBy = CurrentUser; Log("case", c.Id, "delete"); }
    await Db.SaveChangesAsync();
    return list.Count;
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id) => Ok(new { deleted = await MoveToTrashAsync(new[] { id }) });

  [HttpPost("batch-delete")]
  [RequirePermission("case:delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto) => Ok(new { deleted = await MoveToTrashAsync(dto.Ids) });

  [HttpPost("batch-move")]
  [RequirePermission("case:update")]
  public async Task<IActionResult> BatchMove([FromBody] MoveDto dto)
  {
    if (dto.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == dto.ModuleId && m.Kind == ModuleKinds.Case)) return Invalid("case.moduleNotFound", "The module does not exist in this project.");
    var list = await Db.FunctionalCases.Where(c => dto.Ids.Contains(c.Id) && !c.Deleted).ToListAsync();
    foreach (var c in list) { c.ModuleId = dto.ModuleId; c.UpdatedBy = CurrentUser; c.UpdatedAt = DateTime.UtcNow; Log("case", c.Id, "update", "module"); }
    await Db.SaveChangesAsync();
    return Ok(new { moved = list.Count });
  }

  public class BatchEditDto
  {
    public List<int> Ids { get; set; } = new();
    /// <summary>priority / tags / field</summary>
    public string Attr { get; set; } = string.Empty;
    public string? Priority { get; set; }
    /// <summary>标签：update 替换 / append 追加 / clear 清空</summary>
    public string? TagMode { get; set; }
    public List<string>? Tags { get; set; }
    public int? FieldId { get; set; }
    public System.Text.Json.JsonElement? Value { get; set; }
  }

  /// <summary>批量编辑一个属性（基线"批量编辑"：用例等级 / 标签 / 模板字段）。</summary>
  [HttpPost("batch-edit")]
  [RequirePermission("case:update")]
  public async Task<IActionResult> BatchEdit([FromBody] BatchEditDto dto)
  {
    var list = await Db.FunctionalCases.Where(c => dto.Ids.Contains(c.Id) && !c.Deleted).ToListAsync();
    switch (dto.Attr)
    {
      case "priority":
        var priority = dto.Priority?.Trim().ToUpperInvariant() ?? "";
        if (!QaCodes.Priorities.Contains(priority)) return Invalid("case.invalidPriority", "Invalid case level.");
        foreach (var c in list) { c.Priority = priority; Log("case", c.Id, "update", $"priority={priority}"); }
        break;
      case "tags":
        var tags = (dto.Tags ?? new()).Select(t => t.Trim()).Where(t => t.Length > 0).Distinct().ToList();
        if (dto.TagMode != "clear" && tags.Count == 0) return Invalid("case.tagsRequired", "Enter at least one tag.");
        foreach (var c in list)
        {
          var merged = dto.TagMode switch { "clear" => new List<string>(), "append" => TagsOf(c.TagsJson).Concat(tags).Distinct().ToList(), _ => tags };
          if (merged.Count > 15) return Invalid("case.tooManyTags", "A case can have at most 15 tags.");
          c.TagsJson = TagsJson(merged); Log("case", c.Id, "update", "tags");
        }
        break;
      case "field":
        var owner = await QaTemplateService.OwnerForProjectAsync(Db, Db.CurrentProjectId, TemplateScenes.Case);
        var members = await ProjectMemberIdsAsync();
        foreach (var c in list)
        {
          var template = await QaTemplateService.ResolveAsync(Db, owner, TemplateScenes.Case, c.TemplateId);
          var field = template.Fields.FirstOrDefault(f => f.Id == dto.FieldId);
          if (field == null) continue; // 该用例的模板没有这个字段
          var input = new Dictionary<string, System.Text.Json.JsonElement>();
          if (dto.Value != null) input[field.Id.ToString()] = dto.Value.Value;
          var (values, err, fname) = QaTemplateService.Validate(template with { Fields = new() { field } }, input, members, false);
          if (err != null) return ApiError.BadRequest(err, $"Invalid value for field '{fname}'.", new { field = fname });
          var current = (await QaTemplateService.LoadValuesAsync(Db, "case", new[] { c.Id })).GetValueOrDefault(c.Id) ?? new();
          current[field.Id] = values[field.Id];
          await QaTemplateService.SaveValuesAsync(Db, "case", c.Id, current);
          Log("case", c.Id, "update", field.Name);
        }
        break;
      default:
        return Invalid("case.invalidAttr", "Unknown attribute.");
    }
    foreach (var c in list) { c.UpdatedBy = CurrentUser; c.UpdatedAt = DateTime.UtcNow; }
    await Db.SaveChangesAsync();
    return Ok(new { updated = list.Count });
  }

  /// <summary>批量复制到模块（基线"复制到"）：名称、步骤、字段值、标签一起复制，名称不加前缀。</summary>
  [HttpPost("batch-copy")]
  [RequirePermission("case:add")]
  public async Task<IActionResult> BatchCopy([FromBody] MoveDto dto)
  {
    if (dto.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == dto.ModuleId && m.Kind == ModuleKinds.Case)) return Invalid("case.moduleNotFound", "The module does not exist in this project.");
    var sources = await Db.FunctionalCases.Where(c => dto.Ids.Contains(c.Id) && !c.Deleted).OrderBy(c => c.Pos).ToListAsync();
    var num = await NextNumAsync(Db.FunctionalCases.Select(x => x.Num));
    var pos = await NextPosAsync();
    foreach (var src in sources)
    {
      var c = new FunctionalCase
      {
        Num = num++, Pos = pos, Name = src.Name, ModuleId = dto.ModuleId, Priority = src.Priority, EditMode = src.EditMode, Precondition = src.Precondition,
        TextDescription = src.TextDescription, TextExpected = src.TextExpected, Remark = src.Remark, TagsJson = src.TagsJson, TemplateId = src.TemplateId,
        CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
      };
      pos += PosStep;
      Db.FunctionalCases.Add(c);
      await Db.SaveChangesAsync();
      foreach (var s in await Db.CaseSteps.Where(s => s.CaseId == src.Id).OrderBy(s => s.Num).ToListAsync())
        Db.CaseSteps.Add(new CaseStep { CaseId = c.Id, Num = s.Num, Description = s.Description, Expected = s.Expected });
      foreach (var v in await Db.QaFieldValues.Where(v => v.ResourceType == "case" && v.ResourceId == src.Id).ToListAsync())
        Db.QaFieldValues.Add(new QaFieldValue { ResourceType = "case", ResourceId = c.Id, FieldId = v.FieldId, Value = v.Value });
      Log("case", c.Id, "create", $"copied from {src.Num}");
    }
    await Db.SaveChangesAsync();
    return Ok(new { copied = sources.Count });
  }

  /// <summary>从回收站恢复；原模块已不存在时归入未规划。</summary>
  [HttpPost("batch-restore")]
  [RequirePermission("case:delete")]
  public async Task<IActionResult> BatchRestore([FromBody] IdsDto dto)
  {
    var moduleIds = (await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).Select(m => m.Id).ToListAsync()).ToHashSet();
    var list = await Db.FunctionalCases.Where(c => dto.Ids.Contains(c.Id) && c.Deleted).ToListAsync();
    foreach (var c in list)
    {
      c.Deleted = false; c.DeletedAt = null; c.DeletedBy = null;
      if (c.ModuleId != null && !moduleIds.Contains(c.ModuleId.Value)) c.ModuleId = null;
      Log("case", c.Id, "restore");
    }
    await Db.SaveChangesAsync();
    return Ok(new { restored = list.Count });
  }

  /// <summary>彻底删除（只对回收站里的用例）：连同步骤、评论、评审与计划关联。</summary>
  [HttpPost("batch-delete-permanently")]
  [RequirePermission("case:delete")]
  public async Task<IActionResult> BatchDeletePermanently([FromBody] IdsDto dto)
  {
    var ids = await Db.FunctionalCases.Where(c => dto.Ids.Contains(c.Id) && c.Deleted).Select(c => c.Id).ToListAsync();
    if (ids.Count == 0) return Ok(new { deleted = 0 });
    var itemIds = await Db.CaseReviewItems.Where(i => ids.Contains(i.CaseId)).Select(i => i.Id).ToListAsync();
    await Db.CaseReviewItemUsers.Where(u => itemIds.Contains(u.ItemId)).ExecuteDeleteAsync();
    await Db.CaseReviewItems.Where(i => ids.Contains(i.CaseId)).ExecuteDeleteAsync();
    await Db.CaseReviewHistories.Where(h => ids.Contains(h.CaseId)).ExecuteDeleteAsync();
    await Db.PlanCaseExecutions.Where(e => ids.Contains(e.CaseId)).ExecuteDeleteAsync();
    await Db.PlanFunctionalCases.Where(p => ids.Contains(p.CaseId)).ExecuteDeleteAsync();
    await Db.BugCases.Where(b => ids.Contains(b.CaseId)).ExecuteDeleteAsync();
    await Db.CaseSteps.Where(s => ids.Contains(s.CaseId)).ExecuteDeleteAsync();
    await Db.QaFieldValues.Where(v => v.ResourceType == "case" && ids.Contains(v.ResourceId)).ExecuteDeleteAsync();
    await AttachmentStore.DeleteForAsync(Db, HttpContext.RequestServices.GetRequiredService<AttachmentStore>(), "case", ids);
    await Db.QaComments.Where(c => c.ResourceType == "case" && ids.Contains(c.ResourceId)).ExecuteDeleteAsync();
    await Db.OperationHistories.Where(h => h.ResourceType == "case" && ids.Contains(h.ResourceId)).ExecuteDeleteAsync();
    await Db.FunctionalCases.Where(c => ids.Contains(c.Id)).ExecuteDeleteAsync();
    return Ok(new { deleted = ids.Count });
  }

  // ---- 详情页签 ----

  [HttpGet("{id:int}/bugs")]
  public async Task<IActionResult> Bugs(int id)
  {
    var rows = await (from r in Db.BugCases.Where(r => r.CaseId == id)
                      join b in Db.Bugs.Where(b => !b.Deleted) on r.BugId equals b.Id
                      orderby b.Num descending
                      select new { b.Id, b.Num, b.Title, b.Status, b.Severity, b.HandlerId, r.PlanId, b.CreatedAt }).ToListAsync();
    var names = await UserNamesAsync(rows.Where(r => r.HandlerId != null).Select(r => r.HandlerId!.Value));
    return Ok(rows.Select(r => new { r.Id, r.Num, r.Title, r.Status, r.Severity, handlerName = r.HandlerId != null ? names.GetValueOrDefault(r.HandlerId.Value) : null, r.PlanId, r.CreatedAt }));
  }

  [HttpGet("{id:int}/reviews")]
  public async Task<IActionResult> Reviews(int id)
  {
    var items = await (from i in Db.CaseReviewItems.Where(i => i.CaseId == id)
                       join r in Db.CaseReviews on i.ReviewId equals r.Id
                       orderby r.Id descending
                       select new { reviewId = r.Id, r.Num, r.Name, reviewStatus = r.Status, i.Status }).ToListAsync();
    var history = await Db.CaseReviewHistories.Where(h => h.CaseId == id).OrderByDescending(h => h.Id).ToListAsync();
    var names = await UserNamesAsync(history.Select(h => h.UserId));
    return Ok(new { items, history = history.Select(h => new { h.ReviewId, username = names.GetValueOrDefault(h.UserId, h.Username ?? ""), h.Status, h.Content, h.CreatedAt }) });
  }

  [HttpGet("{id:int}/executions")]
  public async Task<IActionResult> Executions(int id)
  {
    var rows = await (from e in Db.PlanCaseExecutions.Where(e => e.CaseId == id)
                      join p in Db.TestPlans on e.PlanId equals p.Id
                      orderby e.Id descending
                      select new { e.Id, planId = p.Id, planNum = p.Num, planName = p.Name, e.Result, e.Content, e.UserId, e.Executor, e.CreatedAt }).ToListAsync();
    var names = await UserNamesAsync(rows.Select(r => r.UserId));
    return Ok(rows.Select(r => new { r.Id, r.planId, r.planNum, r.planName, r.Result, r.Content, executor = names.GetValueOrDefault(r.UserId, r.Executor ?? ""), r.CreatedAt }));
  }

  [HttpGet("{id:int}/history")]
  public Task<IActionResult> History(int id) => HistoryOf("case", id);

  [HttpGet("{id:int}/comments")]
  public Task<IActionResult> Comments(int id) => CommentsOf("case", id);

  [HttpPost("{id:int}/comments")]
  [RequirePermission("case:comment")]
  public async Task<IActionResult> AddComment(int id, [FromBody] CommentDto dto)
  {
    if (!await Db.FunctionalCases.AnyAsync(c => c.Id == id)) return Missing("case.notFound", "Case does not exist.");
    return await AddCommentAsync("case", id, dto);
  }

  [HttpDelete("{id:int}/comments/{commentId:int}")]
  [RequirePermission("case:comment")]
  public Task<IActionResult> DeleteComment(int id, int commentId) => DeleteCommentAsync("case", id, commentId);

  // ---- 导入 / 导出 / 脑图保存（Excel、XMind 由前端解析成同一种结构） ----

  public class ImportCase
  {
    /// <summary>业务编号：有且存在时视为更新（覆盖模式）</summary>
    public int? Num { get; set; }
    public string Name { get; set; } = string.Empty;
    /// <summary>"/a/b"；空 = 未规划。不存在的模块会自动创建。</summary>
    public string? ModulePath { get; set; }
    public string? Priority { get; set; }
    public string? EditMode { get; set; }
    public string? Precondition { get; set; }
    public List<StepDto>? Steps { get; set; }
    public string? TextDescription { get; set; }
    public string? TextExpected { get; set; }
    public string? Remark { get; set; }
    public List<string>? Tags { get; set; }
    /// <summary>自定义字段：字段名 → 文本值</summary>
    public Dictionary<string, string>? Fields { get; set; }
  }
  private class InvalidModulePathException : Exception { }

  public class ImportDto
  {
    public List<ImportCase> Cases { get; set; } = new();
    /// <summary>编号已存在时：true 更新，false 跳过</summary>
    public bool Cover { get; set; }
  }

  /// <summary>按路径找模块，不存在则逐级创建。</summary>
  private async Task<int?> EnsureModulePathAsync(string? path, Dictionary<string, int> cache)
  {
    var trimmed = (path ?? "").Trim();
    if (trimmed.StartsWith('/')) trimmed = trimmed[1..];
    if (trimmed.EndsWith('/')) trimmed = trimmed[..^1];
    if (trimmed.Length == 0) return null;
    var parts = trimmed.Split('/', StringSplitOptions.TrimEntries).ToList();
    // 与基线一致：路径里有空段（如 /a//b）视为格式错误，不再悄悄忽略
    if (parts.Any(p => p.Length == 0)) throw new InvalidModulePathException();
    parts = parts.Select(p => p.Length > 100 ? p[..100] : p).ToList();
    int? parent = null; var key = "";
    foreach (var name in parts)
    {
      key += "/" + name;
      if (cache.TryGetValue(key, out var id)) { parent = id; continue; }
      var existing = await Db.ModuleNodes.FirstOrDefaultAsync(m => m.Kind == ModuleKinds.Case && m.ParentId == parent && m.Name == name);
      if (existing == null)
      {
        var pos = (await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case && m.ParentId == parent).MaxAsync(m => (int?)m.Pos) ?? 0) + 1;
        existing = new ModuleNode { Kind = ModuleKinds.Case, Name = name, ParentId = parent, Pos = pos };
        Db.ModuleNodes.Add(existing);
        await Db.SaveChangesAsync();
      }
      cache[key] = existing.Id; parent = existing.Id;
    }
    return parent;
  }

  /// <summary>只校验路径格式（不建模块），供"检查文件"使用；规则与 EnsureModulePathAsync 一致。</summary>
  private static bool ValidModulePath(string? path)
  {
    var trimmed = (path ?? "").Trim();
    if (trimmed.StartsWith('/')) trimmed = trimmed[1..];
    if (trimmed.EndsWith('/')) trimmed = trimmed[..^1];
    return trimmed.Length == 0 || trimmed.Split('/', StringSplitOptions.TrimEntries).All(p => p.Length > 0);
  }

  /// <param name="dryRun">true：只做与正式导入相同的校验，不写库（"检查文件"）。created / updated 为将要新建 / 更新的条数。</param>
  private async Task<object> ImportAsync(ImportDto dto, bool allowCreate, bool dryRun = false)
  {
    var owner = await QaTemplateService.OwnerForProjectAsync(Db, Db.CurrentProjectId, TemplateScenes.Case);
    var template = await QaTemplateService.ResolveAsync(Db, owner, TemplateScenes.Case, null);
    var members = await ProjectMemberIdsAsync();
    var memberByName = new Dictionary<string, int>();
    foreach (var u in await Db.Users.Where(u => members.Contains(u.Id)).ToListAsync())
    {
      memberByName[u.Username.ToLowerInvariant()] = u.Id;
      if (!string.IsNullOrWhiteSpace(u.Name)) memberByName.TryAdd(u.Name.Trim().ToLowerInvariant(), u.Id);
      // 基线模板要求人员字段填邮箱
      if (!string.IsNullOrWhiteSpace(u.Email)) memberByName.TryAdd(u.Email.Trim().ToLowerInvariant(), u.Id);
    }
    var cache = new Dictionary<string, int>();
    int created = 0, updated = 0, skipped = 0;
    var errors = new List<object>();
    var nextNum = await NextNumAsync(Db.FunctionalCases.Select(x => x.Num));
    var nextPos = await NextPosAsync();
    for (var i = 0; i < dto.Cases.Count; i++)
    {
      var ic = dto.Cases[i];
      var name = ic.Name?.Trim() ?? "";
      if (name.Length is 0 or > 255) { errors.Add(new { index = i, name, code = "case.nameRequired" }); continue; }
      var priority = string.IsNullOrWhiteSpace(ic.Priority) ? "P2" : ic.Priority.Trim().ToUpperInvariant();
      if (!QaCodes.Priorities.Contains(priority)) { errors.Add(new { index = i, name, code = "case.invalidPriority" }); continue; }
      if ((ic.Tags?.Count ?? 0) > 15) { errors.Add(new { index = i, name, code = "case.tooManyTags" }); continue; }

      FunctionalCase? c = ic.Num != null ? await Db.FunctionalCases.FirstOrDefaultAsync(x => x.Num == ic.Num && !x.Deleted) : null;
      if (c != null && !dto.Cover) { skipped++; continue; }
      if (c == null && !allowCreate) { errors.Add(new { index = i, name, code = "case.noAddPermission" }); continue; }

      // 字段：按名称匹配当前默认模板的字段，无法识别的值忽略
      var raw = new Dictionary<string, System.Text.Json.JsonElement>();
      foreach (var f in template.Fields)
        if (ic.Fields != null && ic.Fields.TryGetValue(f.Name, out var text))
        {
          var v = QaTemplateService.FromText(f, text, memberByName);
          if (v != null) raw[f.Id.ToString()] = v.Value;
        }
      // 更新已有用例：文件里没写的字段沿用原值（必填校验看合并后的结果）
      if (c != null)
        foreach (var (fid, json) in (await QaTemplateService.LoadValuesAsync(Db, "case", new[] { c.Id })).GetValueOrDefault(c.Id) ?? new())
          if (!raw.ContainsKey(fid.ToString()) && json != null)
            try { raw[fid.ToString()] = System.Text.Json.JsonDocument.Parse(json).RootElement.Clone(); } catch (System.Text.Json.JsonException) { }
      var (values, ferr, fname) = QaTemplateService.Validate(template, raw, members, c == null);
      if (ferr != null) { errors.Add(new { index = i, name, code = ferr, field = fname }); continue; }
      if (dryRun)
      {
        if (!ValidModulePath(ic.ModulePath)) errors.Add(new { index = i, name, code = "case.invalidModulePath" });
        else if (c == null) created++; else updated++;
        continue;
      }

      int? moduleId;
      try { moduleId = await EnsureModulePathAsync(ic.ModulePath, cache); }
      catch (InvalidModulePathException) { errors.Add(new { index = i, name, code = "case.invalidModulePath" }); continue; }
      var dtoCase = new CaseDto
      {
        Name = name, ModuleId = moduleId, Priority = priority, EditMode = ic.EditMode == QaCodes.EditText ? QaCodes.EditText : QaCodes.EditStep,
        Precondition = ic.Precondition, Steps = ic.Steps, TextDescription = ic.TextDescription, TextExpected = ic.TextExpected, Remark = ic.Remark, Tags = ic.Tags,
      };
      if (c == null)
      {
        c = new FunctionalCase { Num = nextNum++, Pos = nextPos, CreatedBy = CurrentUser, TemplateId = template.Id };
        nextPos += PosStep;
        Apply(c, dtoCase);
        Db.FunctionalCases.Add(c);
        await Db.SaveChangesAsync();
        Log("case", c.Id, "create", "import");
        created++;
      }
      else
      {
        Apply(c, dtoCase);
        Log("case", c.Id, "update", "import");
        updated++;
      }
      await SaveStepsAsync(c.Id, dtoCase.Steps);
      // 导入只覆盖文件里出现的字段，不清空其它已有值
      var existing = (await QaTemplateService.LoadValuesAsync(Db, "case", new[] { c.Id })).GetValueOrDefault(c.Id) ?? new();
      foreach (var (fid, json) in values) if (json != null || !existing.ContainsKey(fid)) existing[fid] = json;
      await QaTemplateService.SaveValuesAsync(Db, "case", c.Id, existing);
      await Db.SaveChangesAsync();
    }
    return new { created, updated, skipped, errors };
  }

  [HttpPost("import")]
  [RequirePermission("case:import")]
  public async Task<IActionResult> Import([FromBody] ImportDto dto)
  {
    if (dto.Cases.Count == 0) return Invalid("import.empty", "The file contains no cases.");
    if (dto.Cases.Count > 5000) return Invalid("import.tooMany", "At most 5000 cases can be imported at a time.");
    var can = await HttpContext.RequestServices.GetRequiredService<PlatformAccess>().ProjectPermissionsAsync(await Db.Projects.FirstAsync(p => p.Id == Db.CurrentProjectId));
    if (dto.Cover && can?.Contains("case:update") != true) return ApiError.Denied("case:update");
    return Ok(await ImportAsync(dto, can?.Contains("case:add") == true));
  }

  /// <summary>检查文件：与导入相同的校验但不写库。返回 created / updated（= 可导入的正确条数）、skipped、errors。</summary>
  [HttpPost("import/check")]
  [RequirePermission("case:import")]
  public async Task<IActionResult> ImportCheck([FromBody] ImportDto dto)
  {
    if (dto.Cases.Count == 0) return Invalid("import.empty", "The file contains no cases.");
    if (dto.Cases.Count > 5000) return Invalid("import.tooMany", "At most 5000 cases can be imported at a time.");
    var can = await HttpContext.RequestServices.GetRequiredService<PlatformAccess>().ProjectPermissionsAsync(await Db.Projects.FirstAsync(p => p.Id == Db.CurrentProjectId));
    if (dto.Cover && can?.Contains("case:update") != true) return ApiError.Denied("case:update");
    return Ok(await ImportAsync(dto, can?.Contains("case:add") == true, dryRun: true));
  }

  /// <summary>
  /// 脑图保存：脑图里的用例按编号更新、没有编号的新建；removedIds 为从脑图里删掉的用例，移入回收站。
  /// 需要 case:update；新建用例还需要 case:add，删除需要 case:delete。
  /// </summary>
  public class MinderDto { public List<ImportCase> Cases { get; set; } = new(); public List<int>? RemovedIds { get; set; } }

  [HttpPost("minder")]
  [RequirePermission("case:update")]
  public async Task<IActionResult> SaveMinder([FromBody] MinderDto dto)
  {
    var can = await HttpContext.RequestServices.GetRequiredService<PlatformAccess>().ProjectPermissionsAsync(await Db.Projects.FirstAsync(p => p.Id == Db.CurrentProjectId)) ?? new();
    if (dto.RemovedIds?.Count > 0 && !can.Contains("case:delete")) return ApiError.Denied("case:delete");
    var result = await ImportAsync(new ImportDto { Cases = dto.Cases, Cover = true }, can.Contains("case:add"));
    var removed = dto.RemovedIds?.Count > 0 ? await MoveToTrashAsync(dto.RemovedIds) : 0;
    return Ok(new { result, removed });
  }

  /// <summary>导出用的完整数据（步骤、模块路径、按名称的字段文本），前端据此生成 Excel / XMind。</summary>
  [HttpGet("export-data")]
  [RequirePermission("case:read")]
  public async Task<IActionResult> ExportData([FromQuery] CaseQuery q, [FromQuery] string? ids)
  {
    var query = await FilterAsync(q);
    var idList = (ids ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(s => int.TryParse(s, out var x) ? x : 0).Where(x => x > 0).ToList();
    if (idList.Count > 0) query = query.Where(c => idList.Contains(c.Id));
    var list = await query.OrderBy(c => c.ModuleId).ThenBy(c => c.Num).Take(5000).ToListAsync();
    var caseIds = list.Select(c => c.Id).ToList();
    var steps = (await Db.CaseSteps.Where(s => caseIds.Contains(s.CaseId)).OrderBy(s => s.Num).ToListAsync()).GroupBy(s => s.CaseId).ToDictionary(g => g.Key, g => g.ToList());
    var paths = await ModulePathsAsync();
    var owner = await QaTemplateService.OwnerForProjectAsync(Db, Db.CurrentProjectId, TemplateScenes.Case);
    var template = await QaTemplateService.ResolveAsync(Db, owner, TemplateScenes.Case, null);
    var values = await QaTemplateService.LoadValuesAsync(Db, "case", caseIds);
    var memberNames = await UserNamesAsync(await ProjectMemberIdsAsync());
    return Ok(new
    {
      fields = template.Fields.Select(f => f.Name),
      modules = paths.Values.OrderBy(p => p),
      cases = list.Select(c => new
      {
        c.Id, c.Num, c.Name, modulePath = c.ModuleId != null ? paths.GetValueOrDefault(c.ModuleId.Value) : null, c.Priority, c.EditMode, c.Precondition,
        steps = steps.GetValueOrDefault(c.Id)?.Select(s => new { s.Description, s.Expected }), c.TextDescription, c.TextExpected, c.Remark, tags = TagsOf(c.TagsJson),
        c.ReviewStatus, execResult = c.LastExecuteResult,
        fields = template.Fields.ToDictionary(f => f.Name, f => QaTemplateService.ToText(f, values.GetValueOrDefault(c.Id)?.GetValueOrDefault(f.Id), memberNames)),
      }),
    });
  }

  /// <summary>项目里用过的标签（供输入提示）。</summary>
  [HttpGet("tags")]
  public async Task<IActionResult> Tags()
  {
    var all = await Db.FunctionalCases.Where(c => c.TagsJson != null).Select(c => c.TagsJson).ToListAsync();
    return Ok(all.SelectMany(TagsOf).GroupBy(t => t).OrderByDescending(g => g.Count()).Select(g => g.Key).Take(100));
  }
}
