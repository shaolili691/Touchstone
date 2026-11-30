public class TestCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Name { get; set; } = string.Empty;
  public int? ConnectionProfileId { get; set; }
  /// <summary>Http | Https | Dns | Dhcp。Dns/Dhcp 用例的请求保存在 RequestSpec，不使用 ProtocolRequestSnapshot。</summary>
  public string Protocol { get; set; } = "Http";
  /// <summary>DNS / DHCP 请求规格（DnsRequestSpec / DhcpRequestSpec 的 JSON）</summary>
  public string? RequestSpec { get; set; }
  public string ProtocolRequestSnapshot { get; set; } = string.Empty;
  public string? Assertions { get; set; }
  public string? ExtractRules { get; set; }
  public string? Tags { get; set; }
  public int? OwnerUserId { get; set; }
  public DateTime CreatedAt { get; set; }
  public DateTime UpdatedAt { get; set; }
  public RunStatus? LastRunStatus { get; set; }
  public DateTime? LastRunAt { get; set; }
  public ConnectionProfile? ConnectionProfile { get; set; }
}
