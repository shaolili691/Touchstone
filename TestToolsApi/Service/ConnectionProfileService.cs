using Microsoft.EntityFrameworkCore;

public class ConnectionProfileService : IConnectionProfileService
{
  private readonly IConnectionProfileRepository _repo;

  public ConnectionProfileService(IConnectionProfileRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<ConnectionProfileDto>> GetAllAsync()
  {
    var connectionProfiles = await _repo.GetAllAsync();
    return connectionProfiles.Select(u => new ConnectionProfileDto
    {
      Id = u.Id,
      Name = u.Name,
      Protocol = u.Protocol,
      Host = u.Host,
      Port = u.Port,
      TimeoutMs = u.TimeoutMs,
      TlsOptions = u.TlsOptions,
      AuthConfig = u.AuthConfig,
      Tags = u.Tags,
      OwnerUserId = u.OwnerUserId,
      LastStatus = u.LastStatus,
      LastLatencyMs = u.LastLatencyMs,
      LastCheckedAt = u.LastCheckedAt,
    }).ToList();
  }

  public async Task<ConnectionProfileDto?> GetByIdAsync(int id)
  {
    var connectionProfile = await _repo.GetByIdAsync(id);
    if (connectionProfile == null) return null;
    return new ConnectionProfileDto
    {
      Id = connectionProfile.Id,
      Name = connectionProfile.Name,
      Protocol = connectionProfile.Protocol,
      Host = connectionProfile.Host,
      Port = connectionProfile.Port,
      TimeoutMs = connectionProfile.TimeoutMs,
      TlsOptions = connectionProfile.TlsOptions,
      AuthConfig = connectionProfile.AuthConfig,
      Tags = connectionProfile.Tags,
      OwnerUserId = connectionProfile.OwnerUserId,
      LastStatus = connectionProfile.LastStatus,
      LastLatencyMs = connectionProfile.LastLatencyMs,
      LastCheckedAt = connectionProfile.LastCheckedAt,
    };
  }

  public async Task<int> CreateAsync(ConnectionProfileDto dto)
  {
    var connectionProfile = new ConnectionProfile
    {
      Name = dto.Name,
      Protocol = dto.Protocol,
      Host = dto.Host,
      Port = dto.Port,
      TimeoutMs = dto.TimeoutMs,
      TlsOptions = dto.TlsOptions,
      AuthConfig = dto.AuthConfig,
      Tags = dto.Tags,
      OwnerUserId = dto.OwnerUserId,
      LastStatus = dto.LastStatus,
      LastLatencyMs = dto.LastLatencyMs,
      LastCheckedAt = dto.LastCheckedAt
    };
    await _repo.AddAsync(connectionProfile);
    await _repo.SaveAsync();
    return connectionProfile.Id;
  }

  public async Task UpdateAsync(int id, ConnectionProfileDto dto)
  {
    var connectionProfile = await _repo.GetByIdAsync(id);
    if (connectionProfile == null) throw new Exception("ConnectionProfile not found");
    connectionProfile.Name = dto.Name;
    connectionProfile.Protocol = dto.Protocol;
    connectionProfile.Host = dto.Host;
    connectionProfile.Port = dto.Port;
    connectionProfile.TimeoutMs = dto.TimeoutMs;
    connectionProfile.TlsOptions = dto.TlsOptions;
    connectionProfile.AuthConfig = dto.AuthConfig;
    connectionProfile.Tags = dto.Tags;
    connectionProfile.OwnerUserId = dto.OwnerUserId;
    connectionProfile.LastStatus = dto.LastStatus;
    connectionProfile.LastLatencyMs = dto.LastLatencyMs;
    connectionProfile.LastCheckedAt = dto.LastCheckedAt;
    await _repo.UpdateAsync(connectionProfile);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var connectionProfile = await _repo.GetByIdAsync(id);
    if (connectionProfile == null) throw new KeyNotFoundException($"ConnectionProfile with id {id} not found");
    await _repo.DeleteAsync(connectionProfile);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<ConnectionProfileDto> connectionProfiles, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("name", out var name))
      {
        query = query.Where(d => d.Name.Contains(name));
      }
    }
    query = query.OrderBy(u => u.Id);
    var totalCount = await query.CountAsync();
    var connectionProfiles = await query.Skip(skip).Take(take).Select(u => new ConnectionProfileDto
    {
      Id = u.Id,
      Name = u.Name,
      Protocol = u.Protocol,
      Host = u.Host,
      Port = u.Port,
      TimeoutMs = u.TimeoutMs,
      TlsOptions = u.TlsOptions,
      AuthConfig = u.AuthConfig,
      Tags = u.Tags,
      OwnerUserId = u.OwnerUserId,
      LastStatus = u.LastStatus,
      LastLatencyMs = u.LastLatencyMs,
      LastCheckedAt = u.LastCheckedAt,
    }).ToListAsync();
    return (connectionProfiles, totalCount);
  }
}
