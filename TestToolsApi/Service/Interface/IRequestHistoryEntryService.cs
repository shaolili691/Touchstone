public interface IRequestHistoryEntryService
{
  Task<List<RequestHistoryEntryDto>> GetAllAsync();
  public Task<(IEnumerable<RequestHistoryEntryDto> requestHistoryEntries, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<RequestHistoryEntryDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(RequestHistoryEntryDto dto);

  Task UpdateAsync(int id, RequestHistoryEntryDto dto);

  Task DeleteAsync(int id);
}
