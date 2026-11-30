using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/v1/projects/{projectId:int}/[controller]")]
[Authorize]
[ProjectScope(ProjectModules.Api, "api.case")]
public class ScheduledTasksController : ControllerBase
{
  private readonly IScheduledTaskService _service;
  private readonly IScheduledTaskRepository _repo;
  private readonly IVersionTestCaseService _linkService;
  private readonly ITestCaseRepository _testCaseRepo;
  private readonly ITestRunExecutor _executor;

  public ScheduledTasksController(
      IScheduledTaskService service,
      IScheduledTaskRepository repo,
      IVersionTestCaseService linkService,
      ITestCaseRepository testCaseRepo,
      ITestRunExecutor executor)
  {
    _service = service;
    _repo = repo;
    _linkService = linkService;
    _testCaseRepo = testCaseRepo;
    _executor = executor;
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(int id)
  {
    try
    {
      var task = await _service.GetByIdAsync(id);
      if (task == null) return NotFound();
      return Ok(task);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取定时任务失败", detail = ex.Message });
    }
  }

  [HttpPost]
  public async Task<IActionResult> Create(ScheduledTaskDto dto)
  {
    try
    {
      var id = await _service.CreateAsync(dto);
      return Ok(new { id });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "创建定时任务失败", detail = ex.Message });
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
      var (tasks, totalCount) = await _service.GetPagedAsync(start, count, filters);

      Response.Headers.Append("Content-Range", $"scheduledTasks {start}-{start + tasks.Count() - 1}/{totalCount}");
      Response.Headers.Append("Access-Control-Expose-Headers", "Content-Range");

      return Ok(tasks);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取定时任务列表失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}")]
  public async Task<IActionResult> Update(int id, ScheduledTaskDto dto)
  {
    try
    {
      await _service.UpdateAsync(id, dto);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "更新定时任务失败", detail = ex.Message });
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
      return StatusCode(500, new { message = "删除定时任务失败", detail = ex.Message });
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

  // "立即运行"：等同于该任务的 cron 到点触发一次，复用与 Version 批量执行同一个 ITestRunExecutor。
  // 本阶段没有后台调度器会自动到点触发 —— 这是唯一的触发入口。
  [HttpPost("{id}/run")]
  [RequirePermission("api.case:execute")]
  public async Task<IActionResult> Run(int id)
  {
    try
    {
      var task = await _repo.GetByIdAsync(id);
      if (task == null) return NotFound();

      var (links, _) = await _linkService.GetPagedAsync(0, 1000, new Dictionary<string, string> { ["versionId"] = task.VersionId.ToString() });
      var orderedLinks = links.OrderBy(l => l.SortOrder).ToList();

      var testCases = new List<TestCase>();
      foreach (var link in orderedLinks)
      {
        var testCase = await _testCaseRepo.GetByIdAsync(link.TestCaseId);
        if (testCase != null) testCases.Add(testCase);
      }

      var report = await _executor.RunBatchAsync(task.VersionId, testCases, TriggerSource.Scheduled, task.Id);

      task.LastRunAt = DateTime.UtcNow;
      await _repo.UpdateAsync(task);
      await _repo.SaveAsync();

      return Ok(report);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "运行定时任务失败", detail = ex.Message });
    }
  }
}
