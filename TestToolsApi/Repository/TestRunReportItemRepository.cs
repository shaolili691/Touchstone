using Microsoft.EntityFrameworkCore;

public class TestRunReportItemRepository : ITestRunReportItemRepository
{
  private readonly AppDbContext _db;

  public TestRunReportItemRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<TestRunReportItem?> GetByIdAsync(int id)
  {
    return await _db.TestRunReportItems.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<TestRunReportItem>> GetAllAsync()
  {
    return await _db.TestRunReportItems.ToListAsync();
  }

  public async Task AddAsync(TestRunReportItem testRunReportItem)
  {
    await _db.TestRunReportItems.AddAsync(testRunReportItem);
  }

  public async Task UpdateAsync(TestRunReportItem testRunReportItem)
  {
    _db.TestRunReportItems.Update(testRunReportItem);
  }

  public async Task DeleteAsync(TestRunReportItem testRunReportItem)
  {
    _db.TestRunReportItems.Remove(testRunReportItem);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<TestRunReportItem> GetAllQueryable() => _db.TestRunReportItems.AsQueryable();
}
