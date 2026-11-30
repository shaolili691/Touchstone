public interface IProtocolClient
{
  ProtocolType Type { get; }
  Task<ProbeResult> SendAsync(ProbeRequest request, CancellationToken ct = default);
}
