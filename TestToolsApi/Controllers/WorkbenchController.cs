using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 项目成员列表（处理人、评审人、执行人下拉用）。只要能进入项目（project.info:read）即可访问。
/// 工作台本身的统计与列表在 WorkstationController（跨项目）。
/// </summary>
[Route("api/v1/projects/{projectId:int}/workbench")]
[ProjectScope(null, "project.info")]
public class WorkbenchController : QaControllerBase
{
  public WorkbenchController(AppDbContext db) : base(db) { }

  [HttpGet("members")]
  public async Task<IActionResult> Members()
  {
    var ids = await ProjectMemberIdsAsync();
    return Ok(await Db.Users.Where(u => ids.Contains(u.Id) && u.IsActive).OrderBy(u => u.Username)
      .Select(u => new { userId = u.Id, u.Username, u.Name }).ToListAsync());
  }
}
