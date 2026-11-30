public class TestRunReportItem : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReportId { get; set; }
  public int TestCaseId { get; set; }
  public string TestCaseName { get; set; } = string.Empty;
  public RunStatus Status { get; set; }
  public int DurationMs { get; set; }
  public string RequestSnapshot { get; set; } = string.Empty;
  public string? ResponseSnapshot { get; set; }
  public string? AssertionResults { get; set; }
  public string? ErrorMessage { get; set; }
  public TestRunReport? Report { get; set; }
  public TestCase? TestCase { get; set; }
}
