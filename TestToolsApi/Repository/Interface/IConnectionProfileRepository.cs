public interface IConnectionProfileRepository
{
  Task<ConnectionProfile?> GetByIdAsync(int id);
  Task<List<ConnectionProfile>> GetAllAsync();
  Task AddAsync(ConnectionProfile connectionProfile);
  Task UpdateAsync(ConnectionProfile connectionProfile);
  Task DeleteAsync(ConnectionProfile connectionProfile);
  Task SaveAsync();
  public IQueryable<ConnectionProfile> GetAllQueryable();
}
