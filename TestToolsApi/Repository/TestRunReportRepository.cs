using Microsoft.EntityFrameworkCore;

public class TestRunReportRepository : ITestRunReportRepository
{
  private readonly AppDbContext _db;

  public TestRunReportRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<TestRunReport?> GetByIdAsync(int id)
  {
    return await _db.TestRunReports.Include(x => x.Version).FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<TestRunReport>> GetAllAsync()
  {
    return await _db.TestRunReports.ToListAsync();
  }

  public async Task AddAsync(TestRunReport testRunReport)
  {
    await _db.TestRunReports.AddAsync(testRunReport);
  }

  public async Task UpdateAsync(TestRunReport testRunReport)
  {
    _db.TestRunReports.Update(testRunReport);
  }

  public async Task DeleteAsync(TestRunReport testRunReport)
  {
    _db.TestRunReports.Remove(testRunReport);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<TestRunReport> GetAllQueryable() => _db.TestRunReports.Include(x => x.Version).AsQueryable();
}
