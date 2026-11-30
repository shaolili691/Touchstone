using Microsoft.EntityFrameworkCore;

public class ScheduledTaskRepository : IScheduledTaskRepository
{
  private readonly AppDbContext _db;

  public ScheduledTaskRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<ScheduledTask?> GetByIdAsync(int id)
  {
    return await _db.ScheduledTasks.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<ScheduledTask>> GetAllAsync()
  {
    return await _db.ScheduledTasks.ToListAsync();
  }

  public async Task AddAsync(ScheduledTask scheduledTask)
  {
    await _db.ScheduledTasks.AddAsync(scheduledTask);
  }

  public async Task UpdateAsync(ScheduledTask scheduledTask)
  {
    _db.ScheduledTasks.Update(scheduledTask);
  }

  public async Task DeleteAsync(ScheduledTask scheduledTask)
  {
    _db.ScheduledTasks.Remove(scheduledTask);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<ScheduledTask> GetAllQueryable() => _db.ScheduledTasks.AsQueryable();
}
