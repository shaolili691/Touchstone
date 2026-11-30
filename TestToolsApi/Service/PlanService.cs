using System.Text.Json;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 测试计划的公共逻辑：状态推导、报告生成、计划执行（基线 TestPlanExecuteService / TestPlanReportService）。
/// 计划的用例 = 功能用例（人工执行）+ 接口用例 + 场景（执行时按测试点配置运行），统计与报告三者合计。
/// </summary>
public static class PlanService
{
  public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

  public record Counts(int Total, int Success, int Error, int Blocked, int Done);

  /// <summary>计划内全部用例（三种）的结果统计。</summary>
  public static async Task<Dictionary<int, Counts>> CountsAsync(AppDbContext db, List<int> planIds)
  {
    var rows = await db.PlanFunctionalCases.Where(t => planIds.Contains(t.PlanId)).Select(t => new { t.PlanId, R = t.LastExecResult })
      .Concat(db.PlanApiCases.Where(t => planIds.Contains(t.PlanId)).Select(t => new { t.PlanId, R = t.LastExecResult }))
      .Concat(db.PlanApiScenarios.Where(t => planIds.Contains(t.PlanId)).Select(t => new { t.PlanId, R = t.LastExecResult }))
      .ToListAsync();
    return rows.GroupBy(r => r.PlanId).ToDictionary(g => g.Key, g => new Counts(
      g.Count(), g.Count(x => x.R == QaCodes.Success), g.Count(x => x.R == QaCodes.Error), g.Count(x => x.R == QaCodes.Blocked), g.Count(x => x.R != QaCodes.Pending)));
  }

  public static Dictionary<string, PlanRunConfig> RunConfigsOf(TestPlan p)
  {
    Dictionary<string, PlanRunConfig>? map = null;
    if (!string.IsNullOrWhiteSpace(p.RunConfigJson))
      try { map = JsonSerializer.Deserialize<Dictionary<string, PlanRunConfig>>(p.RunConfigJson, Json); } catch (JsonException) { }
    map ??= new();
    foreach (var t in new[] { PlanCaseTypes.Api, PlanCaseTypes.Scenario }) map.TryAdd(t, new PlanRunConfig());
    return map;
  }

  /// <summary>测试点实际生效的运行配置：继承时取所属类型的配置。</summary>
  public static PlanRunConfig EffectiveConfig(PlanCollection c, Dictionary<string, PlanRunConfig> types) =>
    c.Extended && types.TryGetValue(c.Type, out var t) ? t
      : new PlanRunConfig { EnvironmentId = c.EnvironmentId, ExecuteMethod = c.ExecuteMethod, StopOnFail = c.StopOnFail, RetryOnFail = c.RetryOnFail, RetryTimes = c.RetryTimes, RetryInterval = c.RetryInterval, ResourcePoolId = c.ResourcePoolId };

  /// <summary>计划状态：未执行 PREPARED；部分执行 UNDERWAY；全部执行 COMPLETED（归档不变）。</summary>
  public static async Task RefreshPlanStatusAsync(AppDbContext db, TestPlan p)
  {
    if (p.Status != QaCodes.Archived)
    {
      var c = (await CountsAsync(db, new List<int> { p.Id })).GetValueOrDefault(p.Id) ?? new Counts(0, 0, 0, 0, 0);
      if (c.Done == 0) p.Status = QaCodes.Prepared;
      else
      {
        p.ActualStart ??= DateTime.UtcNow;
        if (c.Done == c.Total) { p.Status = QaCodes.Completed; p.ActualEnd ??= DateTime.UtcNow; }
        else { p.Status = QaCodes.Underway; p.ActualEnd = null; }
      }
    }
    await db.SaveChangesAsync();
    if (p.GroupId != null) await RefreshGroupStatusAsync(db, p.GroupId.Value);
  }

  /// <summary>计划组状态：组内全部完成 → COMPLETED；有进行中或部分完成 → UNDERWAY；否则 PREPARED。</summary>
  public static async Task RefreshGroupStatusAsync(AppDbContext db, int groupId)
  {
    var g = await db.TestPlans.FirstOrDefaultAsync(x => x.Id == groupId && x.Type == PlanTypes.Group);
    if (g == null || g.Status == QaCodes.Archived) return;
    var kids = await db.TestPlans.Where(c => c.GroupId == groupId && c.Status != QaCodes.Archived).Select(c => c.Status).ToListAsync();
    g.Status = kids.Count > 0 && kids.All(s => s == QaCodes.Completed) ? QaCodes.Completed
      : kids.Any(s => s is QaCodes.Underway or QaCodes.Completed) ? QaCodes.Underway : QaCodes.Prepared;
    if (g.Status != QaCodes.Prepared) g.ActualStart ??= DateTime.UtcNow;
    g.ActualEnd = g.Status == QaCodes.Completed ? g.ActualEnd ?? DateTime.UtcNow : null;
    await db.SaveChangesAsync();
  }

  public static async Task<List<int>> PlanIdsOfAsync(AppDbContext db, TestPlan p) =>
    p.Type == PlanTypes.Group ? await db.TestPlans.Where(c => c.GroupId == p.Id).Select(c => c.Id).ToListAsync() : new List<int> { p.Id };

  private static async Task<Dictionary<int, string>> UserNamesAsync(AppDbContext db, IEnumerable<int> ids)
  {
    var list = ids.Distinct().ToList();
    if (list.Count == 0) return new();
    return await db.Users.Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!);
  }

  /// <summary>
  /// 生成报告快照：功能用例 / 接口用例 / 场景当时的结果与汇总（计划组汇总组内全部计划）。
  /// layoutJson 为自定义报告的布局（null = 默认布局）。返回 null 表示计划里没有任何用例。
  /// </summary>
  public static async Task<TestPlanReport?> BuildReportAsync(AppDbContext db, TestPlan p, string triggerMode, string? createdBy, string? name, string? layoutJson, int? executionId)
  {
    var planIds = await PlanIdsOfAsync(db, p);
    var planNames = await db.TestPlans.Where(x => planIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
    var collections = await db.PlanCollections.Where(c => planIds.Contains(c.PlanId)).ToListAsync();
    var firstOf = collections.Where(c => c.Type == PlanCaseTypes.Functional).GroupBy(c => c.PlanId).ToDictionary(g => g.Key, g => g.OrderBy(c => c.Pos).First().Id);
    int CPos(int? cid) => collections.FirstOrDefault(c => c.Id == cid)?.Pos ?? 0;
    string? CName(int? cid) => collections.FirstOrDefault(c => c.Id == cid)?.Name;
    var rows = (await (from t in db.PlanFunctionalCases.Where(t => planIds.Contains(t.PlanId))
                       join c in db.FunctionalCases on t.CaseId equals c.Id
                       select new { t, c }).ToListAsync())
      .OrderBy(r => r.t.PlanId).ThenBy(r => CPos(r.t.CollectionId ?? firstOf.GetValueOrDefault(r.t.PlanId))).ThenBy(r => r.t.Pos).ToList();
    var apiRows = (await (from t in db.PlanApiCases.Where(t => planIds.Contains(t.PlanId))
                          join c in db.ApiTestCases on t.ApiCaseId equals c.Id
                          select new { t, c }).ToListAsync()).OrderBy(r => r.t.PlanId).ThenBy(r => CPos(r.t.CollectionId)).ThenBy(r => r.t.Pos).ToList();
    var scenarioRows = (await (from t in db.PlanApiScenarios.Where(t => planIds.Contains(t.PlanId))
                               join s in db.ApiScenarios on t.ScenarioId equals s.Id
                               select new { t, s }).ToListAsync()).OrderBy(r => r.t.PlanId).ThenBy(r => CPos(r.t.CollectionId)).ThenBy(r => r.t.Pos).ToList();
    if (rows.Count + apiRows.Count + scenarioRows.Count == 0) return null;
    var modules = await db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).ToDictionaryAsync(m => m.Id, m => m.Name);
    var names = await UserNamesAsync(db, rows.Where(r => r.t.ExecutorId != null).Select(r => r.t.ExecutorId!.Value)
      .Concat(apiRows.Where(r => r.t.ExecutorId != null).Select(r => r.t.ExecutorId!.Value))
      .Concat(scenarioRows.Where(r => r.t.ExecutorId != null).Select(r => r.t.ExecutorId!.Value)));
    var bugRows = await db.BugCases.Where(b => b.PlanId != null && planIds.Contains(b.PlanId.Value)).Select(b => new { PlanId = b.PlanId!.Value, b.CaseId, b.BugId }).ToListAsync();
    int total = rows.Count, success = rows.Count(r => r.t.LastExecResult == QaCodes.Success), error = rows.Count(r => r.t.LastExecResult == QaCodes.Error),
        blocked = rows.Count(r => r.t.LastExecResult == QaCodes.Blocked), pending = rows.Count(r => r.t.LastExecResult == QaCodes.Pending);
    int apiOk = apiRows.Count(r => r.t.LastExecResult == QaCodes.Success), apiErr = apiRows.Count(r => r.t.LastExecResult == QaCodes.Error);
    int scOk = scenarioRows.Count(r => r.t.LastExecResult == QaCodes.Success), scErr = scenarioRows.Count(r => r.t.LastExecResult == QaCodes.Error);
    var all = total + apiRows.Count + scenarioRows.Count;
    var allDone = (total - pending) + apiRows.Count(r => r.t.LastExecResult != QaCodes.Pending) + scenarioRows.Count(r => r.t.LastExecResult != QaCodes.Pending);
    var passRate = Math.Round(100.0 * (success + apiOk + scOk) / all, 2);
    // 执行时间段：计划执行记录优先，否则取用例执行时间的最早 / 最晚
    var execution = executionId != null ? await db.PlanExecutions.Where(e => e.Id == executionId).Select(e => new { e.StartTime, e.EndTime }).FirstOrDefaultAsync() : null;
    var executedAt = rows.Select(r => r.t.LastExecutedAt).Concat(apiRows.Select(r => r.t.LastExecutedAt)).Concat(scenarioRows.Select(r => r.t.LastExecutedAt))
      .Where(t => t != null).Select(t => t!.Value).ToList();
    DateTime? startTime = execution?.StartTime ?? (executedAt.Count > 0 ? executedAt.Min() : null);
    DateTime? endTime = execution != null ? execution.EndTime ?? DateTime.UtcNow : (executedAt.Count > 0 ? executedAt.Max() : null);
    var report = new TestPlanReport
    {
      PlanId = p.Id, Name = string.IsNullOrWhiteSpace(name) ? $"{p.Name}-{DateTime.Now:yyyy-MM-dd HH:mm:ss}" : name.Trim()[..Math.Min(255, name.Trim().Length)],
      Total = total, Success = success, Error = error, Blocked = blocked, Pending = pending,
      ApiTotal = apiRows.Count, ApiSuccess = apiOk, ApiError = apiErr, ScenarioTotal = scenarioRows.Count, ScenarioSuccess = scOk, ScenarioError = scErr,
      PassRate = passRate, ExecuteRate = Math.Round(100.0 * allDone / all, 2), PassThreshold = p.PassThreshold, IsGroup = p.Type == PlanTypes.Group,
      BugCount = bugRows.Select(b => b.BugId).Distinct().Count(), TriggerMode = triggerMode, ExecutionId = executionId, LayoutJson = layoutJson,
      Result = passRate >= p.PassThreshold ? QaCodes.Success : QaCodes.Error, CreatedBy = createdBy, StartTime = startTime, EndTime = endTime,
    };
    db.TestPlanReports.Add(report);
    await db.SaveChangesAsync();
    string? PlanName(int pid) => report.IsGroup ? planNames.GetValueOrDefault(pid) : null;
    foreach (var r in rows)
    {
      var cid = r.t.CollectionId ?? firstOf.GetValueOrDefault(r.t.PlanId);
      db.TestPlanReportCases.Add(new TestPlanReportCase
      {
        ReportId = report.Id, CaseId = r.c.Id, CaseNum = r.c.Num, Name = r.c.Name, Priority = r.c.Priority,
        ModuleName = r.c.ModuleId != null ? modules.GetValueOrDefault(r.c.ModuleId.Value) : null,
        CollectionName = CName(cid), PlanName = PlanName(r.t.PlanId),
        Result = r.t.LastExecResult, Executor = r.t.ExecutorId != null ? names.GetValueOrDefault(r.t.ExecutorId.Value) : null, ExecutedAt = r.t.LastExecutedAt,
        BugCount = bugRows.Count(b => b.PlanId == r.t.PlanId && b.CaseId == r.c.Id),
      });
    }
    foreach (var r in apiRows)
      db.TestPlanReportApiItems.Add(new TestPlanReportApiItem
      {
        ReportId = report.Id, Type = PlanCaseTypes.Api, ResourceId = r.c.Id, Num = r.c.Num, Name = r.c.Name, Priority = r.c.Priority, CollectionName = CName(r.t.CollectionId),
        PlanName = PlanName(r.t.PlanId), Result = r.t.LastExecResult, ApiReportId = r.t.LastReportId, ExecutedAt = r.t.LastExecutedAt,
        Executor = r.t.ExecutorId != null ? names.GetValueOrDefault(r.t.ExecutorId.Value) : null,
      });
    foreach (var r in scenarioRows)
      db.TestPlanReportApiItems.Add(new TestPlanReportApiItem
      {
        ReportId = report.Id, Type = PlanCaseTypes.Scenario, ResourceId = r.s.Id, Num = r.s.Num, Name = r.s.Name, Priority = r.s.Priority, CollectionName = CName(r.t.CollectionId),
        PlanName = PlanName(r.t.PlanId), Result = r.t.LastExecResult, ApiReportId = r.t.LastReportId, ExecutedAt = r.t.LastExecutedAt,
        Executor = r.t.ExecutorId != null ? names.GetValueOrDefault(r.t.ExecutorId.Value) : null,
      });
    await db.SaveChangesAsync();
    return report;
  }
}

/// <summary>
/// 计划执行（基线"执行"）：按测试点顺序跑接口用例与场景（测试点配置：环境、串行 / 并行、失败停止、失败重试），
/// 更新计划内的结果，跑完后自动生成报告并记入执行历史。在后台运行，接口立即返回执行记录。
/// 功能用例是人工执行的，不在这里跑，但会进入报告。
/// </summary>
public class PlanExecutionRunner
{
  private readonly IServiceScopeFactory _scopes;
  private readonly ILogger<PlanExecutionRunner> _log;
  private readonly ResourcePoolGate _pools;
  private static readonly System.Collections.Concurrent.ConcurrentDictionary<int, CancellationTokenSource> Running = new();
  public PlanExecutionRunner(IServiceScopeFactory scopes, ILogger<PlanExecutionRunner> log, ResourcePoolGate pools) { _scopes = scopes; _log = log; _pools = pools; }

  public static bool IsRunning(int executionId) => Running.ContainsKey(executionId);

  public void Stop(int executionId) { if (Running.TryGetValue(executionId, out var cts)) cts.Cancel(); }

  /// <summary>建一条执行记录并在后台开始执行。</summary>
  public async Task<PlanExecution> StartAsync(AppDbContext db, TestPlan plan, string triggerMode, string user, string userDisplay)
  {
    var num = (await db.PlanExecutions.MaxAsync(e => (int?)e.Num) ?? 100000) + 1;
    var exec = new PlanExecution
    {
      PlanId = plan.Id, Num = num, TriggerMode = triggerMode, Operator = userDisplay,
      Total = await db.PlanApiCases.CountAsync(t => t.PlanId == plan.Id) + await db.PlanApiScenarios.CountAsync(t => t.PlanId == plan.Id),
    };
    db.PlanExecutions.Add(exec);
    await db.SaveChangesAsync();
    var cts = new CancellationTokenSource(TimeSpan.FromHours(2));
    Running[exec.Id] = cts;
    var projectId = plan.ProjectId; var planId = plan.Id; var execId = exec.Id;
    _ = Task.Run(() => RunAsync(projectId, planId, execId, triggerMode, user, userDisplay, cts.Token));
    return exec;
  }

  private IServiceScope ScopeFor(int projectId)
  {
    var scope = _scopes.CreateScope();
    var tenant = scope.ServiceProvider.GetRequiredService<ITenantContext>();
    tenant.ProjectId = projectId;
    return scope;
  }

  public record Item(string Type, int RowId, int ResourceId);

  private async Task RunAsync(int projectId, int planId, int execId, string triggerMode, string user, string userDisplay, CancellationToken ct)
  {
    try
    {
      using var scope = ScopeFor(projectId);
      var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
      var plan = await db.TestPlans.FirstAsync(p => p.Id == planId, ct);
      var types = PlanService.RunConfigsOf(plan);
      var collections = await db.PlanCollections.Where(c => c.PlanId == planId && c.Type != PlanCaseTypes.Functional)
        .OrderBy(c => c.Type == PlanCaseTypes.Api ? 0 : 1).ThenBy(c => c.Pos).ThenBy(c => c.Id).ToListAsync(ct);
      var apiRows = await db.PlanApiCases.Where(t => t.PlanId == planId).OrderBy(t => t.Pos).ThenBy(t => t.Id).ToListAsync(ct);
      var scenarioRows = await db.PlanApiScenarios.Where(t => t.PlanId == planId).OrderBy(t => t.Pos).ThenBy(t => t.Id).ToListAsync(ct);
      var orgId = await db.Projects.IgnoreQueryFilters().Where(p => p.Id == projectId).Select(p => p.OrganizationId).FirstAsync(ct);
      foreach (var c in collections)
      {
        if (ct.IsCancellationRequested) break;
        var cfg = PlanService.EffectiveConfig(c, types);
        // 资源池：决定并发（单任务并发 + 资源池总并发）。执行仍在本服务内。
        var pool = await ResourcePools.PickForProjectAsync(db, projectId, cfg.ResourcePoolId, ct);
        var poolGate = pool == null ? null : _pools.For(pool);
        var taskLimit = pool == null ? 3 : ResourcePools.TaskConcurrency(pool);
        if (pool != null)
        {
          var ex0 = await db.PlanExecutions.FirstAsync(e => e.Id == execId, ct);
          if (ex0.ResourcePoolId == null) { ex0.ResourcePoolId = pool.Id; ex0.ResourcePoolName = pool.Name; await db.SaveChangesAsync(ct); }
        }
        async Task<bool> RunGated(Item it)
        {
          if (poolGate != null) await poolGate.WaitAsync(ct);
          try { return await RunItemAsync(projectId, planId, execId, it, cfg, triggerMode, user, ct); } finally { poolGate?.Release(); }
        }
        var items = c.Type == PlanCaseTypes.Api
          ? apiRows.Where(r => r.CollectionId == c.Id).Select(r => new Item(c.Type, r.Id, r.ApiCaseId)).ToList()
          : scenarioRows.Where(r => r.CollectionId == c.Id).Select(r => new Item(c.Type, r.Id, r.ScenarioId)).ToList();
        if (items.Count == 0) continue;
        if (cfg.ExecuteMethod == PlanRunConfig.Parallel)
        {
          using var gate = new SemaphoreSlim(taskLimit);
          await Task.WhenAll(items.Select(async it =>
          {
            await gate.WaitAsync(ct);
            try { await RunGated(it); } finally { gate.Release(); }
          }));
        }
        else
        {
          foreach (var it in items)
          {
            if (ct.IsCancellationRequested) break;
            var ok = await RunGated(it);
            if (!ok && cfg.StopOnFail) break;
          }
        }
      }
      // 状态、报告、执行记录
      db.ChangeTracker.Clear();
      plan = await db.TestPlans.FirstAsync(p => p.Id == planId, CancellationToken.None);
      await PlanService.RefreshPlanStatusAsync(db, plan);
      var report = await PlanService.BuildReportAsync(db, plan, triggerMode, userDisplay, null, null, execId);
      var exec = await db.PlanExecutions.FirstAsync(e => e.Id == execId, CancellationToken.None);
      exec.ReportId = report?.Id; exec.Result = report?.Result ?? QaCodes.Pending; exec.EndTime = DateTime.UtcNow;
      exec.Status = ct.IsCancellationRequested ? PlanExecutionStatus.Stopped : PlanExecutionStatus.Completed;
      await db.SaveChangesAsync(CancellationToken.None);
    }
    catch (Exception ex)
    {
      _log.LogWarning(ex, "Plan execution {Execution} failed", execId);
      try
      {
        using var scope = ScopeFor(projectId);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var exec = await db.PlanExecutions.FirstOrDefaultAsync(e => e.Id == execId);
        if (exec != null) { exec.Status = PlanExecutionStatus.Stopped; exec.Result = QaCodes.Error; exec.EndTime = DateTime.UtcNow; exec.Error = ex.Message.Length > 1000 ? ex.Message[..1000] : ex.Message; await db.SaveChangesAsync(); }
      }
      catch (Exception inner) { _log.LogWarning(inner, "Could not record the failure of plan execution {Execution}", execId); }
    }
    finally { if (Running.TryRemove(execId, out var cts)) cts.Dispose(); }
  }

  /// <summary>跑一个接口用例 / 场景（失败按配置重试），把结果写回计划。每条用自己的作用域（并行时互不干扰）。</summary>
  private async Task<bool> RunItemAsync(int projectId, int planId, int execId, Item it, PlanRunConfig cfg, string triggerMode, string user, CancellationToken ct)
  {
    using var scope = ScopeFor(projectId);
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var runner = scope.ServiceProvider.GetRequiredService<ApiRequestRunner>();
    var attempts = 1 + (cfg.RetryOnFail ? Math.Clamp(cfg.RetryTimes, 0, 10) : 0);
    ApiReport? report = null;
    for (var i = 0; i < attempts && !ct.IsCancellationRequested; i++)
    {
      if (i > 0 && cfg.RetryInterval > 0) await Task.Delay(Math.Min(cfg.RetryInterval, 60000), ct);
      if (!await runner.UseEnvironmentAsync(cfg.EnvironmentId)) await runner.UseEnvironmentAsync(null);
      report = await RunOnceAsync(db, runner, it, user, ct);
      if (report == null || report.Status == QaCodes.Success) break;
    }
    var ok = report?.Status == QaCodes.Success;
    if (it.Type == PlanCaseTypes.Api)
    {
      var row = await db.PlanApiCases.FirstOrDefaultAsync(r => r.Id == it.RowId, CancellationToken.None);
      if (row != null) { row.LastExecResult = ok ? QaCodes.Success : QaCodes.Error; row.LastReportId = report?.Id; row.LastExecutedAt = DateTime.UtcNow; }
    }
    else
    {
      var row = await db.PlanApiScenarios.FirstOrDefaultAsync(r => r.Id == it.RowId, CancellationToken.None);
      if (row != null) { row.LastExecResult = ok ? QaCodes.Success : QaCodes.Error; row.LastReportId = report?.Id; row.LastExecutedAt = DateTime.UtcNow; }
    }
    await db.PlanExecutions.Where(e => e.Id == execId).ExecuteUpdateAsync(s => s.SetProperty(e => e.Done, e => e.Done + 1), CancellationToken.None);
    await db.SaveChangesAsync(CancellationToken.None);
    return ok;
  }

  /// <summary>执行一次：接口用例或场景，生成接口报告（触发方式 TEST_PLAN）。用例 / 场景已删除时返回 null。</summary>
  public static async Task<ApiReport?> RunOnceAsync(AppDbContext db, ApiRequestRunner runner, Item it, string user, CancellationToken ct)
  {
    if (it.Type == PlanCaseTypes.Api)
    {
      var c = await db.ApiTestCases.FirstOrDefaultAsync(x => x.Id == it.ResourceId && !x.Deleted, ct);
      var d = c == null ? null : await db.ApiDefinitions.AsNoTracking().FirstOrDefaultAsync(x => x.Id == c.DefinitionId, ct);
      return c == null || d == null ? null : await runner.RunCaseAsync(c, d.Protocol, ApiCodes.TestPlan, user, ct);
    }
    var s = await db.ApiScenarios.AsNoTracking().FirstOrDefaultAsync(x => x.Id == it.ResourceId && !x.Deleted, ct);
    return s == null || s.StepCount == 0 ? null : await runner.RunScenarioAsync(s, ApiCodes.TestPlan, user, ct);
  }

  public static Item ItemOf(string type, int rowId, int resourceId) => new(type, rowId, resourceId);
}
