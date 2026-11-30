public interface IGlobalParameterRepository
{
  Task<GlobalParameter?> GetByIdAsync(int id);
  Task<List<GlobalParameter>> GetAllAsync();
  Task AddAsync(GlobalParameter globalParameter);
  Task UpdateAsync(GlobalParameter globalParameter);
  Task DeleteAsync(GlobalParameter globalParameter);
  Task SaveAsync();
  public IQueryable<GlobalParameter> GetAllQueryable();
}
