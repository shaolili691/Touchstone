using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 消息通知的统一入口：业务接口成功后，按"控制器 + 动作"找到对应的消息事件，读出资源（名称、创建人、处理人等）交给 NotificationService。
/// 删除类动作在执行前先读出资源（执行后就查不到了）。评审、执行这类动作按结果决定事件（通过 / 不通过、成功 / 失败）。
/// 失败一律吞掉，不影响业务请求。
/// </summary>
public class NotificationActionFilter : IAsyncActionFilter
{
  private record Rule(string TaskType, string Event, string ResourceType);

  private static readonly Dictionary<(string controller, string action), Rule> Rules = new()
  {
    [("FunctionalCases", "Create")] = new("FUNCTIONAL_CASE_TASK", "CREATE", "case"),
    [("FunctionalCases", "Update")] = new("FUNCTIONAL_CASE_TASK", "UPDATE", "case"),
    [("FunctionalCases", "Delete")] = new("FUNCTIONAL_CASE_TASK", "DELETE", "case"),
    [("FunctionalCases", "BatchDelete")] = new("FUNCTIONAL_CASE_TASK", "DELETE", "case"),
    [("FunctionalCases", "AddComment")] = new("FUNCTIONAL_CASE_TASK", "COMMENT", "case"),
    [("CaseReviews", "Create")] = new("CASE_REVIEW_TASK", "CREATE", "review"),
    [("CaseReviews", "Update")] = new("CASE_REVIEW_TASK", "UPDATE", "review"),
    [("CaseReviews", "Delete")] = new("CASE_REVIEW_TASK", "DELETE", "review"),
    [("CaseReviews", "Review")] = new("FUNCTIONAL_CASE_TASK", "@review", "case"),
    [("CaseReviews", "BatchReview")] = new("FUNCTIONAL_CASE_TASK", "@review", "case"),
    [("TestPlans", "Create")] = new("TEST_PLAN_TASK", "CREATE", "plan"),
    [("TestPlans", "Update")] = new("TEST_PLAN_TASK", "UPDATE", "plan"),
    [("TestPlans", "Delete")] = new("TEST_PLAN_TASK", "DELETE", "plan"),
    [("TestPlans", "Execute")] = new("FUNCTIONAL_CASE_TASK", "@execute", "case"),
    [("TestPlanReports", "Delete")] = new("TEST_PLAN_REPORT_TASK", "DELETE", "planReport"),
    [("Bugs", "Create")] = new("BUG_TASK", "CREATE", "bug"),
    [("Bugs", "Update")] = new("BUG_TASK", "UPDATE", "bug"),
    [("Bugs", "Delete")] = new("BUG_TASK", "DELETE", "bug"),
    [("Bugs", "BatchDelete")] = new("BUG_TASK", "DELETE", "bug"),
    [("Bugs", "AddComment")] = new("BUG_TASK", "COMMENT", "bug"),
    [("ApiDefinitions", "Create")] = new("API_DEFINITION_TASK", "CREATE", "api"),
    [("ApiDefinitions", "Update")] = new("API_DEFINITION_TASK", "UPDATE", "api"),
    [("ApiDefinitions", "BatchDelete")] = new("API_DEFINITION_TASK", "DELETE", "api"),
    [("ApiCases", "Create")] = new("API_DEFINITION_TASK", "CASE_CREATE", "apiCase"),
    [("ApiCases", "Update")] = new("API_DEFINITION_TASK", "CASE_UPDATE", "apiCase"),
    [("ApiCases", "BatchDelete")] = new("API_DEFINITION_TASK", "CASE_DELETE", "apiCase"),
    [("ApiCases", "Run")] = new("API_DEFINITION_TASK", "@caseRun", "apiCase"),
    [("ApiScenarios", "Create")] = new("API_SCENARIO_TASK", "CREATE", "scenario"),
    [("ApiScenarios", "Update")] = new("API_SCENARIO_TASK", "UPDATE", "scenario"),
    [("ApiScenarios", "BatchDelete")] = new("API_SCENARIO_TASK", "DELETE", "scenario"),
    [("ApiScenarios", "Run")] = new("API_SCENARIO_TASK", "@scenarioRun", "scenario"),
    [("ApiReports", "Delete")] = new("API_REPORT_TASK", "DELETE", "apiReport"),
    [("ApiReports", "BatchDelete")] = new("API_REPORT_TASK", "DELETE", "apiReport"),
  };

  private record Resource(int Id, string? Name, string? CreateUser, int? HandleUserId, Dictionary<string, string?> Vars);

  public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
  {
    var controller = context.Controller.GetType().Name;
    if (controller.EndsWith("Controller")) controller = controller[..^"Controller".Length];
    var action = context.ActionDescriptor.RouteValues.TryGetValue("action", out var a) ? a ?? "" : "";
    if (!Rules.TryGetValue((controller, action), out var rule) || !int.TryParse(context.RouteData.Values["projectId"]?.ToString(), out var projectId))
    {
      await next();
      return;
    }
    var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
    // 删除前先读出资源
    List<Resource> before = new();
    var isDelete = rule.Event.EndsWith("DELETE");
    if (isDelete)
    {
      try { foreach (var id in IdsOf(context)) { var r = await LoadAsync(db, projectId, rule.ResourceType, id); if (r != null) before.Add(r); } }
      catch (Exception) { /* 读不到就不通知 */ }
    }
    var executed = await next();
    if (executed.Exception != null && !executed.ExceptionHandled) return;
    var status = context.HttpContext.Response.StatusCode;
    if (executed.Result is ObjectResult { StatusCode: >= 400 } || status >= 400) return;
    try
    {
      var service = context.HttpContext.RequestServices.GetRequiredService<NotificationService>();
      var user = context.HttpContext.User;
      var operatorId = int.TryParse(user.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var uid) ? uid : 0;
      var operatorName = await db.Users.Where(u => u.Id == operatorId).Select(u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!).FirstOrDefaultAsync() ?? user.Identity?.Name ?? "";
      var resultJson = executed.Result is ObjectResult or ? JsonSerializer.SerializeToNode(or.Value, NotificationService.Json) : null;

      async Task Send(string ev, string resourceType, Resource r, string taskType) =>
        await service.NotifyAsync(projectId, new NoticeContext(taskType, ev, resourceType, r.Id, r.Name, r.Vars, r.CreateUser, r.HandleUserId, operatorId, operatorName));

      switch (rule.Event)
      {
        case "@review":
          // 评审结论：用例条目变为 通过 / 不通过 时通知；评审单变为 已完成 时再通知一次
          var reviewId = RouteInt(context, "id");
          var caseIds = RouteInt(context, "caseId") is int one ? new List<int> { one } : IdsFromBody(context, "caseIds");
          foreach (var cid in caseIds)
          {
            var itemStatus = await db.CaseReviewItems.IgnoreQueryFilters().Where(i => i.ProjectId == projectId && i.ReviewId == reviewId && i.CaseId == cid).Select(i => i.Status).FirstOrDefaultAsync();
            var ev = itemStatus == QaCodes.Pass ? "REVIEW_PASSED" : itemStatus == QaCodes.UnPass ? "REVIEW_FAIL" : null;
            var res = ev == null ? null : await LoadAsync(db, projectId, "case", cid);
            if (res != null) await Send(ev!, "case", res, "FUNCTIONAL_CASE_TASK");
          }
          var review = await db.CaseReviews.IgnoreQueryFilters().FirstOrDefaultAsync(r => r.ProjectId == projectId && r.Id == reviewId);
          if (review?.Status == QaCodes.Completed && await LoadAsync(db, projectId, "review", review.Id) is { } rv) await Send("REVIEW_COMPLETED", "review", rv, "CASE_REVIEW_TASK");
          break;
        case "@execute":
          var result = context.ActionArguments.Values.Select(v => v?.GetType().GetProperty("Result")?.GetValue(v) as string).FirstOrDefault(v => v != null);
          var exCase = RouteInt(context, "caseId");
          if (exCase != null && result is QaCodes.Success or QaCodes.Error or QaCodes.Blocked && await LoadAsync(db, projectId, "case", exCase.Value) is { } ec)
            await Send(result == QaCodes.Success ? "EXECUTE_PASSED" : "EXECUTE_FAIL", "case", ec, "FUNCTIONAL_CASE_TASK");
          break;
        case "@caseRun":
        case "@scenarioRun":
          var reportStatus = resultJson?["report"]?["status"]?.GetValue<string>();
          var runId = RouteInt(context, "id");
          if (runId != null && reportStatus != null && await LoadAsync(db, projectId, rule.ResourceType, runId.Value) is { } rr)
          {
            var ok = reportStatus == QaCodes.Success;
            var ev = rule.Event == "@caseRun" ? (ok ? "CASE_EXECUTE_SUCCESSFUL" : "CASE_EXECUTE_FAILED") : (ok ? "SCENARIO_EXECUTE_SUCCESSFUL" : "SCENARIO_EXECUTE_FAILED");
            await Send(ev, rule.ResourceType, rr, rule.TaskType);
          }
          break;
        default:
          if (isDelete) { foreach (var r in before) await Send(rule.Event, rule.ResourceType, r, rule.TaskType); break; }
          var target = RouteInt(context, "id") ?? (resultJson?["id"] is JsonValue idv && idv.TryGetValue<int>(out var newId) ? newId : (int?)null);
          if (target != null && await LoadAsync(db, projectId, rule.ResourceType, target.Value) is { } res2) await Send(rule.Event, rule.ResourceType, res2, rule.TaskType);
          break;
      }
    }
    catch (Exception ex)
    {
      context.HttpContext.RequestServices.GetRequiredService<ILogger<NotificationActionFilter>>().LogWarning(ex, "Notification hook failed for {Controller}.{Action}", controller, action);
    }
  }

  private static int? RouteInt(ActionExecutingContext ctx, string name) =>
    int.TryParse(ctx.RouteData.Values[name]?.ToString(), out var v) ? v : null;

  private static List<int> IdsFromBody(ActionExecutingContext ctx, string property)
  {
    foreach (var arg in ctx.ActionArguments.Values)
    {
      var p = arg?.GetType().GetProperty(property, System.Reflection.BindingFlags.IgnoreCase | System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance);
      if (p?.GetValue(arg) is IEnumerable<int> ids) return ids.Take(200).ToList();
    }
    return new();
  }

  private static List<int> IdsOf(ActionExecutingContext ctx) =>
    RouteInt(ctx, "id") is int id ? new List<int> { id } : IdsFromBody(ctx, "ids");

  private static async Task<string?> UserNameAsync(AppDbContext db, int? id) =>
    id == null ? null : await db.Users.Where(u => u.Id == id).Select(u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!).FirstOrDefaultAsync();

  private static async Task<string?> DisplayAsync(AppDbContext db, string? username) =>
    username == null ? null : await db.Users.Where(u => u.Username == username).Select(u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!).FirstOrDefaultAsync() ?? username;

  /// <summary>按资源类型读出通知需要的字段（不经过项目过滤器，按路由里的项目 ID 限定）。</summary>
  private static async Task<Resource?> LoadAsync(AppDbContext db, int projectId, string type, int id)
  {
    switch (type)
    {
      case "case":
        var c = await db.FunctionalCases.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        if (c == null) return null;
        var module = c.ModuleId == null ? null : await db.ModuleNodes.IgnoreQueryFilters().Where(m => m.Id == c.ModuleId).Select(m => m.Name).FirstOrDefaultAsync();
        return new Resource(c.Id, c.Name, c.CreatedBy, null, new() { ["num"] = c.Num.ToString(), ["priority"] = c.Priority, ["module"] = module, ["reviewStatus"] = c.ReviewStatus, ["execResult"] = c.LastExecuteResult, ["createUser"] = await DisplayAsync(db, c.CreatedBy) });
      case "review":
        var r = await db.CaseReviews.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        if (r == null) return null;
        var items = await db.CaseReviewItems.IgnoreQueryFilters().Where(i => i.ReviewId == id).Select(i => i.Status).ToListAsync();
        var rate = items.Count == 0 ? 0 : Math.Round(100.0 * items.Count(s => s == QaCodes.Pass) / items.Count, 2);
        return new Resource(r.Id, r.Name, r.CreatedBy, null, new() { ["num"] = r.Num.ToString(), ["status"] = r.Status, ["passRate"] = $"{rate}%", ["createUser"] = await DisplayAsync(db, r.CreatedBy) });
      case "plan":
        var p = await db.TestPlans.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        return p == null ? null : new Resource(p.Id, p.Name, p.CreatedBy, null, new() { ["num"] = p.Num.ToString(), ["status"] = p.Status, ["createUser"] = await DisplayAsync(db, p.CreatedBy) });
      case "planReport":
        var pr = await db.TestPlanReports.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        return pr == null ? null : new Resource(pr.Id, pr.Name, pr.CreatedBy, null, new() { ["createUser"] = await DisplayAsync(db, pr.CreatedBy) });
      case "bug":
        var b = await db.Bugs.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        return b == null ? null : new Resource(b.Id, b.Title, b.CreatedBy, b.HandlerId, new() { ["num"] = b.Num.ToString(), ["status"] = b.Status, ["handleUser"] = await UserNameAsync(db, b.HandlerId), ["createUser"] = await DisplayAsync(db, b.CreatedBy) });
      case "api":
        var d = await db.ApiDefinitions.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        return d == null ? null : new Resource(d.Id, d.Name, d.CreatedBy, null, new() { ["num"] = d.Num.ToString(), ["method"] = d.Method, ["path"] = d.Path, ["createUser"] = await DisplayAsync(db, d.CreatedBy) });
      case "apiCase":
        var ac = await db.ApiTestCases.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        if (ac == null) return null;
        var def = await db.ApiDefinitions.IgnoreQueryFilters().Where(x => x.Id == ac.DefinitionId).Select(x => new { x.Method, x.Path }).FirstOrDefaultAsync();
        return new Resource(ac.Id, ac.Name, ac.CreatedBy, null, new() { ["num"] = ac.Num.ToString(), ["method"] = def?.Method, ["path"] = def?.Path, ["createUser"] = await DisplayAsync(db, ac.CreatedBy) });
      case "scenario":
        var s = await db.ApiScenarios.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        return s == null ? null : new Resource(s.Id, s.Name, s.CreatedBy, null, new() { ["num"] = s.Num.ToString(), ["createUser"] = await DisplayAsync(db, s.CreatedBy) });
      case "apiReport":
        var rp = await db.ApiReports.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.ProjectId == projectId && x.Id == id);
        return rp == null ? null : new Resource(rp.Id, rp.Name, rp.CreatedBy, null, new() { ["createUser"] = await DisplayAsync(db, rp.CreatedBy) });
      default:
        return null;
    }
  }
}
