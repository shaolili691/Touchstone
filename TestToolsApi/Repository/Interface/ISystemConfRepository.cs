public interface ISystemConfRepository
{
  Task<SystemConf?> GetByIdAsync(int id);
  Task<SystemConf?> GetByNameAsync(string name);
  Task<List<SystemConf>> GetAllAsync();
  Task AddAsync(SystemConf config);
  Task UpdateAsync(SystemConf config);
  Task SaveAsync();
}
