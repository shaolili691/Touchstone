public interface IHeartbeatConfigService
{
  Task<List<HeartbeatConfigDto>> GetAllAsync();
  public Task<(IEnumerable<HeartbeatConfigDto> heartbeatConfigs, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<HeartbeatConfigDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(HeartbeatConfigDto dto);

  Task UpdateAsync(int id, HeartbeatConfigDto dto);

  Task DeleteAsync(int id);
}
