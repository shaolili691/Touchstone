using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class AuditLogController : ControllerBase
{
  private readonly IAuditLogService _auditLogService;
  private readonly PlatformAccess _access;

  public AuditLogController(IAuditLogService auditLogService, PlatformAccess access)
  {
    _auditLogService = auditLogService;
    _access = access;
  }

  private const string ReadLog = "system.log:read";
  private Task<bool> CanReadAsync() => _access.HasSystemAsync(ReadLog);

  [HttpGet]
  public async Task<IActionResult> GetAllByPage([FromQuery] string? range, [FromQuery] int perPage = 10, [FromQuery] string? filter = null)
  {
    if (!await CanReadAsync()) return ApiError.Denied(ReadLog);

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
      var (items, totalCount) = await _auditLogService.QueryAsync(start, count, filters);

      Response.Headers.Append("Content-Range", $"auditLogs {start}-{start + items.Count - 1}/{totalCount}");
      Response.Headers.Append("Access-Control-Expose-Headers", "Content-Range");

      return Ok(items);
    }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取审计日志失败", detail = ex.Message });
    }
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(long id)
  {
    if (!await CanReadAsync()) return ApiError.Denied(ReadLog);

    try
    {
      var log = await _auditLogService.GetByIdAsync(id);
      if (log == null) return NotFound();
      return Ok(log);
    }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取审计日志详情失败", detail = ex.Message });
    }
  }
}
