using Microsoft.EntityFrameworkCore;

public class ScheduledTaskService : IScheduledTaskService
{
  private readonly IScheduledTaskRepository _repo;

  public ScheduledTaskService(IScheduledTaskRepository repo)
  {
    _repo = repo;
  }

  public async Task<List<ScheduledTaskDto>> GetAllAsync()
  {
    var scheduledTasks = await _repo.GetAllAsync();
    return scheduledTasks.Select(u => new ScheduledTaskDto
    {
      Id = u.Id,
      Name = u.Name,
      VersionId = u.VersionId,
      CronExpression = u.CronExpression,
      Enabled = u.Enabled,
      FailureNotify = u.FailureNotify,
      LastRunAt = u.LastRunAt,
      NextRunAt = u.NextRunAt,
      CreatedBy = u.CreatedBy,
    }).ToList();
  }

  public async Task<ScheduledTaskDto?> GetByIdAsync(int id)
  {
    var scheduledTask = await _repo.GetByIdAsync(id);
    if (scheduledTask == null) return null;
    return new ScheduledTaskDto
    {
      Id = scheduledTask.Id,
      Name = scheduledTask.Name,
      VersionId = scheduledTask.VersionId,
      CronExpression = scheduledTask.CronExpression,
      Enabled = scheduledTask.Enabled,
      FailureNotify = scheduledTask.FailureNotify,
      LastRunAt = scheduledTask.LastRunAt,
      NextRunAt = scheduledTask.NextRunAt,
      CreatedBy = scheduledTask.CreatedBy,
    };
  }

  public async Task<int> CreateAsync(ScheduledTaskDto dto)
  {
    var scheduledTask = new ScheduledTask
    {
      Name = dto.Name,
      VersionId = dto.VersionId,
      CronExpression = dto.CronExpression,
      Enabled = dto.Enabled,
      FailureNotify = dto.FailureNotify,
      LastRunAt = dto.LastRunAt,
      NextRunAt = dto.NextRunAt,
      CreatedBy = dto.CreatedBy
    };
    await _repo.AddAsync(scheduledTask);
    await _repo.SaveAsync();
    return scheduledTask.Id;
  }

  public async Task UpdateAsync(int id, ScheduledTaskDto dto)
  {
    var scheduledTask = await _repo.GetByIdAsync(id);
    if (scheduledTask == null) throw new Exception("ScheduledTask not found");
    scheduledTask.Name = dto.Name;
    scheduledTask.VersionId = dto.VersionId;
    scheduledTask.CronExpression = dto.CronExpression;
    scheduledTask.Enabled = dto.Enabled;
    scheduledTask.FailureNotify = dto.FailureNotify;
    scheduledTask.LastRunAt = dto.LastRunAt;
    scheduledTask.NextRunAt = dto.NextRunAt;
    scheduledTask.CreatedBy = dto.CreatedBy;
    await _repo.UpdateAsync(scheduledTask);
    await _repo.SaveAsync();
  }

  public async Task DeleteAsync(int id)
  {
    var scheduledTask = await _repo.GetByIdAsync(id);
    if (scheduledTask == null) throw new KeyNotFoundException($"ScheduledTask with id {id} not found");
    await _repo.DeleteAsync(scheduledTask);
    await _repo.SaveAsync();
  }

  public async Task<(IEnumerable<ScheduledTaskDto> scheduledTasks, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null)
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
    var scheduledTasks = await query.Skip(skip).Take(take).Select(u => new ScheduledTaskDto
    {
      Id = u.Id,
      Name = u.Name,
      VersionId = u.VersionId,
      CronExpression = u.CronExpression,
      Enabled = u.Enabled,
      FailureNotify = u.FailureNotify,
      LastRunAt = u.LastRunAt,
      NextRunAt = u.NextRunAt,
      CreatedBy = u.CreatedBy,
    }).ToListAsync();
    return (scheduledTasks, totalCount);
  }
}
