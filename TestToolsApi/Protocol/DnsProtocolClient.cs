// 占位实现：DNS 原始报文探测（RFC 1035，UDP 53 / 回落 TCP 53）留待后续阶段实现。
// 提前注册该实现，使 ConnectionProfile 表单可以现在就提供 Dns 协议选项，UI 无需返工。
public class DnsProtocolClient : IProtocolClient
{
  public ProtocolType Type => ProtocolType.Dns;

  public Task<ProbeResult> SendAsync(ProbeRequest request, CancellationToken ct = default)
  {
    throw new NotSupportedException("DNS protocol testing is not implemented yet.");
  }
}
