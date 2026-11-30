using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 项目管理 › 消息管理 › 机器人列表（基线 robotList，权限 project.message）。
/// 内置"站内信""邮件"两个机器人不可删、不可改名；其余为 Webhook 机器人（企业微信、钉钉、飞书、国际飞书、自定义）。
/// </summary>
[Route("api/v1/projects/{projectId:int}/message-robots")]
[ProjectScope(null, "project.message")]
public class MessageRobotsController : QaControllerBase
{
  private readonly NotificationService _notify;
  public MessageRobotsController(AppDbContext db, NotificationService notify) : base(db) { _notify = notify; }

  public class RobotDto
  {
    public string Name { get; set; } = string.Empty;
    public string Platform { get; set; } = RobotPlatforms.Custom;
    public string? Webhook { get; set; }
    public string? DingType { get; set; }
    public string? AppKey { get; set; }
    public string? AppSecret { get; set; }
    public string? Description { get; set; }
    public bool Enabled { get; set; } = true;
  }
  public class EnableDto { public bool Enabled { get; set; } }

  private static bool Builtin(MessageRobot r) => r.Platform is RobotPlatforms.InSite or RobotPlatforms.Mail;

  [HttpGet]
  public async Task<IActionResult> List()
  {
    await NotificationService.EnsureDefaultsAsync(Db, Db.CurrentProjectId);
    var rows = await Db.MessageRobots.OrderBy(r => r.Id).ToListAsync();
    var names = await DisplayNamesAsync(rows.SelectMany(r => new[] { r.CreatedBy, r.UpdatedBy }));
    return Ok(rows.Select(r => new
    {
      r.Id, r.Name, r.Platform, r.Webhook, r.DingType, r.AppKey, hasSecret = !string.IsNullOrEmpty(r.AppSecret), r.Description, r.Enabled, builtin = Builtin(r),
      createdBy = names(r.CreatedBy), r.CreatedAt, updatedBy = names(r.UpdatedBy), r.UpdatedAt,
    }));
  }

  private IActionResult? Validate(RobotDto d)
  {
    var name = d.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("robot.nameRequired", "Robot name is required.");
    if (!RobotPlatforms.Webhooks.Contains(d.Platform)) return Invalid("robot.invalidPlatform", "Invalid platform.");
    if (d.Platform == RobotPlatforms.DingTalk && d.DingType == "ENTERPRISE")
    {
      if (string.IsNullOrWhiteSpace(d.AppKey)) return Invalid("robot.appKeyRequired", "AppKey is required.");
    }
    if (!Uri.TryCreate(d.Webhook?.Trim(), UriKind.Absolute, out var u) || (u.Scheme != "https" && u.Scheme != "http")) return Invalid("robot.webhookRequired", "A valid webhook URL is required.");
    return null;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] RobotDto dto)
  {
    var err = Validate(dto); if (err != null) return err;
    var r = new MessageRobot
    {
      Name = dto.Name.Trim(), Platform = dto.Platform, Webhook = dto.Webhook!.Trim(), DingType = dto.DingType, AppKey = dto.AppKey, AppSecret = dto.AppSecret,
      Description = dto.Description, Enabled = dto.Enabled, CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
    };
    Db.MessageRobots.Add(r);
    await Db.SaveChangesAsync();
    // 新机器人：每个事件一条消息设置（默认关闭，接收人沿用站内信的）
    var inSite = await Db.MessageRobots.FirstOrDefaultAsync(x => x.Platform == RobotPlatforms.InSite);
    var source = inSite == null ? new() : await Db.MessageTasks.Where(t => t.RobotId == inSite.Id).ToListAsync();
    foreach (var task in MessageCatalog.Groups.SelectMany(g => g.Tasks))
      foreach (var ev in task.Events)
        Db.MessageTasks.Add(new MessageTask
        {
          TaskType = task.TaskType, Event = ev.Event, RobotId = r.Id, Enabled = false, UseDefaultTemplate = true, UpdatedBy = CurrentUser,
          ReceiversJson = source.FirstOrDefault(s => s.TaskType == task.TaskType && s.Event == ev.Event)?.ReceiversJson ?? JsonSerializer.Serialize(ev.DefaultReceivers),
        });
    await Db.SaveChangesAsync();
    return Ok(new { r.Id });
  }

  /// <summary>AppSecret 留空表示不修改。</summary>
  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] RobotDto dto)
  {
    var r = await Db.MessageRobots.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("robot.notFound", "The robot does not exist.");
    if (Builtin(r)) { r.Description = dto.Description; r.UpdatedBy = CurrentUser; r.UpdatedAt = DateTime.UtcNow; await Db.SaveChangesAsync(); return Ok(); }
    var err = Validate(dto); if (err != null) return err;
    r.Name = dto.Name.Trim(); r.Platform = dto.Platform; r.Webhook = dto.Webhook!.Trim(); r.DingType = dto.DingType; r.AppKey = dto.AppKey; r.Description = dto.Description;
    if (!string.IsNullOrEmpty(dto.AppSecret)) r.AppSecret = dto.AppSecret;
    r.UpdatedBy = CurrentUser; r.UpdatedAt = DateTime.UtcNow;
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPut("{id:int}/enable")]
  public async Task<IActionResult> Enable(int id, [FromBody] EnableDto dto)
  {
    var r = await Db.MessageRobots.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("robot.notFound", "The robot does not exist.");
    r.Enabled = dto.Enabled; r.UpdatedBy = CurrentUser; r.UpdatedAt = DateTime.UtcNow;
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var r = await Db.MessageRobots.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("robot.notFound", "The robot does not exist.");
    if (Builtin(r)) return Invalid("robot.builtin", "Built-in robots cannot be deleted.");
    await Db.MessageTasks.Where(t => t.RobotId == id).ExecuteDeleteAsync();
    Db.MessageRobots.Remove(r);
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>发一条测试消息（Webhook 机器人）。</summary>
  [HttpPost("{id:int}/test")]
  [RequirePermission("project.message:update")]
  public async Task<IActionResult> Test(int id)
  {
    var r = await Db.MessageRobots.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("robot.notFound", "The robot does not exist.");
    if (Builtin(r) || string.IsNullOrWhiteSpace(r.Webhook)) return Invalid("robot.builtin", "Only webhook robots can be tested.");
    var (ok, error) = await _notify.SendWebhookAsync(r, "TestTools", "This is a test message from TestTools.", null);
    return ok ? Ok(new { success = true }) : Invalid("robot.sendFailed", error ?? "Sending failed.");
  }
}

/// <summary>
/// 项目管理 › 消息管理 › 消息设置（基线 messageList / messageManagementEdit）。
/// 按"功能 → 通知场景"列出每个事件：接收人（所有机器人共用），每个机器人一个开关和一份模板。
/// </summary>
[Route("api/v1/projects/{projectId:int}/message-tasks")]
[ProjectScope(null, "project.message")]
public class MessageTasksController : QaControllerBase
{
  public MessageTasksController(AppDbContext db) : base(db) { }

  public class ReceiversDto { public string TaskType { get; set; } = string.Empty; public string Event { get; set; } = string.Empty; public List<string> Receivers { get; set; } = new(); }
  public class EnableDto { public string TaskType { get; set; } = string.Empty; public string Event { get; set; } = string.Empty; public int RobotId { get; set; } public bool Enabled { get; set; } }
  public class TemplateDto
  {
    public string TaskType { get; set; } = string.Empty;
    public string Event { get; set; } = string.Empty;
    public int RobotId { get; set; }
    public bool UseDefaultTemplate { get; set; }
    public string? Title { get; set; }
    public string? Template { get; set; }
  }

  private static readonly string[] RoleReceivers = { "CREATE_USER", "FOLLOW_PEOPLE", "HANDLE_USER", "OPERATOR" };

  [HttpGet]
  public async Task<IActionResult> Config()
  {
    await NotificationService.EnsureDefaultsAsync(Db, Db.CurrentProjectId);
    var robots = await Db.MessageRobots.Where(r => r.Enabled).OrderBy(r => r.Id).Select(r => new { r.Id, r.Name, r.Platform }).ToListAsync();
    var tasks = await Db.MessageTasks.ToListAsync();
    var zh = await NotificationService.DefaultLocaleIsChineseAsync(Db);
    var groups = MessageCatalog.Groups.Select(g => new
    {
      type = g.Type,
      tasks = g.Tasks.Select(t => new
      {
        taskType = t.TaskType, variables = t.Variables,
        events = t.Events.Select(e =>
        {
          var rows = tasks.Where(x => x.TaskType == t.TaskType && x.Event == e.Event).ToList();
          var receivers = rows.Select(x => x.ReceiversJson).FirstOrDefault() ?? "[]";
          return new
          {
            @event = e.Event,
            receivers = JsonSerializer.Deserialize<List<string>>(receivers) ?? new(),
            defaultTemplate = MessageCatalog.DefaultTemplate(t.TaskType, e.Event, zh),
            defaultSubject = MessageCatalog.DefaultSubject(t.TaskType, zh),
            robots = rows.Select(x => new { robotId = x.RobotId, x.Enabled, x.UseDefaultTemplate, x.Title, x.Template }),
          };
        }),
      }),
    });
    return Ok(new { robots, groups });
  }

  [HttpPut("receivers")]
  [RequirePermission("project.message:update")]
  public async Task<IActionResult> SaveReceivers([FromBody] ReceiversDto dto)
  {
    if (MessageCatalog.Event(dto.TaskType, dto.Event) == null) return Invalid("message.unknownEvent", "Unknown message event.");
    var members = await ProjectMemberIdsAsync();
    var list = dto.Receivers.Distinct().ToList();
    if (list.Any(r => !RoleReceivers.Contains(r) && !(int.TryParse(r, out var id) && members.Contains(id)))) return Invalid("message.invalidReceiver", "Receivers must be roles or project members.");
    await NotificationService.EnsureDefaultsAsync(Db, Db.CurrentProjectId);
    foreach (var t in await Db.MessageTasks.Where(x => x.TaskType == dto.TaskType && x.Event == dto.Event).ToListAsync())
    { t.ReceiversJson = JsonSerializer.Serialize(list); t.UpdatedBy = CurrentUser; t.UpdatedAt = DateTime.UtcNow; }
    await Db.SaveChangesAsync();
    return Ok();
  }

  private async Task<MessageTask?> RowAsync(string taskType, string ev, int robotId)
  {
    await NotificationService.EnsureDefaultsAsync(Db, Db.CurrentProjectId);
    return await Db.MessageTasks.FirstOrDefaultAsync(x => x.TaskType == taskType && x.Event == ev && x.RobotId == robotId);
  }

  /// <summary>开关某个事件在某个机器人上的通知。没有接收人时不能开启（与基线一致）。</summary>
  [HttpPut("enable")]
  [RequirePermission("project.message:update")]
  public async Task<IActionResult> SetEnabled([FromBody] EnableDto dto)
  {
    var row = await RowAsync(dto.TaskType, dto.Event, dto.RobotId);
    if (row == null) return Missing("message.notFound", "The message setting does not exist.");
    if (dto.Enabled && (JsonSerializer.Deserialize<List<string>>(row.ReceiversJson) ?? new()).Count == 0)
    {
      var robot = await Db.MessageRobots.FirstAsync(r => r.Id == dto.RobotId);
      // Webhook 机器人发到群里，不依赖接收人
      if (robot.Platform is RobotPlatforms.InSite or RobotPlatforms.Mail) return Invalid("message.receiverRequired", "Set the receivers first.");
    }
    row.Enabled = dto.Enabled; row.UpdatedBy = CurrentUser; row.UpdatedAt = DateTime.UtcNow;
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpPut("template")]
  [RequirePermission("project.message:update")]
  public async Task<IActionResult> SaveTemplate([FromBody] TemplateDto dto)
  {
    var row = await RowAsync(dto.TaskType, dto.Event, dto.RobotId);
    if (row == null) return Missing("message.notFound", "The message setting does not exist.");
    if ((dto.Title ?? "").Length > 64) return Invalid("message.titleTooLong", "The title must not exceed 64 characters.");
    if ((dto.Template ?? "").Length > 500) return Invalid("message.contentTooLong", "The content must not exceed 500 characters.");
    if (!dto.UseDefaultTemplate && string.IsNullOrWhiteSpace(dto.Template)) return Invalid("message.contentRequired", "The content is required.");
    row.UseDefaultTemplate = dto.UseDefaultTemplate; row.Title = dto.Title; row.Template = dto.Template; row.UpdatedBy = CurrentUser; row.UpdatedAt = DateTime.UtcNow;
    await Db.SaveChangesAsync();
    return Ok();
  }
}

/// <summary>站内信（当前用户的收件箱，跨项目；顶栏铃铛）。</summary>
[ApiController]
[Authorize]
[Route("api/v1/notifications")]
public class NotificationsController : ControllerBase
{
  private readonly AppDbContext _db;
  public NotificationsController(AppDbContext db) { _db = db; }
  private int Me => int.TryParse(User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var id) ? id : 0;

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] bool unread = false, [FromQuery] int? projectId = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
  {
    var q = _db.Notifications.Where(n => n.ReceiverId == Me);
    if (unread) q = q.Where(n => !n.Read);
    if (projectId != null) q = q.Where(n => n.ProjectId == projectId);
    var total = await q.CountAsync();
    var size = Math.Clamp(pageSize, 1, 100);
    var items = await q.OrderByDescending(n => n.Id).Skip((Math.Max(page, 1) - 1) * size).Take(size).ToListAsync();
    var projects = await _db.Projects.IgnoreQueryFilters().Where(p => items.Select(i => i.ProjectId).Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => new { p.Name, p.OrganizationId });
    return Ok(new
    {
      total, unread = await _db.Notifications.CountAsync(n => n.ReceiverId == Me && !n.Read),
      items = items.Select(n => new
      {
        n.Id, n.ProjectId, projectName = projects.GetValueOrDefault(n.ProjectId)?.Name, organizationId = projects.GetValueOrDefault(n.ProjectId)?.OrganizationId,
        n.OperatorName, n.TaskType, n.Event, n.ResourceType, n.ResourceId, n.ResourceName, n.Title, n.Content, n.Read, n.CreatedAt,
      }),
    });
  }

  [HttpGet("unread-count")]
  public async Task<IActionResult> UnreadCount() => Ok(new { count = await _db.Notifications.CountAsync(n => n.ReceiverId == Me && !n.Read) });

  [HttpPost("{id:int}/read")]
  public async Task<IActionResult> Read(int id)
  {
    var n = await _db.Notifications.FirstOrDefaultAsync(x => x.Id == id && x.ReceiverId == Me);
    if (n == null) return ApiError.NotFound("notification.notFound", "The message does not exist.");
    n.Read = true;
    await _db.SaveChangesAsync();
    return Ok();
  }

  [HttpPost("read-all")]
  public async Task<IActionResult> ReadAll()
  {
    await _db.Notifications.Where(n => n.ReceiverId == Me && !n.Read).ExecuteUpdateAsync(x => x.SetProperty(n => n.Read, true));
    return Ok();
  }
}

/// <summary>系统设置 › 系统参数 › 邮件设置（权限 system.parameter）。密码只写：读取时不返回。</summary>
[ApiController]
[Authorize]
[Route("api/v1/system/mail")]
public class MailSettingsController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;
  public MailSettingsController(AppDbContext db, PlatformAccess access) { _db = db; _access = access; }

  public class MailDto { public string? Host { get; set; } public int? Port { get; set; } public string? Account { get; set; } public string? Password { get; set; } public string? From { get; set; } public bool Ssl { get; set; } public bool Tls { get; set; } public string? Recipient { get; set; } }

  private async Task<IActionResult?> RequireAsync(string action)
  {
    var needed = Permissions.Of("system.parameter", action);
    return await _access.HasSystemAsync(needed) ? null : ApiError.Denied(needed);
  }

  [HttpGet]
  public async Task<IActionResult> Get()
  {
    var denied = await RequireAsync(Permissions.Read); if (denied != null) return denied;
    var s = await SmtpSettings.LoadAsync(_db);
    return Ok(new { host = s.HostValue, port = s.PortValue, account = s.AccountValue, from = s.FromValue, ssl = s.SslValue, tls = s.TlsValue, recipient = s.RecipientValue, hasPassword = !string.IsNullOrEmpty(s.PasswordValue) });
  }

  /// <summary>密码留空表示不修改。</summary>
  [HttpPut]
  public async Task<IActionResult> Save([FromBody] MailDto dto)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    if (string.IsNullOrWhiteSpace(dto.Host)) return ApiError.BadRequest("mail.hostRequired", "The SMTP host is required.");
    if (dto.Port is null or < 1 or > 65535) return ApiError.BadRequest("mail.invalidPort", "The port must be between 1 and 65535.");
    var values = new Dictionary<string, string?>
    {
      [SmtpSettings.Host] = dto.Host.Trim(), [SmtpSettings.Port] = dto.Port.ToString(), [SmtpSettings.Account] = dto.Account?.Trim(), [SmtpSettings.From] = dto.From?.Trim(),
      [SmtpSettings.Ssl] = dto.Ssl ? "true" : "false", [SmtpSettings.Tls] = dto.Tls ? "true" : "false", [SmtpSettings.Recipient] = dto.Recipient?.Trim(),
    };
    if (!string.IsNullOrWhiteSpace(dto.Recipient) && !dto.Recipient.Contains('@')) return ApiError.BadRequest("mail.recipientInvalid", "The test recipient is not a valid address.");
    if (!string.IsNullOrEmpty(dto.Password)) values[SmtpSettings.Password] = dto.Password;
    foreach (var (name, value) in values)
    {
      var row = await _db.SystemConfigs.FirstOrDefaultAsync(c => c.Name == name);
      if (row == null) _db.SystemConfigs.Add(new SystemConf { Name = name, Value = value ?? "", Description = "Mail (SMTP) setting" });
      else row.Value = value ?? "";
    }
    await _db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>测试连接：用表单里的值（密码留空用已保存的）给收件人发一封测试邮件。</summary>
  [HttpPost("test")]
  public async Task<IActionResult> Test([FromBody] MailDto dto)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    if (string.IsNullOrWhiteSpace(dto.Recipient) || !dto.Recipient.Contains('@')) return ApiError.BadRequest("mail.recipientRequired", "Enter a recipient address.");
    var saved = await SmtpSettings.LoadAsync(_db);
    var s = new SmtpSettings
    {
      HostValue = dto.Host?.Trim(), PortValue = dto.Port ?? 25, AccountValue = dto.Account?.Trim(), FromValue = dto.From?.Trim(), SslValue = dto.Ssl, TlsValue = dto.Tls,
      PasswordValue = string.IsNullOrEmpty(dto.Password) ? saved.PasswordValue : dto.Password,
    };
    if (!s.Configured) return ApiError.BadRequest("mail.hostRequired", "The SMTP host and sender are required.");
    try { await s.SendAsync(new[] { dto.Recipient.Trim() }, "TestTools mail test", "This is a test mail from TestTools."); return Ok(new { success = true }); }
    catch (Exception ex) { return ApiError.BadRequest("mail.sendFailed", ex.Message); }
  }
}
