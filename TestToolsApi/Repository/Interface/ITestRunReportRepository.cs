public interface ITestRunReportRepository
{
  Task<TestRunReport?> GetByIdAsync(int id);
  Task<List<TestRunReport>> GetAllAsync();
  Task AddAsync(TestRunReport testRunReport);
  Task UpdateAsync(TestRunReport testRunReport);
  Task DeleteAsync(TestRunReport testRunReport);
  Task SaveAsync();
  public IQueryable<TestRunReport> GetAllQueryable();
}
