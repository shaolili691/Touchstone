using System.Text;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 缺陷（design.md §8.4；基线 /bug）。本地缺陷全流程：状态流（组织模板里配置，见 QaTemplateService）、处理人、关联用例、评论、变更历史、回收站、导出。
/// </summary>
[Route("api/v1/projects/{projectId:int}/bugs")]
[ProjectScope(ProjectModules.Bug, "bug")]
public class BugsController : QaControllerBase
{
  public BugsController(AppDbContext db) : base(db) { }

  public class BugQuery : PageQuery
  {
    public string? Status { get; set; }
    public string? Severity { get; set; }
    public int? HandlerId { get; set; }
    public string? Tag { get; set; }
    /// <summary>assigned：处理人是我；created：我创建的</summary>
    public string? Mine { get; set; }
    public bool Deleted { get; set; }
  }
  public class BugDto
  {
    public string Title { get; set; } = string.Empty;
    public string? Content { get; set; }
    public string Severity { get; set; } = QaCodes.SeverityNormal;
    public string? Status { get; set; }
    public int? HandlerId { get; set; }
    public List<string>? Tags { get; set; }
    /// <summary>创建时一并关联的用例；在计划里提缺陷时带上 PlanId</summary>
    public List<int>? CaseIds { get; set; }
    public int? PlanId { get; set; }
    public int? TemplateId { get; set; }
    public Dictionary<string, System.Text.Json.JsonElement>? Fields { get; set; }
  }

  // ---- 组织的状态与状态流（模板 › 缺陷 › 工作流） ----
  private List<BugStatusDef>? _statuses;
  private Dictionary<string, string[]>? _flow;
  private async Task<int> OrgIdAsync() => await QaTemplateService.OrganizationOfProjectAsync(Db, Db.CurrentProjectId);
  private async Task<List<BugStatusDef>> StatusesAsync() => _statuses ??= await QaTemplateService.ProjectBugStatusesAsync(Db, Db.CurrentProjectId);
  private async Task<Dictionary<string, string[]>> FlowAsync() => _flow ??= await QaTemplateService.ProjectBugFlowAsync(Db, Db.CurrentProjectId);

  private async Task<IActionResult?> CheckTransitionAsync(string from, string to)
  {
    if (from == to) return null;
    if (!(await StatusesAsync()).Any(s => s.Code == to)) return ApiError.BadRequest("bug.invalidStatus", "Invalid bug status.");
    return (await FlowAsync()).TryGetValue(from, out var next) && next.Contains(to)
      ? null : ApiError.BadRequest("bug.invalidTransition", $"The status cannot change from {from} to {to}.", new { from, to });
  }

  private async Task<(int templateId, Dictionary<int, string?> values, IActionResult? error)> FieldsAsync(BugDto dto, bool isCreate)
  {
    var template = await QaTemplateService.ResolveAsync(Db, await QaTemplateService.OwnerForProjectAsync(Db, Db.CurrentProjectId, TemplateScenes.Bug), TemplateScenes.Bug, dto.TemplateId);
    var (values, error, field) = QaTemplateService.Validate(template, dto.Fields, await ProjectMemberIdsAsync(), isCreate);
    return error == null ? (template.Id, values, null) : (template.Id, values, ApiError.BadRequest(error, $"Invalid value for field '{field}'.", new { field }));
  }
  public class StatusDto { public string Status { get; set; } = string.Empty; }
  public class CaseIdsDto { public List<int> CaseIds { get; set; } = new(); }

  private static ObjectResult NotFoundBug() => Missing("bug.notFound", "Bug does not exist.");

  /// <summary>状态、严重程度与状态流（前端据此渲染下拉）。</summary>
  [HttpGet("meta")]
  public async Task<IActionResult> Meta() => Ok(new
  {
    statuses = (await StatusesAsync()).Select(s => new { s.Code, s.Name, s.Internal, s.IsEnd }),
    severities = QaCodes.BugSeverities,
    flow = await FlowAsync(),
  });

  private IQueryable<Bug> Filter(BugQuery q)
  {
    var query = Db.Bugs.Where(b => b.Deleted == q.Deleted);
    if (!string.IsNullOrWhiteSpace(q.Keyword)) { var kw = q.Keyword.Trim(); query = query.Where(b => b.Title.Contains(kw) || b.Num.ToString() == kw || (b.TagsJson != null && b.TagsJson.Contains(kw))); }
    if (!string.IsNullOrEmpty(q.Status)) query = query.Where(b => b.Status == q.Status);
    if (!string.IsNullOrEmpty(q.Severity)) query = query.Where(b => b.Severity == q.Severity);
    if (q.HandlerId != null) query = query.Where(b => b.HandlerId == q.HandlerId);
    if (!string.IsNullOrWhiteSpace(q.Tag)) { var needle = TagNeedle(q.Tag); query = query.Where(b => b.TagsJson != null && b.TagsJson.Contains(needle)); }
    var uid = CurrentUserId; var me = CurrentUser;
    if (q.Mine == "assigned") query = query.Where(b => b.HandlerId == uid);
    if (q.Mine == "created") query = query.Where(b => b.CreatedBy == me);
    return query;
  }

  private async Task<List<object>> RowsAsync(List<Bug> bugs)
  {
    var ids = bugs.Select(b => b.Id).ToList();
    var names = await UserNamesAsync(bugs.Where(b => b.HandlerId != null).Select(b => b.HandlerId!.Value));
    var caseCounts = await Db.BugCases.Where(r => ids.Contains(r.BugId)).GroupBy(r => r.BugId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    var name = await DisplayNamesAsync(bugs.SelectMany(b => new[] { b.CreatedBy, b.UpdatedBy, b.DeletedBy }));
    return bugs.Select(b => (object)new
    {
      b.Id, b.Num, b.Title, b.Status, b.Severity, b.HandlerId, handlerName = b.HandlerId != null ? names.GetValueOrDefault(b.HandlerId.Value) : null,
      tags = TagsOf(b.TagsJson), b.Platform, caseCount = caseCounts.GetValueOrDefault(b.Id),
      createdBy = name(b.CreatedBy), b.CreatedAt, updatedBy = name(b.UpdatedBy), b.UpdatedAt, b.DeletedAt, deletedBy = name(b.DeletedBy),
    }).ToList();
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] BugQuery q)
  {
    var query = Filter(q);
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    return Ok(new { total, items = await RowsAsync(await query.OrderByDescending(b => b.Num).Skip(skip).Take(take).ToListAsync()) });
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var b = await Db.Bugs.FirstOrDefaultAsync(x => x.Id == id);
    if (b == null) return NotFoundBug();
    var row = (await RowsAsync(new List<Bug> { b }))[0];
    var cases = await (from r in Db.BugCases.Where(r => r.BugId == id)
                       join c in Db.FunctionalCases on r.CaseId equals c.Id
                       join p in Db.TestPlans on r.PlanId equals p.Id into pj
                       from p in pj.DefaultIfEmpty()
                       select new { caseId = c.Id, c.Num, c.Name, c.Priority, execResult = c.LastExecuteResult, c.Deleted, planId = r.PlanId, planName = p != null ? p.Name : null }).ToListAsync();
    var fieldValues = (await QaTemplateService.LoadValuesAsync(Db, "bug", new[] { id })).GetValueOrDefault(id) ?? new();
    return Ok(new
    {
      bug = row, content = b.Content, nextStatuses = (await FlowAsync()).GetValueOrDefault(b.Status) ?? Array.Empty<string>(), cases,
      b.TemplateId, fields = fieldValues.ToDictionary(kv => kv.Key.ToString(), kv => QaTemplateService.ParseJson(kv.Value)),
      attachments = await Db.QaAttachments.CountAsync(a => a.ResourceType == "bug" && a.ResourceId == id),
    });
  }

  private async Task<IActionResult?> ValidateAsync(BugDto d)
  {
    if (string.IsNullOrWhiteSpace(d.Title) || d.Title.Trim().Length > 300) return Invalid("bug.titleRequired", "Bug title is required (up to 300 characters).");
    if (!QaCodes.BugSeverities.Contains(d.Severity)) return Invalid("bug.invalidSeverity", "Invalid bug severity.");
    if (d.HandlerId != null && !(await ProjectMemberIdsAsync()).Contains(d.HandlerId.Value)) return Invalid("bug.handlerNotMember", "The handler must be a member of the project.");
    return null;
  }

  private async Task<int> LinkCasesAsync(int bugId, IEnumerable<int> caseIds, int? planId)
  {
    var existing = await Db.BugCases.Where(r => r.BugId == bugId).Select(r => r.CaseId).ToListAsync();
    var valid = await Db.FunctionalCases.Where(c => caseIds.Contains(c.Id)).Select(c => c.Id).ToListAsync();
    var n = 0;
    foreach (var cid in valid.Except(existing)) { Db.BugCases.Add(new BugCase { BugId = bugId, CaseId = cid, PlanId = planId }); n++; }
    return n;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] BugDto dto)
  {
    var err = await ValidateAsync(dto); if (err != null) return err;
    if (dto.PlanId != null && !await Db.TestPlans.AnyAsync(p => p.Id == dto.PlanId)) return Invalid("bug.planNotFound", "The test plan does not exist.");
    var (templateId, values, fieldErr) = await FieldsAsync(dto, true); if (fieldErr != null) return fieldErr;
    var b = new Bug
    {
      Num = await NextNumAsync(Db.Bugs.Select(x => x.Num)), Title = dto.Title.Trim(), Content = dto.Content, Severity = dto.Severity,
      HandlerId = dto.HandlerId, TagsJson = TagsJson(dto.Tags), TemplateId = templateId, CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
      // 初始状态：状态列表里排第一的
      Status = (await StatusesAsync()).First().Code,
    };
    Db.Bugs.Add(b);
    await Db.SaveChangesAsync();
    await QaTemplateService.SaveValuesAsync(Db, "bug", b.Id, values);
    if (dto.CaseIds?.Count > 0) await LinkCasesAsync(b.Id, dto.CaseIds, dto.PlanId);
    Log("bug", b.Id, "create");
    await Db.SaveChangesAsync();
    return Ok(new { b.Id, b.Num });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] BugDto dto)
  {
    var b = await Db.Bugs.FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (b == null) return NotFoundBug();
    var err = await ValidateAsync(dto); if (err != null) return err;
    var status = dto.Status ?? b.Status;
    var bad = await CheckTransitionAsync(b.Status, status); if (bad != null) return bad;
    var (templateId, values, fieldErr) = await FieldsAsync(dto, false); if (fieldErr != null) return fieldErr;
    b.TemplateId = templateId;
    await QaTemplateService.SaveValuesAsync(Db, "bug", id, values);
    var changes = new List<string>();
    if (b.Status != status) changes.Add($"status={status}");
    if (b.Severity != dto.Severity) changes.Add($"severity={dto.Severity}");
    if (b.HandlerId != dto.HandlerId) changes.Add("handler");
    if (b.Title != dto.Title.Trim()) changes.Add("title");
    if (b.Content != dto.Content) changes.Add("content");
    b.Title = dto.Title.Trim(); b.Content = dto.Content; b.Severity = dto.Severity; b.HandlerId = dto.HandlerId; b.TagsJson = TagsJson(dto.Tags);
    b.Status = status; b.UpdatedBy = CurrentUser; b.UpdatedAt = DateTime.UtcNow;
    Log("bug", id, "update", changes.Count > 0 ? string.Join("; ", changes) : null);
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPut("{id:int}/status")]
  public async Task<IActionResult> SetStatus(int id, [FromBody] StatusDto dto)
  {
    var b = await Db.Bugs.FirstOrDefaultAsync(x => x.Id == id && !x.Deleted);
    if (b == null) return NotFoundBug();
    var bad = await CheckTransitionAsync(b.Status, dto.Status); if (bad != null) return bad;
    if (b.Status != dto.Status) { Log("bug", id, "status", $"{b.Status} → {dto.Status}"); b.Status = dto.Status; b.UpdatedBy = CurrentUser; b.UpdatedAt = DateTime.UtcNow; }
    await Db.SaveChangesAsync();
    return Ok();
  }

  // ---- 关联用例 ----

  [HttpPost("{id:int}/cases")]
  [RequirePermission("bug:update")]
  public async Task<IActionResult> AddCases(int id, [FromBody] CaseIdsDto dto)
  {
    if (!await Db.Bugs.AnyAsync(b => b.Id == id && !b.Deleted)) return NotFoundBug();
    var n = await LinkCasesAsync(id, dto.CaseIds, null);
    Log("bug", id, "associate", $"{n} case(s)");
    await Db.SaveChangesAsync();
    return Ok(new { added = n });
  }

  [HttpDelete("{id:int}/cases/{caseId:int}")]
  [RequirePermission("bug:update")]
  public async Task<IActionResult> RemoveCase(int id, int caseId)
  {
    var n = await Db.BugCases.Where(r => r.BugId == id && r.CaseId == caseId).ExecuteDeleteAsync();
    if (n == 0) return Missing("bug.caseNotLinked", "The case is not linked to this bug.");
    Log("bug", id, "disassociate", caseId.ToString());
    await Db.SaveChangesAsync();
    return Ok();
  }

  // ---- 删除与回收站 ----

  private async Task<int> MoveToTrashAsync(IEnumerable<int> ids)
  {
    var list = await Db.Bugs.Where(b => ids.Contains(b.Id) && !b.Deleted).ToListAsync();
    foreach (var b in list) { b.Deleted = true; b.DeletedAt = DateTime.UtcNow; b.DeletedBy = CurrentUser; Log("bug", b.Id, "delete"); }
    await Db.SaveChangesAsync();
    return list.Count;
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id) => Ok(new { deleted = await MoveToTrashAsync(new[] { id }) });

  [HttpPost("batch-delete")]
  [RequirePermission("bug:delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto) => Ok(new { deleted = await MoveToTrashAsync(dto.Ids) });

  [HttpPost("batch-restore")]
  [RequirePermission("bug:delete")]
  public async Task<IActionResult> BatchRestore([FromBody] IdsDto dto)
  {
    var list = await Db.Bugs.Where(b => dto.Ids.Contains(b.Id) && b.Deleted).ToListAsync();
    foreach (var b in list) { b.Deleted = false; b.DeletedAt = null; b.DeletedBy = null; Log("bug", b.Id, "restore"); }
    await Db.SaveChangesAsync();
    return Ok(new { restored = list.Count });
  }

  [HttpPost("batch-delete-permanently")]
  [RequirePermission("bug:delete")]
  public async Task<IActionResult> BatchDeletePermanently([FromBody] IdsDto dto)
  {
    var ids = await Db.Bugs.Where(b => dto.Ids.Contains(b.Id) && b.Deleted).Select(b => b.Id).ToListAsync();
    await Db.BugCases.Where(r => ids.Contains(r.BugId)).ExecuteDeleteAsync();
    await Db.QaComments.Where(c => c.ResourceType == "bug" && ids.Contains(c.ResourceId)).ExecuteDeleteAsync();
    await Db.OperationHistories.Where(h => h.ResourceType == "bug" && ids.Contains(h.ResourceId)).ExecuteDeleteAsync();
    await Db.QaFieldValues.Where(v => v.ResourceType == "bug" && ids.Contains(v.ResourceId)).ExecuteDeleteAsync();
    await AttachmentStore.DeleteForAsync(Db, HttpContext.RequestServices.GetRequiredService<AttachmentStore>(), "bug", ids);
    await Db.Bugs.Where(b => ids.Contains(b.Id)).ExecuteDeleteAsync();
    return Ok(new { deleted = ids.Count });
  }

  /// <summary>批量改处理人 / 状态（状态需满足状态流，不满足的跳过）。</summary>
  public class BatchEditDto { public List<int> Ids { get; set; } = new(); public int? HandlerId { get; set; } public string? Status { get; set; } public bool ClearHandler { get; set; } }

  [HttpPost("batch-edit")]
  [RequirePermission("bug:update")]
  public async Task<IActionResult> BatchEdit([FromBody] BatchEditDto dto)
  {
    if (dto.HandlerId != null && !(await ProjectMemberIdsAsync()).Contains(dto.HandlerId.Value)) return Invalid("bug.handlerNotMember", "The handler must be a member of the project.");
    if (dto.Status != null && !(await StatusesAsync()).Any(s => s.Code == dto.Status)) return Invalid("bug.invalidStatus", "Invalid bug status.");
    int updated = 0, skipped = 0;
    foreach (var b in await Db.Bugs.Where(b => dto.Ids.Contains(b.Id) && !b.Deleted).ToListAsync())
    {
      if (dto.Status != null && await CheckTransitionAsync(b.Status, dto.Status) != null) { skipped++; continue; }
      if (dto.HandlerId != null || dto.ClearHandler) b.HandlerId = dto.HandlerId;
      if (dto.Status != null) b.Status = dto.Status;
      b.UpdatedBy = CurrentUser; b.UpdatedAt = DateTime.UtcNow;
      Log("bug", b.Id, "update", "batch");
      updated++;
    }
    await Db.SaveChangesAsync();
    return Ok(new { updated, skipped });
  }

  /// <summary>UTC → 服务器本地时间 "yyyy-MM-dd HH:mm:ss"（导出文件里与界面一致的时间格式）。</summary>
  private static string Local(DateTime? utc) => utc == null ? "" : DateTime.SpecifyKind(utc.Value, DateTimeKind.Utc).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss");

  /// <summary>导出当前筛选结果为 CSV（UTF-8 BOM，Excel 可直接打开）。</summary>

  [HttpGet("export")]
  [RequirePermission("bug:export")]
  public async Task<IActionResult> Export([FromQuery] BugQuery q)
  {
    var bugs = await Filter(q).OrderByDescending(b => b.Num).Take(10000).ToListAsync();
    var names = await UserNamesAsync(bugs.Where(b => b.HandlerId != null).Select(b => b.HandlerId!.Value));
    static string Esc(string? s) => s == null ? "" : "\"" + s.Replace("\"", "\"\"") + "\"";
    var sb = new StringBuilder("ID,Title,Status,Severity,Handler,Tags,Created by,Created at,Updated at\r\n");
    foreach (var b in bugs)
      sb.Append($"{b.Num},{Esc(b.Title)},{b.Status},{b.Severity},{Esc(b.HandlerId != null ? names.GetValueOrDefault(b.HandlerId.Value) : null)},{Esc(string.Join(";", TagsOf(b.TagsJson)))},{Esc(b.CreatedBy)},{Local(b.CreatedAt)},{Local(b.UpdatedAt)}\r\n");
    var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray();
    return File(bytes, "text/csv; charset=utf-8", $"bugs-{DateTime.UtcNow:yyyyMMddHHmmss}.csv");
  }

  [HttpGet("{id:int}/history")]
  public Task<IActionResult> History(int id) => HistoryOf("bug", id);

  [HttpGet("{id:int}/comments")]
  public Task<IActionResult> Comments(int id) => CommentsOf("bug", id);

  [HttpPost("{id:int}/comments")]
  [RequirePermission("bug:comment")]
  public async Task<IActionResult> AddComment(int id, [FromBody] CommentDto dto)
  {
    if (!await Db.Bugs.AnyAsync(b => b.Id == id)) return NotFoundBug();
    return await AddCommentAsync("bug", id, dto);
  }

  [HttpDelete("{id:int}/comments/{commentId:int}")]
  [RequirePermission("bug:comment")]
  public Task<IActionResult> DeleteComment(int id, int commentId) => DeleteCommentAsync("bug", id, commentId);
}
