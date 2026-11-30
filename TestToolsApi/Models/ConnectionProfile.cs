public class ConnectionProfile : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Name { get; set; } = string.Empty;
  public ProtocolType Protocol { get; set; }
  public string Host { get; set; } = string.Empty;
  public int Port { get; set; }
  public int TimeoutMs { get; set; } = 5000;
  public string? TlsOptions { get; set; }
  public string? AuthConfig { get; set; }
  public string? Tags { get; set; }
  public int? OwnerUserId { get; set; }
  public ConnectionStatus LastStatus { get; set; } = ConnectionStatus.Unknown;
  public int? LastLatencyMs { get; set; }
  public DateTime? LastCheckedAt { get; set; }
  public HeartbeatConfig? HeartbeatConfig { get; set; }
}
