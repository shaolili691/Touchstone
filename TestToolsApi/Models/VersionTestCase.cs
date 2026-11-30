public class VersionTestCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int VersionId { get; set; }
  public int TestCaseId { get; set; }
  public int SortOrder { get; set; }
  public RunStatus? LastRunStatus { get; set; }
  public DateTime? LastRunAt { get; set; }
  public Version? Version { get; set; }
  public TestCase? TestCase { get; set; }
}
