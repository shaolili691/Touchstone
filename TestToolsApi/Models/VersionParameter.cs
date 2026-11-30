public class VersionParameter : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int VersionId { get; set; }
  public string Key { get; set; } = string.Empty;
  public string Value { get; set; } = string.Empty;
  public Version? Version { get; set; }
}
