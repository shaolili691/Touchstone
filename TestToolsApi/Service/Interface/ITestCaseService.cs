public interface ITestCaseService
{
  Task<List<TestCaseDto>> GetAllAsync();
  public Task<(IEnumerable<TestCaseDto> testCases, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<TestCaseDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(TestCaseDto dto);

  Task UpdateAsync(int id, TestCaseDto dto);

  Task DeleteAsync(int id);
}
