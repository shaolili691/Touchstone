using Microsoft.EntityFrameworkCore;

public class GlobalParameterRepository : IGlobalParameterRepository
{
  private readonly AppDbContext _db;

  public GlobalParameterRepository(AppDbContext db)
  {
    _db = db;
  }

  public async Task<GlobalParameter?> GetByIdAsync(int id)
  {
    return await _db.GlobalParameters.FirstOrDefaultAsync(x => x.Id == id);
  }

  public async Task<List<GlobalParameter>> GetAllAsync()
  {
    return await _db.GlobalParameters.ToListAsync();
  }

  public async Task AddAsync(GlobalParameter globalParameter)
  {
    await _db.GlobalParameters.AddAsync(globalParameter);
  }

  public async Task UpdateAsync(GlobalParameter globalParameter)
  {
    _db.GlobalParameters.Update(globalParameter);
  }

  public async Task DeleteAsync(GlobalParameter globalParameter)
  {
    _db.GlobalParameters.Remove(globalParameter);
  }

  public async Task SaveAsync()
  {
    await _db.SaveChangesAsync();
  }

  public IQueryable<GlobalParameter> GetAllQueryable() => _db.GlobalParameters.AsQueryable();
}
