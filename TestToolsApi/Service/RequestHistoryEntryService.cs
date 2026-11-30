using Microsoft.EntityFrameworkCore;

public class RequestHistoryEntryService : IRequestHistoryEntryService
{
  private readonly IRequestHistoryEntryRepository _repo;

  public RequestHistoryEntryService(IRequestHistoryEntryRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<RequestHistoryEntryDto>> GetAllAsync()
  {
    var requestHistoryEntries = await _repo.GetAllAsync();
    return requestHistoryEntries.Select(u => new RequestHistoryEntryDto
    {
      Id = u.Id,
      ConnectionProfileId = u.ConnectionProfileId,
      RequestSnapshot = u.RequestSnapshot,
      ResponseSnapshot = u.ResponseSnapshot,
      SentAt = u.SentAt,
      DurationMs = u.DurationMs,
      Status = u.Status,
      OwnerUserId = u.OwnerUserId,
    }).ToList();
  }

  public async Task<RequestHistoryEntryDto?> GetByIdAsync(int id)
  {
    var requestHistoryEntry = await _repo.GetByIdAsync(id);
    if (requestHistoryEntry == null) return null;
    return new RequestHistoryEntryDto
    {
      Id = requestHistoryEntry.Id,
      ConnectionProfileId = requestHistoryEntry.ConnectionProfileId,
      RequestSnapshot = requestHistoryEntry.RequestSnapshot,
      ResponseSnapshot = requestHistoryEntry.ResponseSnapshot,
      SentAt = requestHistoryEntry.SentAt,
      DurationMs = requestHistoryEntry.DurationMs,
      Status = requestHistoryEntry.Status,
      OwnerUserId = requestHistoryEntry.OwnerUserId,
    };
  }

  public async Task<int> CreateAsync(RequestHistoryEntryDto dto)
  {
    var requestHistoryEntry = new RequestHistoryEntry
    {
      ConnectionProfileId = dto.ConnectionProfileId,
      RequestSnapshot = dto.RequestSnapshot,
      ResponseSnapshot = dto.ResponseSnapshot,
      SentAt = dto.SentAt,
      DurationMs = dto.DurationMs,
      Status = dto.Status,
      OwnerUserId = dto.OwnerUserId
    };
    await _repo.AddAsync(requestHistoryEntry);
    await _repo.SaveAsync();
    return requestHistoryEntry.Id;
  }

  public async Task UpdateAsync(int id, RequestHistoryEntryDto dto)
  {
    var requestHistoryEntry = await _repo.GetByIdAsync(id);
    if (requestHistoryEntry == null) throw new Exception("RequestHistoryEntry not found");
    requestHistoryEntry.ConnectionProfileId = dto.ConnectionProfileId;
    requestHistoryEntry.RequestSnapshot = dto.RequestSnapshot;
    requestHistoryEntry.ResponseSnapshot = dto.ResponseSnapshot;
    requestHistoryEntry.SentAt = dto.SentAt;
    requestHistoryEntry.DurationMs = dto.DurationMs;
    requestHistoryEntry.Status = dto.Status;
    requestHistoryEntry.OwnerUserId = dto.OwnerUserId;
    await _repo.UpdateAsync(requestHistoryEntry);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var requestHistoryEntry = await _repo.GetByIdAsync(id);
    if (requestHistoryEntry == null) throw new KeyNotFoundException($"RequestHistoryEntry with id {id} not found");
    await _repo.DeleteAsync(requestHistoryEntry);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<RequestHistoryEntryDto> requestHistoryEntries, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("connectionProfileId", out var connectionProfileId) && int.TryParse(connectionProfileId, out var parsedId))
      {
        query = query.Where(h => h.ConnectionProfileId == parsedId);
      }
    }
    query = query.OrderByDescending(x => x.SentAt);
    var totalCount = await query.CountAsync();
    var requestHistoryEntries = await query.Skip(skip).Take(take).Select(u => new RequestHistoryEntryDto
    {
      Id = u.Id,
      ConnectionProfileId = u.ConnectionProfileId,
      RequestSnapshot = u.RequestSnapshot,
      ResponseSnapshot = u.ResponseSnapshot,
      SentAt = u.SentAt,
      DurationMs = u.DurationMs,
      Status = u.Status,
      OwnerUserId = u.OwnerUserId,
    }).ToListAsync();
    return (requestHistoryEntries, totalCount);
  }
}
