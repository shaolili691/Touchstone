public interface IVersionTestCaseService
{
  Task<List<VersionTestCaseDto>> GetAllAsync();
  public Task<(IEnumerable<VersionTestCaseDto> versionTestCases, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<VersionTestCaseDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(VersionTestCaseDto dto);

  Task UpdateAsync(int id, VersionTestCaseDto dto);

  Task DeleteAsync(int id);
}
