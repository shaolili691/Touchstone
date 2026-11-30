using Microsoft.EntityFrameworkCore;

/// <summary>
/// 系统参数 › 数据清理（基线 memoryCleanup）：每天 00:00（服务器本地时间）以及启动后一分钟执行一次。
/// - 日志：删除早于"保留时间"（cleanup.log_keep，如 6M）的操作日志；
/// - 变更历史：每个资源只保留最近 N 条（cleanup.history_count，0 表示不保留）。
/// </summary>
public class AuditLogRetentionService : BackgroundService
{
  private readonly IServiceScopeFactory _scopeFactory;
  private readonly ILogger<AuditLogRetentionService> _logger;

  public AuditLogRetentionService(IServiceScopeFactory scopeFactory, ILogger<AuditLogRetentionService> logger)
  {
    _scopeFactory = scopeFactory;
    _logger = logger;
  }

  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    var delay = TimeSpan.FromMinutes(1);
    while (!stoppingToken.IsCancellationRequested)
    {
      try { await Task.Delay(delay, stoppingToken); } catch (TaskCanceledException) { return; }
      try { await RunOnceAsync(_scopeFactory, _logger, stoppingToken); }
      catch (Exception ex) { _logger.LogError(ex, "Data cleanup failed"); }
      var now = DateTime.Now;
      delay = now.Date.AddDays(1) - now;
    }
  }

  public static async Task<(int Logs, int Histories)> RunOnceAsync(IServiceScopeFactory scopeFactory, ILogger? logger, CancellationToken ct)
  {
    using var scope = scopeFactory.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var keep = await SystemSettings.GetAsync(db, SystemSettingKeys.LogKeep, ct);
    var cutoff = SystemSettings.CutoffOf(keep, DateTime.UtcNow);
    var logs = await db.SystemAuditLogs.Where(l => l.LogTime < cutoff).ExecuteDeleteAsync(ct);

    var count = int.TryParse(await SystemSettings.GetAsync(db, SystemSettingKeys.HistoryCount, ct), out var c) && c >= 0 ? c : SystemSettingKeys.DefaultHistoryCount;
    var histories = 0;
    // 变更历史跨项目清理：绕开项目过滤
    var groups = await db.OperationHistories.IgnoreQueryFilters()
      .GroupBy(h => new { h.ResourceType, h.ResourceId }).Where(g => g.Count() > count)
      .Select(g => new { g.Key.ResourceType, g.Key.ResourceId }).ToListAsync(ct);
    foreach (var g in groups)
    {
      var keepIds = await db.OperationHistories.IgnoreQueryFilters().Where(h => h.ResourceType == g.ResourceType && h.ResourceId == g.ResourceId)
        .OrderByDescending(h => h.CreatedAt).ThenByDescending(h => h.Id).Take(count).Select(h => h.Id).ToListAsync(ct);
      histories += await db.OperationHistories.IgnoreQueryFilters()
        .Where(h => h.ResourceType == g.ResourceType && h.ResourceId == g.ResourceId && !keepIds.Contains(h.Id)).ExecuteDeleteAsync(ct);
    }
    if (logs + histories > 0) logger?.LogInformation("Data cleanup removed {Logs} logs (kept {Keep}) and {Histories} change-history rows (kept {Count} per resource)", logs, keep, histories, count);
    return (logs, histories);
  }
}
