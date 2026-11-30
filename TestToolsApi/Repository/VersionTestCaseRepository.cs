using Microsoft.EntityFrameworkCore;

public class VersionTestCaseRepository : IVersionTestCaseRepository
{
  private readonly AppDbContext _db;

  public VersionTestCaseRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<VersionTestCase?> GetByIdAsync(int id)
  {
    return await _db.VersionTestCases.Include(x => x.TestCase).FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<VersionTestCase>> GetAllAsync()
  {
    return await _db.VersionTestCases.ToListAsync();
  }

  public async Task AddAsync(VersionTestCase versionTestCase)
  {
    await _db.VersionTestCases.AddAsync(versionTestCase);
  }

  public async Task UpdateAsync(VersionTestCase versionTestCase)
  {
    _db.VersionTestCases.Update(versionTestCase);
  }

  public async Task DeleteAsync(VersionTestCase versionTestCase)
  {
    _db.VersionTestCases.Remove(versionTestCase);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<VersionTestCase> GetAllQueryable() => _db.VersionTestCases.Include(x => x.TestCase).AsQueryable();
}
