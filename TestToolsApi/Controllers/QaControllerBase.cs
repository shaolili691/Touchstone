using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 测试管理（用例 / 评审 / 计划 / 缺陷）接口的公共部分（design.md §10）：
/// 列表统一 page/pageSize，返回 { items, total }；标签以 JSON 数组存储；变更写入 OperationHistory。
/// </summary>
[ApiController]
[Authorize]
public abstract class QaControllerBase : ControllerBase
{
  protected readonly AppDbContext Db;
  protected QaControllerBase(AppDbContext db) { Db = db; }

  protected string CurrentUser => User?.Identity?.Name ?? "unknown";
  protected int CurrentUserId => int.TryParse(User?.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var id) ? id : 0;

  protected IActionResult Invalid(string code, string message) => ApiError.BadRequest(code, message);
  protected static ObjectResult Missing(string code, string message) => ApiError.NotFound(code, message);

  public class PageQuery
  {
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 20;
    public string? Keyword { get; set; }
  }

  public class IdsDto { public List<int> Ids { get; set; } = new(); }

  protected static (int skip, int take) Paging(PageQuery q)
  {
    var size = Math.Clamp(q.PageSize, 1, 500);
    var page = Math.Max(q.Page, 1);
    return ((page - 1) * size, size);
  }

  // ---- 标签 ----

  protected static List<string> TagsOf(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return new();
    try { return JsonSerializer.Deserialize<List<string>>(json) ?? new(); } catch (JsonException) { return new(); }
  }

  protected static string? TagsJson(IEnumerable<string>? tags)
  {
    var list = (tags ?? Enumerable.Empty<string>()).Select(t => t.Trim()).Where(t => t.Length > 0 && t.Length <= 64).Distinct().Take(15).ToList();
    return list.Count == 0 ? null : JsonSerializer.Serialize(list);
  }

  /// <summary>标签筛选：JSON 里按 "tag" 匹配。</summary>
  protected static string TagNeedle(string tag) => JsonSerializer.Serialize(tag.Trim());

  // ---- 业务编号、人员 ----

  protected static async Task<int> NextNumAsync(IQueryable<int> nums) => (await nums.MaxAsync(n => (int?)n) ?? 100000) + 1;

  /// <summary>用户 ID → 显示名（姓名，没有则用户名）。</summary>
  protected async Task<Dictionary<int, string>> UserNamesAsync(IEnumerable<int> ids)
  {
    var list = ids.Distinct().ToList();
    if (list.Count == 0) return new();
    return await Db.Users.Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!);
  }

  /// <summary>
  /// 用户名 → 显示名（姓名，没有则用户名）的映射函数。库里的创建人/更新人/执行人存用户名（"我创建的"按它筛选），
  /// 返回给前端前统一换成显示名，与处理人、评审人的显示一致。
  /// </summary>
  protected async Task<Func<string?, string?>> DisplayNamesAsync(IEnumerable<string?> usernames)
  {
    var list = usernames.Where(u => !string.IsNullOrEmpty(u)).Distinct().ToList();
    var map = list.Count == 0 ? new Dictionary<string, string>()
      : await Db.Users.Where(u => list.Contains(u.Username)).ToDictionaryAsync(u => u.Username, u => string.IsNullOrWhiteSpace(u.Name) ? u.Username : u.Name!);
    return u => u == null ? null : map.GetValueOrDefault(u, u);
  }

  /// <summary>当前项目的成员（处理人、评审人、执行人只能从这里选）。</summary>
  protected async Task<HashSet<int>> ProjectMemberIdsAsync() =>
    (await Db.UserGroupMembers.Where(m => m.Scope == Scopes.Project && m.ScopeId == Db.CurrentProjectId).Select(m => m.UserId).Distinct().ToListAsync()).ToHashSet();

  // ---- 变更历史 ----

  protected void Log(string type, int id, string action, string? detail = null) =>
    Db.OperationHistories.Add(new OperationHistory { ResourceType = type, ResourceId = id, Action = action, Detail = detail?.Length > 1000 ? detail[..1000] : detail, CreatedBy = CurrentUser });

  protected async Task<IActionResult> HistoryOf(string type, int id)
  {
    var rows = await Db.OperationHistories.Where(h => h.ResourceType == type && h.ResourceId == id).OrderByDescending(h => h.Id).Take(200).ToListAsync();
    var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
    return Ok(rows.Select(h => new { h.Id, h.Action, h.Detail, createdBy = name(h.CreatedBy), h.CreatedAt }));
  }

  // ---- 评论 ----

  public class CommentDto { public string Content { get; set; } = string.Empty; }

  protected async Task<IActionResult> CommentsOf(string type, int id)
  {
    var rows = await Db.QaComments.Where(c => c.ResourceType == type && c.ResourceId == id).OrderBy(c => c.Id).ToListAsync();
    var names = await UserNamesAsync(rows.Select(r => r.UserId));
    var uid = CurrentUserId;
    return Ok(rows.Select(c => new { c.Id, c.Content, c.UserId, createdBy = names.GetValueOrDefault(c.UserId, c.CreatedBy ?? ""), c.CreatedAt, mine = c.UserId == uid }));
  }

  protected async Task<IActionResult> AddCommentAsync(string type, int id, CommentDto dto)
  {
    var content = dto.Content?.Trim() ?? string.Empty;
    if (content.Length is 0 or > 2000) return Invalid("comment.contentRequired", "Comment is required (up to 2000 characters).");
    var c = new QaComment { ResourceType = type, ResourceId = id, Content = content, UserId = CurrentUserId, CreatedBy = CurrentUser };
    Db.QaComments.Add(c);
    Log(type, id, "comment");
    await Db.SaveChangesAsync();
    return Ok(new { c.Id, c.Content, c.UserId, c.CreatedBy, c.CreatedAt, mine = true });
  }

  /// <summary>只能删除自己的评论。</summary>
  protected async Task<IActionResult> DeleteCommentAsync(string type, int id, int commentId)
  {
    var c = await Db.QaComments.FirstOrDefaultAsync(x => x.Id == commentId && x.ResourceType == type && x.ResourceId == id);
    if (c == null) return Missing("comment.notFound", "Comment does not exist.");
    if (c.UserId != CurrentUserId) return ApiError.Forbidden("comment.notOwner", "You can only delete your own comments.");
    Db.QaComments.Remove(c);
    await Db.SaveChangesAsync();
    return Ok();
  }
}
