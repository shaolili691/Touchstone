public class SystemConfDto
{
  public int? Id { get; set; }   // Create 时可为空，Update/List 时有值
  public string Name { get; set; } = string.Empty;
  public string Value { get; set; } = string.Empty;
  public string? Description { get; set; }
}
