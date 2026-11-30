public class TestCaseDto
{
  public int? Id { get; set; }
  public string Name { get; set; } = string.Empty;
  public int? ConnectionProfileId { get; set; }
  public string Protocol { get; set; } = "Http";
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
}
