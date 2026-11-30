using Microsoft.EntityFrameworkCore;

public class HeartbeatConfigRepository : IHeartbeatConfigRepository
{
  private readonly AppDbContext _db;

  public HeartbeatConfigRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<HeartbeatConfig?> GetByIdAsync(int id)
  {
    return await _db.HeartbeatConfigs.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<HeartbeatConfig>> GetAllAsync()
  {
    return await _db.HeartbeatConfigs.ToListAsync();
  }

  public async Task AddAsync(HeartbeatConfig heartbeatConfig)
  {
    await _db.HeartbeatConfigs.AddAsync(heartbeatConfig);
  }

  public async Task UpdateAsync(HeartbeatConfig heartbeatConfig)
  {
    _db.HeartbeatConfigs.Update(heartbeatConfig);
  }

  public async Task DeleteAsync(HeartbeatConfig heartbeatConfig)
  {
    _db.HeartbeatConfigs.Remove(heartbeatConfig);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<HeartbeatConfig> GetAllQueryable() => _db.HeartbeatConfigs.AsQueryable();
}
