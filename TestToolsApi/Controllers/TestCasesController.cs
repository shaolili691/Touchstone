using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/v1/projects/{projectId:int}/[controller]")]
[Authorize]
[ProjectScope(ProjectModules.Api, "api.case")]
public class TestCasesController : ControllerBase
{
  private readonly ITestCaseService _service;
  private readonly ITestCaseRepository _repo;
  private readonly ITestRunExecutor _executor;

  public TestCasesController(ITestCaseService service, ITestCaseRepository repo, ITestRunExecutor executor)
  {
    _service = service;
    _repo = repo;
    _executor = executor;
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(int id)
  {
    try
    {
      var testCase = await _service.GetByIdAsync(id);
      if (testCase == null) return NotFound();
      return Ok(testCase);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取用例失败", detail = ex.Message });
    }
  }

  [HttpPost]
  public async Task<IActionResult> Create(TestCaseDto dto)
  {
    try
    {
      var id = await _service.CreateAsync(dto);
      return Ok(new { id });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "创建用例失败", detail = ex.Message });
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
      var (testCases, totalCount) = await _service.GetPagedAsync(start, count, filters);

      Response.Headers.Append("Content-Range", $"testCases {start}-{start + testCases.Count() - 1}/{totalCount}");
      Response.Headers.Append("Access-Control-Expose-Headers", "Content-Range");

      return Ok(testCases);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取用例列表失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}")]
  public async Task<IActionResult> Update(int id, TestCaseDto dto)
  {
    try
    {
      await _service.UpdateAsync(id, dto);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "更新用例失败", detail = ex.Message });
    }
  }

  [HttpDelete("{id}")]
  public async Task<IActionResult> Delete(int id)
  {
    try
    {
      await _service.DeleteAsync(id);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "删除用例失败", detail = ex.Message });
    }
  }

  [HttpPost("batchDelete")]
  public async Task<IActionResult> BatchDelete([FromBody] List<int> ids)
  {
    try
    {
      foreach (var id in ids) await _service.DeleteAsync(id);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "批量删除失败", detail = ex.Message });
    }
  }

  // 独立运行一次（仅 GlobalParameter 生效，无 Version 上下文），不落库为 TestRunReport。
  [HttpPost("{id}/run")]
  [RequirePermission("api.case:execute")]
  public async Task<IActionResult> Run(int id)
  {
    try
    {
      var testCase = await _repo.GetByIdAsync(id);
      if (testCase == null) return NotFound();

      var item = await _executor.RunStandaloneAsync(testCase);

      testCase.LastRunStatus = item.Status;
      testCase.LastRunAt = DateTime.UtcNow;
      await _repo.UpdateAsync(testCase);
      await _repo.SaveAsync();

      return Ok(item);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "运行用例失败", detail = ex.Message });
    }
  }
}
