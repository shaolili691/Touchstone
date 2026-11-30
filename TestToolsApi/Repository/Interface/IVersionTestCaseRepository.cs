public interface IVersionTestCaseRepository
{
  Task<VersionTestCase?> GetByIdAsync(int id);
  Task<List<VersionTestCase>> GetAllAsync();
  Task AddAsync(VersionTestCase versionTestCase);
  Task UpdateAsync(VersionTestCase versionTestCase);
  Task DeleteAsync(VersionTestCase versionTestCase);
  Task SaveAsync();
  public IQueryable<VersionTestCase> GetAllQueryable();
}
