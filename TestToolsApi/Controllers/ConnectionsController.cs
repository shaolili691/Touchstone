using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/v1/projects/{projectId:int}/[controller]")]
[Authorize]
[ProjectScope(ProjectModules.Api, "project.env")]
public class ConnectionsController : ControllerBase
{
  private readonly IConnectionProfileService _service;
  private readonly IConnectionProfileRepository _repo;
  private readonly IHeartbeatConfigService _heartbeatService;
  private readonly IProtocolClientResolver _resolver;

  public ConnectionsController(
      IConnectionProfileService service,
      IConnectionProfileRepository repo,
      IHeartbeatConfigService heartbeatService,
      IProtocolClientResolver resolver)
  {
    _service = service;
    _repo = repo;
    _heartbeatService = heartbeatService;
    _resolver = resolver;
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(int id)
  {
    try
    {
      var connection = await _service.GetByIdAsync(id);
      if (connection == null) return NotFound();
      return Ok(connection);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取连接失败", detail = ex.Message });
    }
  }

  [HttpPost]
  public async Task<IActionResult> Create(ConnectionProfileDto dto)
  {
    try
    {
      var id = await _service.CreateAsync(dto);
      return Ok(new { id });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "创建连接失败", detail = ex.Message });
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
      var (connections, totalCount) = await _service.GetPagedAsync(start, count, filters);

      Response.Headers.Append("Content-Range", $"connections {start}-{start + connections.Count() - 1}/{totalCount}");
      Response.Headers.Append("Access-Control-Expose-Headers", "Content-Range");

      return Ok(connections);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取连接列表失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}")]
  public async Task<IActionResult> Update(int id, ConnectionProfileDto dto)
  {
    try
    {
      await _service.UpdateAsync(id, dto);
      return Ok();
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "更新连接失败", detail = ex.Message });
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
      return StatusCode(500, new { message = "删除连接失败", detail = ex.Message });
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

  // ---- 心跳配置（内嵌于连接表单，1:1，按 ConnectionProfileId upsert）----

  [HttpGet("{id}/heartbeat")]
  public async Task<IActionResult> GetHeartbeat(int id)
  {
    try
    {
      var (items, _) = await _heartbeatService.GetPagedAsync(0, 1, new Dictionary<string, string> { ["connectionProfileId"] = id.ToString() });
      return Ok(items.FirstOrDefault());
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取心跳配置失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}/heartbeat")]
  public async Task<IActionResult> UpsertHeartbeat(int id, HeartbeatConfigDto dto)
  {
    try
    {
      dto.ConnectionProfileId = id;
      var (items, _) = await _heartbeatService.GetPagedAsync(0, 1, new Dictionary<string, string> { ["connectionProfileId"] = id.ToString() });
      var existing = items.FirstOrDefault();

      if (existing?.Id != null)
      {
        await _heartbeatService.UpdateAsync(existing.Id.Value, dto);
        return Ok(new { id = existing.Id });
      }

      var newId = await _heartbeatService.CreateAsync(dto);
      return Ok(new { id = newId });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "保存心跳配置失败", detail = ex.Message });
    }
  }

  // ---- 立即测试连接（一次性探测，不依赖后台心跳循环）----

  [HttpPost("{id}/test")]
  [RequirePermission("api.debug:execute")]
  public async Task<IActionResult> TestConnection(int id)
  {
    try
    {
      var connection = await _repo.GetByIdAsync(id);
      if (connection == null) return NotFound();

      var probeRequest = new ProbeRequest
      {
        Protocol = connection.Protocol,
        Method = "GET",
        Url = BuildProbeUrl(connection),
        TimeoutMs = connection.TimeoutMs > 0 ? connection.TimeoutMs : 5000,
      };

      ProbeResult result;
      try
      {
        var client = _resolver.Resolve(connection.Protocol);
        result = await client.SendAsync(probeRequest);
      }
      catch (NotSupportedException ex)
      {
        result = new ProbeResult { Success = false, ErrorMessage = ex.Message };
      }

      connection.LastStatus = result.Success ? ConnectionStatus.Online : ConnectionStatus.Offline;
      connection.LastLatencyMs = (int)result.DurationMs;
      connection.LastCheckedAt = DateTime.UtcNow;
      await _repo.UpdateAsync(connection);
      await _repo.SaveAsync();

      return Ok(new
      {
        success = result.Success,
        statusCode = result.StatusCode,
        durationMs = result.DurationMs,
        errorMessage = result.ErrorMessage,
        lastStatus = connection.LastStatus.ToString(),
        lastLatencyMs = connection.LastLatencyMs,
        lastCheckedAt = connection.LastCheckedAt,
      });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "测试连接失败", detail = ex.Message });
    }
  }

  private static string BuildProbeUrl(ConnectionProfile connection)
  {
    if (connection.Host.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
        connection.Host.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
    {
      return connection.Host;
    }

    var scheme = connection.Protocol == ProtocolType.Https ? "https" : "http";
    return connection.Port > 0 ? $"{scheme}://{connection.Host}:{connection.Port}" : $"{scheme}://{connection.Host}";
  }
}
