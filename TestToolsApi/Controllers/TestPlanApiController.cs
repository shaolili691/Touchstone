using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;

/// <summary>
/// 测试计划的测试规划与自动化部分（基线计划详情"测试规划 / 接口用例 / 场景用例 / 执行历史"）：
/// 测试规划脑图（功能 / 接口 / 场景三个分支下的测试点与运行配置）、计划内接口用例 / 场景的关联与执行、
/// 计划执行（后台跑完接口 / 场景后自动生成报告）与执行历史。
/// </summary>
[Route("api/v1/projects/{projectId:int}/test-plans")]
[ProjectScope(ProjectModules.Plan, "plan")]
public class TestPlanApiController : QaControllerBase
{
  private readonly PlanExecutionRunner _runner;
  private readonly ApiRequestRunner _api;
  public TestPlanApiController(AppDbContext db, PlanExecutionRunner runner, ApiRequestRunner api) : base(db) { _runner = runner; _api = api; }

  public class ConfigDto
  {
    public bool Extended { get; set; } = true;
    public int? EnvironmentId { get; set; }
    public string ExecuteMethod { get; set; } = PlanRunConfig.Serial;
    public bool StopOnFail { get; set; }
    public bool RetryOnFail { get; set; }
    public int RetryTimes { get; set; } = 1;
    public int RetryInterval { get; set; } = 1000;
    public int? ResourcePoolId { get; set; }
  }
  public class TreeNodeDto : ConfigDto { public int? Id { get; set; } public string Name { get; set; } = string.Empty; }
  public class TreeBranchDto { public string Type { get; set; } = string.Empty; public PlanRunConfig? Config { get; set; } public List<TreeNodeDto> Collections { get; set; } = new(); }
  public class TreeDto { public List<TreeBranchDto> Branches { get; set; } = new(); }
  public class AssociateDto { public List<int> Ids { get; set; } = new(); public int? CollectionId { get; set; } }
  public class RowIdsDto { public List<int> Ids { get; set; } = new(); public int? CollectionId { get; set; } public int? ExecutorId { get; set; } }
  public class ItemQuery : PageQuery { public int? CollectionId { get; set; } public string? Result { get; set; } }
  public class ExecQuery : PageQuery { public string? Status { get; set; } }
  public class PlanIdsDto { public List<int> Ids { get; set; } = new(); }

  private static ObjectResult NotFoundPlan() => Missing("plan.notFound", "Test plan does not exist.");
  private static ObjectResult GroupHasNoCases() => ApiError.BadRequest("plan.groupNoCases", "A plan group contains plans, not cases.");
  private static ObjectResult Archived() => ApiError.BadRequest("plan.archived", "An archived plan cannot be changed.");

  private async Task<(TestPlan? plan, IActionResult? error)> PlanAsync(int id, bool write = false)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return (null, NotFoundPlan());
    if (p.Type == PlanTypes.Group) return (null, GroupHasNoCases());
    if (write && p.Status == QaCodes.Archived) return (null, Archived());
    return (p, null);
  }

  private IActionResult? ValidConfig(ConfigDto c)
  {
    if (c.ExecuteMethod is not (PlanRunConfig.Serial or PlanRunConfig.Parallel)) return Invalid("plan.invalidExecuteMethod", "Execute method must be SERIAL or PARALLEL.");
    if (c.RetryTimes is < 1 or > 10) return Invalid("plan.invalidRetryTimes", "Retry times must be between 1 and 10.");
    if (c.RetryInterval is < 0 or > 60000) return Invalid("plan.invalidRetryInterval", "Retry interval must be between 0 and 60000 ms.");
    return null;
  }

  private async Task<bool> PoolUsableAsync(int? poolId)
  {
    if (poolId == null) return true;
    var project = await Db.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == Db.CurrentProjectId);
    var pool = await Db.ResourcePools.AsNoTracking().FirstOrDefaultAsync(p => p.Id == poolId);
    return pool != null && project != null && ResourcePools.UsableByProject(pool, project);
  }
  private static ObjectResult PoolUnavailable() => ApiError.BadRequest("plan.poolUnavailable", "The resource pool is not available to this project.");

  private async Task<bool> EnvironmentExistsAsync(int? envId) => envId == null || await Db.ProjectEnvironments.AnyAsync(e => e.Id == envId && e.Kind == EnvironmentKinds.Environment);

  // ---- 测试规划 ----

  /// <summary>测试规划脑图：三个分支（功能 / 接口 / 场景），各自的测试点、用例数与运行配置。</summary>
  [HttpGet("{id:int}/tree")]
  public async Task<IActionResult> Tree(int id)
  {
    var (p, err) = await PlanAsync(id); if (err != null) return err;
    var types = PlanService.RunConfigsOf(p!);
    var branches = new List<object>();
    foreach (var t in PlanCaseTypes.All)
    {
      var list = await TestPlansController.CollectionsOfAsync(Db, id, t);
      var first = list[0].Id;
      var counts = t == PlanCaseTypes.Functional
        ? await Db.PlanFunctionalCases.Where(x => x.PlanId == id).GroupBy(x => x.CollectionId ?? first).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N)
        : t == PlanCaseTypes.Api
          ? await Db.PlanApiCases.Where(x => x.PlanId == id).GroupBy(x => x.CollectionId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N)
          : await Db.PlanApiScenarios.Where(x => x.PlanId == id).GroupBy(x => x.CollectionId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
      branches.Add(new
      {
        type = t, config = t == PlanCaseTypes.Functional ? null : types[t],
        collections = list.Select(c => new
        {
          c.Id, c.Name, c.Pos, caseCount = counts.GetValueOrDefault(c.Id), c.Extended, c.EnvironmentId, c.ExecuteMethod, c.StopOnFail, c.RetryOnFail, c.RetryTimes, c.RetryInterval, c.ResourcePoolId,
        }),
      });
    }
    var envIds = await Db.ProjectEnvironments.Where(e => e.Kind == EnvironmentKinds.Environment).OrderBy(e => e.Pos).Select(e => new { e.Id, e.Name }).ToListAsync();
    var pools = (await ResourcePools.UsableForProjectAsync(Db, p!.ProjectId)).Select(x => new { x.Id, x.Name, x.IsDefault });
    return Ok(new { branches, environments = envIds, resourcePools = pools });
  }

  /// <summary>
  /// 保存测试规划（脑图 Ctrl+S）：每个分支的测试点按给出的顺序保存；没带 Id 的新建；分支里没再出现的测试点删除，
  /// 其中的用例归入该分支排在第一的测试点。每个分支至少保留一个测试点。
  /// </summary>
  [HttpPut("{id:int}/tree")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> SaveTree(int id, [FromBody] TreeDto dto)
  {
    var (p, err) = await PlanAsync(id, true); if (err != null) return err;
    var types = PlanService.RunConfigsOf(p!);
    foreach (var b in dto.Branches)
    {
      if (!PlanCaseTypes.All.Contains(b.Type)) return Invalid("plan.invalidCaseType", "Unknown branch type.");
      if (b.Collections.Count == 0) return Invalid("collection.lastOne", "A plan needs at least one collection.");
      foreach (var c in b.Collections)
      {
        if (c.Name.Trim().Length > 100) return Invalid("collection.nameRequired", "Collection name is required (up to 100 characters).");
        var bad = ValidConfig(c); if (bad != null) return bad;
        if (!await EnvironmentExistsAsync(c.EnvironmentId)) return Invalid("plan.environmentNotFound", "The environment does not exist.");
        if (!await PoolUsableAsync(c.ResourcePoolId)) return PoolUnavailable();
      }
      if (b.Config != null)
      {
        var bad = ValidConfig(new ConfigDto { ExecuteMethod = b.Config.ExecuteMethod, RetryTimes = b.Config.RetryTimes, RetryInterval = b.Config.RetryInterval }); if (bad != null) return bad;
        if (!await EnvironmentExistsAsync(b.Config.EnvironmentId)) return Invalid("plan.environmentNotFound", "The environment does not exist.");
        if (!await PoolUsableAsync(b.Config.ResourcePoolId)) return PoolUnavailable();
      }
    }
    foreach (var b in dto.Branches)
    {
      var existing = await Db.PlanCollections.Where(c => c.PlanId == id && c.Type == b.Type).ToListAsync();
      var kept = new List<PlanCollection>();
      var pos = 0;
      foreach (var n in b.Collections)
      {
        var c = n.Id != null ? existing.FirstOrDefault(x => x.Id == n.Id) : null;
        if (c == null) { c = new PlanCollection { PlanId = id, Type = b.Type }; Db.PlanCollections.Add(c); }
        c.Name = n.Name.Trim(); c.Pos = ++pos;
        if (b.Type != PlanCaseTypes.Functional)
        {
          c.Extended = n.Extended; c.EnvironmentId = n.EnvironmentId; c.ExecuteMethod = n.ExecuteMethod; c.StopOnFail = n.StopOnFail;
          c.RetryOnFail = n.RetryOnFail; c.RetryTimes = n.RetryTimes; c.RetryInterval = n.RetryInterval; c.ResourcePoolId = n.ResourcePoolId;
        }
        kept.Add(c);
      }
      await Db.SaveChangesAsync();
      var target = kept[0].Id;
      var removed = existing.Where(c => !kept.Contains(c)).ToList();
      var oldFirst = existing.OrderBy(c => c.Pos).ThenBy(c => c.Id).FirstOrDefault();
      foreach (var r in removed)
      {
        if (b.Type == PlanCaseTypes.Functional)
        {
          await Db.PlanFunctionalCases.Where(t => t.PlanId == id && t.CollectionId == r.Id).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
          if (oldFirst?.Id == r.Id) await Db.PlanFunctionalCases.Where(t => t.PlanId == id && t.CollectionId == null).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
        }
        else if (b.Type == PlanCaseTypes.Api)
        {
          var there = await Db.PlanApiCases.Where(t => t.CollectionId == target).Select(t => t.ApiCaseId).ToListAsync();
          await Db.PlanApiCases.Where(t => t.CollectionId == r.Id && there.Contains(t.ApiCaseId)).ExecuteDeleteAsync();
          await Db.PlanApiCases.Where(t => t.CollectionId == r.Id).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
        }
        else
        {
          var there = await Db.PlanApiScenarios.Where(t => t.CollectionId == target).Select(t => t.ScenarioId).ToListAsync();
          await Db.PlanApiScenarios.Where(t => t.CollectionId == r.Id && there.Contains(t.ScenarioId)).ExecuteDeleteAsync();
          await Db.PlanApiScenarios.Where(t => t.CollectionId == r.Id).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, target));
        }
        Db.PlanCollections.Remove(r);
      }
      if (b.Config != null && b.Type != PlanCaseTypes.Functional) types[b.Type] = b.Config;
    }
    p!.RunConfigJson = JsonSerializer.Serialize(types, PlanService.Json);
    p.UpdatedAt = DateTime.UtcNow;
    Log("plan", id, "update", "test planning");
    await Db.SaveChangesAsync();
    await PlanService.RefreshPlanStatusAsync(Db, p);
    return Ok();
  }

  /// <summary>单个测试点的运行配置（测试规划里测试点的"配置"弹窗）。</summary>
  [HttpPut("{id:int}/collections/{cid:int}/config")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> CollectionConfig(int id, int cid, [FromBody] ConfigDto dto)
  {
    var (_, err) = await PlanAsync(id, true); if (err != null) return err;
    var c = await Db.PlanCollections.FirstOrDefaultAsync(x => x.Id == cid && x.PlanId == id);
    if (c == null) return Missing("collection.notFound", "Collection does not exist.");
    if (c.Type == PlanCaseTypes.Functional) return Invalid("plan.functionalNoConfig", "Functional collections have no run configuration.");
    var bad = ValidConfig(dto); if (bad != null) return bad;
    if (!await EnvironmentExistsAsync(dto.EnvironmentId)) return Invalid("plan.environmentNotFound", "The environment does not exist.");
    if (!await PoolUsableAsync(dto.ResourcePoolId)) return PoolUnavailable();
    c.Extended = dto.Extended; c.EnvironmentId = dto.EnvironmentId; c.ExecuteMethod = dto.ExecuteMethod; c.StopOnFail = dto.StopOnFail;
    c.RetryOnFail = dto.RetryOnFail; c.RetryTimes = dto.RetryTimes; c.RetryInterval = dto.RetryInterval; c.ResourcePoolId = dto.ResourcePoolId;
    await Db.SaveChangesAsync();
    return Ok();
  }

  // ---- 计划内接口用例 / 场景 ----

  private bool IsApi(string kind) => kind == "api-cases";

  /// <summary>计划内接口用例（kind = api-cases）或场景（kind = api-scenarios），按测试点顺序 → 关联顺序。</summary>
  [HttpGet("{id:int}/{kind:regex(^api-(cases|scenarios)$)}")]
  public async Task<IActionResult> Items(int id, string kind, [FromQuery] ItemQuery q)
  {
    var (_, err) = await PlanAsync(id); if (err != null) return err;
    var type = IsApi(kind) ? PlanCaseTypes.Api : PlanCaseTypes.Scenario;
    var collections = await TestPlansController.CollectionsOfAsync(Db, id, type);
    var cpos = collections.ToDictionary(c => c.Id, c => c.Pos);
    var cname = collections.ToDictionary(c => c.Id, c => c.Name);
    IQueryable<Row> query = IsApi(kind)
      ? from t in Db.PlanApiCases.Where(t => t.PlanId == id)
        join c in Db.ApiTestCases on t.ApiCaseId equals c.Id
        join d in Db.ApiDefinitions on c.DefinitionId equals d.Id
        select new Row { Id = t.Id, CollectionId = t.CollectionId, Pos = t.Pos, ResourceId = c.Id, Num = c.Num, Name = c.Name, Priority = c.Priority, Protocol = d.Protocol, Method = d.Method, Path = d.Path, Deleted = c.Deleted, ExecutorId = t.ExecutorId, Result = t.LastExecResult, ReportId = t.LastReportId, ExecutedAt = t.LastExecutedAt, ModuleId = d.ModuleId }
      : from t in Db.PlanApiScenarios.Where(t => t.PlanId == id)
        join s in Db.ApiScenarios on t.ScenarioId equals s.Id
        select new Row { Id = t.Id, CollectionId = t.CollectionId, Pos = t.Pos, ResourceId = s.Id, Num = s.Num, Name = s.Name, Priority = s.Priority, StepCount = s.StepCount, Deleted = s.Deleted, ExecutorId = t.ExecutorId, Result = t.LastExecResult, ReportId = t.LastReportId, ExecutedAt = t.LastExecutedAt, ModuleId = s.ModuleId };
    if (!string.IsNullOrWhiteSpace(q.Keyword)) { var kw = q.Keyword.Trim(); query = query.Where(x => x.Name.Contains(kw) || x.Num.ToString() == kw); }
    if (!string.IsNullOrEmpty(q.Result)) query = query.Where(x => x.Result == q.Result);
    if (q.CollectionId != null) query = query.Where(x => x.CollectionId == q.CollectionId);
    var all = await query.ToListAsync();
    var (skip, take) = Paging(q);
    var page = all.OrderBy(x => cpos.GetValueOrDefault(x.CollectionId)).ThenBy(x => x.Pos).ThenBy(x => x.Id).Skip(skip).Take(take).ToList();
    var names = await UserNamesAsync(page.Where(r => r.ExecutorId != null).Select(r => r.ExecutorId!.Value));
    var kindOfModule = IsApi(kind) ? ModuleKinds.Api : ModuleKinds.Scenario;
    var modules = await Db.ModuleNodes.Where(m => m.Kind == kindOfModule).ToDictionaryAsync(m => m.Id, m => m.Name);
    return Ok(new
    {
      total = all.Count,
      items = page.Select(x => new
      {
        x.Id, x.ResourceId, x.Num, x.Name, x.Priority, x.Protocol, x.Method, x.Path, x.StepCount, x.Deleted, x.CollectionId, collectionName = cname.GetValueOrDefault(x.CollectionId),
        moduleName = x.ModuleId != null ? modules.GetValueOrDefault(x.ModuleId.Value) : null,
        x.ExecutorId, executorName = x.ExecutorId != null ? names.GetValueOrDefault(x.ExecutorId.Value) : null,
        result = x.Result, reportId = x.ReportId, executedAt = x.ExecutedAt,
      }),
    });
  }

  public class Row
  {
    public int Id { get; set; }
    public int CollectionId { get; set; }
    public int Pos { get; set; }
    public int ResourceId { get; set; }
    public int Num { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Priority { get; set; }
    public string? Protocol { get; set; }
    public string? Method { get; set; }
    public string? Path { get; set; }
    public int StepCount { get; set; }
    public bool Deleted { get; set; }
    public int? ExecutorId { get; set; }
    public string Result { get; set; } = QaCodes.Pending;
    public int? ReportId { get; set; }
    public DateTime? ExecutedAt { get; set; }
    public int? ModuleId { get; set; }
  }

  /// <summary>
  /// 关联接口用例 / 场景到某个测试点（默认该分支第一个）。不允许重复关联时，已在计划里的跳过；
  /// 允许重复关联时只跳过已在同一测试点的。
  /// </summary>
  [HttpPost("{id:int}/{kind:regex(^api-(cases|scenarios)$)}")]
  [RequirePermission("plan:associate")]
  public async Task<IActionResult> Associate(int id, string kind, [FromBody] AssociateDto dto)
  {
    var (p, err) = await PlanAsync(id, true); if (err != null) return err;
    var type = IsApi(kind) ? PlanCaseTypes.Api : PlanCaseTypes.Scenario;
    var collections = await TestPlansController.CollectionsOfAsync(Db, id, type);
    var cid = dto.CollectionId != null && collections.Any(c => c.Id == dto.CollectionId) ? dto.CollectionId.Value : collections[0].Id;
    var uid = CurrentUserId > 0 ? CurrentUserId : (int?)null;
    var added = 0;
    if (IsApi(kind))
    {
      var existing = await Db.PlanApiCases.Where(t => t.PlanId == id && (!p!.RepeatCase || t.CollectionId == cid)).Select(t => t.ApiCaseId).ToListAsync();
      var valid = await Db.ApiTestCases.Where(c => dto.Ids.Contains(c.Id) && !c.Deleted).OrderBy(c => c.Num).Select(c => c.Id).ToListAsync();
      var pos = await Db.PlanApiCases.Where(t => t.PlanId == id).MaxAsync(t => (int?)t.Pos) ?? 0;
      foreach (var rid in valid.Except(existing)) { Db.PlanApiCases.Add(new PlanApiCase { PlanId = id, CollectionId = cid, ApiCaseId = rid, ExecutorId = uid, Pos = ++pos }); added++; }
    }
    else
    {
      var existing = await Db.PlanApiScenarios.Where(t => t.PlanId == id && (!p!.RepeatCase || t.CollectionId == cid)).Select(t => t.ScenarioId).ToListAsync();
      var valid = await Db.ApiScenarios.Where(c => dto.Ids.Contains(c.Id) && !c.Deleted).OrderBy(c => c.Num).Select(c => c.Id).ToListAsync();
      var pos = await Db.PlanApiScenarios.Where(t => t.PlanId == id).MaxAsync(t => (int?)t.Pos) ?? 0;
      foreach (var rid in valid.Except(existing)) { Db.PlanApiScenarios.Add(new PlanApiScenario { PlanId = id, CollectionId = cid, ScenarioId = rid, ExecutorId = uid, Pos = ++pos }); added++; }
    }
    Log("plan", id, "associate", $"{added} {(IsApi(kind) ? "api case" : "scenario")}(s)");
    await Db.SaveChangesAsync();
    if (added > 0) await PlanService.RefreshPlanStatusAsync(Db, p!);
    return Ok(new { added });
  }

  /// <summary>取消关联（Ids 为计划内行的 Id）。</summary>
  [HttpPost("{id:int}/{kind:regex(^api-(cases|scenarios)$)}/remove")]
  [RequirePermission("plan:associate")]
  public async Task<IActionResult> Remove(int id, string kind, [FromBody] RowIdsDto dto)
  {
    var (p, err) = await PlanAsync(id, true); if (err != null) return err;
    var n = IsApi(kind)
      ? await Db.PlanApiCases.Where(t => t.PlanId == id && dto.Ids.Contains(t.Id)).ExecuteDeleteAsync()
      : await Db.PlanApiScenarios.Where(t => t.PlanId == id && dto.Ids.Contains(t.Id)).ExecuteDeleteAsync();
    Log("plan", id, "disassociate", $"{n} {(IsApi(kind) ? "api case" : "scenario")}(s)");
    await PlanService.RefreshPlanStatusAsync(Db, p!);
    return Ok(new { removed = n });
  }

  /// <summary>移到另一个测试点（同一分支）。</summary>
  [HttpPost("{id:int}/{kind:regex(^api-(cases|scenarios)$)}/move")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> Move(int id, string kind, [FromBody] RowIdsDto dto)
  {
    var type = IsApi(kind) ? PlanCaseTypes.Api : PlanCaseTypes.Scenario;
    if (dto.CollectionId == null || !await Db.PlanCollections.AnyAsync(c => c.Id == dto.CollectionId && c.PlanId == id && c.Type == type)) return Missing("collection.notFound", "Collection does not exist.");
    var n = IsApi(kind)
      ? await Db.PlanApiCases.Where(t => t.PlanId == id && dto.Ids.Contains(t.Id)).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, dto.CollectionId.Value))
      : await Db.PlanApiScenarios.Where(t => t.PlanId == id && dto.Ids.Contains(t.Id)).ExecuteUpdateAsync(s => s.SetProperty(t => t.CollectionId, dto.CollectionId.Value));
    return Ok(new { moved = n });
  }

  [HttpPost("{id:int}/{kind:regex(^api-(cases|scenarios)$)}/assign")]
  [RequirePermission("plan:update")]
  public async Task<IActionResult> Assign(int id, string kind, [FromBody] RowIdsDto dto)
  {
    if (dto.ExecutorId != null && !(await ProjectMemberIdsAsync()).Contains(dto.ExecutorId.Value)) return Invalid("plan.executorNotMember", "The executor must be a member of the project.");
    var n = IsApi(kind)
      ? await Db.PlanApiCases.Where(t => t.PlanId == id && dto.Ids.Contains(t.Id)).ExecuteUpdateAsync(s => s.SetProperty(t => t.ExecutorId, dto.ExecutorId))
      : await Db.PlanApiScenarios.Where(t => t.PlanId == id && dto.Ids.Contains(t.Id)).ExecuteUpdateAsync(s => s.SetProperty(t => t.ExecutorId, dto.ExecutorId));
    return Ok(new { updated = n });
  }

  /// <summary>单独执行计划里的一条接口用例 / 场景（按所在测试点的运行配置选环境），同步返回接口报告。</summary>
  [HttpPost("{id:int}/{kind:regex(^api-(cases|scenarios)$)}/{rowId:int}/run")]
  [RequirePermission("plan:execute")]
  public async Task<IActionResult> RunOne(int id, string kind, int rowId, CancellationToken ct)
  {
    var (p, err) = await PlanAsync(id, true); if (err != null) return err;
    int collectionId, resourceId;
    if (IsApi(kind))
    {
      var row = await Db.PlanApiCases.FirstOrDefaultAsync(t => t.Id == rowId && t.PlanId == id);
      if (row == null) return Missing("plan.caseNotFound", "The case is not part of this plan.");
      collectionId = row.CollectionId; resourceId = row.ApiCaseId;
    }
    else
    {
      var row = await Db.PlanApiScenarios.FirstOrDefaultAsync(t => t.Id == rowId && t.PlanId == id);
      if (row == null) return Missing("plan.caseNotFound", "The case is not part of this plan.");
      collectionId = row.CollectionId; resourceId = row.ScenarioId;
    }
    var c = await Db.PlanCollections.FirstAsync(x => x.Id == collectionId);
    var cfg = PlanService.EffectiveConfig(c, PlanService.RunConfigsOf(p!));
    if (!await _api.UseEnvironmentAsync(cfg.EnvironmentId)) await _api.UseEnvironmentAsync(null);
    var type = IsApi(kind) ? PlanCaseTypes.Api : PlanCaseTypes.Scenario;
    var report = await PlanExecutionRunner.RunOnceAsync(Db, _api, PlanExecutionRunner.ItemOf(type, rowId, resourceId), CurrentUser, ct);
    if (report == null) return Invalid("plan.resourceNotRunnable", "The case or scenario was deleted or has nothing to run.");
    var result = report.Status == QaCodes.Success ? QaCodes.Success : QaCodes.Error;
    if (IsApi(kind)) await Db.PlanApiCases.Where(t => t.Id == rowId).ExecuteUpdateAsync(s => s.SetProperty(t => t.LastExecResult, result).SetProperty(t => t.LastReportId, report.Id).SetProperty(t => t.LastExecutedAt, DateTime.UtcNow));
    else await Db.PlanApiScenarios.Where(t => t.Id == rowId).ExecuteUpdateAsync(s => s.SetProperty(t => t.LastExecResult, result).SetProperty(t => t.LastReportId, report.Id).SetProperty(t => t.LastExecutedAt, DateTime.UtcNow));
    await PlanService.RefreshPlanStatusAsync(Db, p!);
    return Ok(new { reportId = report.Id, result });
  }

  // ---- 计划执行 ----

  private async Task<IActionResult> StartAsync(List<TestPlan> plans, string trigger)
  {
    var by = (await DisplayNamesAsync(new[] { CurrentUser }))(CurrentUser) ?? CurrentUser;
    var started = new List<object>();
    foreach (var p in plans)
    {
      if (p.Status == QaCodes.Archived) continue;
      if (await Db.PlanExecutions.AnyAsync(e => e.PlanId == p.Id && e.Status == PlanExecutionStatus.Running)) continue; // 正在执行的不重复开始
      var e = await _runner.StartAsync(Db, p, trigger, CurrentUser, by);
      started.Add(new { e.Id, e.Num, e.PlanId });
      Log("plan", p.Id, "execute", trigger);
    }
    await Db.SaveChangesAsync();
    return Ok(new { started });
  }

  /// <summary>执行计划（计划组 = 组内每个计划各执行一次）：后台跑接口用例 / 场景，跑完自动生成报告。</summary>
  [HttpPost("{id:int}/execute")]
  [RequirePermission("plan:execute")]
  public async Task<IActionResult> Execute(int id)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    if (p.Status == QaCodes.Archived) return Archived();
    var plans = p.Type == PlanTypes.Group ? await Db.TestPlans.Where(c => c.GroupId == id).OrderBy(c => c.Num).ToListAsync() : new List<TestPlan> { p };
    if (plans.Count == 0) return Invalid("plan.groupEmpty", "The plan group has no plans.");
    return await StartAsync(plans, QaCodes.Manual);
  }

  [HttpPost("batch-execute")]
  [RequirePermission("plan:execute")]
  public async Task<IActionResult> BatchExecute([FromBody] PlanIdsDto dto)
  {
    var picked = await Db.TestPlans.Where(p => dto.Ids.Contains(p.Id)).ToListAsync();
    var groupIds = picked.Where(p => p.Type == PlanTypes.Group).Select(p => p.Id).ToList();
    var kids = await Db.TestPlans.Where(c => c.GroupId != null && groupIds.Contains(c.GroupId.Value)).ToListAsync();
    var plans = picked.Where(p => p.Type == PlanTypes.Plan).Concat(kids).GroupBy(p => p.Id).Select(g => g.First()).OrderBy(p => p.Num).ToList();
    return await StartAsync(plans, ApiCodes.Batch);
  }

  /// <summary>执行历史（计划组含组内计划的执行）。</summary>
  [HttpGet("{id:int}/executions")]
  public async Task<IActionResult> ExecutionHistory(int id, [FromQuery] ExecQuery q)
  {
    var p = await Db.TestPlans.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlan();
    var ids = await PlanService.PlanIdsOfAsync(Db, p);
    var query = Db.PlanExecutions.Where(e => ids.Contains(e.PlanId));
    if (!string.IsNullOrEmpty(q.Status)) query = query.Where(e => e.Status == q.Status);
    if (!string.IsNullOrWhiteSpace(q.Keyword)) query = query.Where(e => e.Num.ToString() == q.Keyword.Trim());
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var rows = await query.OrderByDescending(e => e.Id).Skip(skip).Take(take).ToListAsync();
    var planNames = await Db.TestPlans.Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => new { x.Num, x.Name });
    var reportIds = rows.Where(r => r.ReportId != null).Select(r => r.ReportId!.Value).ToList();
    var reports = await Db.TestPlanReports.Where(r => reportIds.Contains(r.Id)).Select(r => r.Id).ToListAsync();
    return Ok(new
    {
      total,
      items = rows.Select(e => new
      {
        e.Id, e.Num, e.PlanId, planNum = planNames.GetValueOrDefault(e.PlanId)?.Num, planName = planNames.GetValueOrDefault(e.PlanId)?.Name,
        e.TriggerMode, status = e.Status == PlanExecutionStatus.Running && !PlanExecutionRunner.IsRunning(e.Id) ? PlanExecutionStatus.Stopped : e.Status,
        e.Result, e.Total, e.Done, reportId = e.ReportId != null && reports.Contains(e.ReportId.Value) ? e.ReportId : null,
        e.Operator, e.StartTime, e.EndTime, e.Error, e.ResourcePoolName,
      }),
    });
  }

  [HttpPost("executions/{eid:int}/stop")]
  [RequirePermission("plan:execute")]
  public async Task<IActionResult> Stop(int eid)
  {
    var e = await Db.PlanExecutions.FirstOrDefaultAsync(x => x.Id == eid);
    if (e == null) return Missing("plan.executionNotFound", "The execution does not exist.");
    if (e.Status != PlanExecutionStatus.Running) return Ok();
    if (PlanExecutionRunner.IsRunning(eid)) _runner.Stop(eid);
    else { e.Status = PlanExecutionStatus.Stopped; e.EndTime ??= DateTime.UtcNow; await Db.SaveChangesAsync(); } // 进程重启后遗留的记录
    return Ok();
  }
}
