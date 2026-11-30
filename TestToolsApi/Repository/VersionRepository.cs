using Microsoft.EntityFrameworkCore;

public class VersionRepository : IVersionRepository
{
  private readonly AppDbContext _db;

  public VersionRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<Version?> GetByIdAsync(int id)
  {
    return await _db.Versions.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<Version>> GetAllAsync()
  {
    return await _db.Versions.ToListAsync();
  }

  public async Task AddAsync(Version version)
  {
    await _db.Versions.AddAsync(version);
  }

  public async Task UpdateAsync(Version version)
  {
    _db.Versions.Update(version);
  }

  public async Task DeleteAsync(Version version)
  {
    _db.Versions.Remove(version);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<Version> GetAllQueryable() => _db.Versions.AsQueryable();
}
