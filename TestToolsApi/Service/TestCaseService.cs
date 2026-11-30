using Microsoft.EntityFrameworkCore;

public class TestCaseService : ITestCaseService
{
  private readonly ITestCaseRepository _repo;

  public TestCaseService(ITestCaseRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<TestCaseDto>> GetAllAsync()
  {
    var testCases = await _repo.GetAllAsync();
    return testCases.Select(u => new TestCaseDto
    {
      Id = u.Id,
      Name = u.Name,
      ConnectionProfileId = u.ConnectionProfileId,
      Protocol = u.Protocol,
      RequestSpec = u.RequestSpec,
      ProtocolRequestSnapshot = u.ProtocolRequestSnapshot,
      Assertions = u.Assertions,
      ExtractRules = u.ExtractRules,
      Tags = u.Tags,
      OwnerUserId = u.OwnerUserId,
      CreatedAt = u.CreatedAt,
      UpdatedAt = u.UpdatedAt,
      LastRunStatus = u.LastRunStatus,
      LastRunAt = u.LastRunAt,
    }).ToList();
  }

  public async Task<TestCaseDto?> GetByIdAsync(int id)
  {
    var testCase = await _repo.GetByIdAsync(id);
    if (testCase == null) return null;
    return new TestCaseDto
    {
      Id = testCase.Id,
      Name = testCase.Name,
      ConnectionProfileId = testCase.ConnectionProfileId,
      Protocol = testCase.Protocol,
      RequestSpec = testCase.RequestSpec,
      ProtocolRequestSnapshot = testCase.ProtocolRequestSnapshot,
      Assertions = testCase.Assertions,
      ExtractRules = testCase.ExtractRules,
      Tags = testCase.Tags,
      OwnerUserId = testCase.OwnerUserId,
      CreatedAt = testCase.CreatedAt,
      UpdatedAt = testCase.UpdatedAt,
      LastRunStatus = testCase.LastRunStatus,
      LastRunAt = testCase.LastRunAt,
    };
  }

  public async Task<int> CreateAsync(TestCaseDto dto)
  {
    var testCase = new TestCase
    {
      Name = dto.Name,
      ConnectionProfileId = dto.ConnectionProfileId,
      Protocol = dto.Protocol,
      RequestSpec = dto.RequestSpec,
      ProtocolRequestSnapshot = dto.ProtocolRequestSnapshot,
      Assertions = dto.Assertions,
      ExtractRules = dto.ExtractRules,
      Tags = dto.Tags,
      OwnerUserId = dto.OwnerUserId,
      CreatedAt = DateTime.UtcNow,
      UpdatedAt = DateTime.UtcNow,
      LastRunStatus = dto.LastRunStatus,
      LastRunAt = dto.LastRunAt
    };
    await _repo.AddAsync(testCase);
    await _repo.SaveAsync();
    return testCase.Id;
  }

  public async Task UpdateAsync(int id, TestCaseDto dto)
  {
    var testCase = await _repo.GetByIdAsync(id);
    if (testCase == null) throw new Exception("TestCase not found");
    testCase.Name = dto.Name;
    testCase.ConnectionProfileId = dto.ConnectionProfileId;
    testCase.Protocol = dto.Protocol;
    testCase.RequestSpec = dto.RequestSpec;
    testCase.ProtocolRequestSnapshot = dto.ProtocolRequestSnapshot;
    testCase.Assertions = dto.Assertions;
    testCase.ExtractRules = dto.ExtractRules;
    testCase.Tags = dto.Tags;
    testCase.OwnerUserId = dto.OwnerUserId;
    testCase.UpdatedAt = DateTime.UtcNow;
    testCase.LastRunStatus = dto.LastRunStatus;
    testCase.LastRunAt = dto.LastRunAt;
    await _repo.UpdateAsync(testCase);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var testCase = await _repo.GetByIdAsync(id);
    if (testCase == null) throw new KeyNotFoundException($"TestCase with id {id} not found");
    await _repo.DeleteAsync(testCase);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<TestCaseDto> testCases, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("name", out var name))
      {
        query = query.Where(d => d.Name.Contains(name));
      }
      if (filters.TryGetValue("protocol", out var protocolFilter)) query = query.Where(d => d.Protocol == protocolFilter);
      if (filters.TryGetValue("connectionProfileId", out var connectionProfileId) && int.TryParse(connectionProfileId, out var parsedId))
      {
        query = query.Where(d => d.ConnectionProfileId == parsedId);
      }
    }
    query = query.OrderBy(u => u.Id);
    var totalCount = await query.CountAsync();
    var testCases = await query.Skip(skip).Take(take).Select(u => new TestCaseDto
    {
      Id = u.Id,
      Name = u.Name,
      ConnectionProfileId = u.ConnectionProfileId,
      Protocol = u.Protocol,
      RequestSpec = u.RequestSpec,
      ProtocolRequestSnapshot = u.ProtocolRequestSnapshot,
      Assertions = u.Assertions,
      ExtractRules = u.ExtractRules,
      Tags = u.Tags,
      OwnerUserId = u.OwnerUserId,
      CreatedAt = u.CreatedAt,
      UpdatedAt = u.UpdatedAt,
      LastRunStatus = u.LastRunStatus,
      LastRunAt = u.LastRunAt,
    }).ToListAsync();
    return (testCases, totalCount);
  }
}
