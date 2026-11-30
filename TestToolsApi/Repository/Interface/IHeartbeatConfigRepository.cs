public interface IHeartbeatConfigRepository
{
  Task<HeartbeatConfig?> GetByIdAsync(int id);
  Task<List<HeartbeatConfig>> GetAllAsync();
  Task AddAsync(HeartbeatConfig heartbeatConfig);
  Task UpdateAsync(HeartbeatConfig heartbeatConfig);
  Task DeleteAsync(HeartbeatConfig heartbeatConfig);
  Task SaveAsync();
  public IQueryable<HeartbeatConfig> GetAllQueryable();
}
