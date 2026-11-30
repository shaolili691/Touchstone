public class HeartbeatConfig : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ConnectionProfileId { get; set; }
  public bool Enabled { get; set; } = false;
  public int IntervalSec { get; set; } = 30;
  public string Method { get; set; } = "TCP";
  public int FailThreshold { get; set; } = 3;
  public ConnectionProfile? ConnectionProfile { get; set; }
}
