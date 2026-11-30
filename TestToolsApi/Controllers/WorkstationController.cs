using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 工作台（基线 /workstation，design.md §8.1）：首页卡片统计、我的待办、我关注的、我创建的。
/// 工作台跨项目：每张卡片自带项目选择，所以接口不在 /projects/{id} 下，而是按传入的项目逐个校验——
/// 只统计用户能进入、模块已开启、并且有对应查询权限的项目。数据查询绕开全局过滤器，按项目 ID 显式过滤。
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1/workstation")]
public class WorkstationController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;
  public WorkstationController(AppDbContext db, PlatformAccess access) { _db = db; _access = access; }

  private string Me => _access.Username;
  private int MeId => _access.UserId;

  /// <summary>统计项 → (所需权限, 所属模块)</summary>
  private static readonly Dictionary<string, (string Permission, string Module)> OverviewKeys = new()
  {
    ["FUNCTIONAL"] = ("case:read", ProjectModules.Case),
    ["CASE_REVIEW"] = ("case.review:read", ProjectModules.Case),
    ["API"] = ("api.definition:read", ProjectModules.Api),
    ["API_CASE"] = ("api.case:read", ProjectModules.Api),
    ["API_SCENARIO"] = ("api.scenario:read", ProjectModules.Api),
    ["TEST_PLAN"] = ("plan:read", ProjectModules.Plan),
    ["BUG_COUNT"] = ("bug:read", ProjectModules.Bug),
  };

  private record Allowed(Project Project, HashSet<string> Permissions, string[] Modules)
  {
    public bool Can(string permission, string module) => Permissions.Contains(permission) && Modules.Contains(module);
  }

  /// <summary>用户能进入的、可用的项目（传了 ids 就只取其中的）。</summary>
  private async Task<List<Allowed>> ProjectsAsync(IEnumerable<int>? ids)
  {
    var idList = ids?.Distinct().Take(200).ToList();
    var q = _db.Projects.AsNoTracking().Where(p => p.DeletedAt == null && p.Enabled);
    if (idList != null) q = q.Where(p => idList.Contains(p.Id));
    var projects = await q.OrderBy(p => p.Id).ToListAsync();
    var orgIds = projects.Select(p => p.OrganizationId).Distinct().ToList();
    var liveOrgs = await _db.Organizations.Where(o => orgIds.Contains(o.Id) && o.DeletedAt == null && o.Enabled).Select(o => o.Id).ToListAsync();
    var result = new List<Allowed>();
    foreach (var p in projects.Where(p => liveOrgs.Contains(p.OrganizationId)))
    {
      if (!await _access.CanEnterProjectAsync(p)) continue;
      var perms = await _access.ProjectPermissionsAsync(p);
      if (perms != null) result.Add(new Allowed(p, perms, ProjectModules.Parse(p.EnabledModules)));
    }
    return result;
  }

  // ---------------- 卡片布局 ----------------

  [HttpGet("layout")]
  public async Task<IActionResult> GetLayout()
  {
    var json = await _db.UserPreferences.Where(p => p.UserId == MeId).Select(p => p.WorkbenchLayoutJson).FirstOrDefaultAsync();
    if (string.IsNullOrWhiteSpace(json)) return Ok(new { cards = (object?)null });
    try { return Ok(new { cards = JsonDocument.Parse(json).RootElement.Clone() }); } catch (JsonException) { return Ok(new { cards = (object?)null }); }
  }

  public class LayoutCard
  {
    public string Key { get; set; } = string.Empty;
    public bool FullScreen { get; set; }
    public List<int>? ProjectIds { get; set; }
    public bool SelectAll { get; set; }
    public List<int>? HandleUsers { get; set; }
    public int? PlanId { get; set; }
  }

  [HttpPut("layout")]
  public async Task<IActionResult> SaveLayout([FromBody] List<LayoutCard> cards)
  {
    if (cards.Count > 50) return ApiError.BadRequest("workbench.tooManyCards", "Too many cards.");
    var clean = cards.Where(c => Cards.Contains(c.Key)).GroupBy(c => c.Key).Select(g => g.First()).ToList();
    var pref = await _db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == MeId);
    if (pref == null) { pref = new UserPreference { UserId = MeId }; _db.UserPreferences.Add(pref); }
    pref.WorkbenchLayoutJson = JsonSerializer.Serialize(clean, ApiRequestRunner.Json);
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>恢复默认布局（清掉保存的卡片；空列表则是"一张卡片都不显示"）。</summary>
  [HttpDelete("layout")]
  public async Task<IActionResult> ResetLayout()
  {
    var pref = await _db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == MeId);
    if (pref != null) { pref.WorkbenchLayoutJson = null; await _db.SaveChangesAsync(); }
    return Ok();
  }

  public static readonly HashSet<string> Cards = new()
  {
    "PROJECT_VIEW", "PROJECT_PLAN_VIEW", "PROJECT_MEMBER_VIEW", "CREATE_BY_ME", "CASE_COUNT", "ASSOCIATE_CASE_COUNT", "REVIEW_CASE_COUNT", "REVIEWING_BY_ME",
    "API_COUNT", "API_CASE_COUNT", "SCENARIO_COUNT", "API_CHANGE", "TEST_PLAN_COUNT", "PLAN_LEGACY_BUG", "BUG_COUNT", "CREATE_BUG_BY_ME", "HANDLE_BUG_BY_ME", "BUG_HANDLE_USER",
  };

  // ---------------- 卡片数据 ----------------

  public class CardQuery
  {
    public string Key { get; set; } = string.Empty;
    public List<int>? ProjectIds { get; set; }
    /// <summary>近 N 天；为 0 时用 StartTime / EndTime（毫秒时间戳）</summary>
    public int DayNumber { get; set; } = 3;
    public long? StartTime { get; set; }
    public long? EndTime { get; set; }
    public List<int>? HandleUsers { get; set; }
    public int? PlanId { get; set; }
  }

  private static (DateTime from, DateTime to) Range(CardQuery q)
  {
    if (q.DayNumber > 0) return (DateTime.UtcNow.Date.AddDays(-(q.DayNumber - 1)), DateTime.UtcNow.AddMinutes(1));
    var from = q.StartTime is > 0 ? DateTimeOffset.FromUnixTimeMilliseconds(q.StartTime.Value).UtcDateTime : DateTime.UtcNow.AddDays(-7);
    var to = q.EndTime is > 0 ? DateTimeOffset.FromUnixTimeMilliseconds(q.EndTime.Value).UtcDateTime : DateTime.UtcNow.AddMinutes(1);
    return (from, to);
  }

  private static double Rate(int part, int total) => total == 0 ? 0 : Math.Round(100.0 * part / total, 2);

  private IQueryable<T> Of<T>(IEnumerable<int> projectIds) where T : class, IProjectScoped
  {
    var ids = projectIds.ToList();
    return _db.Set<T>().IgnoreQueryFilters().Where(e => ids.Contains(e.ProjectId));
  }

  [HttpPost("card")]
  public async Task<IActionResult> Card([FromBody] CardQuery q)
  {
    if (!Cards.Contains(q.Key)) return ApiError.BadRequest("workbench.unknownCard", "Unknown card.");
    var (from, to) = Range(q);
    var multi = q.Key is "PROJECT_VIEW" or "CREATE_BY_ME";
    var projects = await ProjectsAsync(q.ProjectIds is { Count: > 0 } ? (multi ? q.ProjectIds : q.ProjectIds.Take(1)) : null);
    if (!multi) projects = projects.Take(1).ToList();
    if (projects.Count == 0) return Ok(new { noProject = true });
    var one = projects[0];
    object data = q.Key switch
    {
      "PROJECT_VIEW" => await OverviewAsync(projects, from, to, null),
      "CREATE_BY_ME" => await OverviewAsync(projects, from, to, Me),
      "PROJECT_MEMBER_VIEW" => await MemberViewAsync(one, from, to, q.HandleUsers),
      "PROJECT_PLAN_VIEW" => await PlanViewAsync(one, q.PlanId),
      "CASE_COUNT" => await CaseCountAsync(one, from, to),
      "ASSOCIATE_CASE_COUNT" => await AssociateCaseAsync(one, from, to),
      "REVIEW_CASE_COUNT" => await ReviewCountAsync(one, from, to),
      "REVIEWING_BY_ME" => await ReviewingByMeAsync(one),
      "API_COUNT" => await ApiCountAsync(one, from, to),
      "API_CASE_COUNT" => await ApiCaseCountAsync(one, from, to),
      "SCENARIO_COUNT" => await ScenarioCountAsync(one, from, to),
      "API_CHANGE" => await ApiChangeAsync(one, from, to),
      "TEST_PLAN_COUNT" => await PlanCountAsync(one, from, to),
      "PLAN_LEGACY_BUG" => await BugCountAsync(one, from, to, "plan"),
      "BUG_COUNT" => await BugCountAsync(one, from, to, null),
      "CREATE_BUG_BY_ME" => await BugCountAsync(one, from, to, "created"),
      "HANDLE_BUG_BY_ME" => await BugCountAsync(one, from, to, "handle"),
      "BUG_HANDLE_USER" => await BugHandlersAsync(one, from, to, q.HandleUsers),
      _ => new { },
    };
    return Ok(new { projectId = one.Project.Id, projectIds = projects.Select(p => p.Project.Id), data });
  }

  private static object Denied => new { noPermission = true };

  /// <summary>项目概览 / 我创建的：每个项目在时间范围内新建的各类数据数量。</summary>
  private async Task<object> OverviewAsync(List<Allowed> projects, DateTime from, DateTime to, string? createdBy)
  {
    var items = new List<object>();
    foreach (var (key, (perm, module)) in OverviewKeys)
    {
      var pids = projects.Where(p => p.Can(perm, module)).Select(p => p.Project.Id).ToList();
      Dictionary<int, int> counts = new();
      if (pids.Count > 0)
      {
        async Task<Dictionary<int, int>> Group<T>(IQueryable<T> src, System.Linq.Expressions.Expression<Func<T, bool>> filter) where T : class, IProjectScoped =>
          await src.Where(filter).GroupBy(e => e.ProjectId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
        counts = key switch
        {
          "FUNCTIONAL" => await Group(Of<FunctionalCase>(pids), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && (createdBy == null || e.CreatedBy == createdBy)),
          "CASE_REVIEW" => await Group(Of<CaseReview>(pids), e => e.CreatedAt >= from && e.CreatedAt <= to && (createdBy == null || e.CreatedBy == createdBy)),
          "API" => await Group(Of<ApiDefinition>(pids), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && (createdBy == null || e.CreatedBy == createdBy)),
          "API_CASE" => await Group(Of<ApiTestCase>(pids), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && (createdBy == null || e.CreatedBy == createdBy)),
          "API_SCENARIO" => await Group(Of<ApiScenario>(pids), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && (createdBy == null || e.CreatedBy == createdBy)),
          "TEST_PLAN" => await Group(Of<TestPlan>(pids), e => e.CreatedAt >= from && e.CreatedAt <= to && (createdBy == null || e.CreatedBy == createdBy)),
          _ => await Group(Of<Bug>(pids), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && (createdBy == null || e.CreatedBy == createdBy)),
        };
      }
      var values = projects.Select(p => counts.GetValueOrDefault(p.Project.Id)).ToList();
      items.Add(new { key, permitted = pids.Count > 0, total = values.Sum(), values });
    }
    return new { projects = projects.Select(p => new { p.Project.Id, p.Project.Name }), items };
  }

  private async Task<List<(int Id, string Username, string Name)>> MembersAsync(int projectId)
  {
    var ids = await _db.UserGroupMembers.Where(m => m.Scope == Scopes.Project && m.ScopeId == projectId).Select(m => m.UserId).Distinct().ToListAsync();
    return (await _db.Users.Where(u => ids.Contains(u.Id)).OrderBy(u => u.Username).Select(u => new { u.Id, u.Username, u.Name }).ToListAsync())
      .Select(u => (u.Id, u.Username, string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!)).ToList();
  }

  /// <summary>人员概览：所选成员在时间范围内新建的各类数据。</summary>
  private async Task<object> MemberViewAsync(Allowed a, DateTime from, DateTime to, List<int>? userIds)
  {
    var all = await MembersAsync(a.Project.Id);
    var members = userIds is { Count: > 0 } ? all.Where(m => userIds.Contains(m.Id)).ToList() : all;
    var names = members.Select(m => m.Username).ToList();
    var pid = new[] { a.Project.Id };
    var items = new List<object>();
    foreach (var (key, (perm, module)) in OverviewKeys)
    {
      if (!a.Can(perm, module)) { items.Add(new { key, permitted = false, total = 0, values = members.Select(_ => 0) }); continue; }
      async Task<Dictionary<string, int>> Group<T>(IQueryable<T> src, System.Linq.Expressions.Expression<Func<T, bool>> filter, System.Linq.Expressions.Expression<Func<T, string?>> by) where T : class =>
        (await src.Where(filter).GroupBy(by).Select(g => new { g.Key, N = g.Count() }).ToListAsync()).Where(x => x.Key != null).ToDictionary(x => x.Key!, x => x.N);
      var counts = key switch
      {
        "FUNCTIONAL" => await Group(Of<FunctionalCase>(pid), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && names.Contains(e.CreatedBy!), e => e.CreatedBy),
        "CASE_REVIEW" => await Group(Of<CaseReview>(pid), e => e.CreatedAt >= from && e.CreatedAt <= to && names.Contains(e.CreatedBy!), e => e.CreatedBy),
        "API" => await Group(Of<ApiDefinition>(pid), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && names.Contains(e.CreatedBy!), e => e.CreatedBy),
        "API_CASE" => await Group(Of<ApiTestCase>(pid), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && names.Contains(e.CreatedBy!), e => e.CreatedBy),
        "API_SCENARIO" => await Group(Of<ApiScenario>(pid), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && names.Contains(e.CreatedBy!), e => e.CreatedBy),
        "TEST_PLAN" => await Group(Of<TestPlan>(pid), e => e.CreatedAt >= from && e.CreatedAt <= to && names.Contains(e.CreatedBy!), e => e.CreatedBy),
        _ => await Group(Of<Bug>(pid), e => !e.Deleted && e.CreatedAt >= from && e.CreatedAt <= to && names.Contains(e.CreatedBy!), e => e.CreatedBy),
      };
      var values = members.Select(m => counts.GetValueOrDefault(m.Username)).ToList();
      items.Add(new { key, permitted = true, total = values.Sum(), values });
    }
    return new { members = members.Select(m => new { m.Id, m.Name }), allMembers = all.Select(m => new { m.Id, m.Name }), items };
  }

  /// <summary>
  /// 计划下拉（基线 getPlanOption）：未归档的计划组（含其中的计划）和不在组里的计划，按创建时间倒序；空计划组不出现。
  /// </summary>
  private async Task<List<object>> PlanOptionsAsync(int projectId)
  {
    var pid = new[] { projectId };
    var rows = await Of<TestPlan>(pid).Where(p => p.Status != QaCodes.Archived)
      .Select(p => new { p.Id, p.Name, p.Type, p.GroupId, p.CreatedAt }).ToListAsync();
    var groups = rows.Where(r => r.Type == PlanTypes.Group).ToDictionary(r => r.Id);
    var result = new List<(DateTime At, object Node)>();
    foreach (var g in groups.Values)
    {
      var children = rows.Where(r => r.Type == PlanTypes.Plan && r.GroupId == g.Id).OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id)
        .Select(r => (object)new { value = r.Id, label = r.Name }).ToList();
      if (children.Count > 0) result.Add((g.CreatedAt, new { value = g.Id, label = g.Name, isGroup = true, children }));
    }
    foreach (var p in rows.Where(r => r.Type == PlanTypes.Plan && (r.GroupId == null || !groups.ContainsKey(r.GroupId.Value))))
      result.Add((p.CreatedAt, new { value = p.Id, label = p.Name, isGroup = false }));
    return result.OrderByDescending(x => x.At).Select(x => x.Node).ToList();
  }

  /// <summary>测试计划概览的级联选择：某个项目下的计划（计划组 › 计划）。</summary>
  [HttpGet("plan-options")]
  public async Task<IActionResult> PlanOptions([FromQuery] int projectId)
  {
    var a = (await ProjectsAsync(new[] { projectId })).FirstOrDefault();
    if (a == null) return ApiError.Forbidden("project.forbidden", "You are not a member of this project.");
    if (!a.Can("plan:read", ProjectModules.Plan)) return Ok(Array.Empty<object>());
    return Ok(await PlanOptionsAsync(projectId));
  }

  /// <summary>
  /// 测试计划概览（基线 projectPlanViewCount）：计划卡片（名称、状态、通过率 / 阈值、执行率）、
  /// 功能用例 / 接口用例 / 接口场景 / 缺陷数，以及按执行人（含"未分配"）的 分配用例、完成用例、提交缺陷、关闭缺陷。
  /// 没指定计划时取项目里最新的计划。
  /// </summary>
  private async Task<object> PlanViewAsync(Allowed a, int? planId)
  {
    if (!a.Can("plan:read", ProjectModules.Plan)) return Denied;
    var pid = new[] { a.Project.Id };
    var plans = await Of<TestPlan>(pid).Where(p => p.Type == PlanTypes.Plan && p.Status != QaCodes.Archived)
      .Select(p => new { p.Id, p.Name, p.GroupId, p.Status, p.PassThreshold, p.CreatedAt }).ToListAsync();
    var plan = plans.FirstOrDefault(p => p.Id == planId) ?? plans.OrderByDescending(p => p.CreatedAt).ThenByDescending(p => p.Id).FirstOrDefault();
    if (plan == null) return new { planId = (int?)null };

    // 计划里的用例（已删除的不算）
    var fc = await (from t in Of<PlanFunctionalCase>(pid).Where(t => t.PlanId == plan.Id)
                    join c in Of<FunctionalCase>(pid) on t.CaseId equals c.Id
                    where !c.Deleted
                    select new { t.CaseId, t.ExecutorId, t.LastExecResult }).ToListAsync();
    var ac = await (from t in Of<PlanApiCase>(pid).Where(t => t.PlanId == plan.Id)
                    join c in Of<ApiTestCase>(pid) on t.ApiCaseId equals c.Id
                    where !c.Deleted
                    select new { t.ExecutorId, t.LastExecResult }).ToListAsync();
    var sc = await (from t in Of<PlanApiScenario>(pid).Where(t => t.PlanId == plan.Id)
                    join s in Of<ApiScenario>(pid) on t.ScenarioId equals s.Id
                    where !s.Deleted
                    select new { t.ExecutorId, t.LastExecResult }).ToListAsync();
    var all = fc.Select(x => (Executor: x.ExecutorId ?? 0, x.LastExecResult)).Concat(ac.Select(x => (Executor: x.ExecutorId ?? 0, x.LastExecResult)))
      .Concat(sc.Select(x => (Executor: x.ExecutorId ?? 0, x.LastExecResult))).ToList();
    var total = all.Count;
    var executed = all.Count(x => x.LastExecResult != QaCodes.Pending);
    var success = all.Count(x => x.LastExecResult == QaCodes.Success);

    // 计划关联的缺陷（缺陷 ↔ 计划内功能用例）
    var links = await Of<BugCase>(pid).Where(b => b.PlanId == plan.Id).Select(b => new { b.BugId, b.CaseId }).ToListAsync();
    var bugIds = links.Select(l => l.BugId).Distinct().ToList();
    var bugs = await Of<Bug>(pid).Where(b => bugIds.Contains(b.Id) && !b.Deleted).Select(b => new { b.Id, b.CreatedBy, b.Status }).ToListAsync();
    var endCodes = (await QaTemplateService.ProjectBugStatusesAsync(_db, a.Project.Id)).Where(s => s.IsEnd).Select(s => s.Code).ToHashSet();

    // 执行人：有执行人的按人，没有执行人的归"未分配"（id 0）
    var executorIds = all.Select(x => x.Executor).Distinct().ToList();
    var users = await _db.Users.Where(u => executorIds.Contains(u.Id)).Select(u => new { u.Id, u.Username, u.Name }).ToListAsync();
    var rows = executorIds.Where(id => id == 0 || users.Any(u => u.Id == id)).Select(id =>
    {
      var u = users.FirstOrDefault(x => x.Id == id);
      var mine = all.Where(x => x.Executor == id).ToList();
      var myCases = fc.Where(x => (x.ExecutorId ?? 0) == id).Select(x => x.CaseId).ToHashSet();
      // 提交缺陷：该执行人创建的缺陷与其负责用例的关联数；关闭缺陷：其中状态为结束状态的
      var myBugIds = u == null ? new HashSet<int>() : bugs.Where(b => b.CreatedBy == u.Username).Select(b => b.Id).ToHashSet();
      var related = links.Where(l => myBugIds.Contains(l.BugId) && myCases.Contains(l.CaseId)).ToList();
      var closed = related.Count(l => endCodes.Contains(bugs.First(b => b.Id == l.BugId).Status));
      return new
      {
        id, name = u == null ? null : (string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name),
        assigned = mine.Count, completed = mine.Count(x => x.LastExecResult != QaCodes.Pending), bugs = related.Count, closedBugs = closed,
      };
    }).OrderBy(r => r.id == 0).ThenBy(r => r.name).ToList();

    return new
    {
      planId = plan.Id, groupId = plan.GroupId, planName = plan.Name, status = plan.Status, passThreshold = plan.PassThreshold,
      passRate = Rate(success, total), executeRate = Rate(executed, total), totalCount = total, executeCount = executed,
      // 字典的键不做 camelCase 转换（与前端的模块键一致）
      counts = new Dictionary<string, int> { ["FUNCTIONAL"] = fc.Count, ["API_CASE"] = ac.Count, ["API_SCENARIO"] = sc.Count, ["BUG_COUNT"] = bugs.Count },
      executors = rows,
    };
  }

  private async Task<object> CaseCountAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("case:read", ProjectModules.Case)) return Denied;
    var rows = await Of<FunctionalCase>(new[] { a.Project.Id }).Where(c => !c.Deleted && c.CreatedAt >= from && c.CreatedAt <= to).Select(c => new { c.Priority, c.ReviewStatus }).ToListAsync();
    var reviewed = rows.Count(r => r.ReviewStatus != QaCodes.UnReviewed);
    var pass = rows.Count(r => r.ReviewStatus == QaCodes.Pass);
    return new
    {
      total = rows.Count,
      priority = QaCodes.Priorities.ToDictionary(p => p, p => rows.Count(r => r.Priority == p)),
      review = new { reviewed, unReviewed = rows.Count - reviewed, rate = Rate(reviewed, rows.Count) },
      pass = new { pass, unPass = rows.Count - pass, rate = Rate(pass, rows.Count) },
    };
  }

  /// <summary>关联用例数：已关联到测试计划或缺陷的功能用例（本系统里功能用例与接口用例尚无直接关联）。</summary>
  private async Task<object> AssociateCaseAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("case:read", ProjectModules.Case)) return Denied;
    var pid = new[] { a.Project.Id };
    var ids = await Of<FunctionalCase>(pid).Where(c => !c.Deleted && c.CreatedAt >= from && c.CreatedAt <= to).Select(c => c.Id).ToListAsync();
    var inPlan = await Of<PlanFunctionalCase>(pid).Where(x => ids.Contains(x.CaseId)).Select(x => x.CaseId).Distinct().ToListAsync();
    var inBug = await Of<BugCase>(pid).Where(x => ids.Contains(x.CaseId)).Select(x => x.CaseId).Distinct().ToListAsync();
    var covered = inPlan.Union(inBug).Count();
    return new { total = ids.Count, cover = new { covered, uncovered = ids.Count - covered, rate = Rate(covered, ids.Count) }, plan = inPlan.Count, bug = inBug.Count };
  }

  private async Task<object> ReviewCountAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("case.review:read", ProjectModules.Case)) return Denied;
    var pid = new[] { a.Project.Id };
    var reviews = await Of<CaseReview>(pid).Where(r => r.CreatedAt >= from && r.CreatedAt <= to).Select(r => r.Status).ToListAsync();
    var cases = await Of<FunctionalCase>(pid).Where(c => !c.Deleted).Select(c => c.Id).ToListAsync();
    var reviewedCases = await Of<CaseReviewItem>(pid).Where(i => cases.Contains(i.CaseId)).Select(i => i.CaseId).Distinct().CountAsync();
    return new
    {
      total = reviews.Count,
      status = new[] { QaCodes.Prepared, QaCodes.Underway, QaCodes.Completed, QaCodes.Archived }.ToDictionary(s => s, s => reviews.Count(r => r == s)),
      cover = new { covered = reviewedCases, uncovered = cases.Count - reviewedCases, rate = Rate(reviewedCases, cases.Count) },
    };
  }

  /// <summary>待我评审：未完成的评审里，我是评审人且还有没评的用例。</summary>
  private async Task<object> ReviewingByMeAsync(Allowed a)
  {
    if (!a.Can("case.review:read", ProjectModules.Case)) return Denied;
    var pid = new[] { a.Project.Id };
    var uid = MeId;
    var rows = await (from u in Of<CaseReviewItemUser>(pid).Where(u => u.UserId == uid && u.Status == QaCodes.UnReviewed)
                      join i in Of<CaseReviewItem>(pid) on u.ItemId equals i.Id
                      join r in Of<CaseReview>(pid).Where(r => r.Status == QaCodes.Prepared || r.Status == QaCodes.Underway) on i.ReviewId equals r.Id
                      group i by new { r.Id, r.Num, r.Name, r.Status, r.EndAt } into g
                      select new { g.Key.Id, g.Key.Num, g.Key.Name, g.Key.Status, g.Key.EndAt, pending = g.Count() }).Take(100).ToListAsync();
    var ids = rows.Select(r => r.Id).ToList();
    var stats = await Of<CaseReviewItem>(pid).Where(i => ids.Contains(i.ReviewId)).GroupBy(i => i.ReviewId)
      .Select(g => new { g.Key, total = g.Count(), pass = g.Count(i => i.Status == QaCodes.Pass) }).ToDictionaryAsync(x => x.Key);
    return new
    {
      total = rows.Count,
      items = rows.Select(r => new
      {
        r.Id, r.Num, r.Name, r.Status, r.EndAt, r.pending, caseCount = stats.GetValueOrDefault(r.Id)?.total ?? 0,
        passRate = Rate(stats.GetValueOrDefault(r.Id)?.pass ?? 0, stats.GetValueOrDefault(r.Id)?.total ?? 0),
      }),
    };
  }

  /// <summary>场景步骤里引用到的接口定义（直接引用接口，或引用了它的用例）。</summary>
  private async Task<HashSet<int>> ScenarioDefinitionRefsAsync(int[] pid)
  {
    var stepsJson = await Of<ApiScenario>(pid).Where(s => !s.Deleted).Select(s => s.StepsJson).ToListAsync();
    var steps = stepsJson.SelectMany(ApiRequestRunner.StepsOf).Where(s => s.RefId != null).ToList();
    var defIds = steps.Where(s => s.Type == ApiCodes.StepApi).Select(s => s.RefId!.Value).ToHashSet();
    var caseIds = steps.Where(s => s.Type == ApiCodes.StepCase).Select(s => s.RefId!.Value).Distinct().ToList();
    foreach (var d in await Of<ApiTestCase>(pid).Where(c => caseIds.Contains(c.Id)).Select(c => c.DefinitionId).ToListAsync()) defIds.Add(d);
    return defIds;
  }

  private async Task<object> ApiCountAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("api.definition:read", ProjectModules.Api)) return Denied;
    var pid = new[] { a.Project.Id };
    var defs = await Of<ApiDefinition>(pid).Where(d => !d.Deleted && d.CreatedAt >= from && d.CreatedAt <= to).Select(d => new { d.Id, d.Status, d.Protocol }).ToListAsync();
    var ids = defs.Select(d => d.Id).ToList();
    var withCase = (await Of<ApiTestCase>(pid).Where(c => !c.Deleted && ids.Contains(c.DefinitionId)).Select(c => c.DefinitionId).Distinct().ToListAsync()).ToHashSet();
    var inScenario = await ScenarioDefinitionRefsAsync(pid);
    var covered = ids.Count(id => withCase.Contains(id) || inScenario.Contains(id));
    var done = defs.Count(d => d.Status == ApiCodes.Done);
    return new
    {
      total = defs.Count,
      status = ApiCodes.Statuses.ToDictionary(s => s, s => defs.Count(d => d.Status == s)),
      protocol = ApiCodes.Protocols.ToDictionary(p => p, p => defs.Count(d => d.Protocol == p)),
      cover = new { covered, uncovered = defs.Count - covered, rate = Rate(covered, defs.Count) },
      complete = new { done, notDone = defs.Count - done, rate = Rate(done, defs.Count) },
    };
  }

  private async Task<object> ApiCaseCountAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("api.case:read", ProjectModules.Api)) return Denied;
    var pid = new[] { a.Project.Id };
    var cases = await Of<ApiTestCase>(pid).Where(c => !c.Deleted && c.CreatedAt >= from && c.CreatedAt <= to).Select(c => new { c.DefinitionId, c.Priority, c.LastReportStatus }).ToListAsync();
    var defCount = await Of<ApiDefinition>(pid).CountAsync(d => !d.Deleted);
    var covered = await Of<ApiTestCase>(pid).Where(c => !c.Deleted).Select(c => c.DefinitionId).Distinct().CountAsync();
    var executed = cases.Count(c => c.LastReportStatus != QaCodes.Pending);
    var pass = cases.Count(c => c.LastReportStatus == QaCodes.Success);
    return new
    {
      total = cases.Count,
      priority = QaCodes.Priorities.ToDictionary(p => p, p => cases.Count(c => c.Priority == p)),
      cover = new { covered, uncovered = defCount - covered, rate = Rate(covered, defCount) },
      execute = new { executed, unExecuted = cases.Count - executed, rate = Rate(executed, cases.Count) },
      pass = new { pass, unPass = cases.Count - pass, rate = Rate(pass, cases.Count) },
    };
  }

  private async Task<object> ScenarioCountAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("api.scenario:read", ProjectModules.Api)) return Denied;
    var pid = new[] { a.Project.Id };
    var rows = await Of<ApiScenario>(pid).Where(s => !s.Deleted && s.CreatedAt >= from && s.CreatedAt <= to).Select(s => new { s.Priority, s.LastReportStatus }).ToListAsync();
    var defCount = await Of<ApiDefinition>(pid).CountAsync(d => !d.Deleted);
    var liveDefs = (await Of<ApiDefinition>(pid).Where(d => !d.Deleted).Select(d => d.Id).ToListAsync()).ToHashSet();
    var covered = (await ScenarioDefinitionRefsAsync(pid)).Count(liveDefs.Contains);
    var executed = rows.Count(r => r.LastReportStatus != QaCodes.Pending);
    var pass = rows.Count(r => r.LastReportStatus == QaCodes.Success);
    return new
    {
      total = rows.Count,
      priority = QaCodes.Priorities.ToDictionary(p => p, p => rows.Count(r => r.Priority == p)),
      cover = new { covered, uncovered = defCount - covered, rate = Rate(covered, defCount) },
      execute = new { executed, unExecuted = rows.Count - executed, rate = Rate(executed, rows.Count) },
      pass = new { pass, unPass = rows.Count - pass, rate = Rate(pass, rows.Count) },
    };
  }

  /// <summary>接口变更：时间范围内修改过的接口，以及受影响的用例、场景数。</summary>
  private async Task<object> ApiChangeAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("api.definition:read", ProjectModules.Api)) return Denied;
    var pid = new[] { a.Project.Id };
    var rows = await Of<ApiDefinition>(pid).Where(d => !d.Deleted && d.UpdatedAt >= from && d.UpdatedAt <= to && d.UpdatedAt > d.CreatedAt.AddMinutes(1))
      .OrderByDescending(d => d.UpdatedAt).Take(100).Select(d => new { d.Id, d.Num, d.Name, d.Protocol, d.Method, d.Path, d.UpdatedAt, d.UpdatedBy }).ToListAsync();
    var ids = rows.Select(r => r.Id).ToList();
    var caseCounts = await Of<ApiTestCase>(pid).Where(c => !c.Deleted && ids.Contains(c.DefinitionId)).GroupBy(c => c.DefinitionId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var inScenario = await ScenarioDefinitionRefsAsync(pid);
    return new
    {
      total = rows.Count,
      items = rows.Select(r => new { r.Id, r.Num, r.Name, r.Protocol, r.Method, r.Path, r.UpdatedAt, r.UpdatedBy, caseCount = caseCounts.GetValueOrDefault(r.Id), inScenario = inScenario.Contains(r.Id) }),
    };
  }

  private async Task<object> PlanCountAsync(Allowed a, DateTime from, DateTime to)
  {
    if (!a.Can("plan:read", ProjectModules.Plan)) return Denied;
    var pid = new[] { a.Project.Id };
    var plans = await Of<TestPlan>(pid).Where(p => p.CreatedAt >= from && p.CreatedAt <= to).Select(p => new { p.Id, p.Type, p.Status }).ToListAsync();
    var planIds = plans.Where(p => p.Type == PlanTypes.Plan).Select(p => p.Id).ToList();
    var results = await Of<PlanFunctionalCase>(pid).Where(c => planIds.Contains(c.PlanId)).Select(c => c.LastExecResult).ToListAsync();
    var executed = results.Count(r => r != QaCodes.Pending);
    var pass = results.Count(r => r == QaCodes.Success);
    var onlyPlans = plans.Where(p => p.Type == PlanTypes.Plan).ToList();
    var completed = onlyPlans.Count(p => p.Status == QaCodes.Completed);
    return new
    {
      total = onlyPlans.Count,
      groups = plans.Count(p => p.Type == PlanTypes.Group),
      status = new[] { QaCodes.Prepared, QaCodes.Underway, QaCodes.Completed, QaCodes.Archived }.ToDictionary(s => s, s => onlyPlans.Count(p => p.Status == s)),
      execute = new { executed, unExecuted = results.Count - executed, rate = Rate(executed, results.Count) },
      pass = new { pass, unPass = results.Count - pass, rate = Rate(pass, results.Count) },
      complete = new { completed, underway = onlyPlans.Count(p => p.Status == QaCodes.Underway), prepared = onlyPlans.Count(p => p.Status == QaCodes.Prepared), rate = Rate(completed, onlyPlans.Count) },
    };
  }

  /// <summary>缺陷统计：全部 / 计划遗留 / 我创建的 / 待我处理的。遗留 = 非终态。</summary>
  private async Task<object> BugCountAsync(Allowed a, DateTime from, DateTime to, string? scope)
  {
    if (!a.Can("bug:read", ProjectModules.Bug)) return Denied;
    var pid = new[] { a.Project.Id };
    var statuses = await QaTemplateService.ProjectBugStatusesAsync(_db, a.Project.Id);
    var endCodes = statuses.Where(s => s.IsEnd).Select(s => s.Code).ToList();
    var q = Of<Bug>(pid).Where(b => !b.Deleted && b.CreatedAt >= from && b.CreatedAt <= to);
    if (scope == "plan") { var ids = await Of<BugCase>(pid).Where(x => x.PlanId != null).Select(x => x.BugId).Distinct().ToListAsync(); q = q.Where(b => ids.Contains(b.Id)); }
    else if (scope == "created") { var me = Me; q = q.Where(b => b.CreatedBy == me); }
    else if (scope == "handle") { var uid = MeId; q = q.Where(b => b.HandlerId == uid && !endCodes.Contains(b.Status)); }
    var rows = await q.Select(b => b.Status).ToListAsync();
    var legacy = rows.Count(s => !endCodes.Contains(s));
    return new
    {
      total = rows.Count,
      legacy = new { legacy, done = rows.Count - legacy, rate = Rate(legacy, rows.Count) },
      statuses = statuses.Select(s => new { s.Code, s.Name, s.IsEnd, count = rows.Count(r => r == s.Code) }),
    };
  }

  /// <summary>缺陷处理人统计：未结束的缺陷按处理人、状态分布。</summary>
  private async Task<object> BugHandlersAsync(Allowed a, DateTime from, DateTime to, List<int>? userIds)
  {
    if (!a.Can("bug:read", ProjectModules.Bug)) return Denied;
    var pid = new[] { a.Project.Id };
    var statuses = await QaTemplateService.ProjectBugStatusesAsync(_db, a.Project.Id);
    var open = statuses.Where(s => !s.IsEnd).ToList();
    var openCodes = open.Select(s => s.Code).ToList();
    var rows = await Of<Bug>(pid).Where(b => !b.Deleted && b.CreatedAt >= from && b.CreatedAt <= to && openCodes.Contains(b.Status)).Select(b => new { b.HandlerId, b.Status }).ToListAsync();
    var all = await MembersAsync(a.Project.Id);
    var members = userIds is { Count: > 0 } ? all.Where(m => userIds.Contains(m.Id)).ToList() : all.Where(m => rows.Any(r => r.HandlerId == m.Id)).ToList();
    return new
    {
      members = members.Select(m => new { m.Id, m.Name }),
      allMembers = all.Select(m => new { m.Id, m.Name }),
      statuses = open.Select(s => new { s.Code, s.Name, values = members.Select(m => rows.Count(r => r.HandlerId == m.Id && r.Status == s.Code)) }),
    };
  }

  // ---------------- 我的待办 / 我关注的 / 我创建的 ----------------

  public class ListQuery
  {
    /// <summary>wait / followed / created</summary>
    public string Tab { get; set; } = "created";
    /// <summary>testPlan / caseReview / testCase / apiCase / apiScenario / bug</summary>
    public string Feature { get; set; } = "testCase";
    public int ProjectId { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 10;
    public string? Keyword { get; set; }
    /// <summary>testPlan：ALL / TEST_PLAN / GROUP</summary>
    public string? PlanType { get; set; }
  }

  private static readonly Dictionary<string, (string Permission, string Module, string FollowType)> Features = new()
  {
    ["testPlan"] = ("plan:read", ProjectModules.Plan, "plan"),
    ["caseReview"] = ("case.review:read", ProjectModules.Case, "review"),
    ["testCase"] = ("case:read", ProjectModules.Case, "case"),
    ["apiCase"] = ("api.case:read", ProjectModules.Api, "apiCase"),
    ["apiScenario"] = ("api.scenario:read", ProjectModules.Api, "scenario"),
    ["bug"] = ("bug:read", ProjectModules.Bug, "bug"),
  };

  [HttpPost("list")]
  public async Task<IActionResult> List([FromBody] ListQuery q)
  {
    if (!Features.TryGetValue(q.Feature, out var f) || q.Tab is not ("wait" or "followed" or "created"))
      return ApiError.BadRequest("workbench.unknownList", "Unknown list.");
    var a = (await ProjectsAsync(new[] { q.ProjectId })).FirstOrDefault();
    if (a == null) return ApiError.Forbidden("project.forbidden", "You are not a member of this project.");
    if (!a.Can(f.Permission, f.Module)) return Ok(new { total = 0, items = Array.Empty<object>(), noPermission = true });
    var pid = new[] { a.Project.Id };
    var size = Math.Clamp(q.PageSize, 1, 100);
    var skip = (Math.Max(q.Page, 1) - 1) * size;
    var me = Me; var uid = MeId;
    var keyword = q.Keyword?.Trim();
    var followed = q.Tab == "followed"
      ? await Of<QaFollower>(pid).Where(x => x.UserId == uid && x.ResourceType == f.FollowType).Select(x => x.ResourceId).ToListAsync() : null;
    var endCodes = q.Feature == "bug" ? (await QaTemplateService.ProjectBugStatusesAsync(_db, a.Project.Id)).Where(s => s.IsEnd).Select(s => s.Code).ToList() : new();

    switch (q.Feature)
    {
      case "testPlan":
      {
        var src = Of<TestPlan>(pid);
        if (q.Tab == "created") src = src.Where(p => p.CreatedBy == me);
        else if (q.Tab == "followed") src = src.Where(p => followed!.Contains(p.Id));
        else
        {
          var ids = await Of<PlanFunctionalCase>(pid).Where(c => c.ExecutorId == uid && c.LastExecResult == QaCodes.Pending).Select(c => c.PlanId).Distinct().ToListAsync();
          src = src.Where(p => ids.Contains(p.Id) && p.Status != QaCodes.Completed && p.Status != QaCodes.Archived);
        }
        if (q.PlanType is PlanTypes.Plan or PlanTypes.Group) src = src.Where(p => p.Type == q.PlanType);
        if (!string.IsNullOrEmpty(keyword)) src = src.Where(p => p.Name.Contains(keyword) || p.Num.ToString() == keyword);
        var total = await src.CountAsync();
        var rows = await src.OrderByDescending(p => p.Id).Skip(skip).Take(size).ToListAsync();
        var ids2 = rows.Select(r => r.Id).ToList();
        // 计划组的统计按组内计划汇总
        var children = await Of<TestPlan>(pid).Where(p => p.GroupId != null && ids2.Contains(p.GroupId.Value)).Select(p => new { p.Id, p.GroupId }).ToListAsync();
        var statIds = ids2.Concat(children.Select(c => c.Id)).ToList();
        var stats = (await Of<PlanFunctionalCase>(pid).Where(c => statIds.Contains(c.PlanId)).Select(c => new { c.PlanId, c.LastExecResult }).ToListAsync());
        var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
        return Ok(new
        {
          total,
          items = rows.Select(p =>
          {
            var mine = p.Type == PlanTypes.Group ? children.Where(c => c.GroupId == p.Id).Select(c => c.Id).ToHashSet() : new HashSet<int> { p.Id };
            var list = stats.Where(s => mine.Contains(s.PlanId)).ToList();
            return new { p.Id, p.Num, p.Name, p.Type, p.Status, passRate = Rate(list.Count(x => x.LastExecResult == QaCodes.Success), list.Count), caseCount = list.Count, createdBy = name(p.CreatedBy), p.CreatedAt };
          }),
        });
      }
      case "caseReview":
      {
        var src = Of<CaseReview>(pid);
        if (q.Tab == "created") src = src.Where(r => r.CreatedBy == me);
        else if (q.Tab == "followed") src = src.Where(r => followed!.Contains(r.Id));
        else
        {
          var ids = await (from u in Of<CaseReviewItemUser>(pid).Where(u => u.UserId == uid && u.Status == QaCodes.UnReviewed)
                           join i in Of<CaseReviewItem>(pid) on u.ItemId equals i.Id select i.ReviewId).Distinct().ToListAsync();
          src = src.Where(r => ids.Contains(r.Id) && r.Status != QaCodes.Completed && r.Status != QaCodes.Archived);
        }
        if (!string.IsNullOrEmpty(keyword)) src = src.Where(r => r.Name.Contains(keyword) || r.Num.ToString() == keyword);
        var total = await src.CountAsync();
        var rows = await src.OrderByDescending(r => r.Id).Skip(skip).Take(size).ToListAsync();
        var ids2 = rows.Select(r => r.Id).ToList();
        var stats = await Of<CaseReviewItem>(pid).Where(i => ids2.Contains(i.ReviewId)).GroupBy(i => i.ReviewId)
          .Select(g => new { g.Key, total = g.Count(), pass = g.Count(i => i.Status == QaCodes.Pass) }).ToDictionaryAsync(x => x.Key);
        var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
        return Ok(new
        {
          total,
          items = rows.Select(r => new
          {
            r.Id, r.Num, r.Name, r.Status, r.PassRule, caseCount = stats.GetValueOrDefault(r.Id)?.total ?? 0,
            passRate = Rate(stats.GetValueOrDefault(r.Id)?.pass ?? 0, stats.GetValueOrDefault(r.Id)?.total ?? 0), createdBy = name(r.CreatedBy), r.CreatedAt,
          }),
        });
      }
      case "testCase":
      {
        var src = Of<FunctionalCase>(pid).Where(c => !c.Deleted);
        if (q.Tab == "created") src = src.Where(c => c.CreatedBy == me);
        else if (q.Tab == "followed") src = src.Where(c => followed!.Contains(c.Id));
        else return Ok(new { total = 0, items = Array.Empty<object>() });
        if (!string.IsNullOrEmpty(keyword)) src = src.Where(c => c.Name.Contains(keyword) || c.Num.ToString() == keyword);
        var total = await src.CountAsync();
        var rows = await src.OrderByDescending(c => c.Id).Skip(skip).Take(size).ToListAsync();
        var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
        return Ok(new { total, items = rows.Select(c => new { c.Id, c.Num, c.Name, c.Priority, c.ReviewStatus, c.LastExecuteResult, c.ModuleId, createdBy = name(c.CreatedBy), c.CreatedAt }) });
      }
      case "apiCase":
      {
        var src = Of<ApiTestCase>(pid).Where(c => !c.Deleted);
        if (q.Tab == "created") src = src.Where(c => c.CreatedBy == me);
        else if (q.Tab == "followed") src = src.Where(c => followed!.Contains(c.Id));
        else return Ok(new { total = 0, items = Array.Empty<object>() });
        if (!string.IsNullOrEmpty(keyword)) src = src.Where(c => c.Name.Contains(keyword) || c.Num.ToString() == keyword);
        var total = await src.CountAsync();
        var rows = await src.OrderByDescending(c => c.Id).Skip(skip).Take(size).ToListAsync();
        var defIds = rows.Select(r => r.DefinitionId).Distinct().ToList();
        var defs = await Of<ApiDefinition>(pid).Where(d => defIds.Contains(d.Id)).ToDictionaryAsync(d => d.Id, d => new { d.Protocol, d.Method, d.Path });
        var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
        return Ok(new
        {
          total,
          items = rows.Select(c => new
          {
            c.Id, c.Num, c.Name, c.Priority, c.Status, c.LastReportStatus, c.LastReportId, c.DefinitionId,
            protocol = defs.GetValueOrDefault(c.DefinitionId)?.Protocol, method = defs.GetValueOrDefault(c.DefinitionId)?.Method, path = defs.GetValueOrDefault(c.DefinitionId)?.Path,
            createdBy = name(c.CreatedBy), c.CreatedAt,
          }),
        });
      }
      case "apiScenario":
      {
        var src = Of<ApiScenario>(pid).Where(s => !s.Deleted);
        if (q.Tab == "created") src = src.Where(s => s.CreatedBy == me);
        else if (q.Tab == "followed") src = src.Where(s => followed!.Contains(s.Id));
        else return Ok(new { total = 0, items = Array.Empty<object>() });
        if (!string.IsNullOrEmpty(keyword)) src = src.Where(s => s.Name.Contains(keyword) || s.Num.ToString() == keyword);
        var total = await src.CountAsync();
        var rows = await src.OrderByDescending(s => s.Id).Skip(skip).Take(size).ToListAsync();
        var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
        return Ok(new { total, items = rows.Select(s => new { s.Id, s.Num, s.Name, s.Priority, s.Status, s.LastReportStatus, s.LastReportId, s.StepCount, createdBy = name(s.CreatedBy), s.CreatedAt }) });
      }
      default: // bug
      {
        var src = Of<Bug>(pid).Where(b => !b.Deleted);
        if (q.Tab == "created") src = src.Where(b => b.CreatedBy == me);
        else if (q.Tab == "followed") src = src.Where(b => followed!.Contains(b.Id));
        else src = src.Where(b => b.HandlerId == uid && !endCodes.Contains(b.Status));
        if (!string.IsNullOrEmpty(keyword)) src = src.Where(b => b.Title.Contains(keyword) || b.Num.ToString() == keyword);
        var total = await src.CountAsync();
        var rows = await src.OrderByDescending(b => b.Id).Skip(skip).Take(size).ToListAsync();
        var name = await DisplayNamesAsync(rows.SelectMany(r => new[] { r.CreatedBy, r.UpdatedBy }));
        var handlerIds = rows.Where(r => r.HandlerId != null).Select(r => r.HandlerId!.Value).Distinct().ToList();
        var handlers = await _db.Users.Where(u => handlerIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!);
        return Ok(new
        {
          total,
          items = rows.Select(b => new
          {
            b.Id, b.Num, b.Title, b.Status, b.Severity, handler = b.HandlerId != null ? handlers.GetValueOrDefault(b.HandlerId.Value) : null,
            createdBy = name(b.CreatedBy), b.CreatedAt, updatedBy = name(b.UpdatedBy), b.UpdatedAt,
          }),
        });
      }
    }
  }

  /// <summary>各列表的数量（页签上的角标）。</summary>
  [HttpPost("counts")]
  public async Task<IActionResult> Counts([FromBody] ListQuery q)
  {
    var result = new Dictionary<string, int>();
    foreach (var feature in Features.Keys)
    {
      var r = await List(new ListQuery { Tab = q.Tab, Feature = feature, ProjectId = q.ProjectId, Page = 1, PageSize = 1 }) as ObjectResult;
      if (r?.StatusCode is null or 200 && r?.Value != null)
        result[feature] = (int)(r.Value.GetType().GetProperty("total")?.GetValue(r.Value) ?? 0);
    }
    return Ok(result);
  }

  private async Task<Func<string?, string?>> DisplayNamesAsync(IEnumerable<string?> usernames)
  {
    var list = usernames.Where(u => !string.IsNullOrEmpty(u)).Distinct().ToList();
    var map = list.Count == 0 ? new Dictionary<string, string>()
      : await _db.Users.Where(u => list.Contains(u.Username)).ToDictionaryAsync(u => u.Username, u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!);
    return u => u == null ? null : map.GetValueOrDefault(u, u);
  }
}

/// <summary>关注 / 取消关注（我关注的）。需要能查看被关注的对象。</summary>
[Route("api/v1/projects/{projectId:int}/follows")]
[ProjectScope(null, "project.info")]
public class FollowsController : QaControllerBase
{
  private readonly PlatformAccess _access;
  public FollowsController(AppDbContext db, PlatformAccess access) : base(db) { _access = access; }

  private static readonly Dictionary<string, (string Permission, string Module)> Types = new()
  {
    ["case"] = ("case:read", ProjectModules.Case),
    ["review"] = ("case.review:read", ProjectModules.Case),
    ["plan"] = ("plan:read", ProjectModules.Plan),
    ["bug"] = ("bug:read", ProjectModules.Bug),
    ["apiCase"] = ("api.case:read", ProjectModules.Api),
    ["scenario"] = ("api.scenario:read", ProjectModules.Api),
  };

  private async Task<IActionResult?> CheckAsync(string type, int id)
  {
    if (!Types.TryGetValue(type, out var t)) return Invalid("follow.unknownType", "Unknown resource type.");
    var project = await Db.Projects.AsNoTracking().FirstAsync(p => p.Id == Db.CurrentProjectId);
    if (!ProjectModules.Parse(project.EnabledModules).Contains(t.Module)) return ApiError.Forbidden("project.moduleDisabled", "This module is turned off for the project.");
    if ((await _access.ProjectPermissionsAsync(project))?.Contains(t.Permission) != true) return ApiError.Denied(t.Permission);
    var exists = type switch
    {
      "case" => await Db.FunctionalCases.AnyAsync(x => x.Id == id),
      "review" => await Db.CaseReviews.AnyAsync(x => x.Id == id),
      "plan" => await Db.TestPlans.AnyAsync(x => x.Id == id),
      "bug" => await Db.Bugs.AnyAsync(x => x.Id == id),
      "apiCase" => await Db.ApiTestCases.AnyAsync(x => x.Id == id),
      _ => await Db.ApiScenarios.AnyAsync(x => x.Id == id),
    };
    return exists ? null : Missing("follow.notFound", "The item does not exist.");
  }

  [HttpGet("{type}/{id:int}")]
  public async Task<IActionResult> Get(string type, int id)
  {
    var err = await CheckAsync(type, id); if (err != null) return err;
    var uid = CurrentUserId;
    return Ok(new { followed = await Db.QaFollowers.AnyAsync(f => f.ResourceType == type && f.ResourceId == id && f.UserId == uid) });
  }

  /// <summary>切换关注状态。</summary>
  [HttpPost("{type}/{id:int}")]
  [RequirePermission("project.info:read")]
  public async Task<IActionResult> Toggle(string type, int id)
  {
    var err = await CheckAsync(type, id); if (err != null) return err;
    var uid = CurrentUserId;
    var row = await Db.QaFollowers.FirstOrDefaultAsync(f => f.ResourceType == type && f.ResourceId == id && f.UserId == uid);
    if (row != null) Db.QaFollowers.Remove(row);
    else Db.QaFollowers.Add(new QaFollower { ResourceType = type, ResourceId = id, UserId = uid });
    await Db.SaveChangesAsync();
    return Ok(new { followed = row == null });
  }
}

/// <summary>项目管理 › 应用设置（基线"菜单管理"）：功能模块开关 + 各模块的配置项。</summary>
[Route("api/v1/projects/{projectId:int}/application-settings")]
[ProjectScope(null, "project.application")]
public class ApplicationSettingsController : QaControllerBase
{
  public ApplicationSettingsController(AppDbContext db) : base(db) { }

  [HttpGet]
  public async Task<IActionResult> Get()
  {
    var project = await Db.Projects.AsNoTracking().FirstAsync(p => p.Id == Db.CurrentProjectId);
    var enabled = ProjectModules.Parse(project.EnabledModules);
    return Ok(new
    {
      modules = ProjectModules.All.Select(m => new { key = m, enabled = enabled.Contains(m) }),
      settings = await ProjectAppSettings.AllAsync(Db, Db.CurrentProjectId),
    });
  }

  public class SettingsDto
  {
    public Dictionary<string, bool>? Modules { get; set; }
    public Dictionary<string, string>? Settings { get; set; }
  }

  [HttpPut]
  public async Task<IActionResult> Save([FromBody] SettingsDto dto)
  {
    var pid = Db.CurrentProjectId;
    if (dto.Settings != null)
      foreach (var (key, raw) in dto.Settings)
      {
        if (!AppSettingKeys.Defaults.ContainsKey(key)) return Invalid("application.unknownSetting", $"Unknown setting: {key}");
        var value = (raw ?? "").Trim();
        if (AppSettingKeys.Switches.Contains(key)) { if (value is not ("true" or "false")) return Invalid("application.invalidValue", $"Invalid value for {key}."); }
        else if (AppSettingKeys.Duration(value) == null) return Invalid("application.invalidValue", $"Invalid value for {key}.");
        else value = value.ToUpperInvariant();
        var row = await Db.ProjectAppSettings.FirstOrDefaultAsync(s => s.ProjectId == pid && s.Type == key);
        if (row == null) Db.ProjectAppSettings.Add(new ProjectAppSetting { ProjectId = pid, Type = key, Value = value });
        else row.Value = value;
      }
    if (dto.Modules != null)
    {
      var project = await Db.Projects.FirstAsync(p => p.Id == pid);
      var enabled = ProjectModules.Parse(project.EnabledModules).ToHashSet();
      foreach (var (m, on) in dto.Modules)
      {
        if (!ProjectModules.All.Contains(m)) return Invalid("application.unknownModule", $"Unknown module: {m}");
        if (on) enabled.Add(m); else enabled.Remove(m);
      }
      project.EnabledModules = ProjectModules.Normalize(enabled);
    }
    await Db.SaveChangesAsync();
    return await Get();
  }
}
