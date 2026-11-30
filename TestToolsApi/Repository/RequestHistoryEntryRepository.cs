using Microsoft.EntityFrameworkCore;

public class RequestHistoryEntryRepository : IRequestHistoryEntryRepository
{
  private readonly AppDbContext _db;

  public RequestHistoryEntryRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<RequestHistoryEntry?> GetByIdAsync(int id)
  {
    return await _db.RequestHistoryEntries.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<RequestHistoryEntry>> GetAllAsync()
  {
    return await _db.RequestHistoryEntries.ToListAsync();
  }

  public async Task AddAsync(RequestHistoryEntry requestHistoryEntry)
  {
    await _db.RequestHistoryEntries.AddAsync(requestHistoryEntry);
  }

  public async Task UpdateAsync(RequestHistoryEntry requestHistoryEntry)
  {
    _db.RequestHistoryEntries.Update(requestHistoryEntry);
  }

  public async Task DeleteAsync(RequestHistoryEntry requestHistoryEntry)
  {
    _db.RequestHistoryEntries.Remove(requestHistoryEntry);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<RequestHistoryEntry> GetAllQueryable() => _db.RequestHistoryEntries.AsQueryable();
}
