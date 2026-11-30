public interface IScheduledTaskService
{
  Task<List<ScheduledTaskDto>> GetAllAsync();
  public Task<(IEnumerable<ScheduledTaskDto> scheduledTasks, int totalCount)> GetPagedAsync(int skip, int take, Dictionary<string, string>? filters = null);
  Task<ScheduledTaskDto?> GetByIdAsync(int id);

  Task<int> CreateAsync(ScheduledTaskDto dto);

  Task UpdateAsync(int id, ScheduledTaskDto dto);

  Task DeleteAsync(int id);
}
