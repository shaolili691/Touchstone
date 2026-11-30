using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/v1/projects/{projectId:int}/[controller]")]
[Authorize]
[ProjectScope(ProjectModules.Api, "project.env")]
public class GlobalParametersController : ControllerBase
{
  private readonly IGlobalParameterService _service;

  public GlobalParametersController(IGlobalParameterService service)
  {
    _service = service;
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(int id)
  {
    try
    {
      var parameter = await _service.GetByIdAsync(id);
      if (parameter == null) return NotFound();
      return Ok(parameter);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取全局参数失败", detail = ex.Message });
    }
  }

  [HttpPost]
  public async Task<IActionResult> Create(GlobalParameterDto dto)
  {
    try
    {
      var id = await _service.CreateAsync(dto);
      return Ok(new { id });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "创建全局参数失败", detail = ex.Message });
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
      var (parameters, totalCount) = await _service.GetPagedAsync(start, count, filters);

      Response.Headers.Append("Content-Range", $"globalParameters {start}-{start + parameters.Count() - 1}/{totalCount}");
      Response.Headers.Append("Access-Control-Expose-Headers", "Content-Range");

      return Ok(parameters);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取全局参数列表失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}")]
  public async Task<IActionResult> Update(int id, GlobalParameterDto dto)
  {
    try
    {
      await _service.UpdateAsync(id, dto);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "更新全局参数失败", detail = ex.Message });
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
      return StatusCode(500, new { message = "删除全局参数失败", detail = ex.Message });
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
}
