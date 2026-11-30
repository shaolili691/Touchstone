using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

// R3 接口测试（design.md §7）：调试 / 接口定义 / 接口用例 / 场景 / 报告。
// 协议 HTTP / DNS / DHCP 同级，请求统一由 ApiRequestRunner 执行。

// ---------------- 模块树 ----------------

[Route("api/v1/projects/{projectId:int}/api-debug-modules")]
[ProjectScope(ProjectModules.Api, "api.debug")]
public class ApiDebugModulesController : ModuleTreeController
{
  public ApiDebugModulesController(AppDbContext db) : base(db) { }
  protected override string Kind => ModuleKinds.Debug;
  protected override async Task<(Dictionary<int, int>, int, int)> CountsAsync()
  {
    var byModule = await Db.ApiDebugs.Where(d => d.ModuleId != null).GroupBy(d => d.ModuleId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return (byModule, await Db.ApiDebugs.CountAsync(), await Db.ApiDebugs.CountAsync(d => d.ModuleId == null));
  }
  /// <summary>调试集合删除时，其中的调试请求一并删除（与基线一致）。</summary>
  protected override async Task OnModulesDeletedAsync(List<int> moduleIds) =>
    Db.ApiDebugs.RemoveRange(await Db.ApiDebugs.Where(d => d.ModuleId != null && moduleIds.Contains(d.ModuleId.Value)).ToListAsync());
}

[Route("api/v1/projects/{projectId:int}/api-modules")]
[ProjectScope(ProjectModules.Api, "api.definition")]
public class ApiModulesController : ModuleTreeController
{
  public ApiModulesController(AppDbContext db) : base(db) { }
  protected override string Kind => ModuleKinds.Api;
  protected override async Task<(Dictionary<int, int>, int, int)> CountsAsync()
  {
    var live = Db.ApiDefinitions.Where(d => !d.Deleted);
    var byModule = await live.Where(d => d.ModuleId != null).GroupBy(d => d.ModuleId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return (byModule, await live.CountAsync(), await live.CountAsync(d => d.ModuleId == null));
  }
  /// <summary>模块里的接口（及其用例）进回收站。</summary>
  protected override async Task OnModulesDeletedAsync(List<int> moduleIds)
  {
    var defs = await Db.ApiDefinitions.Where(d => d.ModuleId != null && moduleIds.Contains(d.ModuleId.Value)).ToListAsync();
    var ids = defs.Select(d => d.Id).ToList();
    foreach (var d in defs) { d.ModuleId = null; if (!d.Deleted) { d.Deleted = true; d.DeletedAt = DateTime.UtcNow; d.DeletedBy = CurrentUser; } }
    foreach (var c in await Db.ApiTestCases.Where(c => ids.Contains(c.DefinitionId) && !c.Deleted).ToListAsync()) { c.Deleted = true; c.DeletedAt = DateTime.UtcNow; c.DeletedBy = CurrentUser; }
  }
}

[Route("api/v1/projects/{projectId:int}/scenario-modules")]
[ProjectScope(ProjectModules.Api, "api.scenario")]
public class ScenarioModulesController : ModuleTreeController
{
  public ScenarioModulesController(AppDbContext db) : base(db) { }
  protected override string Kind => ModuleKinds.Scenario;
  protected override async Task<(Dictionary<int, int>, int, int)> CountsAsync()
  {
    var live = Db.ApiScenarios.Where(d => !d.Deleted);
    var byModule = await live.Where(d => d.ModuleId != null).GroupBy(d => d.ModuleId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return (byModule, await live.CountAsync(), await live.CountAsync(d => d.ModuleId == null));
  }
  protected override async Task OnModulesDeletedAsync(List<int> moduleIds)
  {
    foreach (var s in await Db.ApiScenarios.Where(s => s.ModuleId != null && moduleIds.Contains(s.ModuleId.Value)).ToListAsync())
    { s.ModuleId = null; if (!s.Deleted) { s.Deleted = true; s.DeletedAt = DateTime.UtcNow; s.DeletedBy = CurrentUser; } }
  }
}

/// <summary>接口测试控制器的公共部分。</summary>
public abstract class ApiTestControllerBase : QaControllerBase
{
  protected readonly ApiRequestRunner Runner;
  protected ApiTestControllerBase(AppDbContext db, ApiRequestRunner runner) : base(db) { Runner = runner; }

  /// <summary>请求 JSON 必须是对象；空值视为 {}。</summary>
  protected static string? NormalizeRequest(JsonElement? request)
  {
    if (request == null || request.Value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null) return "{}";
    if (request.Value.ValueKind != JsonValueKind.Object) return null;
    var raw = request.Value.GetRawText();
    return raw.Length > 2_000_000 ? null : raw;
  }

  protected static JsonNode? ParseNode(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return new JsonObject();
    try { return JsonNode.Parse(json); } catch (JsonException) { return new JsonObject(); }
  }

  protected async Task<List<int>> ModuleSubtreeAsync(string kind, int rootId)
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == kind).Select(m => new { m.Id, m.ParentId }).ToListAsync();
    var result = new List<int> { rootId };
    for (var i = 0; i < result.Count; i++) result.AddRange(all.Where(m => m.ParentId == result[i]).Select(m => m.Id));
    return result;
  }

  protected async Task<bool> ModuleExistsAsync(string kind, int? id) => id == null || await Db.ModuleNodes.AnyAsync(m => m.Kind == kind && m.Id == id);

  protected static object RunView(ApiRunResult r) => new
  {
    r.Protocol, r.Status, r.DurationMs, r.Request, response = r.Response, assertions = r.Assertions, extracted = r.Extracted, r.Error, logs = r.Logs, r.Stopped,
  };

  protected static ObjectResult MissingEnvironment() => Missing("environment.notFound", "The environment does not exist.");

  protected async Task<object> ReportView(ApiReport report)
  {
    var steps = await Db.ApiReportSteps.Where(s => s.ReportId == report.Id).OrderBy(s => s.Sort).ToListAsync();
    var name = await DisplayNamesAsync(new[] { report.CreatedBy });
    return new
    {
      report = new
      {
        report.Id, report.Name, report.Type, report.ResourceId, report.ResourceNum, report.Status, report.TriggerMode, report.StartTime, report.EndTime, report.DurationMs,
        report.StepTotal, report.StepSuccess, report.StepError, report.StepSkipped, report.AssertionTotal, report.AssertionPass, report.EnvironmentName, createdBy = name(report.CreatedBy), report.CreatedAt,
      },
      steps = steps.Select(s => new
      {
        s.Id, s.Sort, s.Name, s.StepType, s.Protocol, s.Status, s.DurationMs, s.Error,
        request = ParseNode(s.RequestJson), response = ParseNode(s.ResponseJson), assertions = ParseNode(s.AssertionsJson), extracted = ParseNode(s.ExtractedJson),
        logs = ParseNode(s.LogsJson),
      }),
    };
  }
}

// ---------------- 调试 ----------------

[Route("api/v1/projects/{projectId:int}/api-debug")]
[ProjectScope(ProjectModules.Api, "api.debug")]
public class ApiDebugController : ApiTestControllerBase
{
  public ApiDebugController(AppDbContext db, ApiRequestRunner runner) : base(db, runner) { }

  public class DebugDto
  {
    public string Name { get; set; } = string.Empty;
    public int? ModuleId { get; set; }
    public string? Protocol { get; set; }
    public JsonElement? Request { get; set; }
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] int? moduleId, [FromQuery] string? keyword)
  {
    var q = Db.ApiDebugs.AsQueryable();
    if (moduleId != null) q = q.Where(d => d.ModuleId == moduleId);
    if (!string.IsNullOrWhiteSpace(keyword)) q = q.Where(d => d.Name.Contains(keyword.Trim()) || (d.Path != null && d.Path.Contains(keyword.Trim())));
    return Ok(await q.OrderBy(d => d.Pos).ThenBy(d => d.Id).Select(d => new { d.Id, d.Name, d.ModuleId, d.Protocol, d.Method, d.Path, d.UpdatedAt }).ToListAsync());
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var d = await Db.ApiDebugs.FirstOrDefaultAsync(x => x.Id == id);
    if (d == null) return Missing("apiDebug.notFound", "Debug request does not exist.");
    return Ok(new { d.Id, d.Name, d.ModuleId, d.Protocol, d.Method, d.Path, request = ParseNode(d.RequestJson), d.CreatedBy, d.CreatedAt, d.UpdatedBy, d.UpdatedAt });
  }

  private async Task<IActionResult?> ApplyAsync(ApiDebug d, DebugDto dto)
  {
    var name = dto.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("api.nameRequired", "Name is required (up to 255 characters).");
    if (!await ModuleExistsAsync(ModuleKinds.Debug, dto.ModuleId)) return Invalid("module.notFound", "Module does not exist.");
    var request = NormalizeRequest(dto.Request);
    if (request == null) return Invalid("api.invalidRequest", "The request must be a JSON object.");
    d.Name = name; d.ModuleId = dto.ModuleId; d.Protocol = ApiRequestRunner.NormalizeProtocol(dto.Protocol); d.RequestJson = request;
    (d.Method, d.Path) = ApiRequestRunner.Summary(d.Protocol, request);
    d.UpdatedBy = CurrentUser; d.UpdatedAt = DateTime.UtcNow;
    return null;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] DebugDto dto)
  {
    var d = new ApiDebug { CreatedBy = CurrentUser };
    var err = await ApplyAsync(d, dto); if (err != null) return err;
    d.Pos = (await Db.ApiDebugs.Where(x => x.ModuleId == d.ModuleId).MaxAsync(x => (int?)x.Pos) ?? 0) + 1;
    Db.ApiDebugs.Add(d);
    await Db.SaveChangesAsync();
    return Ok(new { d.Id });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] DebugDto dto)
  {
    var d = await Db.ApiDebugs.FirstOrDefaultAsync(x => x.Id == id);
    if (d == null) return Missing("apiDebug.notFound", "Debug request does not exist.");
    var err = await ApplyAsync(d, dto); if (err != null) return err;
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var d = await Db.ApiDebugs.FirstOrDefaultAsync(x => x.Id == id);
    if (d == null) return Missing("apiDebug.notFound", "Debug request does not exist.");
    Db.ApiDebugs.Remove(d);
    await Db.SaveChangesAsync();
    return Ok();
  }

  public class RunDto { public string? Protocol { get; set; } public JsonElement? Request { get; set; } public int? EnvironmentId { get; set; } public int? ModuleId { get; set; } }

  /// <summary>发送：执行一次请求（不落报告）。调试页、接口定义页、用例编辑页都用它试跑。</summary>
  [HttpPost("run")]
  [RequirePermission("api.debug:execute")]
  public async Task<IActionResult> Run([FromBody] RunDto dto, CancellationToken ct)
  {
    var request = NormalizeRequest(dto.Request);
    if (request == null) return Invalid("api.invalidRequest", "The request must be a JSON object.");
    if (!await Runner.UseEnvironmentAsync(dto.EnvironmentId)) return MissingEnvironment();
    return Ok(RunView(await Runner.RunAsync(dto.Protocol ?? ApiCodes.Http, request, await Runner.GlobalScopeAsync(), ct, dto.ModuleId)));
  }
}

// ---------------- 接口定义 ----------------

[Route("api/v1/projects/{projectId:int}/api-definitions")]
[ProjectScope(ProjectModules.Api, "api.definition")]
public class ApiDefinitionsController : ApiTestControllerBase
{
  public ApiDefinitionsController(AppDbContext db, ApiRequestRunner runner) : base(db, runner) { }

  public class DefinitionQuery : PageQuery
  {
    public int? ModuleId { get; set; }
    public bool Unplanned { get; set; }
    public string? Protocol { get; set; }
    public string? Status { get; set; }
    public bool Deleted { get; set; }
  }

  public class DefinitionDto
  {
    public string Name { get; set; } = string.Empty;
    public int? ModuleId { get; set; }
    public string? Protocol { get; set; }
    public string? Status { get; set; }
    public List<string>? Tags { get; set; }
    public string? Description { get; set; }
    public JsonElement? Request { get; set; }
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] DefinitionQuery q)
  {
    var query = Db.ApiDefinitions.Where(d => d.Deleted == q.Deleted);
    if (q.ModuleId != null) { var ids = await ModuleSubtreeAsync(ModuleKinds.Api, q.ModuleId.Value); query = query.Where(d => d.ModuleId != null && ids.Contains(d.ModuleId.Value)); }
    else if (q.Unplanned) query = query.Where(d => d.ModuleId == null);
    if (!string.IsNullOrWhiteSpace(q.Protocol)) query = query.Where(d => d.Protocol == q.Protocol.ToUpper());
    if (!string.IsNullOrWhiteSpace(q.Status)) query = query.Where(d => d.Status == q.Status);
    if (!string.IsNullOrWhiteSpace(q.Keyword))
    {
      var k = q.Keyword.Trim();
      query = int.TryParse(k, out var num) ? query.Where(d => d.Num == num || d.Name.Contains(k) || (d.Path != null && d.Path.Contains(k)))
        : query.Where(d => d.Name.Contains(k) || (d.Path != null && d.Path.Contains(k)) || (d.TagsJson != null && d.TagsJson.Contains(k)));
    }
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var rows = await query.OrderByDescending(d => d.Id).Skip(skip).Take(take).ToListAsync();
    var ids2 = rows.Select(r => r.Id).ToList();
    var caseCounts = await Db.ApiTestCases.Where(c => !c.Deleted && ids2.Contains(c.DefinitionId)).GroupBy(c => c.DefinitionId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var name = await DisplayNamesAsync(rows.SelectMany(r => new[] { r.CreatedBy, r.UpdatedBy, r.DeletedBy }));
    return Ok(new
    {
      total,
      items = rows.Select(d => new
      {
        d.Id, d.Num, d.Name, d.ModuleId, d.Protocol, d.Method, d.Path, d.Status, tags = TagsOf(d.TagsJson), caseCount = caseCounts.GetValueOrDefault(d.Id),
        createdBy = name(d.CreatedBy), d.CreatedAt, updatedBy = name(d.UpdatedBy), d.UpdatedAt, deletedBy = name(d.DeletedBy), d.DeletedAt,
      }),
    });
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var d = await Db.ApiDefinitions.FirstOrDefaultAsync(x => x.Id == id);
    if (d == null) return Missing("api.notFound", "API does not exist.");
    var name = await DisplayNamesAsync(new[] { d.CreatedBy, d.UpdatedBy });
    return Ok(new
    {
      d.Id, d.Num, d.Name, d.ModuleId, d.Protocol, d.Method, d.Path, d.Status, tags = TagsOf(d.TagsJson), d.Description, request = ParseNode(d.RequestJson), d.Deleted,
      createdBy = name(d.CreatedBy), d.CreatedAt, updatedBy = name(d.UpdatedBy), d.UpdatedAt,
      caseCount = await Db.ApiTestCases.CountAsync(c => c.DefinitionId == id && !c.Deleted),
    });
  }

  private async Task<IActionResult?> ApplyAsync(ApiDefinition d, DefinitionDto dto)
  {
    var name = dto.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("api.nameRequired", "Name is required (up to 255 characters).");
    if (!await ModuleExistsAsync(ModuleKinds.Api, dto.ModuleId)) return Invalid("module.notFound", "Module does not exist.");
    var status = string.IsNullOrWhiteSpace(dto.Status) ? d.Status : dto.Status.Trim().ToUpperInvariant();
    if (!ApiCodes.Statuses.Contains(status)) return Invalid("api.invalidStatus", "Unknown status.");
    var request = NormalizeRequest(dto.Request);
    if (request == null) return Invalid("api.invalidRequest", "The request must be a JSON object.");
    var protocol = ApiRequestRunner.NormalizeProtocol(dto.Protocol ?? d.Protocol);
    var (method, path) = ApiRequestRunner.Summary(protocol, request);
    // 应用设置"接口定义 URL 可重复"关闭时，同一方法 + URL 只能有一个 HTTP 接口
    if (protocol == ApiCodes.Http && !string.IsNullOrEmpty(path) && !await ProjectAppSettings.IsOnAsync(Db, Db.CurrentProjectId, AppSettingKeys.ApiUrlRepeatable)
        && await Db.ApiDefinitions.AnyAsync(x => !x.Deleted && x.Id != d.Id && x.Protocol == ApiCodes.Http && x.Method == method && x.Path == path))
      return Invalid("api.urlExists", "An API with the same method and URL already exists.");
    d.Name = name; d.ModuleId = dto.ModuleId; d.Status = status; d.Protocol = protocol; d.RequestJson = request; d.Method = method; d.Path = path;
    d.TagsJson = TagsJson(dto.Tags); d.Description = dto.Description?.Length > 5000 ? dto.Description[..5000] : dto.Description;
    d.UpdatedBy = CurrentUser; d.UpdatedAt = DateTime.UtcNow;
    return null;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] DefinitionDto dto)
  {
    var d = new ApiDefinition { CreatedBy = CurrentUser };
    var err = await ApplyAsync(d, dto); if (err != null) return err;
    d.Num = await NextNumAsync(Db.ApiDefinitions.Select(x => x.Num));
    Db.ApiDefinitions.Add(d);
    await Db.SaveChangesAsync();
    Log("api", d.Id, "create");
    await Db.SaveChangesAsync();
    return Ok(new { d.Id, d.Num });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] DefinitionDto dto)
  {
    var d = await Db.ApiDefinitions.FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (d == null) return Missing("api.notFound", "API does not exist.");
    var err = await ApplyAsync(d, dto); if (err != null) return err;
    Log("api", d.Id, "update");
    // 应用设置"变更同步 CASE"：HTTP 接口的方法与 URL 变化时同步到它的用例
    var synced = 0;
    if (d.Protocol == ApiCodes.Http && await ProjectAppSettings.IsOnAsync(Db, Db.CurrentProjectId, AppSettingKeys.ApiSyncCase))
      foreach (var c in await Db.ApiTestCases.Where(c => c.DefinitionId == id && !c.Deleted).ToListAsync())
      {
        if (ParseNode(c.RequestJson) is not JsonObject node) continue;
        node["method"] = d.Method; node["url"] = d.Path;
        c.RequestJson = node.ToJsonString(); c.UpdatedAt = DateTime.UtcNow; c.UpdatedBy = CurrentUser; synced++;
      }
    await Db.SaveChangesAsync();
    return Ok(new { synced });
  }

  [HttpPost("{id:int}/copy")]
  [RequirePermission("api.definition:add")]
  public async Task<IActionResult> Copy(int id)
  {
    var s = await Db.ApiDefinitions.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (s == null) return Missing("api.notFound", "API does not exist.");
    var copy = new ApiDefinition
    {
      Num = await NextNumAsync(Db.ApiDefinitions.Select(x => x.Num)), ModuleId = s.ModuleId, Name = (s.Name + "_copy").Length > 255 ? s.Name[..250] + "_copy" : s.Name + "_copy",
      Protocol = s.Protocol, Method = s.Method, Path = s.Path, Status = s.Status, TagsJson = s.TagsJson, Description = s.Description, RequestJson = s.RequestJson,
      CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
    };
    // 复制出来的 HTTP 接口 URL 必然重复：不允许重复时把复制品的 URL 加后缀
    if (copy.Protocol == ApiCodes.Http && !await ProjectAppSettings.IsOnAsync(Db, Db.CurrentProjectId, AppSettingKeys.ApiUrlRepeatable) && ParseNode(copy.RequestJson) is JsonObject n)
    {
      n["url"] = $"{copy.Path}_copy"; copy.RequestJson = n.ToJsonString(); copy.Path = $"{copy.Path}_copy";
    }
    Db.ApiDefinitions.Add(copy);
    await Db.SaveChangesAsync();
    return Ok(new { copy.Id, copy.Num });
  }

  /// <summary>删除：接口和它的用例进回收站。</summary>
  [HttpPost("batch-delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto)
  {
    var list = await Db.ApiDefinitions.Where(d => dto.Ids.Contains(d.Id) && !d.Deleted).ToListAsync();
    foreach (var d in list) { d.Deleted = true; d.DeletedAt = DateTime.UtcNow; d.DeletedBy = CurrentUser; Log("api", d.Id, "delete"); }
    var ids = list.Select(d => d.Id).ToList();
    foreach (var c in await Db.ApiTestCases.Where(c => ids.Contains(c.DefinitionId) && !c.Deleted).ToListAsync()) { c.Deleted = true; c.DeletedAt = DateTime.UtcNow; c.DeletedBy = CurrentUser; }
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  [HttpPost("batch-restore")]
  [RequirePermission("api.definition:update")]
  public async Task<IActionResult> BatchRestore([FromBody] IdsDto dto)
  {
    var list = await Db.ApiDefinitions.Where(d => dto.Ids.Contains(d.Id) && d.Deleted).ToListAsync();
    var allowRepeat = await ProjectAppSettings.IsOnAsync(Db, Db.CurrentProjectId, AppSettingKeys.ApiUrlRepeatable);
    var restored = 0;
    foreach (var d in list)
    {
      if (d.Protocol == ApiCodes.Http && !allowRepeat && await Db.ApiDefinitions.AnyAsync(x => !x.Deleted && x.Method == d.Method && x.Path == d.Path && x.Protocol == ApiCodes.Http)) continue;
      d.Deleted = false; d.DeletedAt = null; d.DeletedBy = null; restored++;
      if (d.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == d.ModuleId)) d.ModuleId = null;
      foreach (var c in await Db.ApiTestCases.Where(c => c.DefinitionId == d.Id && c.Deleted).ToListAsync()) { c.Deleted = false; c.DeletedAt = null; c.DeletedBy = null; }
      Log("api", d.Id, "restore");
    }
    await Db.SaveChangesAsync();
    return Ok(new { count = restored, skipped = list.Count - restored });
  }

  /// <summary>彻底删除（只能删回收站里的）：连同用例和它们的报告。</summary>
  [HttpPost("batch-purge")]
  [RequirePermission("api.definition:delete")]
  public async Task<IActionResult> BatchPurge([FromBody] IdsDto dto)
  {
    var list = await Db.ApiDefinitions.Where(d => dto.Ids.Contains(d.Id) && d.Deleted).ToListAsync();
    var ids = list.Select(d => d.Id).ToList();
    var cases = await Db.ApiTestCases.Where(c => ids.Contains(c.DefinitionId)).ToListAsync();
    await PurgeCaseDataAsync(cases.Select(c => c.Id).ToList());
    Db.ApiTestCases.RemoveRange(cases);
    Db.ApiDefinitions.RemoveRange(list);
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  internal async Task PurgeCaseDataAsync(List<int> caseIds)
  {
    if (caseIds.Count == 0) return;
    var reportIds = await Db.ApiReports.Where(r => r.Type == ApiCodes.ReportCase && caseIds.Contains(r.ResourceId)).Select(r => r.Id).ToListAsync();
    await Db.ApiReportSteps.Where(s => reportIds.Contains(s.ReportId)).ExecuteDeleteAsync();
    await Db.ApiReports.Where(r => reportIds.Contains(r.Id)).ExecuteDeleteAsync();
    await Db.QaFollowers.Where(f => f.ResourceType == "apiCase" && caseIds.Contains(f.ResourceId)).ExecuteDeleteAsync();
  }

  public class MoveDto { public List<int> Ids { get; set; } = new(); public int? ModuleId { get; set; } }

  [HttpPut("batch-move")]
  public async Task<IActionResult> BatchMove([FromBody] MoveDto dto)
  {
    if (!await ModuleExistsAsync(ModuleKinds.Api, dto.ModuleId)) return Invalid("module.notFound", "Module does not exist.");
    var list = await Db.ApiDefinitions.Where(d => dto.Ids.Contains(d.Id) && !d.Deleted).ToListAsync();
    foreach (var d in list) { d.ModuleId = dto.ModuleId; d.UpdatedAt = DateTime.UtcNow; d.UpdatedBy = CurrentUser; }
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  [HttpGet("{id:int}/history")]
  public Task<IActionResult> History(int id) => HistoryOf("api", id);

  /// <summary>试跑接口定义（不落报告）。</summary>
  [HttpPost("{id:int}/run")]
  [RequirePermission("api.definition:execute")]
  public async Task<IActionResult> Run(int id, [FromBody] ApiDebugController.RunDto dto, CancellationToken ct)
  {
    var d = await Db.ApiDefinitions.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
    if (d == null) return Missing("api.notFound", "API does not exist.");
    var request = dto.Request == null ? d.RequestJson : NormalizeRequest(dto.Request);
    if (request == null) return Invalid("api.invalidRequest", "The request must be a JSON object.");
    if (!await Runner.UseEnvironmentAsync(dto.EnvironmentId)) return MissingEnvironment();
    return Ok(RunView(await Runner.RunAsync(d.Protocol, request, await Runner.GlobalScopeAsync(), ct, d.ModuleId)));
  }
}

// ---------------- 接口用例 ----------------

[Route("api/v1/projects/{projectId:int}/api-cases")]
[ProjectScope(ProjectModules.Api, "api.case")]
public class ApiCasesController : ApiTestControllerBase
{
  public ApiCasesController(AppDbContext db, ApiRequestRunner runner) : base(db, runner) { }

  public class CaseQuery : PageQuery
  {
    public int? DefinitionId { get; set; }
    public int? ModuleId { get; set; }
    public bool Unplanned { get; set; }
    public string? Protocol { get; set; }
    public string? Priority { get; set; }
    public string? Status { get; set; }
    public string? LastReportStatus { get; set; }
    public bool Deleted { get; set; }
  }

  public class CaseDto
  {
    public int DefinitionId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Priority { get; set; }
    public string? Status { get; set; }
    public List<string>? Tags { get; set; }
    public JsonElement? Request { get; set; }
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] CaseQuery q)
  {
    var query = from c in Db.ApiTestCases.Where(c => c.Deleted == q.Deleted)
                join d in Db.ApiDefinitions on c.DefinitionId equals d.Id
                select new { c, d };
    if (q.DefinitionId != null) query = query.Where(x => x.c.DefinitionId == q.DefinitionId);
    if (q.ModuleId != null) { var ids = await ModuleSubtreeAsync(ModuleKinds.Api, q.ModuleId.Value); query = query.Where(x => x.d.ModuleId != null && ids.Contains(x.d.ModuleId.Value)); }
    else if (q.Unplanned) query = query.Where(x => x.d.ModuleId == null);
    if (!string.IsNullOrWhiteSpace(q.Protocol)) query = query.Where(x => x.d.Protocol == q.Protocol.ToUpper());
    if (!string.IsNullOrWhiteSpace(q.Priority)) query = query.Where(x => x.c.Priority == q.Priority);
    if (!string.IsNullOrWhiteSpace(q.Status)) query = query.Where(x => x.c.Status == q.Status);
    if (!string.IsNullOrWhiteSpace(q.LastReportStatus)) query = query.Where(x => x.c.LastReportStatus == q.LastReportStatus);
    if (!string.IsNullOrWhiteSpace(q.Keyword))
    {
      var k = q.Keyword.Trim();
      query = int.TryParse(k, out var num) ? query.Where(x => x.c.Num == num || x.c.Name.Contains(k)) : query.Where(x => x.c.Name.Contains(k) || (x.d.Path != null && x.d.Path.Contains(k)) || (x.c.TagsJson != null && x.c.TagsJson.Contains(k)));
    }
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var rows = await query.OrderByDescending(x => x.c.Id).Skip(skip).Take(take).ToListAsync();
    var name = await DisplayNamesAsync(rows.SelectMany(r => new[] { r.c.CreatedBy, r.c.UpdatedBy, r.c.DeletedBy }));
    return Ok(new
    {
      total,
      items = rows.Select(x => new
      {
        x.c.Id, x.c.Num, x.c.Name, x.c.Priority, x.c.Status, tags = TagsOf(x.c.TagsJson), x.c.LastReportStatus, x.c.LastReportId, x.c.DefinitionId,
        definitionNum = x.d.Num, definitionName = x.d.Name, x.d.Protocol, x.d.Method, x.d.Path, moduleId = x.d.ModuleId,
        createdBy = name(x.c.CreatedBy), x.c.CreatedAt, updatedBy = name(x.c.UpdatedBy), x.c.UpdatedAt, deletedBy = name(x.c.DeletedBy), x.c.DeletedAt,
      }),
    });
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var c = await Db.ApiTestCases.FirstOrDefaultAsync(x => x.Id == id);
    if (c == null) return Missing("apiCase.notFound", "API case does not exist.");
    var d = await Db.ApiDefinitions.FirstAsync(x => x.Id == c.DefinitionId);
    var name = await DisplayNamesAsync(new[] { c.CreatedBy, c.UpdatedBy });
    return Ok(new
    {
      c.Id, c.Num, c.Name, c.Priority, c.Status, tags = TagsOf(c.TagsJson), c.LastReportStatus, c.LastReportId, c.DefinitionId, c.Deleted,
      definitionNum = d.Num, definitionName = d.Name, d.Protocol, d.Method, d.Path, request = ParseNode(c.RequestJson),
      createdBy = name(c.CreatedBy), c.CreatedAt, updatedBy = name(c.UpdatedBy), c.UpdatedAt,
    });
  }

  private async Task<IActionResult?> ApplyAsync(ApiTestCase c, CaseDto dto, bool creating)
  {
    var name = dto.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("api.nameRequired", "Name is required (up to 255 characters).");
    var priority = string.IsNullOrWhiteSpace(dto.Priority) ? c.Priority : dto.Priority.Trim().ToUpperInvariant();
    if (!QaCodes.Priorities.Contains(priority)) return Invalid("case.invalidPriority", "Unknown priority.");
    var status = string.IsNullOrWhiteSpace(dto.Status) ? c.Status : dto.Status.Trim().ToUpperInvariant();
    if (!ApiCodes.Statuses.Contains(status)) return Invalid("api.invalidStatus", "Unknown status.");
    if (creating)
    {
      var d = await Db.ApiDefinitions.FirstOrDefaultAsync(x => x.Id == dto.DefinitionId && !x.Deleted);
      if (d == null) return Invalid("api.notFound", "API does not exist.");
      c.DefinitionId = d.Id;
      // 没给请求内容时，从接口定义复制一份
      c.RequestJson = dto.Request == null ? d.RequestJson : NormalizeRequest(dto.Request) ?? "";
    }
    else if (dto.Request != null) c.RequestJson = NormalizeRequest(dto.Request) ?? "";
    if (c.RequestJson.Length == 0) return Invalid("api.invalidRequest", "The request must be a JSON object.");
    c.Name = name; c.Priority = priority; c.Status = status; c.TagsJson = TagsJson(dto.Tags);
    c.UpdatedBy = CurrentUser; c.UpdatedAt = DateTime.UtcNow;
    return null;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] CaseDto dto)
  {
    var c = new ApiTestCase { CreatedBy = CurrentUser };
    var err = await ApplyAsync(c, dto, true); if (err != null) return err;
    c.Num = await NextNumAsync(Db.ApiTestCases.Select(x => x.Num));
    Db.ApiTestCases.Add(c);
    await Db.SaveChangesAsync();
    Log("apiCase", c.Id, "create");
    await Db.SaveChangesAsync();
    return Ok(new { c.Id, c.Num });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] CaseDto dto)
  {
    var c = await Db.ApiTestCases.FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (c == null) return Missing("apiCase.notFound", "API case does not exist.");
    var err = await ApplyAsync(c, dto, false); if (err != null) return err;
    Log("apiCase", c.Id, "update");
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPost("{id:int}/copy")]
  [RequirePermission("api.case:add")]
  public async Task<IActionResult> Copy(int id)
  {
    var s = await Db.ApiTestCases.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (s == null) return Missing("apiCase.notFound", "API case does not exist.");
    var copy = new ApiTestCase
    {
      Num = await NextNumAsync(Db.ApiTestCases.Select(x => x.Num)), DefinitionId = s.DefinitionId, Name = s.Name.Length > 250 ? s.Name[..250] + "_copy" : s.Name + "_copy",
      Priority = s.Priority, Status = s.Status, TagsJson = s.TagsJson, RequestJson = s.RequestJson, CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
    };
    Db.ApiTestCases.Add(copy);
    await Db.SaveChangesAsync();
    return Ok(new { copy.Id, copy.Num });
  }

  [HttpPost("batch-delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto)
  {
    var list = await Db.ApiTestCases.Where(c => dto.Ids.Contains(c.Id) && !c.Deleted).ToListAsync();
    foreach (var c in list) { c.Deleted = true; c.DeletedAt = DateTime.UtcNow; c.DeletedBy = CurrentUser; Log("apiCase", c.Id, "delete"); }
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  [HttpPost("batch-restore")]
  [RequirePermission("api.case:update")]
  public async Task<IActionResult> BatchRestore([FromBody] IdsDto dto)
  {
    var list = await (from c in Db.ApiTestCases.Where(c => dto.Ids.Contains(c.Id) && c.Deleted)
                      join d in Db.ApiDefinitions on c.DefinitionId equals d.Id
                      select new { c, d.Deleted }).ToListAsync();
    // 接口本身还在回收站时，用例不能单独恢复
    foreach (var x in list.Where(x => !x.Deleted)) { x.c.Deleted = false; x.c.DeletedAt = null; x.c.DeletedBy = null; Log("apiCase", x.c.Id, "restore"); }
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count(x => !x.Deleted), skipped = list.Count(x => x.Deleted) });
  }

  [HttpPost("batch-purge")]
  [RequirePermission("api.case:delete")]
  public async Task<IActionResult> BatchPurge([FromBody] IdsDto dto)
  {
    var list = await Db.ApiTestCases.Where(c => dto.Ids.Contains(c.Id) && c.Deleted).ToListAsync();
    var ids = list.Select(c => c.Id).ToList();
    var reportIds = await Db.ApiReports.Where(r => r.Type == ApiCodes.ReportCase && ids.Contains(r.ResourceId)).Select(r => r.Id).ToListAsync();
    await Db.ApiReportSteps.Where(s => reportIds.Contains(s.ReportId)).ExecuteDeleteAsync();
    await Db.ApiReports.Where(r => reportIds.Contains(r.Id)).ExecuteDeleteAsync();
    await Db.QaFollowers.Where(f => f.ResourceType == "apiCase" && ids.Contains(f.ResourceId)).ExecuteDeleteAsync();
    Db.ApiTestCases.RemoveRange(list);
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  [HttpGet("{id:int}/history")]
  public Task<IActionResult> History(int id) => HistoryOf("apiCase", id);

  /// <summary>用例的执行记录（报告列表）。</summary>
  [HttpGet("{id:int}/reports")]
  public async Task<IActionResult> Reports(int id) =>
    Ok(await Db.ApiReports.Where(r => r.Type == ApiCodes.ReportCase && r.ResourceId == id).OrderByDescending(r => r.Id).Take(100)
      .Select(r => new { r.Id, r.Status, r.TriggerMode, r.DurationMs, r.StartTime, r.CreatedBy }).ToListAsync());

  /// <summary>执行用例并生成报告。</summary>
  [HttpPost("{id:int}/run")]
  [RequirePermission("api.case:execute")]
  public async Task<IActionResult> Run(int id, [FromQuery] int? environmentId, CancellationToken ct)
  {
    if (!await Runner.UseEnvironmentAsync(environmentId)) return MissingEnvironment();
    var c = await Db.ApiTestCases.FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (c == null) return Missing("apiCase.notFound", "API case does not exist.");
    var d = await Db.ApiDefinitions.AsNoTracking().FirstAsync(x => x.Id == c.DefinitionId, ct);
    var report = await Runner.RunCaseAsync(c, d.Protocol, QaCodes.Manual, CurrentUser, ct);
    return Ok(await ReportView(report));
  }

  /// <summary>批量执行：逐条执行，每条一份报告。</summary>
  [HttpPost("batch-run")]
  [RequirePermission("api.case:execute")]
  public async Task<IActionResult> BatchRun([FromBody] IdsDto dto, [FromQuery] int? environmentId, CancellationToken ct)
  {
    if (!await Runner.UseEnvironmentAsync(environmentId)) return MissingEnvironment();
    if (dto.Ids.Count > 200) return Invalid("api.tooMany", "At most 200 cases can be run at a time.");
    var cases = await Db.ApiTestCases.Where(c => dto.Ids.Contains(c.Id) && !c.Deleted).ToListAsync(ct);
    var defs = await Db.ApiDefinitions.AsNoTracking().Where(d => cases.Select(c => c.DefinitionId).Contains(d.Id)).ToDictionaryAsync(d => d.Id, ct);
    var results = new List<(int caseId, int reportId, string status)>();
    foreach (var c in cases)
    {
      var r = await Runner.RunCaseAsync(c, defs[c.DefinitionId].Protocol, ApiCodes.Batch, CurrentUser, ct);
      results.Add((c.Id, r.Id, r.Status));
    }
    return Ok(new { count = results.Count, success = results.Count(x => x.status == QaCodes.Success), results = results.Select(x => new { x.caseId, x.reportId, x.status }) });
  }
}

// ---------------- 场景 ----------------

[Route("api/v1/projects/{projectId:int}/api-scenarios")]
[ProjectScope(ProjectModules.Api, "api.scenario")]
public class ApiScenariosController : ApiTestControllerBase
{
  public ApiScenariosController(AppDbContext db, ApiRequestRunner runner) : base(db, runner) { }

  public class ScenarioQuery : PageQuery
  {
    public int? ModuleId { get; set; }
    public bool Unplanned { get; set; }
    public string? Priority { get; set; }
    public string? Status { get; set; }
    public string? LastReportStatus { get; set; }
    public bool Deleted { get; set; }
  }

  public class ScenarioDto
  {
    public string Name { get; set; } = string.Empty;
    public int? ModuleId { get; set; }
    public string? Priority { get; set; }
    public string? Status { get; set; }
    public List<string>? Tags { get; set; }
    public string? Description { get; set; }
    public List<ApiRequestRunner.ScenarioStep>? Steps { get; set; }
    public List<ApiRequestRunner.KeyValueItem>? Variables { get; set; }
    public bool FailStop { get; set; }
  }

  private static List<ApiRequestRunner.KeyValueItem> VariablesOf(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return new();
    try { return JsonSerializer.Deserialize<List<ApiRequestRunner.KeyValueItem>>(json, ApiRequestRunner.Json) ?? new(); } catch (JsonException) { return new(); }
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] ScenarioQuery q)
  {
    var query = Db.ApiScenarios.Where(s => s.Deleted == q.Deleted);
    if (q.ModuleId != null) { var ids = await ModuleSubtreeAsync(ModuleKinds.Scenario, q.ModuleId.Value); query = query.Where(s => s.ModuleId != null && ids.Contains(s.ModuleId.Value)); }
    else if (q.Unplanned) query = query.Where(s => s.ModuleId == null);
    if (!string.IsNullOrWhiteSpace(q.Priority)) query = query.Where(s => s.Priority == q.Priority);
    if (!string.IsNullOrWhiteSpace(q.Status)) query = query.Where(s => s.Status == q.Status);
    if (!string.IsNullOrWhiteSpace(q.LastReportStatus)) query = query.Where(s => s.LastReportStatus == q.LastReportStatus);
    if (!string.IsNullOrWhiteSpace(q.Keyword))
    {
      var k = q.Keyword.Trim();
      query = int.TryParse(k, out var num) ? query.Where(s => s.Num == num || s.Name.Contains(k)) : query.Where(s => s.Name.Contains(k) || (s.TagsJson != null && s.TagsJson.Contains(k)));
    }
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var rows = await query.OrderByDescending(s => s.Id).Skip(skip).Take(take).ToListAsync();
    var name = await DisplayNamesAsync(rows.SelectMany(r => new[] { r.CreatedBy, r.UpdatedBy, r.DeletedBy }));
    return Ok(new
    {
      total,
      items = rows.Select(s => new
      {
        s.Id, s.Num, s.Name, s.ModuleId, s.Priority, s.Status, tags = TagsOf(s.TagsJson), s.StepCount, s.LastReportStatus, s.LastReportId,
        createdBy = name(s.CreatedBy), s.CreatedAt, updatedBy = name(s.UpdatedBy), s.UpdatedAt, deletedBy = name(s.DeletedBy), s.DeletedAt,
      }),
    });
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var s = await Db.ApiScenarios.FirstOrDefaultAsync(x => x.Id == id);
    if (s == null) return Missing("scenario.notFound", "Scenario does not exist.");
    var steps = ApiRequestRunner.StepsOf(s.StepsJson);
    // 引用步骤带上被引用对象的当前名称、协议、摘要，便于界面显示
    var caseIds = steps.Where(x => x.Type == ApiCodes.StepCase && x.RefId != null).Select(x => x.RefId!.Value).ToList();
    var cases = await (from c in Db.ApiTestCases.Where(c => caseIds.Contains(c.Id)) join d in Db.ApiDefinitions on c.DefinitionId equals d.Id
                       select new { c.Id, c.Num, c.Name, c.Deleted, d.Protocol, d.Method, d.Path }).ToDictionaryAsync(x => x.Id);
    var defIds = steps.Where(x => x.Type == ApiCodes.StepApi && x.RefId != null).Select(x => x.RefId!.Value).ToList();
    var defs = await Db.ApiDefinitions.Where(d => defIds.Contains(d.Id)).Select(d => new { d.Id, d.Num, d.Name, d.Deleted, d.Protocol, d.Method, d.Path }).ToDictionaryAsync(x => x.Id);
    var name = await DisplayNamesAsync(new[] { s.CreatedBy, s.UpdatedBy });
    return Ok(new
    {
      s.Id, s.Num, s.Name, s.ModuleId, s.Priority, s.Status, tags = TagsOf(s.TagsJson), s.Description, s.FailStop, s.LastReportStatus, s.LastReportId, s.Deleted,
      variables = VariablesOf(s.VariablesJson),
      steps = steps.Select(x => new
      {
        x.Id, x.Type, x.RefId, x.Name, x.Enabled, request = x.Request,
        protocol = x.Type == ApiCodes.StepCase && x.RefId != null && cases.TryGetValue(x.RefId.Value, out var c) ? c.Protocol
                 : x.Type == ApiCodes.StepApi && x.RefId != null && defs.TryGetValue(x.RefId.Value, out var d) ? d.Protocol : ApiRequestRunner.NormalizeProtocol(x.Protocol),
        refInfo = x.Type == ApiCodes.StepCase && x.RefId != null && cases.TryGetValue(x.RefId.Value, out var c2) ? (object)new { c2.Num, c2.Name, c2.Deleted, c2.Method, c2.Path }
                : x.Type == ApiCodes.StepApi && x.RefId != null && defs.TryGetValue(x.RefId.Value, out var d2) ? new { d2.Num, d2.Name, d2.Deleted, d2.Method, d2.Path } : null,
      }),
      createdBy = name(s.CreatedBy), s.CreatedAt, updatedBy = name(s.UpdatedBy), s.UpdatedAt,
    });
  }

  private async Task<IActionResult?> ApplyAsync(ApiScenario s, ScenarioDto dto)
  {
    var name = dto.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("api.nameRequired", "Name is required (up to 255 characters).");
    if (!await ModuleExistsAsync(ModuleKinds.Scenario, dto.ModuleId)) return Invalid("module.notFound", "Module does not exist.");
    var priority = string.IsNullOrWhiteSpace(dto.Priority) ? s.Priority : dto.Priority.Trim().ToUpperInvariant();
    if (!QaCodes.Priorities.Contains(priority)) return Invalid("case.invalidPriority", "Unknown priority.");
    var status = string.IsNullOrWhiteSpace(dto.Status) ? s.Status : dto.Status.Trim().ToUpperInvariant();
    if (!ApiCodes.Statuses.Contains(status)) return Invalid("api.invalidStatus", "Unknown status.");
    var steps = dto.Steps ?? new();
    if (steps.Count > 500) return Invalid("scenario.tooManySteps", "A scenario can have at most 500 steps.");
    foreach (var step in steps)
    {
      step.Id = string.IsNullOrWhiteSpace(step.Id) ? Guid.NewGuid().ToString("N") : step.Id;
      step.Type = step.Type is ApiCodes.StepCase or ApiCodes.StepApi ? step.Type : ApiCodes.StepCustom;
      if (step.Type == ApiCodes.StepCustom) { step.RefId = null; step.Protocol = ApiRequestRunner.NormalizeProtocol(step.Protocol); if (step.Request is not JsonObject) step.Request = new JsonObject(); }
      else { step.Request = null; if (step.RefId == null) return Invalid("scenario.invalidStep", "A referenced step must point to an API or case."); }
      if (step.Name?.Length > 255) step.Name = step.Name[..255];
    }
    var refCases = steps.Where(x => x.Type == ApiCodes.StepCase).Select(x => x.RefId!.Value).Distinct().ToList();
    var refDefs = steps.Where(x => x.Type == ApiCodes.StepApi).Select(x => x.RefId!.Value).Distinct().ToList();
    if (await Db.ApiTestCases.CountAsync(c => refCases.Contains(c.Id)) != refCases.Count || await Db.ApiDefinitions.CountAsync(d => refDefs.Contains(d.Id)) != refDefs.Count)
      return Invalid("scenario.invalidStep", "A referenced API or case does not exist.");
    s.Name = name; s.ModuleId = dto.ModuleId; s.Priority = priority; s.Status = status; s.TagsJson = TagsJson(dto.Tags);
    s.Description = dto.Description?.Length > 5000 ? dto.Description[..5000] : dto.Description;
    s.StepsJson = JsonSerializer.Serialize(steps, ApiRequestRunner.Json);
    s.VariablesJson = JsonSerializer.Serialize((dto.Variables ?? new()).Where(v => !string.IsNullOrWhiteSpace(v.Key)).Take(200), ApiRequestRunner.Json);
    s.FailStop = dto.FailStop; s.StepCount = steps.Count;
    s.UpdatedBy = CurrentUser; s.UpdatedAt = DateTime.UtcNow;
    return null;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] ScenarioDto dto)
  {
    var s = new ApiScenario { CreatedBy = CurrentUser };
    var err = await ApplyAsync(s, dto); if (err != null) return err;
    s.Num = await NextNumAsync(Db.ApiScenarios.Select(x => x.Num));
    Db.ApiScenarios.Add(s);
    await Db.SaveChangesAsync();
    Log("scenario", s.Id, "create");
    await Db.SaveChangesAsync();
    return Ok(new { s.Id, s.Num });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] ScenarioDto dto)
  {
    var s = await Db.ApiScenarios.FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (s == null) return Missing("scenario.notFound", "Scenario does not exist.");
    var err = await ApplyAsync(s, dto); if (err != null) return err;
    Log("scenario", s.Id, "update");
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPost("{id:int}/copy")]
  [RequirePermission("api.scenario:add")]
  public async Task<IActionResult> Copy(int id)
  {
    var s = await Db.ApiScenarios.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (s == null) return Missing("scenario.notFound", "Scenario does not exist.");
    var copy = new ApiScenario
    {
      Num = await NextNumAsync(Db.ApiScenarios.Select(x => x.Num)), ModuleId = s.ModuleId, Name = s.Name.Length > 250 ? s.Name[..250] + "_copy" : s.Name + "_copy",
      Priority = s.Priority, Status = s.Status, TagsJson = s.TagsJson, Description = s.Description, StepsJson = s.StepsJson, VariablesJson = s.VariablesJson,
      FailStop = s.FailStop, StepCount = s.StepCount, CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
    };
    Db.ApiScenarios.Add(copy);
    await Db.SaveChangesAsync();
    return Ok(new { copy.Id, copy.Num });
  }

  [HttpPost("batch-delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto)
  {
    var list = await Db.ApiScenarios.Where(s => dto.Ids.Contains(s.Id) && !s.Deleted).ToListAsync();
    foreach (var s in list) { s.Deleted = true; s.DeletedAt = DateTime.UtcNow; s.DeletedBy = CurrentUser; Log("scenario", s.Id, "delete"); }
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  [HttpPost("batch-restore")]
  [RequirePermission("api.scenario:update")]
  public async Task<IActionResult> BatchRestore([FromBody] IdsDto dto)
  {
    var list = await Db.ApiScenarios.Where(s => dto.Ids.Contains(s.Id) && s.Deleted).ToListAsync();
    foreach (var s in list)
    {
      s.Deleted = false; s.DeletedAt = null; s.DeletedBy = null; Log("scenario", s.Id, "restore");
      if (s.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == s.ModuleId)) s.ModuleId = null;
    }
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  [HttpPost("batch-purge")]
  [RequirePermission("api.scenario:delete")]
  public async Task<IActionResult> BatchPurge([FromBody] IdsDto dto)
  {
    var list = await Db.ApiScenarios.Where(s => dto.Ids.Contains(s.Id) && s.Deleted).ToListAsync();
    var ids = list.Select(s => s.Id).ToList();
    var reportIds = await Db.ApiReports.Where(r => r.Type == ApiCodes.ReportScenario && ids.Contains(r.ResourceId)).Select(r => r.Id).ToListAsync();
    await Db.ApiReportSteps.Where(s => reportIds.Contains(s.ReportId)).ExecuteDeleteAsync();
    await Db.ApiReports.Where(r => reportIds.Contains(r.Id)).ExecuteDeleteAsync();
    await Db.QaFollowers.Where(f => f.ResourceType == "scenario" && ids.Contains(f.ResourceId)).ExecuteDeleteAsync();
    Db.ApiScenarios.RemoveRange(list);
    await Db.SaveChangesAsync();
    return Ok(new { count = list.Count });
  }

  [HttpGet("{id:int}/history")]
  public Task<IActionResult> History(int id) => HistoryOf("scenario", id);

  [HttpGet("{id:int}/reports")]
  public async Task<IActionResult> Reports(int id) =>
    Ok(await Db.ApiReports.Where(r => r.Type == ApiCodes.ReportScenario && r.ResourceId == id).OrderByDescending(r => r.Id).Take(100)
      .Select(r => new { r.Id, r.Status, r.TriggerMode, r.DurationMs, r.StartTime, r.StepTotal, r.StepSuccess, r.StepError, r.CreatedBy }).ToListAsync());

  [HttpPost("{id:int}/run")]
  [RequirePermission("api.scenario:execute")]
  public async Task<IActionResult> Run(int id, [FromQuery] int? environmentId, CancellationToken ct)
  {
    if (!await Runner.UseEnvironmentAsync(environmentId)) return MissingEnvironment();
    var s = await Db.ApiScenarios.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (s == null) return Missing("scenario.notFound", "Scenario does not exist.");
    if (s.StepCount == 0) return Invalid("scenario.noSteps", "The scenario has no steps.");
    return Ok(await ReportView(await Runner.RunScenarioAsync(s, QaCodes.Manual, CurrentUser, ct)));
  }

  [HttpPost("batch-run")]
  [RequirePermission("api.scenario:execute")]
  public async Task<IActionResult> BatchRun([FromBody] IdsDto dto, [FromQuery] int? environmentId, CancellationToken ct)
  {
    if (!await Runner.UseEnvironmentAsync(environmentId)) return MissingEnvironment();
    if (dto.Ids.Count > 100) return Invalid("api.tooMany", "At most 100 scenarios can be run at a time.");
    var list = await Db.ApiScenarios.AsNoTracking().Where(s => dto.Ids.Contains(s.Id) && !s.Deleted && s.StepCount > 0).ToListAsync(ct);
    var ok = 0;
    foreach (var s in list) if ((await Runner.RunScenarioAsync(s, ApiCodes.Batch, CurrentUser, ct)).Status == QaCodes.Success) ok++;
    return Ok(new { count = list.Count, success = ok });
  }
}

// ---------------- 报告 ----------------

[Route("api/v1/projects/{projectId:int}/api-reports")]
[ProjectScope(ProjectModules.Api, "api.report")]
public class ApiReportsController : ApiTestControllerBase
{
  public ApiReportsController(AppDbContext db, ApiRequestRunner runner) : base(db, runner) { }

  public class ReportQuery : PageQuery
  {
    public string? Type { get; set; }
    public string? Status { get; set; }
    public string? TriggerMode { get; set; }
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] ReportQuery q)
  {
    var query = Db.ApiReports.AsQueryable();
    if (!string.IsNullOrWhiteSpace(q.Type)) query = query.Where(r => r.Type == q.Type);
    if (!string.IsNullOrWhiteSpace(q.Status)) query = query.Where(r => r.Status == q.Status);
    if (!string.IsNullOrWhiteSpace(q.TriggerMode)) query = query.Where(r => r.TriggerMode == q.TriggerMode);
    if (!string.IsNullOrWhiteSpace(q.Keyword)) query = query.Where(r => r.Name.Contains(q.Keyword.Trim()));
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var rows = await query.OrderByDescending(r => r.Id).Skip(skip).Take(take).ToListAsync();
    var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
    return Ok(new
    {
      total,
      items = rows.Select(r => new
      {
        r.Id, r.Name, r.Type, r.ResourceId, r.ResourceNum, r.Status, r.TriggerMode, r.StartTime, r.EndTime, r.DurationMs,
        r.StepTotal, r.StepSuccess, r.StepError, r.StepSkipped, r.AssertionTotal, r.AssertionPass, createdBy = name(r.CreatedBy),
      }),
    });
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var r = await Db.ApiReports.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("report.notFound", "Report does not exist.");
    return Ok(await ReportView(r));
  }

  [HttpPost("batch-delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto)
  {
    var ids = await Db.ApiReports.Where(r => dto.Ids.Contains(r.Id)).Select(r => r.Id).ToListAsync();
    await Db.ApiReportSteps.Where(s => ids.Contains(s.ReportId)).ExecuteDeleteAsync();
    await Db.ApiReports.Where(r => ids.Contains(r.Id)).ExecuteDeleteAsync();
    return Ok(new { count = ids.Count });
  }

  [HttpDelete("{id:int}")]
  public Task<IActionResult> Delete(int id) => BatchDelete(new IdsDto { Ids = new() { id } });
}
