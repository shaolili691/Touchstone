public interface IConnectionProfileService
{
  Task<List<ConnectionProfileDto>> GetAllAsync();
  public Task<(IEnumerable<ConnectionProfileDto> connectionProfiles, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<ConnectionProfileDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(ConnectionProfileDto dto);

  Task UpdateAsync(int id, ConnectionProfileDto dto);

  Task DeleteAsync(int id);
}
