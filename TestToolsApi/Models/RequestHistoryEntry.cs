public class RequestHistoryEntry : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int? ConnectionProfileId { get; set; }
  public string RequestSnapshot { get; set; } = string.Empty;
  public string? ResponseSnapshot { get; set; }
  public DateTime SentAt { get; set; }
  public int DurationMs { get; set; }
  public string Status { get; set; } = string.Empty;
  public int? OwnerUserId { get; set; }
  public ConnectionProfile? ConnectionProfile { get; set; }
}
