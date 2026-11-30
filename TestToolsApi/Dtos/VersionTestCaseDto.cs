public class VersionTestCaseDto
{
  public int? Id { get; set; }
  public int VersionId { get; set; }
  public int TestCaseId { get; set; }
  public int SortOrder { get; set; }
  public RunStatus? LastRunStatus { get; set; }
  public DateTime? LastRunAt { get; set; }
  public string? TestCaseName { get; set; }
}
