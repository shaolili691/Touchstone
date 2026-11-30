using System.Threading.Channels;

/// <summary>
/// In-process queue that decouples audit log writes from the request thread that
/// triggered them. Registered as a singleton; AuditLogBackgroundService drains it.
/// </summary>
public class AuditLogChannel
{
  private readonly Channel<SystemAuditLog> _channel = Channel.CreateUnbounded<SystemAuditLog>(
    new UnboundedChannelOptions { SingleReader = true, SingleWriter = false });

  public ChannelReader<SystemAuditLog> Reader => _channel.Reader;

  public void Enqueue(SystemAuditLog entry)
  {
    // Unbounded channel — TryWrite never blocks/fails except after completion.
    _channel.Writer.TryWrite(entry);
  }
}
