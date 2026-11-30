using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 用例评审（design.md §8.2；基线 /case/review）。
/// 评审单 → 关联用例（每条用例的评审人 = 评审单当时的评审人）→ 评审人逐条给出 通过 / 不通过 / 评审中。
/// 通过规则：SINGLE 以最近一次结论为准；MULTIPLE 任一不通过即不通过，全部通过才通过。
/// </summary>
[Route("api/v1/projects/{projectId:int}/case-reviews")]
[ProjectScope(ProjectModules.Case, "case.review")]
public class CaseReviewsController : QaControllerBase
{
  public CaseReviewsController(AppDbContext db) : base(db) { }

  public class ReviewQuery : PageQuery
  {
    /// <summary>评审状态，多值逗号分隔</summary>
    public string? Status { get; set; }
    /// <summary>旧参数：等同 View=reviewByMe</summary>
    public bool Mine { get; set; }
    /// <summary>reviewByMe 待我评审 / createByMe 我创建的；空 = 全部</summary>
    public string? View { get; set; }
    public int? ModuleId { get; set; }
    public bool Unplanned { get; set; }
    /// <summary>视图"我关注的"</summary>
    public bool Followed { get; set; }
    /// <summary>num / name / createdAt；空 = 按 ID 倒序</summary>
    public string? Sort { get; set; }
    public string? Order { get; set; }
    // 列头筛选与高级筛选（多值逗号分隔）
    public string? Reviewers { get; set; }
    public string? PassRule { get; set; }
    public string? CreatedBy { get; set; }
    public string? Name { get; set; }
    public string? Num { get; set; }
    public string? ModuleIds { get; set; }
    public string? Tags { get; set; }
    public string? Description { get; set; }
    public DateTime? StartFrom { get; set; }
    public DateTime? StartTo { get; set; }
    public DateTime? EndFrom { get; set; }
    public DateTime? EndTo { get; set; }
  }
  public class ReviewDto
  {
    public string Name { get; set; } = string.Empty;
    public string PassRule { get; set; } = QaCodes.RuleSingle;
    public List<int> ReviewerIds { get; set; } = new();
    public int? ModuleId { get; set; }
    public DateTime? StartAt { get; set; }
    public DateTime? EndAt { get; set; }
    public string? Description { get; set; }
    public List<string>? Tags { get; set; }
    public List<int>? CaseIds { get; set; }
    /// <summary>复制评审：带上该评审的全部用例</summary>
    public int? CopyFromId { get; set; }
  }
  public class CaseIdsDto { public List<int> CaseIds { get; set; } = new(); }
  public class ReviewActionDto { public string Status { get; set; } = string.Empty; public string? Content { get; set; } }
  public class BatchReviewDto { public List<int> CaseIds { get; set; } = new(); public string Status { get; set; } = string.Empty; public string? Content { get; set; } }
  public class ChangeReviewersDto { public List<int> CaseIds { get; set; } = new(); public List<int> ReviewerIds { get; set; } = new(); public bool Append { get; set; } }
  public class MoveDto { public List<int> Ids { get; set; } = new(); public int? ModuleId { get; set; } }
  public class ItemQuery : PageQuery
  {
    /// <summary>评审结果，多值逗号分隔</summary>
    public string? Status { get; set; }
    public bool Mine { get; set; }
    /// <summary>用例所属模块（功能用例模块树）</summary>
    public int? ModuleId { get; set; }
    public bool Unplanned { get; set; }
    public string? Priority { get; set; }
    public string? Reviewers { get; set; }
    public string? Sort { get; set; }
    public string? Order { get; set; }
  }

  private static ObjectResult NotFoundReview() => Missing("review.notFound", "Review does not exist.");
  private static List<string> Multi(string? v) => (v ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
  private static List<int> MultiInt(string? v) => Multi(v).Select(x => int.TryParse(x, out var i) ? i : 0).Where(i => i > 0).ToList();

  private async Task<List<int>> SubtreeAsync(string kind, int rootId)
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == kind).Select(m => new { m.Id, m.ParentId }).ToListAsync();
    var result = new List<int> { rootId };
    for (var i = 0; i < result.Count; i++) result.AddRange(all.Where(m => m.ParentId == result[i]).Select(m => m.Id));
    return result;
  }

  private async Task<Dictionary<int, string>> ModulePathsAsync(string kind)
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == kind).Select(m => new { m.Id, m.Name, m.ParentId }).ToListAsync();
    var byId = all.ToDictionary(m => m.Id);
    return all.ToDictionary(m => m.Id, m =>
    {
      var parts = new List<string>(); var cur = m; var guard = 0;
      while (cur != null && guard++ < 50) { parts.Insert(0, cur.Name); cur = cur.ParentId != null && byId.TryGetValue(cur.ParentId.Value, out var p) ? p : null; }
      return "/" + string.Join("/", parts);
    });
  }

  private async Task<List<object>> RowsAsync(List<CaseReview> reviews)
  {
    var ids = reviews.Select(r => r.Id).ToList();
    var reviewers = await Db.CaseReviewUsers.Where(u => ids.Contains(u.ReviewId)).ToListAsync();
    var names = await UserNamesAsync(reviewers.Select(r => r.UserId));
    var creator = await DisplayNamesAsync(reviews.Select(r => r.CreatedBy));
    var paths = await ModulePathsAsync(ModuleKinds.Review);
    var stats = await Db.CaseReviewItems.Where(i => ids.Contains(i.ReviewId)).GroupBy(i => i.ReviewId).Select(g => new
    {
      g.Key, Total = g.Count(), Pass = g.Count(i => i.Status == QaCodes.Pass), UnPass = g.Count(i => i.Status == QaCodes.UnPass),
      Under = g.Count(i => i.Status == QaCodes.UnderReviewed), ReReview = g.Count(i => i.Status == QaCodes.ReReviewed),
    }).ToDictionaryAsync(x => x.Key);
    return reviews.Select(r =>
    {
      stats.TryGetValue(r.Id, out var s);
      var total = s?.Total ?? 0;
      var path = r.ModuleId != null ? paths.GetValueOrDefault(r.ModuleId.Value) : null;
      return (object)new
      {
        r.Id, r.Num, r.Name, r.Status, r.PassRule, r.StartAt, r.EndAt, r.Description, tags = TagsOf(r.TagsJson), createdBy = creator(r.CreatedBy), r.CreatedAt,
        r.ModuleId, modulePath = path, moduleName = path?.Split('/').LastOrDefault(),
        reviewers = reviewers.Where(u => u.ReviewId == r.Id).Select(u => new { id = u.UserId, name = names.GetValueOrDefault(u.UserId) }),
        caseCount = total, passCount = s?.Pass ?? 0, unPassCount = s?.UnPass ?? 0, underReviewedCount = s?.Under ?? 0, reReviewedCount = s?.ReReview ?? 0,
        reviewedCount = (s?.Pass ?? 0) + (s?.UnPass ?? 0),
        passRate = total == 0 ? 0 : Math.Round(100.0 * (s?.Pass ?? 0) / total, 2),
      };
    }).ToList();
  }

  private async Task<IQueryable<CaseReview>> FilterAsync(ReviewQuery q)
  {
    var query = Db.CaseReviews.AsQueryable();
    if (!string.IsNullOrWhiteSpace(q.Keyword))
    {
      var kw = q.Keyword.Trim();
      query = query.Where(r => r.Name.Contains(kw) || r.Num.ToString() == kw || (r.TagsJson != null && r.TagsJson.Contains(kw)));
    }
    var statuses = Multi(q.Status); if (statuses.Count > 0) query = query.Where(r => statuses.Contains(r.Status));
    var uid = CurrentUserId;
    if (q.Mine || q.View == "reviewByMe") { var mine = Db.CaseReviewUsers.Where(u => u.UserId == uid).Select(u => u.ReviewId); query = query.Where(r => mine.Contains(r.Id)); }
    else if (q.View == "createByMe") { var me = CurrentUser; query = query.Where(r => r.CreatedBy == me); }
    if (q.Followed) { var followed = Db.QaFollowers.Where(f => f.ResourceType == "review" && f.UserId == uid).Select(f => f.ResourceId); query = query.Where(r => followed.Contains(r.Id)); }
    if (q.Unplanned) query = query.Where(r => r.ModuleId == null);
    else if (q.ModuleId != null) { var ids = await SubtreeAsync(ModuleKinds.Review, q.ModuleId.Value); query = query.Where(r => r.ModuleId != null && ids.Contains(r.ModuleId.Value)); }
    var reviewerIds = MultiInt(q.Reviewers);
    if (reviewerIds.Count > 0) { var hit = Db.CaseReviewUsers.Where(u => reviewerIds.Contains(u.UserId)).Select(u => u.ReviewId); query = query.Where(r => hit.Contains(r.Id)); }
    var rules = Multi(q.PassRule); if (rules.Count > 0) query = query.Where(r => rules.Contains(r.PassRule));
    var creators = Multi(q.CreatedBy); if (creators.Count > 0) query = query.Where(r => r.CreatedBy != null && creators.Contains(r.CreatedBy));
    if (!string.IsNullOrWhiteSpace(q.Name)) { var n = q.Name.Trim(); query = query.Where(r => r.Name.Contains(n)); }
    if (!string.IsNullOrWhiteSpace(q.Num)) { var n = q.Num.Trim(); query = query.Where(r => r.Num.ToString().Contains(n)); }
    if (!string.IsNullOrWhiteSpace(q.Description)) { var n = q.Description.Trim(); query = query.Where(r => r.Description != null && r.Description.Contains(n)); }
    if (!string.IsNullOrWhiteSpace(q.Tags)) { var t = q.Tags.Trim(); query = query.Where(r => r.TagsJson != null && r.TagsJson.Contains(t)); }
    var moduleIds = MultiInt(q.ModuleIds);
    if (moduleIds.Count > 0)
    {
      var inModules = new HashSet<int>();
      foreach (var m in moduleIds) inModules.UnionWith(await SubtreeAsync(ModuleKinds.Review, m));
      query = query.Where(r => r.ModuleId != null && inModules.Contains(r.ModuleId.Value));
    }
    if (q.StartFrom != null) query = query.Where(r => r.StartAt >= q.StartFrom);
    if (q.StartTo != null) query = query.Where(r => r.StartAt <= q.StartTo);
    if (q.EndFrom != null) query = query.Where(r => r.EndAt >= q.EndFrom);
    if (q.EndTo != null) query = query.Where(r => r.EndAt <= q.EndTo);
    return query;
  }

  private static IQueryable<CaseReview> Sorted(IQueryable<CaseReview> q, ReviewQuery p)
  {
    var asc = p.Order == "asc";
    return p.Sort switch
    {
      "num" => asc ? q.OrderBy(r => r.Num) : q.OrderByDescending(r => r.Num),
      "name" => asc ? q.OrderBy(r => r.Name).ThenBy(r => r.Num) : q.OrderByDescending(r => r.Name).ThenByDescending(r => r.Num),
      "createdAt" => asc ? q.OrderBy(r => r.CreatedAt).ThenBy(r => r.Num) : q.OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Num),
      _ => q.OrderByDescending(r => r.Num),
    };
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] ReviewQuery q)
  {
    var query = await FilterAsync(q);
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    return Ok(new { total, items = await RowsAsync(await Sorted(query, q).Skip(skip).Take(take).ToListAsync()) });
  }

  /// <summary>当前筛选下的全部评审 ID（表头"全选所有页"）。</summary>
  [HttpGet("ids")]
  public async Task<IActionResult> Ids([FromQuery] ReviewQuery q) => Ok(await (await FilterAsync(q)).Select(r => r.Id).ToListAsync());

  /// <summary>批量移动到评审模块（空 = 未规划评审）。</summary>
  [HttpPost("batch-move")]
  [RequirePermission("case.review:update")]
  public async Task<IActionResult> BatchMove([FromBody] MoveDto dto)
  {
    if (dto.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == dto.ModuleId && m.Kind == ModuleKinds.Review)) return Invalid("module.notFound", "Module does not exist.");
    var rows = await Db.CaseReviews.Where(r => dto.Ids.Contains(r.Id)).ToListAsync();
    foreach (var r in rows) { r.ModuleId = dto.ModuleId; r.UpdatedAt = DateTime.UtcNow; }
    await Db.SaveChangesAsync();
    return Ok(new { moved = rows.Count });
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    return r == null ? NotFoundReview() : Ok((await RowsAsync(new List<CaseReview> { r }))[0]);
  }

  private async Task<IActionResult?> ValidateAsync(ReviewDto d)
  {
    if (string.IsNullOrWhiteSpace(d.Name) || d.Name.Trim().Length > 200) return Invalid("review.nameRequired", "Review name is required (up to 200 characters).");
    if (d.PassRule is not (QaCodes.RuleSingle or QaCodes.RuleMultiple)) return Invalid("review.invalidRule", "Pass rule must be SINGLE or MULTIPLE.");
    if (d.ReviewerIds.Count == 0) return Invalid("review.reviewerRequired", "Choose at least one reviewer.");
    var members = await ProjectMemberIdsAsync();
    if (d.ReviewerIds.Any(u => !members.Contains(u))) return Invalid("review.reviewerNotMember", "Reviewers must be members of the project.");
    if (d.StartAt != null && d.EndAt != null && d.EndAt < d.StartAt) return Invalid("review.invalidPeriod", "The end time must be after the start time.");
    if (d.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == d.ModuleId && m.Kind == ModuleKinds.Review)) return Invalid("module.notFound", "Module does not exist.");
    return null;
  }

  private async Task SetReviewersAsync(int reviewId, List<int> userIds)
  {
    var current = await Db.CaseReviewUsers.Where(u => u.ReviewId == reviewId).ToListAsync();
    Db.CaseReviewUsers.RemoveRange(current.Where(u => !userIds.Contains(u.UserId)));
    foreach (var uid in userIds.Distinct().Except(current.Select(u => u.UserId))) Db.CaseReviewUsers.Add(new CaseReviewUser { ReviewId = reviewId, UserId = uid });
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] ReviewDto dto)
  {
    var err = await ValidateAsync(dto); if (err != null) return err;
    var r = new CaseReview
    {
      Num = await NextNumAsync(Db.CaseReviews.Select(x => x.Num)), Name = dto.Name.Trim(), PassRule = dto.PassRule, ModuleId = dto.ModuleId, StartAt = dto.StartAt, EndAt = dto.EndAt,
      Description = dto.Description, TagsJson = TagsJson(dto.Tags), CreatedBy = CurrentUser,
    };
    Db.CaseReviews.Add(r);
    await Db.SaveChangesAsync();
    await SetReviewersAsync(r.Id, dto.ReviewerIds);
    await Db.SaveChangesAsync();
    var caseIds = dto.CaseIds ?? new List<int>();
    if (dto.CopyFromId != null) caseIds = caseIds.Concat(await Db.CaseReviewItems.Where(i => i.ReviewId == dto.CopyFromId).OrderBy(i => i.Pos).Select(i => i.CaseId).ToListAsync()).Distinct().ToList();
    if (caseIds.Count > 0) await AssociateAsync(r, caseIds);
    Log("review", r.Id, "create");
    await Db.SaveChangesAsync();
    return Ok(new { r.Id, r.Num });
  }

  /// <summary>编辑基本信息与评审人；新增的评审人只对之后关联的用例生效（与基线一致）。</summary>
  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] ReviewDto dto)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    if (r.Status == QaCodes.Archived) return Invalid("review.archived", "An archived review cannot be changed.");
    var err = await ValidateAsync(dto); if (err != null) return err;
    // 通过规则创建后不可改（基线编辑页不显示该项）
    r.Name = dto.Name.Trim(); r.ModuleId = dto.ModuleId; r.StartAt = dto.StartAt; r.EndAt = dto.EndAt; r.Description = dto.Description; r.TagsJson = TagsJson(dto.Tags); r.UpdatedAt = DateTime.UtcNow;
    await SetReviewersAsync(id, dto.ReviewerIds);
    Log("review", id, "update");
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    if (!await Db.CaseReviews.AnyAsync(x => x.Id == id)) return NotFoundReview();
    await DeleteReviewsAsync(Db, new List<int> { id });
    return Ok();
  }

  /// <summary>删除评审及其用例、评审人、历史、关注；用例的评审状态回落（删除评审模块时也用）。</summary>
  internal static async Task DeleteReviewsAsync(AppDbContext db, List<int> ids)
  {
    if (ids.Count == 0) return;
    var itemIds = await db.CaseReviewItems.Where(i => ids.Contains(i.ReviewId)).Select(i => i.Id).ToListAsync();
    var caseIds = await db.CaseReviewItems.Where(i => ids.Contains(i.ReviewId)).Select(i => i.CaseId).Distinct().ToListAsync();
    await db.CaseReviewItemUsers.Where(u => itemIds.Contains(u.ItemId)).ExecuteDeleteAsync();
    await db.CaseReviewItems.Where(i => ids.Contains(i.ReviewId)).ExecuteDeleteAsync();
    await db.CaseReviewHistories.Where(h => ids.Contains(h.ReviewId)).ExecuteDeleteAsync();
    await db.CaseReviewUsers.Where(u => ids.Contains(u.ReviewId)).ExecuteDeleteAsync();
    await db.QaFollowers.Where(f => f.ResourceType == "review" && ids.Contains(f.ResourceId)).ExecuteDeleteAsync();
    db.CaseReviews.RemoveRange(await db.CaseReviews.Where(r => ids.Contains(r.Id)).ToListAsync());
    await db.SaveChangesAsync();
    await RefreshCaseStatusesAsync(db, caseIds);
    await db.SaveChangesAsync();
  }

  [HttpPost("{id:int}/archive")]
  [RequirePermission("case.review:update")]
  public async Task<IActionResult> Archive(int id)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    r.Status = QaCodes.Archived; r.UpdatedAt = DateTime.UtcNow;
    Log("review", id, "status", QaCodes.Archived);
    await Db.SaveChangesAsync();
    return Ok();
  }

  // ---- 评审用例 ----

  private async Task<int> AssociateAsync(CaseReview r, List<int> caseIds)
  {
    var existing = await Db.CaseReviewItems.Where(i => i.ReviewId == r.Id).Select(i => i.CaseId).ToListAsync();
    var valid = await Db.FunctionalCases.Where(c => caseIds.Contains(c.Id) && !c.Deleted).Select(c => c.Id).ToListAsync();
    var reviewers = await Db.CaseReviewUsers.Where(u => u.ReviewId == r.Id).Select(u => u.UserId).ToListAsync();
    var pos = await Db.CaseReviewItems.Where(i => i.ReviewId == r.Id).MaxAsync(i => (int?)i.Pos) ?? 0;
    var added = new List<CaseReviewItem>();
    foreach (var cid in valid.Except(existing))
    {
      var item = new CaseReviewItem { ReviewId = r.Id, CaseId = cid, Pos = ++pos };
      Db.CaseReviewItems.Add(item);
      added.Add(item);
    }
    await Db.SaveChangesAsync();
    foreach (var item in added) foreach (var uid in reviewers) Db.CaseReviewItemUsers.Add(new CaseReviewItemUser { ItemId = item.Id, UserId = uid });
    // 关联后用例进入"未评审"
    foreach (var c in await Db.FunctionalCases.Where(c => added.Select(a => a.CaseId).Contains(c.Id)).ToListAsync()) c.ReviewStatus = QaCodes.UnReviewed;
    await Db.SaveChangesAsync();
    await RefreshReviewStatusAsync(r);
    return added.Count;
  }

  [HttpGet("{id:int}/cases")]
  public async Task<IActionResult> Cases(int id, [FromQuery] ItemQuery q)
  {
    if (!await Db.CaseReviews.AnyAsync(r => r.Id == id)) return NotFoundReview();
    var query = from i in Db.CaseReviewItems.Where(i => i.ReviewId == id)
                join c in Db.FunctionalCases on i.CaseId equals c.Id
                select new { i, c };
    if (!string.IsNullOrWhiteSpace(q.Keyword))
    {
      var kw = q.Keyword.Trim();
      query = query.Where(x => x.c.Name.Contains(kw) || x.c.Num.ToString() == kw || (x.c.TagsJson != null && x.c.TagsJson.Contains(kw)));
    }
    var statuses = Multi(q.Status); if (statuses.Count > 0) query = query.Where(x => statuses.Contains(x.i.Status));
    var priorities = Multi(q.Priority); if (priorities.Count > 0) query = query.Where(x => priorities.Contains(x.c.Priority));
    var uid = CurrentUserId;
    if (q.Mine) { var mine = Db.CaseReviewItemUsers.Where(u => u.UserId == uid).Select(u => u.ItemId); query = query.Where(x => mine.Contains(x.i.Id)); }
    var reviewerIds = MultiInt(q.Reviewers);
    if (reviewerIds.Count > 0) { var hit = Db.CaseReviewItemUsers.Where(u => reviewerIds.Contains(u.UserId)).Select(u => u.ItemId); query = query.Where(x => hit.Contains(x.i.Id)); }
    if (q.Unplanned) query = query.Where(x => x.c.ModuleId == null);
    else if (q.ModuleId != null) { var ids = await SubtreeAsync(ModuleKinds.Case, q.ModuleId.Value); query = query.Where(x => x.c.ModuleId != null && ids.Contains(x.c.ModuleId.Value)); }
    var total = await query.CountAsync();
    var (skip, take) = Paging(q);
    var asc = q.Order == "asc";
    var ordered = q.Sort switch
    {
      "num" => asc ? query.OrderBy(x => x.c.Num) : query.OrderByDescending(x => x.c.Num),
      "name" => asc ? query.OrderBy(x => x.c.Name) : query.OrderByDescending(x => x.c.Name),
      _ => query.OrderBy(x => x.i.Pos),
    };
    var rows = await ordered.Skip(skip).Take(take).ToListAsync();
    var itemIds = rows.Select(x => x.i.Id).ToList();
    var users = await Db.CaseReviewItemUsers.Where(u => itemIds.Contains(u.ItemId)).ToListAsync();
    var names = await UserNamesAsync(users.Select(u => u.UserId));
    var paths = await ModulePathsAsync(ModuleKinds.Case);
    var creator = await DisplayNamesAsync(rows.Select(x => x.c.CreatedBy));
    return Ok(new
    {
      total,
      items = rows.Select(x => new
      {
        caseId = x.c.Id, x.c.Num, x.c.Name, x.c.Priority, x.c.ModuleId,
        modulePath = x.c.ModuleId != null ? paths.GetValueOrDefault(x.c.ModuleId.Value) : null,
        moduleName = x.c.ModuleId != null ? paths.GetValueOrDefault(x.c.ModuleId.Value)?.Split('/').LastOrDefault() : null,
        status = x.i.Status, deleted = x.c.Deleted, createdBy = creator(x.c.CreatedBy), tags = TagsOf(x.c.TagsJson),
        reviewers = users.Where(u => u.ItemId == x.i.Id).Select(u => new { id = u.UserId, name = names.GetValueOrDefault(u.UserId), status = u.Status }),
        myStatus = users.FirstOrDefault(u => u.ItemId == x.i.Id && u.UserId == uid)?.Status,
      }),
    });
  }

  /// <summary>评审里全部用例的结论（评审脑图给用例节点打标签用）。</summary>
  [HttpGet("{id:int}/case-statuses")]
  public async Task<IActionResult> CaseStatuses(int id)
  {
    if (!await Db.CaseReviews.AnyAsync(r => r.Id == id)) return NotFoundReview();
    var uid = CurrentUserId;
    var items = await Db.CaseReviewItems.Where(i => i.ReviewId == id).Select(i => new { i.Id, i.CaseId, i.Status }).ToListAsync();
    var itemIds = items.Select(i => i.Id).ToList();
    var mine = await Db.CaseReviewItemUsers.Where(u => itemIds.Contains(u.ItemId) && u.UserId == uid).ToDictionaryAsync(u => u.ItemId, u => u.Status);
    return Ok(items.Select(i => new { i.CaseId, i.Status, myStatus = mine.GetValueOrDefault(i.Id) }));
  }

  /// <summary>评审详情左侧的用例模块树：功能用例模块 + 本评审里各模块的用例数（直接数量，前端累加）。</summary>
  [HttpGet("{id:int}/case-modules/tree")]
  public async Task<IActionResult> CaseModuleTree(int id)
  {
    if (!await Db.CaseReviews.AnyAsync(r => r.Id == id)) return NotFoundReview();
    var caseModules = await (from i in Db.CaseReviewItems.Where(i => i.ReviewId == id)
                             join c in Db.FunctionalCases on i.CaseId equals c.Id
                             select c.ModuleId).ToListAsync();
    var byModule = caseModules.Where(m => m != null).GroupBy(m => m!.Value).ToDictionary(g => g.Key, g => g.Count());
    var nodes = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.Case).OrderBy(m => m.Pos).ThenBy(m => m.Id).Select(m => new { m.Id, m.Name, m.ParentId, m.Pos }).ToListAsync();
    return Ok(new
    {
      nodes = nodes.Select(n => new { n.Id, n.Name, n.ParentId, n.Pos, count = byModule.GetValueOrDefault(n.Id) }),
      all = caseModules.Count, unplanned = caseModules.Count(m => m == null), recycle = (int?)null,
    });
  }

  /// <summary>批量评审：只处理当前用户是评审人的用例，其余跳过。</summary>
  [HttpPost("{id:int}/cases/batch-review")]
  [RequirePermission("case.review:review")]
  public async Task<IActionResult> BatchReview(int id, [FromBody] BatchReviewDto dto)
  {
    if (dto.Status is not (QaCodes.Pass or QaCodes.UnPass)) return Invalid("review.invalidStatus", "Review result must be PASS or UN_PASS.");
    if (dto.Status == QaCodes.UnPass && string.IsNullOrWhiteSpace(dto.Content)) return Invalid("review.reasonRequired", "Please give a reason when the case does not pass.");
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    if (r.Status == QaCodes.Archived) return Invalid("review.archived", "An archived review cannot be changed.");
    var items = await Db.CaseReviewItems.Where(i => i.ReviewId == id && dto.CaseIds.Contains(i.CaseId)).ToListAsync();
    var done = 0;
    foreach (var item in items) if (await ApplyReviewAsync(r, item, dto.Status, dto.Content)) done++;
    await RefreshReviewStatusAsync(r);
    await Db.SaveChangesAsync();
    return Ok(new { reviewed = done, skipped = items.Count - done });
  }

  /// <summary>修改评审人：Append=true 追加，否则替换（替换时保留仍在列表里的评审人的结论）。</summary>
  [HttpPost("{id:int}/cases/reviewers")]
  [RequirePermission("case.review:update")]
  public async Task<IActionResult> ChangeReviewers(int id, [FromBody] ChangeReviewersDto dto)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    if (r.Status == QaCodes.Archived) return Invalid("review.archived", "An archived review cannot be changed.");
    if (dto.ReviewerIds.Count == 0) return Invalid("review.reviewerRequired", "Choose at least one reviewer.");
    var members = await ProjectMemberIdsAsync();
    if (dto.ReviewerIds.Any(u => !members.Contains(u))) return Invalid("review.reviewerNotMember", "Reviewers must be members of the project.");
    var items = await Db.CaseReviewItems.Where(i => i.ReviewId == id && dto.CaseIds.Contains(i.CaseId)).ToListAsync();
    foreach (var item in items)
    {
      var current = await Db.CaseReviewItemUsers.Where(u => u.ItemId == item.Id).ToListAsync();
      if (!dto.Append) Db.CaseReviewItemUsers.RemoveRange(current.Where(u => !dto.ReviewerIds.Contains(u.UserId)));
      foreach (var uid in dto.ReviewerIds.Distinct().Except(current.Select(u => u.UserId))) Db.CaseReviewItemUsers.Add(new CaseReviewItemUser { ItemId = item.Id, UserId = uid });
    }
    await Db.SaveChangesAsync();
    // 评审人变化后按通过规则重新推导结论
    foreach (var item in items) await RecomputeItemAsync(r, item);
    await RefreshReviewStatusAsync(r);
    Log("review", id, "update", $"reviewers of {items.Count} case(s)");
    await Db.SaveChangesAsync();
    return Ok(new { updated = items.Count });
  }

  /// <summary>批量重新提审。</summary>
  [HttpPost("{id:int}/cases/batch-re-review")]
  [RequirePermission("case.review:update")]
  public async Task<IActionResult> BatchReReview(int id, [FromBody] CaseIdsDto dto)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    if (r.Status == QaCodes.Archived) return Invalid("review.archived", "An archived review cannot be changed.");
    var items = await Db.CaseReviewItems.Where(i => i.ReviewId == id && dto.CaseIds.Contains(i.CaseId)).ToListAsync();
    foreach (var item in items) await ReReviewItemAsync(item);
    await Db.SaveChangesAsync();
    await RefreshReviewStatusAsync(r);
    await Db.SaveChangesAsync();
    return Ok(new { updated = items.Count });
  }

  [HttpPost("{id:int}/cases")]
  [RequirePermission("case.review:associate")]
  public async Task<IActionResult> AddCases(int id, [FromBody] CaseIdsDto dto)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    if (r.Status == QaCodes.Archived) return Invalid("review.archived", "An archived review cannot be changed.");
    var added = await AssociateAsync(r, dto.CaseIds);
    Log("review", id, "associate", $"{added} case(s)");
    await Db.SaveChangesAsync();
    return Ok(new { added });
  }

  [HttpPost("{id:int}/cases/remove")]
  [RequirePermission("case.review:associate")]
  public async Task<IActionResult> RemoveCases(int id, [FromBody] CaseIdsDto dto)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    var items = await Db.CaseReviewItems.Where(i => i.ReviewId == id && dto.CaseIds.Contains(i.CaseId)).ToListAsync();
    var itemIds = items.Select(i => i.Id).ToList();
    await Db.CaseReviewItemUsers.Where(u => itemIds.Contains(u.ItemId)).ExecuteDeleteAsync();
    Db.CaseReviewItems.RemoveRange(items);
    await Db.SaveChangesAsync();
    await RefreshCaseStatusesAsync(items.Select(i => i.CaseId).ToList());
    await RefreshReviewStatusAsync(r);
    Log("review", id, "disassociate", $"{items.Count} case(s)");
    await Db.SaveChangesAsync();
    return Ok(new { removed = items.Count });
  }

  /// <summary>评审一条用例。只有该用例的评审人可以评审。</summary>
  [HttpPost("{id:int}/cases/{caseId:int}/review")]
  [RequirePermission("case.review:review")]
  public async Task<IActionResult> Review(int id, int caseId, [FromBody] ReviewActionDto dto)
  {
    if (!QaCodes.ReviewDecisions.Contains(dto.Status)) return Invalid("review.invalidStatus", "Review result must be PASS, UN_PASS or UNDER_REVIEWED.");
    if (dto.Status == QaCodes.UnPass && string.IsNullOrWhiteSpace(dto.Content)) return Invalid("review.reasonRequired", "Please give a reason when the case does not pass.");
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    if (r.Status == QaCodes.Archived) return Invalid("review.archived", "An archived review cannot be changed.");
    var item = await Db.CaseReviewItems.FirstOrDefaultAsync(i => i.ReviewId == id && i.CaseId == caseId);
    if (item == null) return Missing("review.caseNotFound", "The case is not part of this review.");
    if (!await ApplyReviewAsync(r, item, dto.Status, dto.Content)) return ApiError.Forbidden("review.notReviewer", "You are not a reviewer of this case.");
    await RefreshReviewStatusAsync(r);
    await Db.SaveChangesAsync();
    return Ok(new { status = item.Status });
  }

  /// <summary>重新提审：把一条用例的结论清空，所有评审人重新评审。</summary>
  [HttpPost("{id:int}/cases/{caseId:int}/re-review")]
  [RequirePermission("case.review:update")]
  public async Task<IActionResult> ReReview(int id, int caseId)
  {
    var r = await Db.CaseReviews.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return NotFoundReview();
    var item = await Db.CaseReviewItems.FirstOrDefaultAsync(i => i.ReviewId == id && i.CaseId == caseId);
    if (item == null) return Missing("review.caseNotFound", "The case is not part of this review.");
    await ReReviewItemAsync(item);
    await Db.SaveChangesAsync();
    await RefreshReviewStatusAsync(r);
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpGet("{id:int}/cases/{caseId:int}/history")]
  public async Task<IActionResult> CaseHistory(int id, int caseId)
  {
    var rows = await Db.CaseReviewHistories.Where(h => h.ReviewId == id && h.CaseId == caseId).OrderByDescending(h => h.Id).ToListAsync();
    var names = await UserNamesAsync(rows.Select(r => r.UserId));
    return Ok(rows.Select(h => new { h.Id, username = names.GetValueOrDefault(h.UserId, h.Username ?? ""), h.Status, h.Content, h.CreatedAt }));
  }

  // ---- 评审动作 ----

  /// <summary>当前用户对一条评审用例给出结论；不是该用例的评审人时返回 false。</summary>
  private async Task<bool> ApplyReviewAsync(CaseReview r, CaseReviewItem item, string status, string? content)
  {
    var mine = await Db.CaseReviewItemUsers.FirstOrDefaultAsync(u => u.ItemId == item.Id && u.UserId == CurrentUserId);
    if (mine == null) return false;
    mine.Status = status;
    Db.CaseReviewHistories.Add(new CaseReviewHistory { ReviewId = r.Id, CaseId = item.CaseId, UserId = CurrentUserId, Username = CurrentUser, Status = status, Content = content });
    await Db.SaveChangesAsync();
    if (r.PassRule == QaCodes.RuleSingle) await SetItemStatusAsync(item, status);
    else await RecomputeItemAsync(r, item);
    Log("case", item.CaseId, "review", $"{status} ({r.Name})");
    await Db.SaveChangesAsync();
    return true;
  }

  /// <summary>按评审人结论推导条目结论（MULTIPLE：任一不通过即不通过，全部通过才通过）。SINGLE 只在评审人变化时用：取最近一条历史。</summary>
  private async Task RecomputeItemAsync(CaseReview r, CaseReviewItem item)
  {
    var all = await Db.CaseReviewItemUsers.Where(u => u.ItemId == item.Id).Select(u => u.Status).ToListAsync();
    string status;
    if (r.PassRule == QaCodes.RuleSingle) status = item.Status;
    else status = all.Count == 0 ? QaCodes.UnReviewed
      : all.Contains(QaCodes.UnPass) ? QaCodes.UnPass
      : all.All(s => s == QaCodes.Pass) ? QaCodes.Pass
      : all.Any(s => s != QaCodes.UnReviewed) ? QaCodes.UnderReviewed
      : item.Status == QaCodes.ReReviewed ? QaCodes.ReReviewed : QaCodes.UnReviewed;
    await SetItemStatusAsync(item, status);
  }

  private async Task SetItemStatusAsync(CaseReviewItem item, string status)
  {
    item.Status = status;
    var c = await Db.FunctionalCases.FirstOrDefaultAsync(x => x.Id == item.CaseId);
    if (c != null) c.ReviewStatus = status;
  }

  private async Task ReReviewItemAsync(CaseReviewItem item)
  {
    foreach (var u in await Db.CaseReviewItemUsers.Where(u => u.ItemId == item.Id).ToListAsync()) u.Status = QaCodes.UnReviewed;
    await SetItemStatusAsync(item, QaCodes.ReReviewed);
    Db.CaseReviewHistories.Add(new CaseReviewHistory { ReviewId = item.ReviewId, CaseId = item.CaseId, UserId = CurrentUserId, Username = CurrentUser, Status = QaCodes.ReReviewed });
  }

  // ---- 状态推导 ----

  /// <summary>评审单状态：有结论前 PREPARED；部分有结论 UNDERWAY；全部通过/不通过 COMPLETED。归档后不再变化。</summary>
  private async Task RefreshReviewStatusAsync(CaseReview r)
  {
    if (r.Status == QaCodes.Archived) return;
    var statuses = await Db.CaseReviewItems.Where(i => i.ReviewId == r.Id).Select(i => i.Status).ToListAsync();
    r.Status = statuses.Count > 0 && statuses.All(s => s is QaCodes.Pass or QaCodes.UnPass) ? QaCodes.Completed
      : statuses.Any(s => s != QaCodes.UnReviewed) ? QaCodes.Underway : QaCodes.Prepared;
    r.UpdatedAt = DateTime.UtcNow;
  }

  /// <summary>用例被移出评审后，评审状态回落为它在其它评审里的最新结论，没有则为未评审。</summary>
  private Task RefreshCaseStatusesAsync(List<int> caseIds) => RefreshCaseStatusesAsync(Db, caseIds);

  private static async Task RefreshCaseStatusesAsync(AppDbContext db, List<int> caseIds)
  {
    foreach (var c in await db.FunctionalCases.Where(c => caseIds.Contains(c.Id)).ToListAsync())
    {
      var latest = await db.CaseReviewItems.Where(i => i.CaseId == c.Id).OrderByDescending(i => i.Id).Select(i => i.Status).FirstOrDefaultAsync();
      c.ReviewStatus = latest ?? QaCodes.UnReviewed;
    }
  }
}
