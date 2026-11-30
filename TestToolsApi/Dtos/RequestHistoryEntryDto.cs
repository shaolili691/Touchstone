public class RequestHistoryEntryDto
{
  public int? Id { get; set; }
  public int? ConnectionProfileId { get; set; }
  public string RequestSnapshot { get; set; } = string.Empty;
  public string? ResponseSnapshot { get; set; }
  public DateTime SentAt { get; set; }
  public int DurationMs { get; set; }
  public string Status { get; set; } = string.Empty;
  public int? OwnerUserId { get; set; }
}
