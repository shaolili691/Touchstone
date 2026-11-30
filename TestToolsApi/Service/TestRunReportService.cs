using Microsoft.EntityFrameworkCore;

public class TestRunReportService : ITestRunReportService
{
  private readonly ITestRunReportRepository _repo;

  public TestRunReportService(ITestRunReportRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<TestRunReportDto>> GetAllAsync()
  {
    var testRunReports = await _repo.GetAllAsync();
    return testRunReports.Select(u => new TestRunReportDto
    {
      Id = u.Id,
      VersionId = u.VersionId,
      TaskId = u.TaskId,
      TriggeredBy = u.TriggeredBy,
      StartedAt = u.StartedAt,
      FinishedAt = u.FinishedAt,
      TotalCount = u.TotalCount,
      PassCount = u.PassCount,
      FailCount = u.FailCount,
      ErrorCount = u.ErrorCount,
      Status = u.Status,
      VersionName = u.Version?.Name,
    }).ToList();
  }

  public async Task<TestRunReportDto?> GetByIdAsync(int id)
  {
    var testRunReport = await _repo.GetByIdAsync(id);
    if (testRunReport == null) return null;
    return new TestRunReportDto
    {
      Id = testRunReport.Id,
      VersionId = testRunReport.VersionId,
      TaskId = testRunReport.TaskId,
      TriggeredBy = testRunReport.TriggeredBy,
      StartedAt = testRunReport.StartedAt,
      FinishedAt = testRunReport.FinishedAt,
      TotalCount = testRunReport.TotalCount,
      PassCount = testRunReport.PassCount,
      FailCount = testRunReport.FailCount,
      ErrorCount = testRunReport.ErrorCount,
      Status = testRunReport.Status,
      VersionName = testRunReport.Version?.Name,
    };
  }

  public async Task<int> CreateAsync(TestRunReportDto dto)
  {
    var testRunReport = new TestRunReport
    {
      VersionId = dto.VersionId,
      TaskId = dto.TaskId,
      TriggeredBy = dto.TriggeredBy,
      StartedAt = dto.StartedAt,
      FinishedAt = dto.FinishedAt,
      TotalCount = dto.TotalCount,
      PassCount = dto.PassCount,
      FailCount = dto.FailCount,
      ErrorCount = dto.ErrorCount,
      Status = dto.Status
    };
    await _repo.AddAsync(testRunReport);
    await _repo.SaveAsync();
    return testRunReport.Id;
  }

  public async Task UpdateAsync(int id, TestRunReportDto dto)
  {
    var testRunReport = await _repo.GetByIdAsync(id);
    if (testRunReport == null) throw new Exception("TestRunReport not found");
    testRunReport.VersionId = dto.VersionId;
    testRunReport.TaskId = dto.TaskId;
    testRunReport.TriggeredBy = dto.TriggeredBy;
    testRunReport.StartedAt = dto.StartedAt;
    testRunReport.FinishedAt = dto.FinishedAt;
    testRunReport.TotalCount = dto.TotalCount;
    testRunReport.PassCount = dto.PassCount;
    testRunReport.FailCount = dto.FailCount;
    testRunReport.ErrorCount = dto.ErrorCount;
    testRunReport.Status = dto.Status;
    await _repo.UpdateAsync(testRunReport);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var testRunReport = await _repo.GetByIdAsync(id);
    if (testRunReport == null) throw new KeyNotFoundException($"TestRunReport with id {id} not found");
    await _repo.DeleteAsync(testRunReport);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<TestRunReportDto> testRunReports, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("versionId", out var versionId) && int.TryParse(versionId, out var versionIdValue))
      {
        query = query.Where(d => d.VersionId == versionIdValue);
      }
    }
    query = query.OrderByDescending(x => x.StartedAt);
    var totalCount = await query.CountAsync();
    var testRunReports = await query.Skip(skip).Take(take).Select(u => new TestRunReportDto
    {
      Id = u.Id,
      VersionId = u.VersionId,
      TaskId = u.TaskId,
      TriggeredBy = u.TriggeredBy,
      StartedAt = u.StartedAt,
      FinishedAt = u.FinishedAt,
      TotalCount = u.TotalCount,
      PassCount = u.PassCount,
      FailCount = u.FailCount,
      ErrorCount = u.ErrorCount,
      Status = u.Status,
      VersionName = u.Version == null ? null : u.Version.Name,
    }).ToListAsync();
    return (testRunReports, totalCount);
  }
}
