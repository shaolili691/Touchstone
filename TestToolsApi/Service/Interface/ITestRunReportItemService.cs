public interface ITestRunReportItemService
{
  Task<List<TestRunReportItemDto>> GetAllAsync();
  public Task<(IEnumerable<TestRunReportItemDto> testRunReportItems, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<TestRunReportItemDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(TestRunReportItemDto dto);

  Task UpdateAsync(int id, TestRunReportItemDto dto);

  Task DeleteAsync(int id);
}
