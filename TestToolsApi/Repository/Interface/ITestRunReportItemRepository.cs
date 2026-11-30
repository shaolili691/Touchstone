public interface ITestRunReportItemRepository
{
  Task<TestRunReportItem?> GetByIdAsync(int id);
  Task<List<TestRunReportItem>> GetAllAsync();
  Task AddAsync(TestRunReportItem testRunReportItem);
  Task UpdateAsync(TestRunReportItem testRunReportItem);
  Task DeleteAsync(TestRunReportItem testRunReportItem);
  Task SaveAsync();
  public IQueryable<TestRunReportItem> GetAllQueryable();
}
