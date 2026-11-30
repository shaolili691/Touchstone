using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 项目管理 › 公共脚本（基线 /project-management/commonScript，权限 project.script）。
/// 脚本语言只有受限 JavaScript（D19）。每次保存记一条变更历史，可以恢复；"测试"在服务端沙箱里执行一次。
/// 测试通过（PASSED）的脚本可在接口、环境的前后置里引用。
/// </summary>
[Route("api/v1/projects/{projectId:int}/common-scripts")]
[ProjectScope(null, "project.script")]
public class CommonScriptsController : QaControllerBase
{
  private readonly ScriptRunner _runner;
  public CommonScriptsController(AppDbContext db, ScriptRunner runner) : base(db) { _runner = runner; }

  public class ScriptQuery : PageQuery { public string? Status { get; set; } }
  public class ParamItem { public string Name { get; set; } = string.Empty; public string? Value { get; set; } public bool Required { get; set; } public string? Description { get; set; } }
  public class ScriptDto
  {
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string Status { get; set; } = ScriptStatuses.Draft;
    public List<string>? Tags { get; set; }
    public List<ParamItem>? Params { get; set; }
    public string Script { get; set; } = string.Empty;
  }
  public class TestDto { public string Script { get; set; } = string.Empty; public List<ParamItem>? Params { get; set; } }

  private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
  private static ObjectResult NotFoundScript() => Missing("script.notFound", "The script does not exist.");
  private static List<ParamItem> ParamsOf(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return new();
    try { return JsonSerializer.Deserialize<List<ParamItem>>(json, Json) ?? new(); } catch (JsonException) { return new(); }
  }

  private async Task<object> RowAsync(CommonScript s, Func<string?, string?>? names = null)
  {
    names ??= await DisplayNamesAsync(new[] { s.CreatedBy, s.UpdatedBy });
    return new
    {
      s.Id, s.Name, s.Description, s.Status, s.Type, tags = TagsOf(s.TagsJson), @params = ParamsOf(s.ParamsJson), s.Script,
      createdBy = names(s.CreatedBy), s.CreatedAt, updatedBy = names(s.UpdatedBy), s.UpdatedAt,
    };
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] ScriptQuery q)
  {
    var query = Db.CommonScripts.AsQueryable();
    if (!string.IsNullOrWhiteSpace(q.Keyword)) { var kw = q.Keyword.Trim(); query = query.Where(s => s.Name.Contains(kw) || (s.TagsJson != null && s.TagsJson.Contains(kw))); }
    if (!string.IsNullOrEmpty(q.Status)) query = query.Where(s => s.Status == q.Status);
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var rows = await query.OrderByDescending(s => s.UpdatedAt).Skip(skip).Take(take).ToListAsync();
    var names = await DisplayNamesAsync(rows.SelectMany(s => new[] { s.CreatedBy, s.UpdatedBy }));
    var items = new List<object>();
    foreach (var s in rows) items.Add(await RowAsync(s, names));
    return Ok(new { total, items });
  }

  /// <summary>可被前后置引用的脚本（测试通过的）。</summary>
  [HttpGet("options")]
  public async Task<IActionResult> Options() =>
    Ok((await Db.CommonScripts.Where(s => s.Status == ScriptStatuses.Passed).OrderBy(s => s.Name).ToListAsync())
      .Select(s => new { s.Id, s.Name, s.Description, @params = ParamsOf(s.ParamsJson), s.Script }));

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var s = await Db.CommonScripts.FirstOrDefaultAsync(x => x.Id == id);
    return s == null ? NotFoundScript() : Ok(await RowAsync(s));
  }

  private IActionResult? Validate(ScriptDto d)
  {
    var name = d.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("script.nameRequired", "Script name is required (up to 255 characters).");
    if (d.Status is not (ScriptStatuses.Draft or ScriptStatuses.Passed)) return Invalid("script.invalidStatus", "Invalid script status.");
    if ((d.Script ?? "").Length > 200_000) return Invalid("script.tooLong", "The script is too long.");
    var names = (d.Params ?? new()).Select(p => p.Name?.Trim() ?? "").ToList();
    if (names.Any(n => n.Length is 0 or > 100) || names.Distinct().Count() != names.Count) return Invalid("script.invalidParams", "Parameter names are required and must be unique.");
    return null;
  }

  private void Apply(CommonScript s, ScriptDto d)
  {
    s.Name = d.Name.Trim(); s.Description = d.Description; s.Status = d.Status; s.TagsJson = TagsJson(d.Tags); s.Script = d.Script ?? "";
    s.ParamsJson = JsonSerializer.Serialize((d.Params ?? new()).Select(p => new ParamItem { Name = p.Name.Trim(), Value = p.Value, Required = p.Required, Description = p.Description }), Json);
    s.UpdatedBy = CurrentUser; s.UpdatedAt = DateTime.UtcNow;
  }

  private async Task SnapshotAsync(CommonScript s, string action)
  {
    var version = (await Db.CommonScriptHistories.Where(h => h.ScriptId == s.Id).MaxAsync(h => (int?)h.Version) ?? 0) + 1;
    Db.CommonScriptHistories.Add(new CommonScriptHistory
    {
      ScriptId = s.Id, Version = version, Action = action, CreatedBy = CurrentUser,
      SnapshotJson = JsonSerializer.Serialize(new { s.Name, s.Description, s.Status, tags = TagsOf(s.TagsJson), @params = ParamsOf(s.ParamsJson), s.Script }, Json),
    });
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] ScriptDto dto)
  {
    var err = Validate(dto); if (err != null) return err;
    var s = new CommonScript { CreatedBy = CurrentUser };
    Apply(s, dto);
    Db.CommonScripts.Add(s);
    await Db.SaveChangesAsync();
    await SnapshotAsync(s, "ADD");
    await Db.SaveChangesAsync();
    return Ok(new { s.Id });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] ScriptDto dto)
  {
    var s = await Db.CommonScripts.FirstOrDefaultAsync(x => x.Id == id);
    if (s == null) return NotFoundScript();
    var err = Validate(dto); if (err != null) return err;
    Apply(s, dto);
    await SnapshotAsync(s, "UPDATE");
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var s = await Db.CommonScripts.FirstOrDefaultAsync(x => x.Id == id);
    if (s == null) return NotFoundScript();
    await Db.CommonScriptHistories.Where(h => h.ScriptId == id).ExecuteDeleteAsync();
    Db.CommonScripts.Remove(s);
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>测试：在沙箱里执行一次（不保存），返回日志、断言、变量与耗时。</summary>
  [HttpPost("test")]
  [RequirePermission("project.script:read")]
  public IActionResult Test([FromBody] TestDto dto)
  {
    if ((dto.Script ?? "").Length > 200_000) return Invalid("script.tooLong", "The script is too long.");
    var ctx = new ScriptRunner.Context { Params = (dto.Params ?? new()).Where(p => !string.IsNullOrWhiteSpace(p.Name)).GroupBy(p => p.Name.Trim()).ToDictionary(g => g.Key, g => g.First().Value ?? "") };
    var r = _runner.Run(dto.Script ?? "", ctx);
    return Ok(new { r.Success, r.Error, r.Stopped, r.StopMessage, r.DurationMs, r.Logs, r.Assertions, r.Vars });
  }

  [HttpGet("{id:int}/history")]
  public async Task<IActionResult> History(int id)
  {
    if (!await Db.CommonScripts.AnyAsync(x => x.Id == id)) return NotFoundScript();
    var rows = await Db.CommonScriptHistories.Where(h => h.ScriptId == id).OrderByDescending(h => h.Version).ToListAsync();
    var names = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
    return Ok(rows.Select(h => new { h.Id, h.Version, h.Action, createdBy = names(h.CreatedBy), h.CreatedAt, snapshot = JsonNode.Parse(h.SnapshotJson) }));
  }

  /// <summary>恢复到某个历史版本（作为一次新的变更记录）。</summary>
  [HttpPost("{id:int}/history/{historyId:int}/recover")]
  [RequirePermission("project.script:update")]
  public async Task<IActionResult> Recover(int id, int historyId)
  {
    var s = await Db.CommonScripts.FirstOrDefaultAsync(x => x.Id == id);
    var h = await Db.CommonScriptHistories.FirstOrDefaultAsync(x => x.Id == historyId && x.ScriptId == id);
    if (s == null || h == null) return NotFoundScript();
    var dto = JsonSerializer.Deserialize<ScriptDto>(h.SnapshotJson, Json) ?? new ScriptDto();
    var err = Validate(dto); if (err != null) return err;
    Apply(s, dto);
    await SnapshotAsync(s, "RECOVER");
    await Db.SaveChangesAsync();
    return Ok();
  }
}
