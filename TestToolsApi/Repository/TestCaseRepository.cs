using Microsoft.EntityFrameworkCore;

public class TestCaseRepository : ITestCaseRepository
{
  private readonly AppDbContext _db;

  public TestCaseRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<TestCase?> GetByIdAsync(int id)
  {
    return await _db.TestCases.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<TestCase>> GetAllAsync()
  {
    return await _db.TestCases.ToListAsync();
  }

  public async Task AddAsync(TestCase testCase)
  {
    await _db.TestCases.AddAsync(testCase);
  }

  public async Task UpdateAsync(TestCase testCase)
  {
    _db.TestCases.Update(testCase);
  }

  public async Task DeleteAsync(TestCase testCase)
  {
    _db.TestCases.Remove(testCase);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<TestCase> GetAllQueryable() => _db.TestCases.AsQueryable();
}
