using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/v1/projects/{projectId:int}/[controller]")]
[Authorize]
[ProjectScope(ProjectModules.Api, "api.case")]
public class VersionsController : ControllerBase
{
  private readonly IVersionService _service;
  private readonly IVersionParameterService _paramService;
  private readonly IVersionTestCaseService _linkService;
  private readonly ITestRunReportItemService _reportItemService;
  private readonly ITestCaseRepository _testCaseRepo;
  private readonly ITestRunExecutor _executor;

  public VersionsController(
      IVersionService service,
      IVersionParameterService paramService,
      IVersionTestCaseService linkService,
      ITestRunReportItemService reportItemService,
      ITestCaseRepository testCaseRepo,
      ITestRunExecutor executor)
  {
    _service = service;
    _paramService = paramService;
    _linkService = linkService;
    _reportItemService = reportItemService;
    _testCaseRepo = testCaseRepo;
    _executor = executor;
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(int id)
  {
    try
    {
      var version = await _service.GetByIdAsync(id);
      if (version == null) return NotFound();
      return Ok(version);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取版本失败", detail = ex.Message });
    }
  }

  [HttpPost]
  public async Task<IActionResult> Create(VersionDto dto)
  {
    try
    {
      var id = await _service.CreateAsync(dto);
      return Ok(new { id });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "创建版本失败", detail = ex.Message });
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
      var (versions, totalCount) = await _service.GetPagedAsync(start, count, filters);

      Response.Headers.Append("Content-Range", $"versions {start}-{start + versions.Count() - 1}/{totalCount}");
      Response.Headers.Append("Access-Control-Expose-Headers", "Content-Range");

      return Ok(versions);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取版本列表失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}")]
  public async Task<IActionResult> Update(int id, VersionDto dto)
  {
    try
    {
      await _service.UpdateAsync(id, dto);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "更新版本失败", detail = ex.Message });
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
      return StatusCode(500, new { message = "删除版本失败", detail = ex.Message });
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

  // ---- 版本参数（覆盖同名 GlobalParameter）----

  [HttpGet("{id}/parameters")]
  public async Task<IActionResult> GetParameters(int id)
  {
    try
    {
      var (items, _) = await _paramService.GetPagedAsync(0, 1000, new Dictionary<string, string> { ["versionId"] = id.ToString() });
      return Ok(items);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取版本参数失败", detail = ex.Message });
    }
  }

  [HttpPost("{id}/parameters")]
  public async Task<IActionResult> AddParameter(int id, VersionParameterDto dto)
  {
    try
    {
      dto.VersionId = id;
      var newId = await _paramService.CreateAsync(dto);
      return Ok(new { id = newId });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "新增版本参数失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}/parameters/{paramId}")]
  public async Task<IActionResult> UpdateParameter(int id, int paramId, VersionParameterDto dto)
  {
    try
    {
      dto.VersionId = id;
      await _paramService.UpdateAsync(paramId, dto);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "更新版本参数失败", detail = ex.Message });
    }
  }

  [HttpDelete("{id}/parameters/{paramId}")]
  public async Task<IActionResult> DeleteParameter(int id, int paramId)
  {
    try
    {
      await _paramService.DeleteAsync(paramId);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "删除版本参数失败", detail = ex.Message });
    }
  }

  // ---- 版本关联用例（回归清单）----

  [HttpGet("{id}/testCases")]
  public async Task<IActionResult> GetTestCases(int id)
  {
    try
    {
      var (items, _) = await _linkService.GetPagedAsync(0, 1000, new Dictionary<string, string> { ["versionId"] = id.ToString() });
      return Ok(items);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取版本关联用例失败", detail = ex.Message });
    }
  }

  [HttpPost("{id}/testCases")]
  public async Task<IActionResult> AttachTestCase(int id, AttachTestCaseDto dto)
  {
    try
    {
      var newId = await _linkService.CreateAsync(new VersionTestCaseDto
      {
        VersionId = id,
        TestCaseId = dto.TestCaseId,
        SortOrder = dto.SortOrder,
      });
      return Ok(new { id = newId });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "关联用例失败", detail = ex.Message });
    }
  }

  [HttpDelete("{id}/testCases/{testCaseId}")]
  public async Task<IActionResult> DetachTestCase(int id, int testCaseId)
  {
    try
    {
      var (items, _) = await _linkService.GetPagedAsync(0, 1000, new Dictionary<string, string> { ["versionId"] = id.ToString() });
      var link = items.FirstOrDefault(x => x.TestCaseId == testCaseId);
      if (link?.Id == null) return NotFound();

      await _linkService.DeleteAsync(link.Id.Value);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "取消关联用例失败", detail = ex.Message });
    }
  }

  // ---- 手动执行该版本关联的全部用例 ----

  [HttpPost("{id}/run")]
  [RequirePermission("api.case:execute")]
  public async Task<IActionResult> Run(int id)
  {
    try
    {
      var (links, _) = await _linkService.GetPagedAsync(0, 1000, new Dictionary<string, string> { ["versionId"] = id.ToString() });
      var orderedLinks = links.OrderBy(l => l.SortOrder).ToList();

      var testCases = new List<TestCase>();
      foreach (var link in orderedLinks)
      {
        var testCase = await _testCaseRepo.GetByIdAsync(link.TestCaseId);
        if (testCase != null) testCases.Add(testCase);
      }

      var report = await _executor.RunBatchAsync(id, testCases, TriggerSource.Manual);

      // 回写每条关联用例 / 用例本身的最近一次运行状态，供列表页展示
      var (reportItems, _) = await _reportItemService.GetPagedAsync(0, 1000, new Dictionary<string, string> { ["reportId"] = report.Id.ToString() });
      var now = DateTime.UtcNow;

      foreach (var link in orderedLinks)
      {
        if (link.Id == null) continue;
        var matchedItem = reportItems.FirstOrDefault(i => i.TestCaseId == link.TestCaseId);
        if (matchedItem == null) continue;

        var linkDto = await _linkService.GetByIdAsync(link.Id.Value);
        if (linkDto == null) continue;
        linkDto.LastRunStatus = matchedItem.Status;
        linkDto.LastRunAt = now;
        await _linkService.UpdateAsync(link.Id.Value, linkDto);
      }

      foreach (var testCase in testCases)
      {
        var matchedItem = reportItems.FirstOrDefault(i => i.TestCaseId == testCase.Id);
        if (matchedItem == null) continue;
        testCase.LastRunStatus = matchedItem.Status;
        testCase.LastRunAt = now;
        await _testCaseRepo.UpdateAsync(testCase);
      }
      await _testCaseRepo.SaveAsync();

      return Ok(report);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "运行版本用例失败", detail = ex.Message });
    }
  }
}
