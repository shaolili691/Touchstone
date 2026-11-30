using Microsoft.EntityFrameworkCore;

public class ConnectionProfileRepository : IConnectionProfileRepository
{
  private readonly AppDbContext _db;

  public ConnectionProfileRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<ConnectionProfile?> GetByIdAsync(int id)
  {
    return await _db.ConnectionProfiles.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<ConnectionProfile>> GetAllAsync()
  {
    return await _db.ConnectionProfiles.ToListAsync();
  }

  public async Task AddAsync(ConnectionProfile connectionProfile)
  {
    await _db.ConnectionProfiles.AddAsync(connectionProfile);
  }

  public async Task UpdateAsync(ConnectionProfile connectionProfile)
  {
    _db.ConnectionProfiles.Update(connectionProfile);
  }

  public async Task DeleteAsync(ConnectionProfile connectionProfile)
  {
    _db.ConnectionProfiles.Remove(connectionProfile);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<ConnectionProfile> GetAllQueryable() => _db.ConnectionProfiles.AsQueryable();
}
