public interface IGlobalParameterService
{
  Task<List<GlobalParameterDto>> GetAllAsync();
  public Task<(IEnumerable<GlobalParameterDto> globalParameters, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<GlobalParameterDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(GlobalParameterDto dto);

  Task UpdateAsync(int id, GlobalParameterDto dto);

  Task DeleteAsync(int id);
}
