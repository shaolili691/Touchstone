using Microsoft.EntityFrameworkCore;

public class VersionParameterService : IVersionParameterService
{
  private readonly IVersionParameterRepository _repo;

  public VersionParameterService(IVersionParameterRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<VersionParameterDto>> GetAllAsync()
  {
    var versionParameters = await _repo.GetAllAsync();
    return versionParameters.Select(u => new VersionParameterDto
    {
      Id = u.Id,
      VersionId = u.VersionId,
      Key = u.Key,
      Value = u.Value,
    }).ToList();
  }

  public async Task<VersionParameterDto?> GetByIdAsync(int id)
  {
    var versionParameter = await _repo.GetByIdAsync(id);
    if (versionParameter == null) return null;
    return new VersionParameterDto
    {
      Id = versionParameter.Id,
      VersionId = versionParameter.VersionId,
      Key = versionParameter.Key,
      Value = versionParameter.Value,
    };
  }

  public async Task<int> CreateAsync(VersionParameterDto dto)
  {
    var versionParameter = new VersionParameter
    {
      VersionId = dto.VersionId,
      Key = dto.Key,
      Value = dto.Value
    };
    await _repo.AddAsync(versionParameter);
    await _repo.SaveAsync();
    return versionParameter.Id;
  }

  public async Task UpdateAsync(int id, VersionParameterDto dto)
  {
    var versionParameter = await _repo.GetByIdAsync(id);
    if (versionParameter == null) throw new Exception("VersionParameter not found");
    versionParameter.VersionId = dto.VersionId;
    versionParameter.Key = dto.Key;
    versionParameter.Value = dto.Value;
    await _repo.UpdateAsync(versionParameter);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var versionParameter = await _repo.GetByIdAsync(id);
    if (versionParameter == null) throw new KeyNotFoundException($"VersionParameter with id {id} not found");
    await _repo.DeleteAsync(versionParameter);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<VersionParameterDto> versionParameters, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("versionId", out var versionIdStr) && int.TryParse(versionIdStr, out var versionId))
      {
        query = query.Where(x => x.VersionId == versionId);
      }
    }
    query = query.OrderBy(x => x.Id);
    var totalCount = await query.CountAsync();
    var versionParameters = await query.Skip(skip).Take(take).Select(u => new VersionParameterDto
    {
      Id = u.Id,
      VersionId = u.VersionId,
      Key = u.Key,
      Value = u.Value,
    }).ToListAsync();
    return (versionParameters, totalCount);
  }
}
