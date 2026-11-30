public interface IVersionParameterService
{
  Task<List<VersionParameterDto>> GetAllAsync();
  public Task<(IEnumerable<VersionParameterDto> versionParameters, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<VersionParameterDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(VersionParameterDto dto);

  Task UpdateAsync(int id, VersionParameterDto dto);

  Task DeleteAsync(int id);
}
