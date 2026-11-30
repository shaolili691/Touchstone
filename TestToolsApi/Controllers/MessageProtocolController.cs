using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

// 报文型协议（DNS / DHCP）的调试接口：preview 只编码不发送，send 真正发出并返回原始 + 解码后的响应。
[ApiController]
[Route("api/v1/projects/{projectId:int}/protocols")]
[Authorize]
[ProjectScope(ProjectModules.Api, "api.debug")]
public class MessageProtocolController : ControllerBase
{
  private readonly DnsMessageClient _dns;
  private readonly DhcpMessageClient _dhcp;

  private readonly MessageProtocolRunner _runner;
  private readonly IGlobalParameterRepository _globals;

  public MessageProtocolController(DnsMessageClient dns, DhcpMessageClient dhcp, MessageProtocolRunner runner, IGlobalParameterRepository globals)
  {
    _dns = dns;
    _dhcp = dhcp;
    _runner = runner;
    _globals = globals;
  }

  // 调试页的"发送"：变量替换 → 发送 → 断言 → 提取，一次返回；与用例执行走同一段逻辑。
  [HttpPost("{kind}/run")]
  [RequirePermission("api.debug:execute")]
  public Task<IActionResult> Run(string kind, MessageRunRequest req, CancellationToken ct) => GuardAsync(async () =>
  {
    var protocol = kind.Equals("dns", StringComparison.OrdinalIgnoreCase) ? "Dns"
                 : kind.Equals("dhcp", StringComparison.OrdinalIgnoreCase) ? "Dhcp"
                 : throw new ArgumentException($"Unknown protocol '{kind}'");
    var scope = (await _globals.GetAllAsync()).ToDictionary(g => g.Key, g => g.Value);
    var outcome = await _runner.RunAsync(protocol, req.Spec.GetRawText(), scope, req.Assertions, req.ExtractRules, ct);
    return Ok(new { result = outcome.Result, outcomes = outcome.Outcomes, extracted = outcome.Extracted, passed = outcome.Passed });
  });

  [HttpPost("dns/preview")]
  [RequirePermission("api.debug:execute")]
  public IActionResult DnsPreview(DnsRequestSpec spec) => Guard(() => Ok(_dns.Preview(spec)));

  [HttpPost("dns/send")]
  [RequirePermission("api.debug:execute")]
  public Task<IActionResult> DnsSend(DnsRequestSpec spec, CancellationToken ct) => GuardAsync(async () => Ok(await _dns.ExchangeAsync(spec, ct)));

  [HttpPost("dhcp/preview")]
  [RequirePermission("api.debug:execute")]
  public IActionResult DhcpPreview(DhcpRequestSpec spec) => Guard(() => Ok(_dhcp.Preview(spec)));

  [HttpPost("dhcp/send")]
  [RequirePermission("api.debug:execute")]
  public Task<IActionResult> DhcpSend(DhcpRequestSpec spec, CancellationToken ct) => GuardAsync(async () => Ok(await _dhcp.ExchangeAsync(spec, ct)));

  // 规格不合法（未知记录类型、MAC 格式错、未确认的改租约操作）统一回 400 和可读原因
  private IActionResult Guard(Func<IActionResult> f)
  {
    try { return f(); }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
    { return BadRequest(new { code = "protocol.invalid_request", message = ex.Message }); }
  }

  private async Task<IActionResult> GuardAsync(Func<Task<IActionResult>> f)
  {
    try { return await f(); }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
    { return BadRequest(new { code = "protocol.invalid_request", message = ex.Message }); }
  }
}

public class MessageRunRequest
{
  public System.Text.Json.JsonElement Spec { get; set; }
  public List<AssertionRule> Assertions { get; set; } = new();
  public List<ExtractRule> ExtractRules { get; set; } = new();
}
