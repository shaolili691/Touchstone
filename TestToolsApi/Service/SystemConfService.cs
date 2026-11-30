public class SystemConfService : ISystemConfService
{
  private readonly ISystemConfRepository _repo;

  public SystemConfService(ISystemConfRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<SystemConfDto>> GetAllAsync()
  {
    var configs = await _repo.GetAllAsync();

    return configs.Select(c => new SystemConfDto
    {
      Id = c.Id,
      Name = c.Name,
      Value = c.Value,
      Description = c.Description,
    }).ToList();
  }

  public async Task<SystemConfDto?> GetByIdAsync(int id)
  {
    var config = await _repo.GetByIdAsync(id);
    if (config == null) return null;

    return new SystemConfDto
    {
      Id = config.Id,
      Name = config.Name,
      Value = config.Value,
      Description = config.Description,
    };
  }

  public async Task<SystemConfDto?> GetByNameAsync(string name)
  {
    var config = await _repo.GetByNameAsync(name);
    if (config == null) return null;

    return new SystemConfDto
    {
      Id = config.Id,
      Name = config.Name,
      Value = config.Value,
      Description = config.Description,
    };
  }

  public async Task UpdateValueAsync(int id, SystemConfDto dto)
  {
    var config = await _repo.GetByIdAsync(id);
    if (config == null) throw new KeyNotFoundException($"SystemConf with id {id} not found");

    // Name is a fixed policy key, only Value/Description are editable.
    config.Value = dto.Value;
    config.Description = dto.Description;

    await _repo.UpdateAsync(config);
    await _repo.SaveAsync();
  }
}
