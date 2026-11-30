public class HeartbeatConfigDto
{
  public int? Id { get; set; }
  public int ConnectionProfileId { get; set; }
  public bool Enabled { get; set; } = false;
  public int IntervalSec { get; set; } = 30;
  public string Method { get; set; } = "TCP";
  public int FailThreshold { get; set; } = 3;
}
