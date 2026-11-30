using Microsoft.EntityFrameworkCore;

/// <summary>读取项目的应用设置（菜单管理里的开关与保留时间），没配置过的取默认值。</summary>
public static class ProjectAppSettings
{
  public static async Task<Dictionary<string, string>> AllAsync(AppDbContext db, int projectId)
  {
    var rows = await db.ProjectAppSettings.AsNoTracking().Where(s => s.ProjectId == projectId).ToListAsync();
    var result = new Dictionary<string, string>(AppSettingKeys.Defaults);
    foreach (var r in rows) result[r.Type] = r.Value;
    return result;
  }

  public static async Task<string> GetAsync(AppDbContext db, int projectId, string key) =>
    await db.ProjectAppSettings.AsNoTracking().Where(s => s.ProjectId == projectId && s.Type == key).Select(s => s.Value).FirstOrDefaultAsync()
    ?? AppSettingKeys.Defaults.GetValueOrDefault(key, "");

  public static async Task<bool> IsOnAsync(AppDbContext db, int projectId, string key) =>
    string.Equals(await GetAsync(db, projectId, key), "true", StringComparison.OrdinalIgnoreCase);
}

/// <summary>
/// 按各项目"报告保留时间"清理过期报告（测试计划报告、接口报告），每 6 小时一次。
/// 后台任务没有项目上下文，所以这里绕开全局过滤器、按项目逐个处理。
/// </summary>
public class ReportCleanupService : BackgroundService
{
  private readonly IServiceProvider _sp;
  private readonly ILogger<ReportCleanupService> _log;
  public ReportCleanupService(IServiceProvider sp, ILogger<ReportCleanupService> log) { _sp = sp; _log = log; }

  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken).ContinueWith(_ => { });
    while (!stoppingToken.IsCancellationRequested)
    {
      try { await RunOnceAsync(stoppingToken); }
      catch (Exception ex) when (ex is not OperationCanceledException) { _log.LogWarning(ex, "Report cleanup failed"); }
      await Task.Delay(TimeSpan.FromHours(6), stoppingToken).ContinueWith(_ => { });
    }
  }

  public async Task RunOnceAsync(CancellationToken ct)
  {
    using var scope = _sp.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var projectIds = await db.Projects.Where(p => p.DeletedAt == null).Select(p => p.Id).ToListAsync(ct);
    foreach (var pid in projectIds)
    {
      var settings = await ProjectAppSettings.AllAsync(db, pid);
      var now = DateTime.UtcNow;
      if (AppSettingKeys.Duration(settings[AppSettingKeys.ApiCleanReport]) is { } apiKeep)
      {
        var before = now - apiKeep;
        var ids = await db.ApiReports.IgnoreQueryFilters().Where(r => r.ProjectId == pid && r.CreatedAt < before).Select(r => r.Id).Take(5000).ToListAsync(ct);
        if (ids.Count > 0)
        {
          await db.ApiReportSteps.IgnoreQueryFilters().Where(s => s.ProjectId == pid && ids.Contains(s.ReportId)).ExecuteDeleteAsync(ct);
          await db.ApiReports.IgnoreQueryFilters().Where(r => ids.Contains(r.Id)).ExecuteDeleteAsync(ct);
        }
      }
      if (AppSettingKeys.Duration(settings[AppSettingKeys.PlanCleanReport]) is { } planKeep)
      {
        var before = now - planKeep;
        var ids = await db.TestPlanReports.IgnoreQueryFilters().Where(r => r.ProjectId == pid && r.CreatedAt < before).Select(r => r.Id).Take(5000).ToListAsync(ct);
        if (ids.Count > 0)
        {
          await db.TestPlanReportCases.IgnoreQueryFilters().Where(s => s.ProjectId == pid && ids.Contains(s.ReportId)).ExecuteDeleteAsync(ct);
          await db.ShareLinks.Where(s => s.ResourceType == ShareController.PlanReport && ids.Contains(s.ResourceId)).ExecuteDeleteAsync(ct);
          await db.TestPlanReports.IgnoreQueryFilters().Where(r => ids.Contains(r.Id)).ExecuteDeleteAsync(ct);
        }
      }
    }
  }
}
