using Microsoft.EntityFrameworkCore;

public class VersionTestCaseService : IVersionTestCaseService
{
  private readonly IVersionTestCaseRepository _repo;

  public VersionTestCaseService(IVersionTestCaseRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<VersionTestCaseDto>> GetAllAsync()
  {
    var versionTestCases = await _repo.GetAllAsync();
    return versionTestCases.Select(u => new VersionTestCaseDto
    {
      Id = u.Id,
      VersionId = u.VersionId,
      TestCaseId = u.TestCaseId,
      SortOrder = u.SortOrder,
      LastRunStatus = u.LastRunStatus,
      LastRunAt = u.LastRunAt,
      TestCaseName = u.TestCase?.Name,
    }).ToList();
  }

  public async Task<VersionTestCaseDto?> GetByIdAsync(int id)
  {
    var versionTestCase = await _repo.GetByIdAsync(id);
    if (versionTestCase == null) return null;
    return new VersionTestCaseDto
    {
      Id = versionTestCase.Id,
      VersionId = versionTestCase.VersionId,
      TestCaseId = versionTestCase.TestCaseId,
      SortOrder = versionTestCase.SortOrder,
      LastRunStatus = versionTestCase.LastRunStatus,
      LastRunAt = versionTestCase.LastRunAt,
      TestCaseName = versionTestCase.TestCase?.Name,
    };
  }

  public async Task<int> CreateAsync(VersionTestCaseDto dto)
  {
    var versionTestCase = new VersionTestCase
    {
      VersionId = dto.VersionId,
      TestCaseId = dto.TestCaseId,
      SortOrder = dto.SortOrder
    };
    await _repo.AddAsync(versionTestCase);
    await _repo.SaveAsync();
    return versionTestCase.Id;
  }

  public async Task UpdateAsync(int id, VersionTestCaseDto dto)
  {
    var versionTestCase = await _repo.GetByIdAsync(id);
    if (versionTestCase == null) throw new Exception("VersionTestCase not found");
    versionTestCase.SortOrder = dto.SortOrder;
    versionTestCase.LastRunStatus = dto.LastRunStatus;
    versionTestCase.LastRunAt = dto.LastRunAt;
    await _repo.UpdateAsync(versionTestCase);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var versionTestCase = await _repo.GetByIdAsync(id);
    if (versionTestCase == null) throw new KeyNotFoundException($"VersionTestCase with id {id} not found");
    await _repo.DeleteAsync(versionTestCase);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<VersionTestCaseDto> versionTestCases, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
  {
    var query = _repo.GetAllQueryable();
    if (filters != null)
    {
      if (filters.TryGetValue("versionId", out var versionIdStr) && int.TryParse(versionIdStr, out var versionId))
      {
        query = query.Where(x => x.VersionId == versionId);
      }
    }
    query = query.OrderBy(x => x.VersionId).ThenBy(x => x.SortOrder).ThenBy(x => x.Id);
    var totalCount = await query.CountAsync();
    var versionTestCases = await query.Skip(skip).Take(take).Select(u => new VersionTestCaseDto
    {
      Id = u.Id,
      VersionId = u.VersionId,
      TestCaseId = u.TestCaseId,
      SortOrder = u.SortOrder,
      LastRunStatus = u.LastRunStatus,
      LastRunAt = u.LastRunAt,
      TestCaseName = u.TestCase != null ? u.TestCase.Name : null,
    }).ToListAsync();
    return (versionTestCases, totalCount);
  }
}
