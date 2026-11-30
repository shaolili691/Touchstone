public class TestRunReport : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int VersionId { get; set; }
  public int? TaskId { get; set; }
  public TriggerSource TriggeredBy { get; set; }
  public DateTime StartedAt { get; set; }
  public DateTime? FinishedAt { get; set; }
  public int TotalCount { get; set; }
  public int PassCount { get; set; }
  public int FailCount { get; set; }
  public int ErrorCount { get; set; }
  public string Status { get; set; } = string.Empty;
  public Version? Version { get; set; }
}
