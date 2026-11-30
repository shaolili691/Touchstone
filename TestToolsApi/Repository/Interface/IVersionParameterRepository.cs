public interface IVersionParameterRepository
{
  Task<VersionParameter?> GetByIdAsync(int id);
  Task<List<VersionParameter>> GetAllAsync();
  Task AddAsync(VersionParameter versionParameter);
  Task UpdateAsync(VersionParameter versionParameter);
  Task DeleteAsync(VersionParameter versionParameter);
  Task SaveAsync();
  public IQueryable<VersionParameter> GetAllQueryable();
}
