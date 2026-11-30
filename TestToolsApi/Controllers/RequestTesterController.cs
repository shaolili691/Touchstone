using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Text.Json;

[ApiController]
[Route("api/v1/projects/{projectId:int}/[controller]")]
[Authorize]
[ProjectScope(ProjectModules.Api, "api.debug")]
public class RequestTesterController : ControllerBase
{
  private readonly IProtocolClientResolver _resolver;
  private readonly VariableResolver _variableResolver;
  private readonly IGlobalParameterRepository _globalParamRepo;
  private readonly IRequestHistoryEntryService _historyService;

  public RequestTesterController(
      IProtocolClientResolver resolver,
      VariableResolver variableResolver,
      IGlobalParameterRepository globalParamRepo,
      IRequestHistoryEntryService historyService)
  {
    _resolver = resolver;
    _variableResolver = variableResolver;
    _globalParamRepo = globalParamRepo;
    _historyService = historyService;
  }

  // 主工作台"发送"：即时探测一次请求，不依赖已保存的用例，写入 RequestHistoryEntry 供底部历史条回放。
  [HttpPost("send")]
  [RequirePermission("api.debug:execute")]
  public async Task<IActionResult> Send(SendRequestDto dto)
  {
    var sentAt = DateTime.UtcNow;
    try
    {
      var globals = await _globalParamRepo.GetAllAsync();
      var scope = globals.ToDictionary(g => g.Key, g => g.Value);
      var resolvedRequest = _variableResolver.ResolveRequest(dto.Request, scope);

      var client = _resolver.Resolve(resolvedRequest.Protocol);
      var result = await client.SendAsync(resolvedRequest);

      await _historyService.CreateAsync(new RequestHistoryEntryDto
      {
        ConnectionProfileId = dto.ConnectionProfileId,
        RequestSnapshot = JsonSerializer.Serialize(resolvedRequest),
        ResponseSnapshot = JsonSerializer.Serialize(result),
        SentAt = sentAt,
        DurationMs = (int)result.DurationMs,
        Status = result.Success ? (result.StatusCode?.ToString() ?? "Success") : "Error",
      });

      return Ok(result);
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "发送请求失败", detail = ex.Message });
    }
  }

  [HttpGet("history")]
  [RequirePermission("api.debug:execute")]
  public async Task<IActionResult> GetHistory([FromQuery] int? connectionProfileId, [FromQuery] int skip = 0, [FromQuery] int take = 20)
  {
    try
    {
      Dictionary<string, string>? filters = null;
      if (connectionProfileId.HasValue)
      {
        filters = new Dictionary<string, string> { ["connectionProfileId"] = connectionProfileId.Value.ToString() };
      }

      var (items, total) = await _historyService.GetPagedAsync(skip, take, filters);
      return Ok(new { items, total });
    }
    catch (ProjectReferenceException ex) { return ex.ToResult(); }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取历史记录失败", detail = ex.Message });
    }
  }
}
