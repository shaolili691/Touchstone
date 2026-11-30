using Microsoft.EntityFrameworkCore;

public class TestRunReportItemService : ITestRunReportItemService
{
  private readonly ITestRunReportItemRepository _repo;

  public TestRunReportItemService(ITestRunReportItemRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<TestRunReportItemDto>> GetAllAsync()
  {
    var testRunReportItems = await _repo.GetAllAsync();
    return testRunReportItems.Select(u => new TestRunReportItemDto
    {
      Id = u.Id,
      ReportId = u.ReportId,
      TestCaseId = u.TestCaseId,
      TestCaseName = u.TestCaseName,
      Status = u.Status,
      DurationMs = u.DurationMs,
      RequestSnapshot = u.RequestSnapshot,
      ResponseSnapshot = u.ResponseSnapshot,
      AssertionResults = u.AssertionResults,
      ErrorMessage = u.ErrorMessage,
    }).ToList();
  }

  public async Task<TestRunReportItemDto?> GetByIdAsync(int id)
  {
    var testRunReportItem = await _repo.GetByIdAsync(id);
    if (testRunReportItem == null) return null;
    return new TestRunReportItemDto
    {
      Id = testRunReportItem.Id,
      ReportId = testRunReportItem.ReportId,
      TestCaseId = testRunReportItem.TestCaseId,
      TestCaseName = testRunReportItem.TestCaseName,
      Status = testRunReportItem.Status,
      DurationMs = testRunReportItem.DurationMs,
      RequestSnapshot = testRunReportItem.RequestSnapshot,
      ResponseSnapshot = testRunReportItem.ResponseSnapshot,
      AssertionResults = testRunReportItem.AssertionResults,
      ErrorMessage = testRunReportItem.ErrorMessage,
    };
  }

  public async Task<int> CreateAsync(TestRunReportItemDto dto)
  {
    var testRunReportItem = new TestRunReportItem
    {
      ReportId = dto.ReportId,
      TestCaseId = dto.TestCaseId,
      TestCaseName = dto.TestCaseName,
      Status = dto.Status,
      DurationMs = dto.DurationMs,
      RequestSnapshot = dto.RequestSnapshot,
      ResponseSnapshot = dto.ResponseSnapshot,
      AssertionResults = dto.AssertionResults,
      ErrorMessage = dto.ErrorMessage
    };
    await _repo.AddAsync(testRunReportItem);
    await _repo.SaveAsync();
    return testRunReportItem.Id;
  }

  public async Task UpdateAsync(int id, TestRunReportItemDto dto)
  {
    var testRunReportItem = await _repo.GetByIdAsync(id);
    if (testRunReportItem == null) throw new Exception("TestRunReportItem not found");
    testRunReportItem.ReportId = dto.ReportId;
    testRunReportItem.TestCaseId = dto.TestCaseId;
    testRunReportItem.TestCaseName = dto.TestCaseName;
    testRunReportItem.Status = dto.Status;
    testRunReportItem.DurationMs = dto.DurationMs;
    testRunReportItem.RequestSnapshot = dto.RequestSnapshot;
    testRunReportItem.ResponseSnapshot = dto.ResponseSnapshot;
    testRunReportItem.AssertionResults = dto.AssertionResults;
    testRunReportItem.ErrorMessage = dto.ErrorMessage;
    await _repo.UpdateAsync(testRunReportItem);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var testRunReportItem = await _repo.GetByIdAsync(id);
    if (testRunReportItem == null) throw new KeyNotFoundException($"TestRunReportItem with id {id} not found");
    await _repo.DeleteAsync(testRunReportItem);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<TestRunReportItemDto> testRunReportItems, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("reportId", out var reportId) && int.TryParse(reportId, out var reportIdValue))
      {
        query = query.Where(d => d.ReportId == reportIdValue);
      }
    }
    query = query.OrderBy(x => x.Id);
    var totalCount = await query.CountAsync();
    var testRunReportItems = await query.Skip(skip).Take(take).Select(u => new TestRunReportItemDto
    {
      Id = u.Id,
      ReportId = u.ReportId,
      TestCaseId = u.TestCaseId,
      TestCaseName = u.TestCaseName,
      Status = u.Status,
      DurationMs = u.DurationMs,
      RequestSnapshot = u.RequestSnapshot,
      ResponseSnapshot = u.ResponseSnapshot,
      AssertionResults = u.AssertionResults,
      ErrorMessage = u.ErrorMessage,
    }).ToListAsync();
    return (testRunReportItems, totalCount);
  }
}
