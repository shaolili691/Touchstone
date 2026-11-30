using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 模块树（design.md §10：tree / 新建 / 重命名 / 移动 / 删除）。用例与计划各一套，逻辑相同。
/// tree 返回扁平节点（各自的直接数量），以及全部数量、未规划数量，前端自行组树并累加子节点数量。
/// </summary>
public abstract class ModuleTreeController : QaControllerBase
{
  protected ModuleTreeController(AppDbContext db) : base(db) { }

  protected abstract string Kind { get; }
  /// <summary>每个模块下的直接数量（不含子模块）+ 全部 + 未规划。</summary>
  protected abstract Task<(Dictionary<int, int> byModule, int all, int unplanned)> CountsAsync();
  /// <summary>删除模块时处理其中（含子模块）的数据。</summary>
  protected abstract Task OnModulesDeletedAsync(List<int> moduleIds);
  /// <summary>回收站数量（没有回收站的模块树返回 null）。</summary>
  protected virtual Task<int?> RecycleCountAsync() => Task.FromResult<int?>(null);

  public class ModuleDto { public string Name { get; set; } = string.Empty; public int? ParentId { get; set; } }
  public class MoveDto { public int Id { get; set; } public int? ParentId { get; set; } public int Pos { get; set; } }

  private IQueryable<ModuleNode> Nodes => Db.ModuleNodes.Where(m => m.Kind == Kind);

  protected async Task<List<int>> SubtreeAsync(int rootId)
  {
    var all = await Nodes.Select(m => new { m.Id, m.ParentId }).ToListAsync();
    var result = new List<int> { rootId };
    for (var i = 0; i < result.Count; i++) result.AddRange(all.Where(m => m.ParentId == result[i]).Select(m => m.Id));
    return result;
  }

  [HttpGet("tree")]
  public async Task<IActionResult> Tree()
  {
    var (byModule, all, unplanned) = await CountsAsync();
    var nodes = await Nodes.OrderBy(m => m.Pos).ThenBy(m => m.Id).Select(m => new { m.Id, m.Name, m.ParentId, m.Pos }).ToListAsync();
    return Ok(new { nodes = nodes.Select(n => new { n.Id, n.Name, n.ParentId, n.Pos, count = byModule.GetValueOrDefault(n.Id) }), all, unplanned, recycle = await RecycleCountAsync() });
  }

  private async Task<IActionResult?> ValidateNameAsync(string name, int? parentId, int? selfId)
  {
    if (name.Length is 0 or > 100) return Invalid("module.nameRequired", "Module name is required (up to 100 characters).");
    if (parentId != null && !await Nodes.AnyAsync(m => m.Id == parentId)) return Invalid("module.parentNotFound", "The parent module does not exist.");
    if (await Nodes.AnyAsync(m => m.ParentId == parentId && m.Name == name && m.Id != selfId)) return Invalid("module.nameExists", "A module with this name already exists at this level.");
    return null;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] ModuleDto dto)
  {
    var name = dto.Name?.Trim() ?? string.Empty;
    var err = await ValidateNameAsync(name, dto.ParentId, null); if (err != null) return err;
    var pos = (await Nodes.Where(m => m.ParentId == dto.ParentId).MaxAsync(m => (int?)m.Pos) ?? 0) + 1;
    var m = new ModuleNode { Kind = Kind, Name = name, ParentId = dto.ParentId, Pos = pos };
    Db.ModuleNodes.Add(m);
    await Db.SaveChangesAsync();
    return Ok(new { m.Id, m.Name, m.ParentId, m.Pos });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Rename(int id, [FromBody] ModuleDto dto)
  {
    var m = await Nodes.FirstOrDefaultAsync(x => x.Id == id);
    if (m == null) return Missing("module.notFound", "Module does not exist.");
    var name = dto.Name?.Trim() ?? string.Empty;
    var err = await ValidateNameAsync(name, m.ParentId, id); if (err != null) return err;
    m.Name = name;
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>移动到新的父级并放到 pos 位置（同级其余节点顺延）。</summary>
  [HttpPut("move")] // PUT → 需要 {resource}:update
  public async Task<IActionResult> Move([FromBody] MoveDto dto)
  {
    var m = await Nodes.FirstOrDefaultAsync(x => x.Id == dto.Id);
    if (m == null) return Missing("module.notFound", "Module does not exist.");
    if (dto.ParentId != null && (await SubtreeAsync(m.Id)).Contains(dto.ParentId.Value)) return Invalid("module.selfParent", "A module cannot be moved under itself.");
    var err = await ValidateNameAsync(m.Name, dto.ParentId, m.Id); if (err != null) return err;
    var siblings = await Nodes.Where(x => x.ParentId == dto.ParentId && x.Id != m.Id).OrderBy(x => x.Pos).ThenBy(x => x.Id).ToListAsync();
    var index = Math.Clamp(dto.Pos, 0, siblings.Count);
    siblings.Insert(index, m);
    m.ParentId = dto.ParentId;
    for (var i = 0; i < siblings.Count; i++) siblings[i].Pos = i + 1;
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>删除模块及其子模块；其中的数据按子类规则处理。</summary>
  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    if (!await Nodes.AnyAsync(x => x.Id == id)) return Missing("module.notFound", "Module does not exist.");
    var ids = await SubtreeAsync(id);
    await OnModulesDeletedAsync(ids);
    Db.ModuleNodes.RemoveRange(await Nodes.Where(x => ids.Contains(x.Id)).ToListAsync());
    await Db.SaveChangesAsync();
    return Ok(new { removed = ids.Count });
  }
}

[Route("api/v1/projects/{projectId:int}/case-modules")]
[ProjectScope(ProjectModules.Case, "case")]
public class CaseModulesController : ModuleTreeController
{
  public CaseModulesController(AppDbContext db) : base(db) { }
  protected override string Kind => ModuleKinds.Case;

  protected override async Task<(Dictionary<int, int>, int, int)> CountsAsync()
  {
    var live = Db.FunctionalCases.Where(c => !c.Deleted);
    var byModule = await live.Where(c => c.ModuleId != null).GroupBy(c => c.ModuleId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return (byModule, await live.CountAsync(), await live.CountAsync(c => c.ModuleId == null));
  }

  protected override async Task<int?> RecycleCountAsync() => await Db.FunctionalCases.CountAsync(c => c.Deleted);

  /// <summary>与基线一致：模块里的用例随模块删除进入回收站。</summary>
  protected override async Task OnModulesDeletedAsync(List<int> moduleIds)
  {
    foreach (var c in await Db.FunctionalCases.Where(c => c.ModuleId != null && moduleIds.Contains(c.ModuleId.Value)).ToListAsync())
    {
      c.ModuleId = null;
      if (!c.Deleted) { c.Deleted = true; c.DeletedAt = DateTime.UtcNow; c.DeletedBy = CurrentUser; Log("case", c.Id, "delete", "module removed"); }
    }
  }
}

[Route("api/v1/projects/{projectId:int}/plan-modules")]
[ProjectScope(ProjectModules.Plan, "plan")]
public class PlanModulesController : ModuleTreeController
{
  public PlanModulesController(AppDbContext db) : base(db) { }
  protected override string Kind => ModuleKinds.Plan;

  protected override async Task<(Dictionary<int, int>, int, int)> CountsAsync()
  {
    var plans = Db.TestPlans.Where(p => p.Status != QaCodes.Archived);
    var byModule = await plans.Where(p => p.ModuleId != null).GroupBy(p => p.ModuleId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return (byModule, await plans.CountAsync(), await plans.CountAsync(p => p.ModuleId == null));
  }

  /// <summary>计划不随模块删除，归入"未规划"。</summary>
  protected override async Task OnModulesDeletedAsync(List<int> moduleIds)
  {
    foreach (var p in await Db.TestPlans.Where(p => p.ModuleId != null && moduleIds.Contains(p.ModuleId.Value)).ToListAsync()) p.ModuleId = null;
  }
}

/// <summary>评审模块（基线 /case/review/module）。删除模块时其中的评审一并删除（与基线一致）。</summary>
[Route("api/v1/projects/{projectId:int}/case-review-modules")]
[ProjectScope(ProjectModules.Case, "case.review")]
public class ReviewModulesController : ModuleTreeController
{
  public ReviewModulesController(AppDbContext db) : base(db) { }
  protected override string Kind => ModuleKinds.Review;

  protected override async Task<(Dictionary<int, int>, int, int)> CountsAsync()
  {
    var reviews = Db.CaseReviews;
    var byModule = await reviews.Where(r => r.ModuleId != null).GroupBy(r => r.ModuleId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return (byModule, await reviews.CountAsync(), await reviews.CountAsync(r => r.ModuleId == null));
  }

  protected override async Task OnModulesDeletedAsync(List<int> moduleIds)
  {
    var ids = await Db.CaseReviews.Where(r => r.ModuleId != null && moduleIds.Contains(r.ModuleId.Value)).Select(r => r.Id).ToListAsync();
    await CaseReviewsController.DeleteReviewsAsync(Db, ids);
  }
}
