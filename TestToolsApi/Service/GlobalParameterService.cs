using Microsoft.EntityFrameworkCore;

public class GlobalParameterService : IGlobalParameterService
{
  private readonly IGlobalParameterRepository _repo;

  public GlobalParameterService(IGlobalParameterRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<GlobalParameterDto>> GetAllAsync()
  {
    var globalParameters = await _repo.GetAllAsync();
    return globalParameters.Select(u => new GlobalParameterDto
    {
      Id = u.Id,
      Key = u.Key,
      Value = u.Value,
      Description = u.Description,
    }).ToList();
  }

  public async Task<GlobalParameterDto?> GetByIdAsync(int id)
  {
    var globalParameter = await _repo.GetByIdAsync(id);
    if (globalParameter == null) return null;
    return new GlobalParameterDto
    {
      Id = globalParameter.Id,
      Key = globalParameter.Key,
      Value = globalParameter.Value,
      Description = globalParameter.Description,
    };
  }

  public async Task<int> CreateAsync(GlobalParameterDto dto)
  {
    var globalParameter = new GlobalParameter
    {
      Key = dto.Key,
      Value = dto.Value,
      Description = dto.Description
    };
    await _repo.AddAsync(globalParameter);
    await _repo.SaveAsync();
    return globalParameter.Id;
  }

  public async Task UpdateAsync(int id, GlobalParameterDto dto)
  {
    var globalParameter = await _repo.GetByIdAsync(id);
    if (globalParameter == null) throw new Exception("GlobalParameter not found");
    globalParameter.Key = dto.Key;
    globalParameter.Value = dto.Value;
    globalParameter.Description = dto.Description;
    await _repo.UpdateAsync(globalParameter);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var globalParameter = await _repo.GetByIdAsync(id);
    if (globalParameter == null) throw new KeyNotFoundException($"GlobalParameter with id {id} not found");
    await _repo.DeleteAsync(globalParameter);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<GlobalParameterDto> globalParameters, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("key", out var key))
      {
        query = query.Where(d => d.Key.Contains(key));
      }
    }
    query = query.OrderBy(u => u.Id);
    var totalCount = await query.CountAsync();
    var globalParameters = await query.Skip(skip).Take(take).Select(u => new GlobalParameterDto
    {
      Id = u.Id,
      Key = u.Key,
      Value = u.Value,
      Description = u.Description,
    }).ToListAsync();
    return (globalParameters, totalCount);
  }
}
