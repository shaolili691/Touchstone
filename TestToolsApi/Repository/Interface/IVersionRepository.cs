public interface IVersionRepository
{
  Task<Version?> GetByIdAsync(int id);
  Task<List<Version>> GetAllAsync();
  Task AddAsync(Version version);
  Task UpdateAsync(Version version);
  Task DeleteAsync(Version version);
  Task SaveAsync();
  public IQueryable<Version> GetAllQueryable();
}
