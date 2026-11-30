public class AuditLogBackgroundService : BackgroundService
{
  private readonly AuditLogChannel _channel;
  private readonly IServiceScopeFactory _scopeFactory;
  private readonly ILogger<AuditLogBackgroundService> _logger;

  public AuditLogBackgroundService(AuditLogChannel channel, IServiceScopeFactory scopeFactory, ILogger<AuditLogBackgroundService> logger)
  {
    _channel = channel;
    _scopeFactory = scopeFactory;
    _logger = logger;
  }

  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    await foreach (var entry in _channel.Reader.ReadAllAsync(stoppingToken))
    {
      try
      {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.SystemAuditLogs.Add(entry);
        await db.SaveChangesAsync(stoppingToken);
      }
      catch (Exception ex)
      {
        // Audit logging must never take the app down or bubble up to the request
        // that triggered it — it already returned before this runs.
        _logger.LogError(ex, "Failed to persist audit log entry (Operation={Operation}, Module={Module})", entry.Operation, entry.Module);
      }
    }
  }
}
