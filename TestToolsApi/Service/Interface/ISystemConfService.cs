public interface ISystemConfService
{
  Task<List<SystemConfDto>> GetAllAsync();
  Task<SystemConfDto?> GetByIdAsync(int id);
  Task<SystemConfDto?> GetByNameAsync(string name);
  Task UpdateValueAsync(int id, SystemConfDto dto);
}
