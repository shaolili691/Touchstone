public interface IProtocolClientResolver
{
  IProtocolClient Resolve(ProtocolType protocol);
}

// Http 与 Https 共用同一个 HttpProtocolClient 实例（区别只在于 URL scheme），
// 因此按类别路由而不是按 IProtocolClient.Type 精确匹配。
public class ProtocolClientResolver : IProtocolClientResolver
{
  private readonly HttpProtocolClient _http;
  private readonly DnsProtocolClient _dns;
  private readonly DhcpProtocolClient _dhcp;

  public ProtocolClientResolver(HttpProtocolClient http, DnsProtocolClient dns, DhcpProtocolClient dhcp)
  {
    _http = http;
    _dns = dns;
    _dhcp = dhcp;
  }

  public IProtocolClient Resolve(ProtocolType protocol) => protocol switch
  {
    ProtocolType.Http => _http,
    ProtocolType.Https => _http,
    ProtocolType.Dns => _dns,
    ProtocolType.Dhcp => _dhcp,
    _ => throw new NotSupportedException($"Unsupported protocol: {protocol}")
  };
}
