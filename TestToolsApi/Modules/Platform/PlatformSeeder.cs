using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 安装时的初始数据，启动时执行、可重复执行（design.md §5.1.6）：
/// 内置用户组及默认权限、系统参数默认值、默认组织与默认项目、初始管理员。
/// 结构是全新的，这里不做任何旧数据转换。
/// </summary>
public static class PlatformSeeder
{
  public static void Run(AppDbContext db, IConfiguration config)
  {
    SeedGroups(db);
    AlignGroupPermissions(db);
    GrantNewResources(db);
    SeedSystemConfig(db);
    ResourcePools.Seed(db);
    SeedDefaultOrganization(db);
    SeedInitialAdmin(db, config);
  }

  private static void SeedGroups(AppDbContext db)
  {
    foreach (var (code, scope, name) in BuiltinGroups.All)
    {
      if (db.UserGroups.Any(g => g.Code == code)) continue;
      var group = new UserGroup { Code = code, Scope = scope, Name = name, IsBuiltin = true };
      db.UserGroups.Add(group);
      db.SaveChanges();
      // 管理员组的权限由代码判定为"全部"，不落库；其它内置组写入默认权限，之后可在界面上调整
      foreach (var permission in Permissions.BuiltinDefaults(code))
        db.UserGroupPermissions.Add(new UserGroupPermission { GroupId = group.Id, Permission = permission });
      db.SaveChanges();
    }
  }

  /// <summary>
  /// 权限点清单改名或删减后，库里残留的旧权限点没有意义：自定义组直接删掉无效项；
  /// 内置组只要出现无效项就整体重置为当前默认值（旧命名整体不保留，design.md §6.3）。
  /// </summary>
  private static void AlignGroupPermissions(AppDbContext db)
  {
    var groups = db.UserGroups.ToList();
    var stored = db.UserGroupPermissions.ToList();
    foreach (var g in groups)
    {
      var rows = stored.Where(p => p.GroupId == g.Id).ToList();
      var invalid = rows.Where(p => !Permissions.IsValid(g.Scope, p.Permission)).ToList();
      if (invalid.Count == 0) continue;
      if (g.IsBuiltin && g.Code != null && !BuiltinGroups.IsAdmin(g.Code))
      {
        db.UserGroupPermissions.RemoveRange(rows);
        foreach (var permission in Permissions.BuiltinDefaults(g.Code))
          db.UserGroupPermissions.Add(new UserGroupPermission { GroupId = g.Id, Permission = permission });
      }
      else db.UserGroupPermissions.RemoveRange(invalid);
    }
    db.SaveChanges();
  }

  /// <summary>
  /// 后来新增的权限资源：内置非管理员组按默认值补上一次（用 SystemConf 记下已补过，之后界面上的调整不会被覆盖）。
  /// </summary>
  private static readonly string[] AddedResources = { "project.script" };

  private static void GrantNewResources(AppDbContext db)
  {
    foreach (var resource in AddedResources)
    {
      var flag = $"permission.granted.{resource}";
      if (db.SystemConfigs.Any(c => c.Name == flag)) continue;
      foreach (var g in db.UserGroups.Where(g => g.IsBuiltin && g.Code != null).ToList())
      {
        if (BuiltinGroups.IsAdmin(g.Code)) continue;
        var existing = db.UserGroupPermissions.Where(p => p.GroupId == g.Id).Select(p => p.Permission).ToHashSet();
        foreach (var permission in Permissions.BuiltinDefaults(g.Code!).Where(p => p.StartsWith(resource + ":") && !existing.Contains(p)))
          db.UserGroupPermissions.Add(new UserGroupPermission { GroupId = g.Id, Permission = permission });
      }
      db.SystemConfigs.Add(new SystemConf { Name = flag, Value = "1", Description = "Built-in groups were given the default permissions of a resource added later." });
      db.SaveChanges();
    }
  }

  private static void SeedSystemConfig(AppDbContext db)
  {
    var defaults = new (string Name, string Value, string Description)[]
    {
      (PlatformConst.DefaultLocaleConfig, PlatformConst.FallbackLocale, "System default language (BCP 47, e.g. en-US, zh-CN). Used when a user has not chosen a language and the browser language is not supported."),
      (PasswordPolicy.ConfigNames.Complexity, "weak", "Password complexity requirement: weak (no extra rule) or strong (must contain upper/lower case letters and digits)"),
      (PasswordPolicy.ConfigNames.Length, "6", "Minimum password length"),
      (PasswordPolicy.ConfigNames.Cycle, "90", "Number of days before a password is considered expired"),
      (PasswordPolicy.ConfigNames.Verify, "no", "Whether a new password must differ from the previous one: yes or no"),
      (PasswordPolicy.ConfigNames.Retry, "3", "Number of consecutive failed login attempts allowed before the account is locked"),
    };
    foreach (var (name, value, description) in defaults.Concat(SystemSettingKeys.Defaults))
      if (!db.SystemConfigs.Any(c => c.Name == name))
        db.SystemConfigs.Add(new SystemConf { Name = name, Value = value, Description = description });
    db.SaveChanges();
  }

  private static void SeedDefaultOrganization(AppDbContext db)
  {
    var organization = db.Organizations.FirstOrDefault(w => w.IsDefault);
    if (organization == null)
    {
      organization = new Organization { Name = "Default", IsDefault = true, CreatedBy = "system" };
      db.Organizations.Add(organization);
      db.SaveChanges();
    }
    if (!db.Projects.Any(p => p.IsDefault && p.OrganizationId == organization.Id))
    {
      db.Projects.Add(new Project { OrganizationId = organization.Id, Name = "Default", IsDefault = true, CreatedBy = "system" });
      db.SaveChanges();
    }
  }

  /// <summary>库里一个用户都没有时，用配置里的 InitialAdmin 创建第一个系统管理员。</summary>
  private static void SeedInitialAdmin(AppDbContext db, IConfiguration config)
  {
    if (db.Users.Any()) return;
    var username = config["InitialAdmin:Username"];
    var password = config["InitialAdmin:Password"];
    if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password)) return;

    // 与登录约定一致：存 BCrypt(SHA-256(明文))
    var digest = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(password))).ToLowerInvariant();
    var admin = new AppUser { Username = username, Name = "Administrator", PasswordHash = BCrypt.Net.BCrypt.HashPassword(digest), IsActive = true };
    db.Users.Add(admin);
    db.SaveChanges();
    var adminGroupId = db.UserGroups.Where(g => g.Code == BuiltinGroups.SystemAdmin).Select(g => g.Id).First();
    db.UserGroupMembers.Add(new UserGroupMember { UserId = admin.Id, GroupId = adminGroupId, Scope = Scopes.System, ScopeId = 0 });
    db.SaveChanges();
  }
}

/// <summary>定期彻底清除保留期已满的待删除项目与组织（design.md §5.1.4）。</summary>
public class PlatformPurgeService : BackgroundService
{
  private readonly IServiceScopeFactory _scopes;
  private readonly ILogger<PlatformPurgeService> _logger;

  public PlatformPurgeService(IServiceScopeFactory scopes, ILogger<PlatformPurgeService> logger) { _scopes = scopes; _logger = logger; }

  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    while (!stoppingToken.IsCancellationRequested)
    {
      try
      {
        using var scope = _scopes.CreateScope();
        var purged = await PurgeExpiredAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>(), DateTime.UtcNow, stoppingToken);
        if (purged > 0) _logger.LogInformation("Purged {Count} expired project(s).", purged);
      }
      catch (Exception ex) when (ex is not OperationCanceledException)
      {
        _logger.LogError(ex, "Purging expired organizations/projects failed.");
      }
      try { await Task.Delay(TimeSpan.FromHours(6), stoppingToken); } catch (OperationCanceledException) { }
    }
  }

  /// <summary>清除在 now 之前已满保留期的项目（含所属组织已满保留期的项目）及其全部数据。返回清除的项目数。</summary>
  public static async Task<int> PurgeExpiredAsync(AppDbContext db, DateTime now, CancellationToken ct = default)
  {
    var cutoff = now.AddDays(-PlatformConst.PurgeAfterDays);
    var expiredOrganizationIds = await db.Organizations.Where(w => w.DeletedAt != null && w.DeletedAt < cutoff && !w.IsDefault).Select(w => w.Id).ToListAsync(ct);
    var projectIds = await db.Projects
      .Where(p => !p.IsDefault && ((p.DeletedAt != null && p.DeletedAt < cutoff) || expiredOrganizationIds.Contains(p.OrganizationId)))
      .Select(p => p.Id).ToListAsync(ct);

    foreach (var pid in projectIds)
    {
      // 先删引用别人的，再删被引用的
      await Purge<TestRunReportItem>(db, pid, ct);
      await Purge<TestRunReport>(db, pid, ct);
      await Purge<ScheduledTask>(db, pid, ct);
      await Purge<VersionTestCase>(db, pid, ct);
      await Purge<VersionParameter>(db, pid, ct);
      await Purge<Version>(db, pid, ct);
      await Purge<RequestHistoryEntry>(db, pid, ct);
      await Purge<TestCase>(db, pid, ct);
      await Purge<HeartbeatConfig>(db, pid, ct);
      await Purge<ConnectionProfile>(db, pid, ct);
      await Purge<GlobalParameter>(db, pid, ct);
      await Purge<QaAttachment>(db, pid, ct); // 文件本身留在存储目录，由运维按项目目录清理
      await Purge<QaFieldValue>(db, pid, ct);
      await Purge<PlanCollection>(db, pid, ct);
      await db.ShareLinks.Where(s => s.ProjectId == pid).ExecuteDeleteAsync(ct);
      await Purge<TestPlanReportCase>(db, pid, ct);
      await Purge<TestPlanReport>(db, pid, ct);
      await Purge<PlanCaseExecution>(db, pid, ct);
      await Purge<PlanFunctionalCase>(db, pid, ct);
      await Purge<TestPlan>(db, pid, ct);
      await Purge<BugCase>(db, pid, ct);
      await Purge<Bug>(db, pid, ct);
      await Purge<CaseReviewHistory>(db, pid, ct);
      await Purge<CaseReviewItemUser>(db, pid, ct);
      await Purge<CaseReviewItem>(db, pid, ct);
      await Purge<CaseReviewUser>(db, pid, ct);
      await Purge<CaseReview>(db, pid, ct);
      await Purge<CaseStep>(db, pid, ct);
      await Purge<QaComment>(db, pid, ct);
      await Purge<OperationHistory>(db, pid, ct);
      await Purge<FunctionalCase>(db, pid, ct);
      await Purge<ModuleNode>(db, pid, ct);
      await db.UserGroupMembers.Where(x => x.Scope == Scopes.Project && x.ScopeId == pid).ExecuteDeleteAsync(ct);
      await PurgeGroups(db, Scopes.Project, pid, ct);
      await db.Projects.Where(x => x.Id == pid).ExecuteDeleteAsync(ct);
    }
    foreach (var wid in expiredOrganizationIds)
    {
      await db.UserGroupMembers.Where(x => x.Scope == Scopes.Organization && x.ScopeId == wid).ExecuteDeleteAsync(ct);
      await PurgeGroups(db, Scopes.Organization, wid, ct);
      await db.Organizations.Where(x => x.Id == wid).ExecuteDeleteAsync(ct);
    }
    return projectIds.Count;
  }

  private static Task<int> Purge<T>(AppDbContext db, int projectId, CancellationToken ct) where T : class, IProjectScoped =>
    db.Set<T>().IgnoreQueryFilters().Where(x => x.ProjectId == projectId).ExecuteDeleteAsync(ct);

  /// <summary>在该组织/项目里创建的自定义用户组随之删除。</summary>
  private static async Task PurgeGroups(AppDbContext db, string scope, int ownerId, CancellationToken ct)
  {
    var groupIds = await db.UserGroups.Where(g => g.Scope == scope && g.OwnerId == ownerId).Select(g => g.Id).ToListAsync(ct);
    if (groupIds.Count == 0) return;
    await db.UserGroupPermissions.Where(p => groupIds.Contains(p.GroupId)).ExecuteDeleteAsync(ct);
    await db.UserGroups.Where(g => groupIds.Contains(g.Id)).ExecuteDeleteAsync(ct);
  }
}
