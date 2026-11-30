using Microsoft.EntityFrameworkCore;

public class HeartbeatConfigService : IHeartbeatConfigService
{
  private readonly IHeartbeatConfigRepository _repo;

  public HeartbeatConfigService(IHeartbeatConfigRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<HeartbeatConfigDto>> GetAllAsync()
  {
    var heartbeatConfigs = await _repo.GetAllAsync();
    return heartbeatConfigs.Select(u => new HeartbeatConfigDto
    {
      Id = u.Id,
      ConnectionProfileId = u.ConnectionProfileId,
      Enabled = u.Enabled,
      IntervalSec = u.IntervalSec,
      Method = u.Method,
      FailThreshold = u.FailThreshold,
    }).ToList();
  }

  public async Task<HeartbeatConfigDto?> GetByIdAsync(int id)
  {
    var heartbeatConfig = await _repo.GetByIdAsync(id);
    if (heartbeatConfig == null) return null;
    return new HeartbeatConfigDto
    {
      Id = heartbeatConfig.Id,
      ConnectionProfileId = heartbeatConfig.ConnectionProfileId,
      Enabled = heartbeatConfig.Enabled,
      IntervalSec = heartbeatConfig.IntervalSec,
      Method = heartbeatConfig.Method,
      FailThreshold = heartbeatConfig.FailThreshold,
    };
  }

  public async Task<int> CreateAsync(HeartbeatConfigDto dto)
  {
    var heartbeatConfig = new HeartbeatConfig
    {
      ConnectionProfileId = dto.ConnectionProfileId,
      Enabled = dto.Enabled,
      IntervalSec = dto.IntervalSec,
      Method = dto.Method,
      FailThreshold = dto.FailThreshold
    };
    await _repo.AddAsync(heartbeatConfig);
    await _repo.SaveAsync();
    return heartbeatConfig.Id;
  }

  public async Task UpdateAsync(int id, HeartbeatConfigDto dto)
  {
    var heartbeatConfig = await _repo.GetByIdAsync(id);
    if (heartbeatConfig == null) throw new Exception("HeartbeatConfig not found");
    heartbeatConfig.ConnectionProfileId = dto.ConnectionProfileId;
    heartbeatConfig.Enabled = dto.Enabled;
    heartbeatConfig.IntervalSec = dto.IntervalSec;
    heartbeatConfig.Method = dto.Method;
    heartbeatConfig.FailThreshold = dto.FailThreshold;
    await _repo.UpdateAsync(heartbeatConfig);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var heartbeatConfig = await _repo.GetByIdAsync(id);
    if (heartbeatConfig == null) throw new KeyNotFoundException($"HeartbeatConfig with id {id} not found");
    await _repo.DeleteAsync(heartbeatConfig);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<HeartbeatConfigDto> heartbeatConfigs, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("connectionProfileId", out var connectionProfileId) && int.TryParse(connectionProfileId, out var parsedId))
      {
        query = query.Where(h => h.ConnectionProfileId == parsedId);
      }
    }
    query = query.OrderBy(u => u.Id);
    var totalCount = await query.CountAsync();
    var heartbeatConfigs = await query.Skip(skip).Take(take).Select(u => new HeartbeatConfigDto
    {
      Id = u.Id,
      ConnectionProfileId = u.ConnectionProfileId,
      Enabled = u.Enabled,
      IntervalSec = u.IntervalSec,
      Method = u.Method,
      FailThreshold = u.FailThreshold,
    }).ToListAsync();
    return (heartbeatConfigs, totalCount);
  }
}
