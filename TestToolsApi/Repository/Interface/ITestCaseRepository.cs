public interface ITestCaseRepository
{
  Task<TestCase?> GetByIdAsync(int id);
  Task<List<TestCase>> GetAllAsync();
  Task AddAsync(TestCase testCase);
  Task UpdateAsync(TestCase testCase);
  Task DeleteAsync(TestCase testCase);
  Task SaveAsync();
  public IQueryable<TestCase> GetAllQueryable();
}
