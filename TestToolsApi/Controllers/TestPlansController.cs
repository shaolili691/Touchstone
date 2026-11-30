using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 测试计划（design.md §8.3；基线 /test-plan）。功能用例在这里；接口用例 / 场景、测试规划、计划执行见 TestPlanApiController。
/// 计划组（Type = GROUP）只装计划，统计与状态由组内计划汇总；计划内的用例按测试集分组、按测试集顺序执行。
/// 状态：PREPARED → 首次执行 UNDERWAY（记实际开始）→ 全部执行完 COMPLETED（记实际结束）；ARCHIVED 由人工归档。
/// </summary>
[Route("api/v1/projects/{projectId:int}/test-plans")]
[ProjectScope(ProjectModules.Plan, "plan")]
public class TestPlansController : QaControllerBase
{
  public TestPlansController(AppDbContext db) : base(db) { }

  public class PlanQuery : PageQuery { public int? ModuleId { get; set; } public bool Unplanned { get; set; } public string? Status { get; set; } public string? Type { get; set; } }
  public class PlanDto
  {
    public string Name { get; set; } = string.Empty;
    public string Type { get; set; } = PlanTypes.Plan;
    public int? GroupId { get; set; }
    public int? ModuleId { get; set; }
    public List<string>? Tags { get; set; }
    public string? Description { get; set; }
    public DateTime? PlannedStart { get; set; }
    public DateTime? PlannedEnd { get; set; }
    public double PassThreshold { get; set; } = 100;
    public bool RepeatCase { get; set; }
  }
  public class CaseIdsDto { public List<int> CaseIds { get; set; } = new(); public int? CollectionId { get; set; } }
  public class StepResult { public int Num { get; set; } public string Result { get; set; } = QaCodes.Pending; public string? Actual { get; set; } }
  public class ExecuteDto { public string Result { get; set; } = string.Empty; public string? Content { get; set; } public List<StepResult>? StepResults { get; set; } }
  public class BatchExecuteDto { public List<int> CaseIds { get; set; } = new(); public string Result { get; set; } = string.Empty; public string? Content { get; set; } }
  public class AssignDto { public List<int> CaseIds { get; set; } = new(); public int? ExecutorId { get; set; } }
  public class PlanCaseQuery : PageQuery { public string? Result { get; set; } public bool Mine { get; set; } public int? CollectionId { get; set; } public int? ModuleId { get; set; } public bool Unplanned { get; set; } /** 返回包含该用例的那一页（用例执行页打开时定位） */ public int? LocateCaseId { get; set; } }
  public class CollectionDto { public string Name { get; set; } = string.Empty; public string? Type { get; set; } }
  public class ReportDto { public string? Name { get; set; } public JsonElement? Layout { get; set; } }
  public class OrderDto { public List<int> Ids { get; set; } = new(); }

  private static ObjectResult NotFoundPlan() => Missing("plan.notFound", "Test plan does not exist.");
  private static ObjectResult GroupHasNoCases() => ApiError.BadRequest("plan.groupNoCases", "A plan group contains plans, not cases.");

  private async Task<List<int>> SubtreeAsync(int rootId)
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Plan).Select(m => new { m.Id, m.ParentId }).ToListAsync();
    var result = new List<int> { rootId };
    for (var i = 0; i < result.Count; i++) result.AddRange(all.Where(m => m.ParentId == result[i]).Select(m => m.Id));
    return result;
  }

  private async Task<List<object>> RowsAsync(List<TestPlan> plans)
  {
    // 计划组：带上组内计划，统计按组内全部计划汇总
    var groupIds = plans.Where(p => p.Type == PlanTypes.Group).Select(p => p.Id).ToList();
    var children = groupIds.Count == 0 ? new List<TestPlan>() : await Db.TestPlans.Where(p => p.GroupId != null && groupIds.Contains(p.GroupId.Value)).OrderBy(p => p.Num).ToListAsync();
    var all = plans.Concat(children).ToList();
    var ids = all.Select(p => p.Id).ToList();
    var stats = await PlanService.CountsAsync(Db, ids);
    // 各类型的用例数（详情页按数量显示"功能用例 / 接口用例 / 场景用例"页签）
    var fn = await Db.PlanFunctionalCases.Where(t => ids.Contains(t.PlanId)).GroupBy(t => t.PlanId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var api = await Db.PlanApiCases.Where(t => ids.Contains(t.PlanId)).GroupBy(t => t.PlanId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var sc = await Db.PlanApiScenarios.Where(t => ids.Contains(t.PlanId)).GroupBy(t => t.PlanId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var running = await Db.PlanExecutions.Where(e => ids.Contains(e.PlanId) && e.Status == PlanExecutionStatus.Running).Select(e => e.PlanId).Distinct().ToListAsync();
    var bugPairs = await Db.BugCases.Where(b => b.PlanId != null && ids.Contains(b.PlanId.Value)).Select(b => new { PlanId = b.PlanId!.Value, b.BugId }).Distinct().ToListAsync();
    var modules = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Plan).ToDictionaryAsync(m => m.Id, m => m.Name);
    var name = await DisplayNamesAsync(all.Select(p => p.CreatedBy));

    object Row(TestPlan p)
    {
      var kids = p.Type == PlanTypes.Group ? children.Where(c => c.GroupId == p.Id).ToList() : new List<TestPlan>();
      var sources = p.Type == PlanTypes.Group ? kids.Select(k => k.Id).ToList() : new List<int> { p.Id };
      var s = sources.Select(id => stats.GetValueOrDefault(id)).Where(x => x != null).Aggregate(new PlanService.Counts(0, 0, 0, 0, 0),
        (a, b) => new PlanService.Counts(a.Total + b!.Total, a.Success + b.Success, a.Error + b.Error, a.Blocked + b.Blocked, a.Done + b.Done));
      int Sum(Dictionary<int, int> d) => sources.Sum(id => d.GetValueOrDefault(id));
      return new
      {
        p.Id, p.Num, p.Name, p.Type, p.GroupId, p.Status, p.ModuleId, moduleName = p.ModuleId != null ? modules.GetValueOrDefault(p.ModuleId.Value) : null,
        tags = TagsOf(p.TagsJson), p.Description, p.PlannedStart, p.PlannedEnd, p.ActualStart, p.ActualEnd, p.PassThreshold, createdBy = name(p.CreatedBy), p.CreatedAt,
        caseCount = s.Total, successCount = s.Success, errorCount = s.Error, blockedCount = s.Blocked, pendingCount = s.Total - s.Done, executedCount = s.Done,
        passRate = s.Total == 0 ? 0 : Math.Round(100.0 * s.Success / s.Total, 2),
        executeRate = s.Total == 0 ? 0 : Math.Round(100.0 * s.Done / s.Total, 2),
        bugCount = bugPairs.Where(b => sources.Contains(b.PlanId)).Select(b => b.BugId).Distinct().Count(),
        planCount = kids.Count, p.RepeatCase,
        functionalCount = Sum(fn), apiCaseCount = Sum(api), apiScenarioCount = Sum(sc), running = sources.Any(running.Contains),
        children = p.Type == PlanTypes.Group ? kids.Select(Row).ToList() : null,
      };
    }
    return plans.Select(Row).ToList();
  }

  /// <summary>列表只列顶层（计划组 + 不在组里的计划），组内计划作为 children 返回。</summary>
  [HttpGet]
  public async Task<IActionResult> List([FromQuery] PlanQuery q)
  {
    var query = Db.TestPlans.Where(p => p.GroupId == null);
    if (!string.IsNullOrWhiteSpace(q.Keyword))
    {
      var kw = q.Keyword.Trim();
      var groupsWithMatch = Db.TestPlans.Where(c => c.GroupId != null && (c.Name.Contains(kw) || c.Num.ToString() == kw)).Select(c => c.GroupId!.Value);
      query = query.Where(p => p.Name.Contains(kw) || p.Num.ToString() == kw || groupsWithMatch.Contains(p.Id));
    }
    if (!string.IsNullOrEmpty(q.Status)) query = query.Where(p => p.Status == q.Status);
    else query = query.Where(p => p.Status != QaCodes.Archived);
    if (!string.IsNullOrEmpty(q.Type)) query = query.Where(p => p.Type == q.Type);
    if (q.Unplanned) query = query.Where(p => p.ModuleId == null);
    else if (q.ModuleId != null) { var ids = await SubtreeAsync(q.ModuleId.Value); query = query.Where(p => p.ModuleId != null && ids.Contains(p.ModuleId.Value)); }
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    return Ok(new { total, items = await RowsAsync(await query.OrderByDescending(p => p.Num).Skip(skip).Take(take).ToListAsync()) });
  }

  /// <summary>计划组选项（新建 / 编辑计划时选择所属组）。</summary>
  [HttpGet("groups")]
  public async Task<IActionResult> Groups() =>
    Ok(await Db.TestPlans.Where(p => p.Type == PlanTypes.Group && p.Status != QaCodes.Archived).OrderByDescending(p => p.Num).Select(p => new { p.Id, p.Num, p.Name }).ToListAsync());

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    var row = (await RowsAsync(new List<TestPlan> { p }))[0];
    var group = p.GroupId != null ? await Db.TestPlans.Where(g => g.Id == p.GroupId).Select(g => new { g.Id, g.Num, g.Name }).FirstOrDefaultAsync() : null;
    return Ok(new { plan = row, group });
  }

  private async Task<IActionResult?> ValidateAsync(PlanDto d, int? selfId)
  {
    if (string.IsNullOrWhiteSpace(d.Name) || d.Name.Trim().Length > 200) return Invalid("plan.nameRequired", "Plan name is required (up to 200 characters).");
    if (d.Type is not (PlanTypes.Plan or PlanTypes.Group)) return Invalid("plan.invalidType", "Invalid plan type.");
    if (d.Type == PlanTypes.Group && d.GroupId != null) return Invalid("plan.groupInGroup", "A plan group cannot be put into another group.");
    if (d.GroupId != null && !await Db.TestPlans.AnyAsync(g => g.Id == d.GroupId && g.Type == PlanTypes.Group && g.Id != selfId && g.Status != QaCodes.Archived))
      return Invalid("plan.groupNotFound", "The plan group does not exist.");
    if (d.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == d.ModuleId && m.Kind == ModuleKinds.Plan)) return Invalid("plan.moduleNotFound", "The module does not exist in this project.");
    if (d.PlannedStart != null && d.PlannedEnd != null && d.PlannedEnd < d.PlannedStart) return Invalid("plan.invalidPeriod", "The end time must be after the start time.");
    if (d.PassThreshold is < 0 or > 100) return Invalid("plan.invalidThreshold", "Pass threshold must be between 0 and 100.");
    return null;
  }

  private static void Apply(TestPlan p, PlanDto d)
  {
    p.Name = d.Name.Trim(); p.ModuleId = d.ModuleId; p.TagsJson = TagsJson(d.Tags); p.Description = d.Description; p.GroupId = d.GroupId;
    p.PlannedStart = d.PlannedStart; p.PlannedEnd = d.PlannedEnd; p.PassThreshold = d.PassThreshold; p.RepeatCase = d.RepeatCase; p.UpdatedAt = DateTime.UtcNow;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] PlanDto dto)
  {
    var err = await ValidateAsync(dto, null); if (err != null) return err;
    var p = new TestPlan { Num = await NextNumAsync(Db.TestPlans.Select(x => x.Num)), Type = dto.Type, CreatedBy = CurrentUser };
    Apply(p, dto);
    Db.TestPlans.Add(p);
    await Db.SaveChangesAsync();
    // 测试规划的三个分支各有一个默认测试点（名称为空 = 显示"基本功能点"）
    if (p.Type == PlanTypes.Plan)
      foreach (var t in PlanCaseTypes.All) Db.PlanCollections.Add(new PlanCollection { PlanId = p.Id, Type = t, Name = "", Pos = 1 });
    Log("plan", p.Id, "create");
    await Db.SaveChangesAsync();
    if (p.GroupId != null) await RefreshGroupStatusAsync(p.GroupId.Value);
    return Ok(new { p.Id, p.Num });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] PlanDto dto)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    if (p.Status == QaCodes.Archived) return Invalid("plan.archived", "An archived plan cannot be changed.");
    dto.Type = p.Type; // 类型创建后不变
    var err = await ValidateAsync(dto, id); if (err != null) return err;
    var oldGroup = p.GroupId;
    Apply(p, dto);
    Log("plan", id, "update");
    await Db.SaveChangesAsync();
    if (oldGroup != null) await RefreshGroupStatusAsync(oldGroup.Value);
    if (p.GroupId != null && p.GroupId != oldGroup) await RefreshGroupStatusAsync(p.GroupId.Value);
    return Ok();
  }

  private async Task DeletePlanDataAsync(int id)
  {
    var reportIds = await Db.TestPlanReports.Where(r => r.PlanId == id).Select(r => r.Id).ToListAsync();
    await Db.TestPlanReportCases.Where(r => reportIds.Contains(r.ReportId)).ExecuteDeleteAsync();
    await Db.TestPlanReportApiItems.Where(r => reportIds.Contains(r.ReportId)).ExecuteDeleteAsync();
    await Db.TestPlanReports.Where(r => r.PlanId == id).ExecuteDeleteAsync();
    await Db.PlanApiCases.Where(c => c.PlanId == id).ExecuteDeleteAsync();
    await Db.PlanApiScenarios.Where(c => c.PlanId == id).ExecuteDeleteAsync();
    await Db.PlanExecutions.Where(c => c.PlanId == id).ExecuteDeleteAsync();
    await Db.PlanCaseExecutions.Where(e => e.PlanId == id).ExecuteDeleteAsync();
    await Db.PlanFunctionalCases.Where(c => c.PlanId == id).ExecuteDeleteAsync();
    await Db.PlanCollections.Where(c => c.PlanId == id).ExecuteDeleteAsync();
    await Db.BugCases.Where(b => b.PlanId == id).ExecuteUpdateAsync(s => s.SetProperty(b => b.PlanId, (int?)null));
  }

  /// <summary>删除计划；删除计划组时组内计划移出组（不删除）。</summary>
  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    await DeletePlanDataAsync(id);
    if (p.Type == PlanTypes.Group) await Db.TestPlans.Where(c => c.GroupId == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.GroupId, (int?)null));
    var group = p.GroupId;
    Db.TestPlans.Remove(p);
    await Db.SaveChangesAsync();
    if (group != null) await RefreshGroupStatusAsync(group.Value);
    return Ok();
  }

  /// <summary>复制计划：基本信息、测试集与关联的用例（执行结果清空）。计划组不复制。</summary>
  [HttpPost("{id:int}/copy")]
  [RequirePermission("plan:add")]
  public async Task<IActionResult> Copy(int id)
  {
    var src = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (src == null) return NotFoundPlan();
    if (src.Type == PlanTypes.Group) return Invalid("plan.groupNoCopy", "A plan group cannot be copied.");
    var p = new TestPlan
    {
      Num = await NextNumAsync(Db.TestPlans.Select(x => x.Num)), Name = ("copy_" + src.Name)[..Math.Min(200, src.Name.Length + 5)], ModuleId = src.ModuleId, GroupId = src.GroupId,
      TagsJson = src.TagsJson, Description = src.Description, PlannedStart = src.PlannedStart, PlannedEnd = src.PlannedEnd, PassThreshold = src.PassThreshold, CreatedBy = CurrentUser,
      RepeatCase = src.RepeatCase, RunConfigJson = src.RunConfigJson,
    };
    Db.TestPlans.Add(p);
    await Db.SaveChangesAsync();
    var map = new Dictionary<int, int>();
    foreach (var c in await Db.PlanCollections.Where(c => c.PlanId == id).OrderBy(c => c.Pos).ToListAsync())
    {
      var copy = new PlanCollection
      {
        PlanId = p.Id, Type = c.Type, Name = c.Name, Pos = c.Pos, Extended = c.Extended, EnvironmentId = c.EnvironmentId, ExecuteMethod = c.ExecuteMethod,
        StopOnFail = c.StopOnFail, RetryOnFail = c.RetryOnFail, RetryTimes = c.RetryTimes, RetryInterval = c.RetryInterval, ResourcePoolId = c.ResourcePoolId,
      };
      Db.PlanCollections.Add(copy);
      await Db.SaveChangesAsync();
      map[c.Id] = copy.Id;
    }
    foreach (var c in await Db.PlanFunctionalCases.Where(c => c.PlanId == id).OrderBy(c => c.Pos).ToListAsync())
      Db.PlanFunctionalCases.Add(new PlanFunctionalCase { PlanId = p.Id, CaseId = c.CaseId, ExecutorId = c.ExecutorId, Pos = c.Pos, CollectionId = c.CollectionId != null ? map.GetValueOrDefault(c.CollectionId.Value) : null });
    foreach (var c in await Db.PlanApiCases.Where(c => c.PlanId == id).OrderBy(c => c.Pos).ToListAsync())
      if (map.TryGetValue(c.CollectionId, out var to)) Db.PlanApiCases.Add(new PlanApiCase { PlanId = p.Id, CollectionId = to, ApiCaseId = c.ApiCaseId, ExecutorId = c.ExecutorId, Pos = c.Pos });
    foreach (var c in await Db.PlanApiScenarios.Where(c => c.PlanId == id).OrderBy(c => c.Pos).ToListAsync())
      if (map.TryGetValue(c.CollectionId, out var to)) Db.PlanApiScenarios.Add(new PlanApiScenario { PlanId = p.Id, CollectionId = to, ScenarioId = c.ScenarioId, ExecutorId = c.ExecutorId, Pos = c.Pos });
    Log("plan", p.Id, "create", $"copied from {src.Num}");
    await Db.SaveChangesAsync();
    return Ok(new { p.Id, p.Num });
  }

  [HttpPost("{id:int}/archive")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> Archive(int id)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    p.Status = QaCodes.Archived; p.UpdatedAt = DateTime.UtcNow;
    // 归档计划组时组内计划一并归档
    if (p.Type == PlanTypes.Group)
      foreach (var c in await Db.TestPlans.Where(c => c.GroupId == id).ToListAsync()) c.Status = QaCodes.Archived;
    Log("plan", id, "status", QaCodes.Archived);
    await Db.SaveChangesAsync();
    return Ok();
  }

  // ---- 测试集 ----

  /// <summary>计划某个分支（类型）下的测试点，按顺序；该分支还没有测试点时补一个默认的。</summary>
  public static async Task<List<PlanCollection>> CollectionsOfAsync(AppDbContext db, int planId, string type)
  {
    var list = await db.PlanCollections.Where(c => c.PlanId == planId && c.Type == type).OrderBy(c => c.Pos).ThenBy(c => c.Id).ToListAsync();
    if (list.Count == 0)
    {
      var c = new PlanCollection { PlanId = planId, Type = type, Name = "", Pos = 1 };
      db.PlanCollections.Add(c);
      await db.SaveChangesAsync();
      list.Add(c);
    }
    return list;
  }

  private async Task<List<PlanCollection>> CollectionsOfAsync(int planId, string type = PlanCaseTypes.Functional)
  {
    var list = await Db.PlanCollections.Where(c => c.PlanId == planId && c.Type == type).OrderBy(c => c.Pos).ThenBy(c => c.Id).ToListAsync();
    if (list.Count == 0)
    {
      var c = new PlanCollection { PlanId = planId, Type = type, Name = "", Pos = 1 };
      Db.PlanCollections.Add(c);
      await Db.SaveChangesAsync();
      list.Add(c);
    }
    return list;
  }

  private static string TypeOf(string? type) => type != null && PlanCaseTypes.All.Contains(type) ? type : PlanCaseTypes.Functional;

  /// <summary>某个分支（?type=FUNCTIONAL / API / SCENARIO，默认功能用例）的测试点及其用例统计。</summary>
  [HttpGet("{id:int}/collections")]
  public async Task<IActionResult> Collections(int id, [FromQuery] string? type)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    if (p.Type == PlanTypes.Group) return GroupHasNoCases();
    type = TypeOf(type);
    var list = await CollectionsOfAsync(id, type);
    var first = list[0].Id;
    var rows = type == PlanCaseTypes.Functional
      ? await Db.PlanFunctionalCases.Where(t => t.PlanId == id).Select(t => new { C = t.CollectionId ?? first, R = t.LastExecResult }).ToListAsync()
      : type == PlanCaseTypes.Api
        ? await Db.PlanApiCases.Where(t => t.PlanId == id).Select(t => new { C = (int?)t.CollectionId ?? first, R = t.LastExecResult }).ToListAsync()
        : await Db.PlanApiScenarios.Where(t => t.PlanId == id).Select(t => new { C = (int?)t.CollectionId ?? first, R = t.LastExecResult }).ToListAsync();
    var stats = rows.GroupBy(r => r.C).ToDictionary(g => g.Key, g => new { Total = g.Count(), Done = g.Count(x => x.R != QaCodes.Pending), Success = g.Count(x => x.R == QaCodes.Success) });
    return Ok(list.Select(c => new
    {
      c.Id, c.Name, c.Pos, c.Type,
      caseCount = stats.GetValueOrDefault(c.Id)?.Total ?? 0, executedCount = stats.GetValueOrDefault(c.Id)?.Done ?? 0, successCount = stats.GetValueOrDefault(c.Id)?.Success ?? 0,
    }));
  }

  private static IActionResult? ValidName(string? name) =>
    string.IsNullOrWhiteSpace(name) || name.Trim().Length > 100 ? ApiError.BadRequest("collection.nameRequired", "Collection name is required (up to 100 characters).") : null;

  [HttpPost("{id:int}/collections")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> AddCollection(int id, [FromBody] CollectionDto dto)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    if (p.Type == PlanTypes.Group) return GroupHasNoCases();
    var bad = ValidName(dto.Name); if (bad != null) return bad;
    var type = TypeOf(dto.Type);
    var list = await CollectionsOfAsync(id, type);
    var c = new PlanCollection { PlanId = id, Type = type, Name = dto.Name.Trim(), Pos = list.Max(x => x.Pos) + 1 };
    Db.PlanCollections.Add(c);
    await Db.SaveChangesAsync();
    return Ok(new { c.Id });
  }

  [HttpPut("{id:int}/collections/{cid:int}")]
  public async Task<IActionResult> RenameCollection(int id, int cid, [FromBody] CollectionDto dto)
  {
    var c = await Db.PlanCollections.FirstOrDefaultAsync(x => x.Id == cid && x.PlanId == id);
    if (c == null) return Missing("collection.notFound", "Collection does not exist.");
    var bad = ValidName(dto.Name); if (bad != null) return bad;
    c.Name = dto.Name.Trim();
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>删除测试集：其中的用例归入排在第一的测试集；最后一个测试集不可删。</summary>
  [HttpDelete("{id:int}/collections/{cid:int}")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> DeleteCollection(int id, int cid)
  {
    var self = await Db.PlanCollections.FirstOrDefaultAsync(x => x.Id == cid && x.PlanId == id);
    if (self == null) return Missing("collection.notFound", "Collection does not exist.");
    var list = await CollectionsOfAsync(id, self.Type);
    var c = list.First(x => x.Id == cid);
    if (list.Count == 1) return Invalid("collection.lastOne", "A plan needs at least one collection.");
    var target = list.First(x => x.Id != cid).Id;
    if (c.Type == PlanCaseTypes.Functional)
    {
      await Db.PlanFunctionalCases.Where(t => t.PlanId == id && t.CollectionId == cid).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
      if (list[0].Id == cid) // 原第一个测试点也承载 CollectionId 为空的旧数据
        await Db.PlanFunctionalCases.Where(t => t.PlanId == id && t.CollectionId == null).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
    }
    else if (c.Type == PlanCaseTypes.Api)
    {
      // 允许重复时目标测试点可能已有同一用例：先去掉会重复的
      var there = await Db.PlanApiCases.Where(t => t.CollectionId == target).Select(t => t.ApiCaseId).ToListAsync();
      await Db.PlanApiCases.Where(t => t.CollectionId == cid && there.Contains(t.ApiCaseId)).ExecuteDeleteAsync();
      await Db.PlanApiCases.Where(t => t.PlanId == id && t.CollectionId == cid).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
    }
    else
    {
      var there = await Db.PlanApiScenarios.Where(t => t.CollectionId == target).Select(t => t.ScenarioId).ToListAsync();
      await Db.PlanApiScenarios.Where(t => t.CollectionId == cid && there.Contains(t.ScenarioId)).ExecuteDeleteAsync();
      await Db.PlanApiScenarios.Where(t => t.PlanId == id && t.CollectionId == cid).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
    }
    Db.PlanCollections.Remove(c);
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPut("{id:int}/collections/order")]
  public async Task<IActionResult> OrderCollections(int id, [FromBody] OrderDto dto, [FromQuery] string? type)
  {
    var list = await CollectionsOfAsync(id, TypeOf(type));
    if (dto.Ids.Count != list.Count || dto.Ids.Except(list.Select(c => c.Id)).Any()) return Invalid("collection.invalidOrder", "The order must list every collection once.");
    for (var i = 0; i < dto.Ids.Count; i++) list.First(c => c.Id == dto.Ids[i]).Pos = i + 1;
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPost("{id:int}/cases/move-collection")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> MoveToCollection(int id, [FromBody] CaseIdsDto dto)
  {
    if (dto.CollectionId == null || !await Db.PlanCollections.AnyAsync(c => c.Id == dto.CollectionId && c.PlanId == id && c.Type == PlanCaseTypes.Functional)) return Missing("collection.notFound", "Collection does not exist.");
    var n = await Db.PlanFunctionalCases.Where(t => t.PlanId == id && dto.CaseIds.Contains(t.CaseId)).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, dto.CollectionId));
    return Ok(new { moved = n });
  }

  // ---- 计划内功能用例 ----

  [HttpGet("{id:int}/cases")]
  public async Task<IActionResult> Cases(int id, [FromQuery] PlanCaseQuery q)
  {
    var plan = await Db.TestPlans.FirstOrDefaultAsync(p => p.Id == id);
    if (plan == null) return NotFoundPlan();
    if (plan.Type == PlanTypes.Group) return GroupHasNoCases();
    var collections = await CollectionsOfAsync(id);
    var first = collections[0].Id;
    var cpos = collections.ToDictionary(c => c.Id, c => c.Pos);
    var query = from t in Db.PlanFunctionalCases.Where(t => t.PlanId == id)
                join c in Db.FunctionalCases on t.CaseId equals c.Id
                select new { t, c };
    if (!string.IsNullOrWhiteSpace(q.Keyword)) query = query.Where(x => x.c.Name.Contains(q.Keyword) || x.c.Num.ToString() == q.Keyword);
    if (!string.IsNullOrEmpty(q.Result)) query = query.Where(x => x.t.LastExecResult == q.Result);
    if (q.Mine) { var uid = CurrentUserId; query = query.Where(x => x.t.ExecutorId == uid); }
    if (q.Unplanned) query = query.Where(x => x.c.ModuleId == null);
    else if (q.ModuleId != null)
    {
      var mids = await CaseSubtreeAsync(q.ModuleId.Value);
      query = query.Where(x => x.c.ModuleId != null && mids.Contains(x.c.ModuleId.Value));
    }
    if (q.CollectionId != null)
      query = q.CollectionId == first ? query.Where(x => x.t.CollectionId == first || x.t.CollectionId == null) : query.Where(x => x.t.CollectionId == q.CollectionId);
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    // 执行顺序：测试集顺序 → 关联顺序
    var all = (await query.Select(x => new { x.t.Id, x.t.CaseId, x.t.CollectionId, x.t.Pos }).ToListAsync())
      .OrderBy(x => cpos.GetValueOrDefault(x.CollectionId ?? first)).ThenBy(x => x.Pos).ThenBy(x => x.Id).ToList();
    var page = Math.Max(q.Page, 1);
    if (q.LocateCaseId != null)
    {
      var at = all.FindIndex(x => x.CaseId == q.LocateCaseId);
      if (at >= 0) { page = at / take + 1; skip = (page - 1) * take; }
    }
    var pageIds = all.Skip(skip).Take(take).Select(x => x.Id).ToList();
    var rows = (await query.Where(x => pageIds.Contains(x.t.Id)).ToListAsync()).OrderBy(x => pageIds.IndexOf(x.t.Id)).ToList();
    var names = await UserNamesAsync(rows.Where(r => r.t.ExecutorId != null).Select(r => r.t.ExecutorId!.Value));
    var caseIds = rows.Select(r => r.c.Id).ToList();
    var bugCounts = await Db.BugCases.Where(b => b.PlanId == id && caseIds.Contains(b.CaseId)).GroupBy(b => b.CaseId)
      .Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var modules = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).ToDictionaryAsync(m => m.Id, m => m.Name);
    var cnames = collections.ToDictionary(c => c.Id, c => c.Name);
    return Ok(new
    {
      total, page,
      items = rows.Select(x => new
      {
        caseId = x.c.Id, x.c.Num, x.c.Name, x.c.Priority, moduleName = x.c.ModuleId != null ? modules.GetValueOrDefault(x.c.ModuleId.Value) : null,
        collectionId = x.t.CollectionId ?? first, collectionName = cnames.GetValueOrDefault(x.t.CollectionId ?? first),
        result = x.t.LastExecResult, x.t.ExecutorId, executorName = x.t.ExecutorId != null ? names.GetValueOrDefault(x.t.ExecutorId.Value) : null,
        executedAt = x.t.LastExecutedAt, bugCount = bugCounts.GetValueOrDefault(x.c.Id), deleted = x.c.Deleted,
      }),
    });
  }

  private async Task<List<int>> CaseSubtreeAsync(int rootId)
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).Select(m => new { m.Id, m.ParentId }).ToListAsync();
    var result = new List<int> { rootId };
    for (var i = 0; i < result.Count; i++) result.AddRange(all.Where(m => m.ParentId == result[i]).Select(m => m.Id));
    return result;
  }

  /// <summary>
  /// 计划功能用例的模块树（基线"功能用例"页签左侧的"模块"视图）：与用例管理同一套模块层级，只含计划里有用例的模块及其上级；
  /// count 为该模块直接包含的计划用例数，前端组树并累加。
  /// </summary>
  [HttpGet("{id:int}/case-modules/tree")]
  public async Task<IActionResult> CaseModules(int id)
  {
    var plan = await Db.TestPlans.FirstOrDefaultAsync(p => p.Id == id);
    if (plan == null) return NotFoundPlan();
    if (plan.Type == PlanTypes.Group) return GroupHasNoCases();
    var rows = await (from t in Db.PlanFunctionalCases.Where(t => t.PlanId == id)
                      join c in Db.FunctionalCases on t.CaseId equals c.Id
                      select c.ModuleId).ToListAsync();
    var direct = rows.Where(m => m != null).GroupBy(m => m!.Value).ToDictionary(g => g.Key, g => g.Count());
    var nodes = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).Select(m => new { m.Id, m.Name, m.ParentId, m.Pos }).ToListAsync();
    var byId = nodes.ToDictionary(n => n.Id);
    var keep = new HashSet<int>();
    foreach (var mid in direct.Keys)
      for (int? cur = mid; cur != null && byId.ContainsKey(cur.Value) && keep.Add(cur.Value);) cur = byId[cur.Value].ParentId;
    return Ok(new
    {
      all = rows.Count, unplanned = rows.Count(m => m == null || !byId.ContainsKey(m.Value)),
      nodes = nodes.Where(n => keep.Contains(n.Id)).Select(n => new { n.Id, n.Name, n.ParentId, n.Pos, count = direct.GetValueOrDefault(n.Id) }),
    });
  }

  [HttpPost("{id:int}/cases")]
  [RequirePermission("plan:associate")]
  public async Task<IActionResult> AddCases(int id, [FromBody] CaseIdsDto dto)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    if (p.Type == PlanTypes.Group) return GroupHasNoCases();
    if (p.Status == QaCodes.Archived) return Invalid("plan.archived", "An archived plan cannot be changed.");
    var collections = await CollectionsOfAsync(id);
    var collectionId = dto.CollectionId != null && collections.Any(c => c.Id == dto.CollectionId) ? dto.CollectionId.Value : collections[0].Id;
    var existing = await Db.PlanFunctionalCases.Where(t => t.PlanId == id).Select(t => t.CaseId).ToListAsync();
    var valid = await Db.FunctionalCases.Where(c => dto.CaseIds.Contains(c.Id) && !c.Deleted).OrderByDescending(c => c.Num).Select(c => c.Id).ToListAsync();
    var pos = await Db.PlanFunctionalCases.Where(t => t.PlanId == id).MaxAsync(t => (int?)t.Pos) ?? 0;
    var added = 0;
    foreach (var cid in valid.Except(existing))
    {
      Db.PlanFunctionalCases.Add(new PlanFunctionalCase { PlanId = id, CaseId = cid, Pos = ++pos, CollectionId = collectionId, ExecutorId = CurrentUserId > 0 ? CurrentUserId : null });
      added++;
    }
    if (added > 0 && p.Status == QaCodes.Completed) { p.Status = QaCodes.Underway; p.ActualEnd = null; }
    Log("plan", id, "associate", $"{added} case(s)");
    await Db.SaveChangesAsync();
    if (p.GroupId != null) await RefreshGroupStatusAsync(p.GroupId.Value);
    return Ok(new { added });
  }

  [HttpPost("{id:int}/cases/remove")]
  [RequirePermission("plan:associate")]
  public async Task<IActionResult> RemoveCases(int id, [FromBody] CaseIdsDto dto)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    var removed = await Db.PlanFunctionalCases.Where(t => t.PlanId == id && dto.CaseIds.Contains(t.CaseId)).ExecuteDeleteAsync();
    Log("plan", id, "disassociate", $"{removed} case(s)");
    await RefreshPlanStatusAsync(p);
    await Db.SaveChangesAsync();
    return Ok(new { removed });
  }

  [HttpPost("{id:int}/cases/assign")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> Assign(int id, [FromBody] AssignDto dto)
  {
    if (dto.ExecutorId != null && !(await ProjectMemberIdsAsync()).Contains(dto.ExecutorId.Value)) return Invalid("plan.executorNotMember", "The executor must be a member of the project.");
    var rows = await Db.PlanFunctionalCases.Where(t => t.PlanId == id && dto.CaseIds.Contains(t.CaseId)).ToListAsync();
    foreach (var t in rows) t.ExecutorId = dto.ExecutorId;
    await Db.SaveChangesAsync();
    return Ok(new { updated = rows.Count });
  }

  private async Task<IActionResult?> ExecuteOneAsync(TestPlan plan, int caseId, string result, string? content, List<StepResult>? steps)
  {
    var t = await Db.PlanFunctionalCases.FirstOrDefaultAsync(x => x.PlanId == plan.Id && x.CaseId == caseId);
    if (t == null) return Missing("plan.caseNotFound", "The case is not part of this plan.");
    t.LastExecResult = result; t.LastExecutedAt = DateTime.UtcNow;
    if (t.ExecutorId == null && CurrentUserId > 0) t.ExecutorId = CurrentUserId;
    Db.PlanCaseExecutions.Add(new PlanCaseExecution
    {
      PlanId = plan.Id, CaseId = caseId, Result = result, Content = content, UserId = CurrentUserId, Executor = CurrentUser,
      StepResultsJson = steps == null || steps.Count == 0 ? null : JsonSerializer.Serialize(steps),
    });
    var c = await Db.FunctionalCases.FirstOrDefaultAsync(x => x.Id == caseId);
    if (c != null) c.LastExecuteResult = result;
    Log("case", caseId, "execute", $"{result} ({plan.Name})");
    return null;
  }

  [HttpPost("{id:int}/cases/{caseId:int}/execute")]
  [RequirePermission("plan:execute")]
  public async Task<IActionResult> Execute(int id, int caseId, [FromBody] ExecuteDto dto)
  {
    if (!QaCodes.ExecResults.Contains(dto.Result) || dto.Result == QaCodes.Pending) return Invalid("plan.invalidResult", "Result must be SUCCESS, ERROR or BLOCKED.");
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    if (p.Status == QaCodes.Archived) return Invalid("plan.archived", "An archived plan cannot be changed.");
    var err = await ExecuteOneAsync(p, caseId, dto.Result, dto.Content, dto.StepResults); if (err != null) return err;
    await Db.SaveChangesAsync();
    await RefreshPlanStatusAsync(p);
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPost("{id:int}/cases/batch-execute")]
  [RequirePermission("plan:execute")]
  public async Task<IActionResult> BatchExecute(int id, [FromBody] BatchExecuteDto dto)
  {
    if (!QaCodes.ExecResults.Contains(dto.Result) || dto.Result == QaCodes.Pending) return Invalid("plan.invalidResult", "Result must be SUCCESS, ERROR or BLOCKED.");
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    if (p.Status == QaCodes.Archived) return Invalid("plan.archived", "An archived plan cannot be changed.");
    var n = 0;
    foreach (var cid in dto.CaseIds.Distinct()) if (await ExecuteOneAsync(p, cid, dto.Result, dto.Content, null) == null) n++;
    await Db.SaveChangesAsync();
    await RefreshPlanStatusAsync(p);
    await Db.SaveChangesAsync();
    return Ok(new { executed = n });
  }

  [HttpGet("{id:int}/cases/{caseId:int}/executions")]
  public async Task<IActionResult> Executions(int id, int caseId)
  {
    var rows = await Db.PlanCaseExecutions.Where(e => e.PlanId == id && e.CaseId == caseId).OrderByDescending(e => e.Id).ToListAsync();
    var names = await UserNamesAsync(rows.Select(r => r.UserId));
    return Ok(rows.Select(e => new
    {
      e.Id, e.Result, e.Content, executor = names.GetValueOrDefault(e.UserId, e.Executor ?? ""), e.CreatedAt,
      stepResults = string.IsNullOrEmpty(e.StepResultsJson) ? new List<StepResult>() : JsonSerializer.Deserialize<List<StepResult>>(e.StepResultsJson) ?? new(),
    }));
  }

  [HttpGet("{id:int}/bugs")]
  public async Task<IActionResult> Bugs(int id)
  {
    var planIds = await PlanIdsOfAsync(id);
    var rows = await (from r in Db.BugCases.Where(r => r.PlanId != null && planIds.Contains(r.PlanId.Value))
                      join b in Db.Bugs.Where(b => !b.Deleted) on r.BugId equals b.Id
                      join c in Db.FunctionalCases on r.CaseId equals c.Id
                      orderby b.Num descending
                      select new { b.Id, b.Num, b.Title, b.Status, b.Severity, b.HandlerId, caseId = c.Id, caseNum = c.Num, caseName = c.Name, b.CreatedAt }).ToListAsync();
    var names = await UserNamesAsync(rows.Where(r => r.HandlerId != null).Select(r => r.HandlerId!.Value));
    return Ok(rows.Select(r => new { r.Id, r.Num, r.Title, r.Status, r.Severity, handlerName = r.HandlerId != null ? names.GetValueOrDefault(r.HandlerId.Value) : null, r.caseId, r.caseNum, r.caseName, r.CreatedAt }));
  }

  [HttpGet("{id:int}/history")]
  public Task<IActionResult> History(int id) => HistoryOf("plan", id);

  /// <summary>计划本身，或计划组里的全部计划。</summary>
  private async Task<List<int>> PlanIdsOfAsync(int id)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return new();
    return p.Type == PlanTypes.Group ? await Db.TestPlans.Where(c => c.GroupId == id).Select(c => c.Id).ToListAsync() : new List<int> { id };
  }

  private Task RefreshPlanStatusAsync(TestPlan p) => PlanService.RefreshPlanStatusAsync(Db, p);

  private Task RefreshGroupStatusAsync(int groupId) => PlanService.RefreshGroupStatusAsync(Db, groupId);

  // ---- 报告 ----

  /// <summary>
  /// 生成报告（基线"生成报告"下拉）：不带 layout = 自动生成（默认布局）；带 layout = 自定义报告（报告名称 + 各模块的顺序 / 显隐 / 富文本内容）。
  /// 报告是当时的快照：功能用例、接口用例、场景的结果与汇总（计划组汇总组内全部计划）。
  /// </summary>
  [HttpPost("{id:int}/report")]
  [RequirePermission("plan:execute")]
  public async Task<IActionResult> GenerateReport(int id, [FromBody] ReportDto? dto)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    string? layout = null;
    if (dto?.Layout is { ValueKind: JsonValueKind.Array or JsonValueKind.Object } l)
    {
      layout = l.GetRawText();
      if (layout.Length > 2_000_000) return Invalid("report.layoutTooLarge", "The report content is too large.");
    }
    if (dto?.Name != null && (string.IsNullOrWhiteSpace(dto.Name) || dto.Name.Trim().Length > 255)) return Invalid("report.nameRequired", "Report name is required (up to 255 characters).");
    var by = (await DisplayNamesAsync(new[] { CurrentUser }))(CurrentUser);
    var report = await PlanService.BuildReportAsync(Db, p, QaCodes.Manual, by, dto?.Name, layout, null);
    if (report == null) return Invalid("plan.noCases", "The plan has no cases, so a report cannot be generated.");
    Log("plan", id, "report", report.Name);
    await Db.SaveChangesAsync();
    return Ok(new { report.Id, report.Name });
  }
}

[Route("api/v1/projects/{projectId:int}/plan-reports")]
[ProjectScope(ProjectModules.Plan, "plan.report")]
public class TestPlanReportsController : QaControllerBase
{
  public TestPlanReportsController(AppDbContext db) : base(db) { }

  public class ReportQuery : PageQuery { public int? PlanId { get; set; } public string? Result { get; set; } }
  public class ShareDto { public int Days { get; set; } = 7; }
  public class SummaryDto { public string? Summary { get; set; } }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] ReportQuery q)
  {
    var query = from r in Db.TestPlanReports
                join p in Db.TestPlans on r.PlanId equals p.Id into pj
                from p in pj.DefaultIfEmpty()
                select new { r, planName = p != null ? p.Name : null, planNum = p != null ? (int?)p.Num : null };
    if (q.PlanId != null) query = query.Where(x => x.r.PlanId == q.PlanId);
    if (!string.IsNullOrEmpty(q.Result)) query = query.Where(x => x.r.Result == q.Result);
    if (!string.IsNullOrWhiteSpace(q.Keyword)) query = query.Where(x => x.r.Name.Contains(q.Keyword));
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var rows = await query.OrderByDescending(x => x.r.Id).Skip(skip).Take(take).ToListAsync();
    return Ok(new { total, items = rows.Select(x => new { x.r.Id, x.r.Name, x.r.PlanId, x.planName, x.planNum, x.r.Total, x.r.Success, x.r.Error, x.r.Blocked, x.r.Pending, x.r.ApiTotal, x.r.ScenarioTotal, custom = x.r.LayoutJson != null, x.r.PassRate, x.r.ExecuteRate, x.r.PassThreshold, x.r.BugCount, x.r.Result, x.r.TriggerMode, x.r.IsGroup, x.r.CreatedBy, x.r.CreatedAt }) });
  }

  /// <summary>报告详情（分享页也用同一份数据）。</summary>
  public static async Task<object?> ReportDataAsync(AppDbContext db, int id, bool ignoreFilters)
  {
    var reports = ignoreFilters ? db.TestPlanReports.IgnoreQueryFilters() : db.TestPlanReports;
    var r = await reports.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return null;
    var plans = ignoreFilters ? db.TestPlans.IgnoreQueryFilters() : db.TestPlans;
    var cases = ignoreFilters ? db.TestPlanReportCases.IgnoreQueryFilters() : db.TestPlanReportCases;
    var plan = await plans.Where(p => p.Id == r.PlanId && p.ProjectId == r.ProjectId).Select(p => new { p.Id, p.Num, p.Name, p.Type }).FirstOrDefaultAsync();
    var list = await cases.Where(c => c.ReportId == id && c.ProjectId == r.ProjectId).OrderBy(c => c.Id)
      .Select(c => new { c.CaseId, c.CaseNum, c.Name, c.Priority, c.ModuleName, c.CollectionName, c.PlanName, c.Result, c.Executor, c.ExecutedAt, c.BugCount }).ToListAsync();
    var apiItems = ignoreFilters ? db.TestPlanReportApiItems.IgnoreQueryFilters() : db.TestPlanReportApiItems;
    var items = await apiItems.Where(c => c.ReportId == id && c.ProjectId == r.ProjectId).OrderBy(c => c.Id)
      .Select(c => new { c.Type, c.ResourceId, c.Num, c.Name, c.Priority, c.CollectionName, c.PlanName, c.Result, c.ApiReportId, c.Executor, c.ExecutedAt }).ToListAsync();

    // 执行时间段（旧报告没有记录时：执行记录 → 用例执行时间 → 生成时间）
    var start = r.StartTime; var end = r.EndTime;
    if (start == null && r.ExecutionId != null)
    {
      var executions = ignoreFilters ? db.PlanExecutions.IgnoreQueryFilters() : db.PlanExecutions;
      var e = await executions.Where(x => x.Id == r.ExecutionId && x.ProjectId == r.ProjectId).Select(x => new { x.StartTime, x.EndTime }).FirstOrDefaultAsync();
      if (e != null) { start = e.StartTime; end = e.EndTime ?? r.CreatedAt; }
    }
    if (start == null)
    {
      var times = list.Select(c => c.ExecutedAt).Concat(items.Select(i => i.ExecutedAt)).Where(t => t != null).Select(t => t!.Value).ToList();
      start = times.Count > 0 ? times.Min() : r.CreatedAt; end = times.Count > 0 ? times.Max() : r.CreatedAt;
    }

    // 缺陷明细：报告内计划（计划组 = 组内全部计划）的用例关联的缺陷
    var planIds = new List<int> { r.PlanId };
    if (r.IsGroup) planIds.AddRange(await plans.Where(p => p.GroupId == r.PlanId && p.ProjectId == r.ProjectId).Select(p => p.Id).ToListAsync());
    var bugCases = ignoreFilters ? db.BugCases.IgnoreQueryFilters() : db.BugCases;
    var bugLinks = await bugCases.Where(b => b.ProjectId == r.ProjectId && b.PlanId != null && planIds.Contains(b.PlanId.Value)).Select(b => new { b.BugId, b.CaseId }).ToListAsync();
    var bugIds = bugLinks.Select(b => b.BugId).Distinct().ToList();
    var bugsSet = ignoreFilters ? db.Bugs.IgnoreQueryFilters() : db.Bugs;
    var bugRows = await bugsSet.Where(b => bugIds.Contains(b.Id) && b.ProjectId == r.ProjectId && b.DeletedAt == null)
      .Select(b => new { b.Id, b.Num, b.Title, b.Status, b.Severity, b.HandlerId, b.CreatedAt }).ToListAsync();
    var handlerIds = bugRows.Where(b => b.HandlerId != null).Select(b => b.HandlerId!.Value).Distinct().ToList();
    var handlers = await db.Users.Where(u => handlerIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!);
    var orgId = await db.Projects.IgnoreQueryFilters().Where(p => p.Id == r.ProjectId).Select(p => p.OrganizationId).FirstOrDefaultAsync();
    var customStatus = await db.BugStatusDefs.IgnoreQueryFilters().Where(s => s.OrganizationId == orgId && !s.Internal && (s.ProjectId == null || s.ProjectId == r.ProjectId))
      .Select(s => new { s.Code, s.Name }).ToListAsync();
    var bugs = bugRows.OrderByDescending(b => b.Num).Select(b => new
    {
      b.Id, b.Num, b.Title, b.Status, statusName = customStatus.FirstOrDefault(s => s.Code == b.Status)?.Name, b.Severity,
      handler = b.HandlerId != null ? handlers.GetValueOrDefault(b.HandlerId.Value) : null,
      caseCount = bugLinks.Where(l => l.BugId == b.Id).Select(l => l.CaseId).Distinct().Count(), b.CreatedAt,
    }).ToList();

    return new
    {
      report = r, plan, cases = list, startTime = start, endTime = end, bugs,
      apiCases = items.Where(i => i.Type == PlanCaseTypes.Api).ToList(), apiScenarios = items.Where(i => i.Type == PlanCaseTypes.Scenario).ToList(),
    };
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var data = await ReportDataAsync(Db, id, false);
    return data == null ? Missing("report.notFound", "Report does not exist.") : Ok(data);
  }

  /// <summary>保存报告总结（富文本 HTML；前端展示时会做净化）。</summary>
  [HttpPut("{id:int}/summary")]
  [RequirePermission("plan.report:update")]
  public async Task<IActionResult> SaveSummary(int id, [FromBody] SummaryDto dto)
  {
    var r = await Db.TestPlanReports.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("report.notFound", "Report does not exist.");
    var text = dto.Summary ?? "";
    if (text.Length > 500_000) return Invalid("report.summaryTooLong", "The report summary is too long.");
    r.Summary = string.IsNullOrWhiteSpace(text) ? null : text;
    await Db.SaveChangesAsync();
    return Ok(new { r.Id, r.Summary });
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    await Db.TestPlanReportCases.Where(c => c.ReportId == id).ExecuteDeleteAsync();
    await Db.TestPlanReportApiItems.Where(c => c.ReportId == id).ExecuteDeleteAsync();
    await Db.ShareLinks.Where(s => s.ProjectId == Db.CurrentProjectId && s.ResourceType == ShareController.PlanReport && s.ResourceId == id).ExecuteDeleteAsync();
    var n = await Db.TestPlanReports.Where(r => r.Id == id).ExecuteDeleteAsync();
    return n == 0 ? Missing("report.notFound", "Report does not exist.") : Ok();
  }

  [HttpPost("batch-delete")]
  [RequirePermission("plan.report:delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto)
  {
    await Db.TestPlanReportCases.Where(c => dto.Ids.Contains(c.ReportId)).ExecuteDeleteAsync();
    await Db.TestPlanReportApiItems.Where(c => dto.Ids.Contains(c.ReportId)).ExecuteDeleteAsync();
    await Db.ShareLinks.Where(s => s.ProjectId == Db.CurrentProjectId && s.ResourceType == ShareController.PlanReport && dto.Ids.Contains(s.ResourceId)).ExecuteDeleteAsync();
    return Ok(new { deleted = await Db.TestPlanReports.Where(r => dto.Ids.Contains(r.Id)).ExecuteDeleteAsync() });
  }

  /// <summary>生成分享链接（基线报告分享）：有效期 1–90 天，凭链接免登录只读查看。</summary>
  [HttpPost("{id:int}/share")]
  [RequirePermission("plan.report:share")]
  public async Task<IActionResult> Share(int id, [FromBody] ShareDto dto)
  {
    if (!await Db.TestPlanReports.AnyAsync(r => r.Id == id)) return Missing("report.notFound", "Report does not exist.");
    // 没指定天数时用项目应用设置里的"报告链接有效期"
    var fallback = AppSettingKeys.Duration(await ProjectAppSettings.GetAsync(Db, Db.CurrentProjectId, AppSettingKeys.PlanShareReport)) ?? TimeSpan.FromDays(1);
    var span = dto.Days > 0 ? TimeSpan.FromDays(Math.Clamp(dto.Days, 1, 90)) : (fallback > TimeSpan.FromDays(90) ? TimeSpan.FromDays(90) : fallback);
    var link = new ShareLink
    {
      Token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant(), ProjectId = Db.CurrentProjectId,
      ResourceType = ShareController.PlanReport, ResourceId = id, ExpiresAt = DateTime.UtcNow.Add(span), CreatedBy = CurrentUser,
    };
    Db.ShareLinks.Add(link);
    await Db.SaveChangesAsync();
    return Ok(new { link.Token, link.ExpiresAt });
  }
}

/// <summary>分享链接的公开读取：不需要登录，只能读取链接指向的那一份数据。</summary>
[ApiController]
[AllowAnonymous]
[Route("api/v1/share")]
public class ShareController : ControllerBase
{
  public const string PlanReport = "plan-report";
  private readonly AppDbContext _db;
  public ShareController(AppDbContext db) { _db = db; }

  [HttpGet("{token}")]
  public async Task<IActionResult> Get(string token)
  {
    var link = await _db.ShareLinks.FirstOrDefaultAsync(s => s.Token == token);
    if (link == null || link.ExpiresAt < DateTime.UtcNow) return ApiError.NotFound("share.expired", "The link does not exist or has expired.");
    if (link.ResourceType != PlanReport) return ApiError.NotFound("share.expired", "The link does not exist or has expired.");
    var data = await TestPlanReportsController.ReportDataAsync(_db, link.ResourceId, true);
    return data == null ? ApiError.NotFound("share.expired", "The link does not exist or has expired.") : Ok(new { type = link.ResourceType, expiresAt = link.ExpiresAt, data });
  }
}
