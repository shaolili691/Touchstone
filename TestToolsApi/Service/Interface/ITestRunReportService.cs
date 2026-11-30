public interface ITestRunReportService
{
  Task<List<TestRunReportDto>> GetAllAsync();
  public Task<(IEnumerable<TestRunReportDto> testRunReports, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<TestRunReportDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(TestRunReportDto dto);

  Task UpdateAsync(int id, TestRunReportDto dto);

  Task DeleteAsync(int id);
}
