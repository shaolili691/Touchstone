public class SendRequestDto
{
  public int? ConnectionProfileId { get; set; }
  public ProbeRequest Request { get; set; } = new();
}
