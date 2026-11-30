public interface IScheduledTaskRepository
{
  Task<ScheduledTask?> GetByIdAsync(int id);
  Task<List<ScheduledTask>> GetAllAsync();
  Task AddAsync(ScheduledTask scheduledTask);
  Task UpdateAsync(ScheduledTask scheduledTask);
  Task DeleteAsync(ScheduledTask scheduledTask);
  Task SaveAsync();
  public IQueryable<ScheduledTask> GetAllQueryable();
}
