public interface IRequestHistoryEntryRepository
{
  Task<RequestHistoryEntry?> GetByIdAsync(int id);
  Task<List<RequestHistoryEntry>> GetAllAsync();
  Task AddAsync(RequestHistoryEntry requestHistoryEntry);
  Task UpdateAsync(RequestHistoryEntry requestHistoryEntry);
  Task DeleteAsync(RequestHistoryEntry requestHistoryEntry);
  Task SaveAsync();
  public IQueryable<RequestHistoryEntry> GetAllQueryable();
}
