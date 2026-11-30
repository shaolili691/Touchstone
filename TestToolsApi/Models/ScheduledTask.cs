public class ScheduledTask : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Name { get; set; } = string.Empty;
  public int VersionId { get; set; }
  public string CronExpression { get; set; } = string.Empty;
  public bool Enabled { get; set; } = true;
  public string? FailureNotify { get; set; }
  public DateTime? LastRunAt { get; set; }
  public DateTime? NextRunAt { get; set; }
  public int? CreatedBy { get; set; }
  public Version? Version { get; set; }
}
