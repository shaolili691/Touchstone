using Microsoft.EntityFrameworkCore;

public class SystemConfRepository : ISystemConfRepository
{
  private readonly AppDbContext _db;

  public SystemConfRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<SystemConf?> GetByIdAsync(int id)
  {
    return await _db.SystemConfigs.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<SystemConf?> GetByNameAsync(string name)
  {
    return await _db.SystemConfigs.FirstOrDefaultAsync(x => x.Name == name);
  }

  public async Task<List<SystemConf>> GetAllAsync()
  {
    return await _db.SystemConfigs.ToListAsync();
  }

  public async Task AddAsync(SystemConf config)
  {
    await _db.SystemConfigs.AddAsync(config);
  }

  public async Task UpdateAsync(SystemConf config)
  {
    _db.SystemConfigs.Update(config);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }
}
