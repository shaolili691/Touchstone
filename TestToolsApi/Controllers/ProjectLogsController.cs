using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 项目管理 › 日志（基线 /project-management/log，logCards mode=PROJECT）。
/// 数据来自全局审计（AuditLogActionFilter 记录的每次写请求）：按项目的接口路径筛出本项目的记录，
/// 把控制器与动作翻成"操作对象 / 操作类型"，操作名称取请求体里的 name / title。
/// </summary>
[Route("api/v1/projects/{projectId:int}/logs")]
[ProjectScope(null, "project.log")]
public class ProjectLogsController : QaControllerBase
{
  public ProjectLogsController(AppDbContext db) : base(db) { }

  public class LogQuery : PageQuery
  {
    public int? OperatorId { get; set; }
    public DateTime? From { get; set; }
    public DateTime? To { get; set; }
    /// <summary>ADD / UPDATE / DELETE / EXECUTE / … （见 Types）</summary>
    public string? Type { get; set; }
    /// <summary>操作对象（见 Modules 的键）</summary>
    public string? Module { get; set; }
  }

  /// <summary>控制器 → 操作对象（与基线日志的模块分组一致）。</summary>
  private static readonly (string Key, string[] Controllers)[] ModuleMap =
  {
    ("functionalCase", new[] { "FunctionalCases", "CaseModules", "Attachments" }),
    ("caseReview", new[] { "CaseReviews", "ReviewModules" }),
    ("testPlan", new[] { "TestPlans", "PlanModules", "TestPlanReports" }),
    ("bug", new[] { "Bugs" }),
    ("apiDebug", new[] { "ApiDebug", "ApiDebugModules" }),
    ("apiDefinition", new[] { "ApiDefinitions", "ApiModules", "ApiCases" }),
    ("apiScenario", new[] { "ApiScenarios", "ScenarioModules" }),
    ("apiReport", new[] { "ApiReports" }),
    ("projectInfo", new[] { "Organizations", "UserGroups", "ApplicationSettings" }),
    ("projectTemplate", new[] { "ProjectTemplates", "ProjectQaTemplates" }),
    ("projectFile", new[] { "ProjectFiles", "FileModules", "FileRepositories" }),
    ("projectMessage", new[] { "MessageRobots", "MessageTasks" }),
    ("projectScript", new[] { "CommonScripts" }),
    ("projectEnvironment", new[] { "Environments", "GlobalParameters" }),
  };

  public static readonly string[] Types = { "ADD", "UPDATE", "DELETE", "EXECUTE", "DEBUG", "REVIEW", "COPY", "IMPORT", "EXPORT", "ASSOCIATE", "DISASSOCIATE", "RESTORE", "ARCHIVED", "SHARE", "STOP" };

  public static IEnumerable<string> ModuleKeys => ModuleMap.Select(m => m.Key);

  internal static string ModuleOf(string controller) =>
    ModuleMap.FirstOrDefault(m => m.Controllers.Contains(controller, StringComparer.OrdinalIgnoreCase)).Key ?? "other";

  /// <summary>审计里的 Operation + 路径 → 基线的操作类型。</summary>
  internal static string TypeOf(string operation, string path)
  {
    var p = path.ToLowerInvariant();
    bool Has(params string[] words) => words.Any(w => p.Contains(w));
    if (Has("/disassociate", "/cases/remove", "/unlink")) return "DISASSOCIATE";
    if (Has("/associate", "/link")) return "ASSOCIATE";
    if (Has("/batch-review", "/review")) return "REVIEW";
    if (Has("/archive")) return "ARCHIVED";
    if (Has("/restore", "/recover", "batch-restore")) return "RESTORE";
    if (Has("/copy", "batch-copy")) return "COPY";
    if (Has("/share")) return "SHARE";
    if (Has("/stop")) return "STOP";
    if (Has("/debug", "/send", "/test")) return "DEBUG";
    if (Has("/run", "/execute", "batch-execute")) return "EXECUTE";
    if (Has("batch-delete", "/delete")) return "DELETE";
    return operation switch
    {
      "Create" or "Upload" => "ADD",
      "Update" => "UPDATE",
      "Delete" => "DELETE",
      "Import" => "IMPORT",
      "Export" or "Download" => "EXPORT",
      _ => "UPDATE",
    };
  }

  /// <summary>请求体里的名称（name / title），没有就用路径里的 ID。</summary>
  internal static string ContentOf(string? body, string? entityId, string path)
  {
    if (!string.IsNullOrWhiteSpace(body))
    {
      try
      {
        using var doc = JsonDocument.Parse(body);
        string? Find(JsonElement e, int depth)
        {
          if (depth > 3) return null;
          if (e.ValueKind == JsonValueKind.Object)
          {
            foreach (var prop in e.EnumerateObject())
              if (prop.Name is "name" or "Name" or "title" or "Title" && prop.Value.ValueKind == JsonValueKind.String && prop.Value.GetString() is { Length: > 0 } s) return s;
            foreach (var prop in e.EnumerateObject()) { var r = Find(prop.Value, depth + 1); if (r != null) return r; }
          }
          return null;
        }
        var found = Find(doc.RootElement, 0);
        if (found != null) return found.Length > 255 ? found[..255] : found;
      }
      catch (JsonException) { }
    }
    if (!string.IsNullOrEmpty(entityId)) return $"#{entityId}";
    var tail = path.Split('/', StringSplitOptions.RemoveEmptyEntries).Skip(4).ToArray(); // api / v1 / projects / {id} / …
    return tail.Length == 0 ? path : string.Join("/", tail);
  }

  [HttpGet]
  public async Task<IActionResult> List(int projectId, [FromQuery] LogQuery q)
  {
    var prefix = $" /api/v1/projects/{projectId}/";
    var from = q.From ?? DateTime.UtcNow.AddMonths(-1);
    var to = q.To ?? DateTime.UtcNow.AddMinutes(1);
    var query = Db.SystemAuditLogs.AsNoTracking()
      .Where(l => l.Description != null && l.Description.Contains(prefix) && l.Operation != "View" && l.Result == "Success" && l.LogTime >= from && l.LogTime <= to);
    if (q.OperatorId != null) query = query.Where(l => l.UserId == q.OperatorId);
    // 类型、对象、名称需要从路径和请求体推导：在时间范围内取最近的一批再筛（最多 5000 条）
    var rows = await query.OrderByDescending(l => l.LogTime).Take(5000)
      .Select(l => new { l.Id, l.UserId, l.UserName, l.Module, l.Operation, l.Description, l.RequestBody, l.EntityId, l.LogTime }).ToListAsync();
    var items = rows.Select(l =>
    {
      var path = l.Description!.Contains(' ') ? l.Description[(l.Description.IndexOf(' ') + 1)..] : l.Description;
      return new { l.Id, l.UserId, l.UserName, module = ModuleOf(l.Module), type = TypeOf(l.Operation, path), content = ContentOf(l.RequestBody, l.EntityId, path), path, createdAt = l.LogTime };
    });
    if (!string.IsNullOrEmpty(q.Type)) items = items.Where(i => i.type == q.Type);
    if (!string.IsNullOrEmpty(q.Module)) items = items.Where(i => i.module == q.Module);
    if (!string.IsNullOrWhiteSpace(q.Keyword)) { var kw = q.Keyword.Trim(); items = items.Where(i => i.content.Contains(kw, StringComparison.OrdinalIgnoreCase)); }
    var list = items.ToList();
    var (skip, take) = Paging(q);
    var page = list.Skip(skip).Take(take).ToList();
    var names = await UserNamesAsync(page.Where(i => i.UserId != null).Select(i => i.UserId!.Value));
    return Ok(new
    {
      total = list.Count,
      items = page.Select(i => new { i.Id, operatorName = i.UserId != null ? names.GetValueOrDefault(i.UserId.Value, i.UserName ?? "") : i.UserName, i.module, i.type, i.content, i.path, i.createdAt }),
    });
  }

  /// <summary>筛选项：操作人（项目成员）、操作类型、操作对象。</summary>
  [HttpGet("options")]
  public async Task<IActionResult> Options()
  {
    var memberIds = await ProjectMemberIdsAsync();
    var names = await UserNamesAsync(memberIds);
    return Ok(new
    {
      operators = names.Select(n => new { id = n.Key, name = n.Value }).OrderBy(n => n.name),
      types = Types,
      modules = ModuleMap.Select(m => m.Key),
    });
  }
}

