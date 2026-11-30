using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

// 只读：报告一旦生成即不可编辑，只能查看（列表 + 明细下钻）。
[ApiController]
[Route("api/v1/projects/{projectId:int}/[controller]")]
[Authorize]
[ProjectScope(ProjectModules.Api, "api.report")]
public class TestRunReportsController : ControllerBase
{
  private readonly ITestRunReportService _service;
  private readonly ITestRunReportItemService _itemService;

  public TestRunReportsController(ITestRunReportService service, ITestRunReportItemService itemService)
  {
    _service = service;
    _itemService = itemService;
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(int id)
  {
    try
    {
      var report = await _service.GetByIdAsync(id);
      if (report == null) return NotFound();
      return Ok(report);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取运行报告失败", detail = ex.Message });
    }
  }

  [HttpGet]
  public async Task<IActionResult> GetAllByPage([FromQuery] string? range, [FromQuery] int perPage = 10, [FromQuery] string? filter = null)
  {
    try
    {
      Dictionary<string, string>? filters = null;
      if (!string.IsNullOrEmpty(filter))
      {
        try
        {
          filters = JsonSerializer.Deserialize<Dictionary<string, string>>(filter);
        }
        catch (JsonException)
        {
          return BadRequest("Invalid filter format");
        }
      }

      int start = 0, end = 9;
      if (!string.IsNullOrEmpty(range))
      {
        var match = System.Text.RegularExpressions.Regex.Match(range, @"\[(\d+),(\d+)\]");
        if (match.Success)
        {
          start = int.Parse(match.Groups[1].Value);
          end = int.Parse(match.Groups[2].Value);
        }
      }

      int count = end - start + 1;
      var (reports, totalCount) = await _service.GetPagedAsync(start, count, filters);

      Response.Headers.Append("Content-Range", $"testRunReports {start}-{start + reports.Count() - 1}/{totalCount}");
      Response.Headers.Append("Access-Control-Expose-Headers", "Content-Range");

      return Ok(reports);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取运行报告列表失败", detail = ex.Message });
    }
  }

  [HttpGet("{id}/items")]
  public async Task<IActionResult> GetItems(int id)
  {
    try
    {
      var (items, total) = await _itemService.GetPagedAsync(0, 1000, new Dictionary<string, string> { ["reportId"] = id.ToString() });
      return Ok(new { items, total });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取报告明细失败", detail = ex.Message });
    }
  }
}
