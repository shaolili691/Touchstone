// 占位实现：DHCP 四步握手探测（DISCOVER→OFFER→REQUEST→ACK，UDP 广播 67/68）留待后续阶段实现。
// 提前注册该实现，使 ConnectionProfile 表单可以现在就提供 Dhcp 协议选项，UI 无需返工。
public class DhcpProtocolClient : IProtocolClient
{
  public ProtocolType Type => ProtocolType.Dhcp;

  public Task<ProbeResult> SendAsync(ProbeRequest request, CancellationToken ct = default)
  {
    throw new NotSupportedException("DHCP protocol testing is not implemented yet.");
  }
}
