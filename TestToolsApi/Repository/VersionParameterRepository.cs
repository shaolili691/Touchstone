using Microsoft.EntityFrameworkCore;

public class VersionParameterRepository : IVersionParameterRepository
{
  private readonly AppDbContext _db;

  public VersionParameterRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<VersionParameter?> GetByIdAsync(int id)
  {
    return await _db.VersionParameters.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<VersionParameter>> GetAllAsync()
  {
    return await _db.VersionParameters.ToListAsync();
  }

  public async Task AddAsync(VersionParameter versionParameter)
  {
    await _db.VersionParameters.AddAsync(versionParameter);
  }

  public async Task UpdateAsync(VersionParameter versionParameter)
  {
    _db.VersionParameters.Update(versionParameter);
  }

  public async Task DeleteAsync(VersionParameter versionParameter)
  {
    _db.VersionParameters.Remove(versionParameter);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<VersionParameter> GetAllQueryable() => _db.VersionParameters.AsQueryable();
}
