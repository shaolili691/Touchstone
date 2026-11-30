public interface IVersionService
{
  Task<List<VersionDto>> GetAllAsync();
  public Task<(IEnumerable<VersionDto> versions, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<VersionDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(VersionDto dto);

  Task UpdateAsync(int id, VersionDto dto);

  Task DeleteAsync(int id);
}
