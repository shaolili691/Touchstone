using Microsoft.EntityFrameworkCore;

public class VersionService : IVersionService
{
  private readonly IVersionRepository _repo;

  public VersionService(IVersionRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<VersionDto>> GetAllAsync()
  {
    var versions = await _repo.GetAllAsync();
    return versions.Select(u => new VersionDto
    {
      Id = u.Id,
      Name = u.Name,
      Description = u.Description,
      CreatedAt = u.CreatedAt,
    }).ToList();
  }

  public async Task<VersionDto?> GetByIdAsync(int id)
  {
    var version = await _repo.GetByIdAsync(id);
    if (version == null) return null;
    return new VersionDto
    {
      Id = version.Id,
      Name = version.Name,
      Description = version.Description,
      CreatedAt = version.CreatedAt,
    };
  }

  public async Task<int> CreateAsync(VersionDto dto)
  {
    var version = new Version
    {
      Name = dto.Name,
      Description = dto.Description,
      CreatedAt = DateTime.UtcNow
    };
    await _repo.AddAsync(version);
    await _repo.SaveAsync();
    return version.Id;
  }

  public async Task UpdateAsync(int id, VersionDto dto)
  {
    var version = await _repo.GetByIdAsync(id);
    if (version == null) throw new Exception("Version not found");
    version.Name = dto.Name;
    version.Description = dto.Description;
    await _repo.UpdateAsync(version);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var version = await _repo.GetByIdAsync(id);
    if (version == null) throw new KeyNotFoundException($"Version with id {id} not found");
    await _repo.DeleteAsync(version);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<VersionDto> versions, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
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
    var versions = await query.Skip(skip).Take(take).Select(u => new VersionDto
    {
      Id = u.Id,
      Name = u.Name,
      Description = u.Description,
      CreatedAt = u.CreatedAt,
    }).ToListAsync();
    return (versions, totalCount);
  }
}
