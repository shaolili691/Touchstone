using System.Net;
using System.Net.Mail;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 消息管理的事件目录（与基线 message_task.json 对应，去掉本系统没有的计划执行、缺陷同步、Mock、误报、定时任务、Jenkins）。
/// 每个事件：所属功能分组、默认接收人、可用变量、默认模板（按系统默认语言给中文或英文）。
/// </summary>
public static class MessageCatalog
{
  public record EventDef(string Event, string[] DefaultReceivers);
  public record TaskDef(string TaskType, string ResourceType, EventDef[] Events, string[] Variables);
  public record GroupDef(string Type, TaskDef[] Tasks);

  private static readonly string[] Creator = { "CREATE_USER" };
  private static readonly string[] CreatorFollow = { "CREATE_USER", "FOLLOW_PEOPLE" };
  private static readonly string[] None = Array.Empty<string>();

  public static readonly GroupDef[] Groups =
  {
    new("CASE_MANAGEMENT", new[]
    {
      new TaskDef("FUNCTIONAL_CASE_TASK", "case", new EventDef[]
      {
        new("CREATE", None), new("UPDATE", CreatorFollow), new("DELETE", Creator), new("REVIEW_PASSED", Creator), new("REVIEW_FAIL", Creator),
        new("EXECUTE_PASSED", Creator), new("EXECUTE_FAIL", Creator), new("COMMENT", Creator),
      }, new[] { "OPERATOR", "name", "num", "priority", "module", "reviewStatus", "execResult", "createUser", "updateTime" }),
      new TaskDef("CASE_REVIEW_TASK", "review", new EventDef[] { new("CREATE", None), new("UPDATE", CreatorFollow), new("DELETE", Creator), new("REVIEW_COMPLETED", Creator) },
        new[] { "OPERATOR", "name", "num", "status", "passRate", "createUser", "updateTime" }),
    }),
    new("TEST_PLAN_MANAGEMENT", new[]
    {
      new TaskDef("TEST_PLAN_TASK", "plan", new EventDef[] { new("CREATE", None), new("UPDATE", CreatorFollow), new("DELETE", Creator) },
        new[] { "OPERATOR", "name", "num", "status", "createUser", "updateTime" }),
      new TaskDef("TEST_PLAN_REPORT_TASK", "planReport", new EventDef[] { new("DELETE", Creator) }, new[] { "OPERATOR", "name", "createUser", "updateTime" }),
    }),
    new("BUG_MANAGEMENT", new[]
    {
      new TaskDef("BUG_TASK", "bug", new EventDef[] { new("CREATE", None), new("UPDATE", new[] { "CREATE_USER", "FOLLOW_PEOPLE", "HANDLE_USER" }), new("DELETE", new[] { "CREATE_USER", "HANDLE_USER" }), new("COMMENT", new[] { "CREATE_USER", "HANDLE_USER" }) },
        new[] { "OPERATOR", "name", "num", "status", "handleUser", "createUser", "updateTime" }),
    }),
    new("API_TEST_MANAGEMENT", new[]
    {
      new TaskDef("API_DEFINITION_TASK", "api", new EventDef[]
      {
        new("CREATE", None), new("UPDATE", Creator), new("DELETE", Creator), new("CASE_CREATE", None), new("CASE_UPDATE", Creator), new("CASE_DELETE", Creator),
        new("CASE_EXECUTE_SUCCESSFUL", Creator), new("CASE_EXECUTE_FAILED", Creator),
      }, new[] { "OPERATOR", "name", "num", "method", "path", "createUser", "updateTime" }),
      new TaskDef("API_SCENARIO_TASK", "scenario", new EventDef[]
      {
        new("CREATE", None), new("UPDATE", Creator), new("DELETE", Creator), new("SCENARIO_EXECUTE_SUCCESSFUL", Creator), new("SCENARIO_EXECUTE_FAILED", Creator),
      }, new[] { "OPERATOR", "name", "num", "createUser", "updateTime" }),
      new TaskDef("API_REPORT_TASK", "apiReport", new EventDef[] { new("DELETE", Creator) }, new[] { "OPERATOR", "name", "createUser", "updateTime" }),
    }),
  };

  public static TaskDef? Task(string taskType) => Groups.SelectMany(g => g.Tasks).FirstOrDefault(t => t.TaskType == taskType);
  public static EventDef? Event(string taskType, string ev) => Task(taskType)?.Events.FirstOrDefault(e => e.Event == ev);

  private static readonly Dictionary<string, (string zh, string en)> TaskNames = new()
  {
    ["FUNCTIONAL_CASE_TASK"] = ("功能用例", "functional case"), ["CASE_REVIEW_TASK"] = ("用例评审", "case review"),
    ["TEST_PLAN_TASK"] = ("测试计划", "test plan"), ["TEST_PLAN_REPORT_TASK"] = ("测试计划报告", "test plan report"),
    ["BUG_TASK"] = ("缺陷", "bug"), ["API_DEFINITION_TASK"] = ("接口", "API"), ["API_SCENARIO_TASK"] = ("场景", "scenario"), ["API_REPORT_TASK"] = ("接口报告", "API report"),
  };

  private static readonly Dictionary<string, (string zh, string en)> EventVerbs = new()
  {
    ["CREATE"] = ("创建了{0}", "created the {0}"), ["UPDATE"] = ("更新了{0}", "updated the {0}"), ["DELETE"] = ("删除了{0}", "deleted the {0}"),
    ["COMMENT"] = ("评论了{0}", "commented on the {0}"), ["REVIEW_PASSED"] = ("评审通过了{0}", "passed the review of the {0}"),
    ["REVIEW_FAIL"] = ("评审不通过{0}", "failed the review of the {0}"), ["EXECUTE_PASSED"] = ("执行通过了{0}", "executed and passed the {0}"),
    ["EXECUTE_FAIL"] = ("执行失败了{0}", "executed and failed the {0}"), ["REVIEW_COMPLETED"] = ("完成了{0}", "completed the {0}"),
    ["CASE_CREATE"] = ("创建了接口用例", "created an API case"), ["CASE_UPDATE"] = ("更新了接口用例", "updated an API case"), ["CASE_DELETE"] = ("删除了接口用例", "deleted an API case"),
    ["CASE_EXECUTE_SUCCESSFUL"] = ("执行了接口用例（成功）", "ran an API case (passed)"), ["CASE_EXECUTE_FAILED"] = ("执行了接口用例（失败）", "ran an API case (failed)"),
    ["SCENARIO_EXECUTE_SUCCESSFUL"] = ("执行了场景（成功）", "ran a scenario (passed)"), ["SCENARIO_EXECUTE_FAILED"] = ("执行了场景（失败）", "ran a scenario (failed)"),
  };

  /// <summary>默认模板：${OPERATOR}创建了功能用例：${name}</summary>
  public static string DefaultTemplate(string taskType, string ev, bool zh)
  {
    var (tz, te) = TaskNames.GetValueOrDefault(taskType, (taskType, taskType));
    var (vz, ve) = EventVerbs.GetValueOrDefault(ev, ("{0}", "{0}"));
    return zh ? "${OPERATOR}" + string.Format(vz, tz) + "：${name}" : "${OPERATOR} " + string.Format(ve, te) + ": ${name}";
  }

  public static string DefaultSubject(string taskType, bool zh)
  {
    var (tz, te) = TaskNames.GetValueOrDefault(taskType, (taskType, taskType));
    return zh ? $"{tz}通知" : $"{char.ToUpperInvariant(te[0])}{te[1..]} notification";
  }
}

/// <summary>一次通知的内容：事件、资源与模板变量。</summary>
public record NoticeContext(
  string TaskType, string Event, string ResourceType, int ResourceId, string? Name,
  Dictionary<string, string?> Variables, string? CreateUser, int? HandleUserId, int OperatorId, string OperatorName);

/// <summary>
/// 按项目的消息设置发通知：站内信直接写库；邮件与 Webhook 机器人放到后台发送（失败只记日志，不影响业务请求）。
/// 接收人：CREATE_USER 创建人 / FOLLOW_PEOPLE 关注人 / HANDLE_USER 处理人 / 指定用户 ID；操作人自己不收。
/// </summary>
public class NotificationService
{
  private readonly AppDbContext _db;
  private readonly IHttpClientFactory _http;
  private readonly ILogger<NotificationService> _log;
  public NotificationService(AppDbContext db, IHttpClientFactory http, ILogger<NotificationService> log) { _db = db; _http = http; _log = log; }

  public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

  /// <summary>项目的两个内置机器人（站内信、邮件）与默认消息设置（站内信开启、邮件关闭，接收人取默认）。</summary>
  public static async Task EnsureDefaultsAsync(AppDbContext db, int projectId)
  {
    var robots = await db.MessageRobots.IgnoreQueryFilters().Where(r => r.ProjectId == projectId).ToListAsync();
    var inSite = robots.FirstOrDefault(r => r.Platform == RobotPlatforms.InSite);
    var mail = robots.FirstOrDefault(r => r.Platform == RobotPlatforms.Mail);
    if (inSite == null) { inSite = new MessageRobot { ProjectId = projectId, Platform = RobotPlatforms.InSite, Name = "IN_SITE", Enabled = true, CreatedBy = "system" }; db.MessageRobots.Add(inSite); }
    if (mail == null) { mail = new MessageRobot { ProjectId = projectId, Platform = RobotPlatforms.Mail, Name = "MAIL", Enabled = true, CreatedBy = "system" }; db.MessageRobots.Add(mail); }
    if (db.ChangeTracker.HasChanges()) await db.SaveChangesAsync();
    var existing = (await db.MessageTasks.IgnoreQueryFilters().Where(t => t.ProjectId == projectId).Select(t => new { t.TaskType, t.Event, t.RobotId }).ToListAsync())
      .Select(t => (t.TaskType, t.Event, t.RobotId)).ToHashSet();
    foreach (var task in MessageCatalog.Groups.SelectMany(g => g.Tasks))
      foreach (var ev in task.Events)
        foreach (var robot in new[] { inSite, mail })
          if (!existing.Contains((task.TaskType, ev.Event, robot.Id)))
            db.MessageTasks.Add(new MessageTask
            {
              ProjectId = projectId, TaskType = task.TaskType, Event = ev.Event, RobotId = robot.Id, Enabled = robot.Platform == RobotPlatforms.InSite,
              ReceiversJson = JsonSerializer.Serialize(ev.DefaultReceivers), UseDefaultTemplate = true, UpdatedBy = "system",
            });
    if (db.ChangeTracker.HasChanges()) await db.SaveChangesAsync();
  }

  public static async Task<bool> DefaultLocaleIsChineseAsync(AppDbContext db) =>
    (await db.SystemConfigs.Where(c => c.Name == PlatformConst.DefaultLocaleConfig).Select(c => c.Value).FirstOrDefaultAsync() ?? "en-US").StartsWith("zh", StringComparison.OrdinalIgnoreCase);

  public static string Render(string template, Dictionary<string, string?> vars) =>
    Regex.Replace(template ?? "", @"\$\{([A-Za-z_][A-Za-z0-9_]*)\}", m => vars.TryGetValue(m.Groups[1].Value, out var v) ? v ?? "" : m.Value);

  public async Task NotifyAsync(int projectId, NoticeContext ctx)
  {
    try
    {
      await EnsureDefaultsAsync(_db, projectId);
      var tasks = await _db.MessageTasks.IgnoreQueryFilters().Where(t => t.ProjectId == projectId && t.TaskType == ctx.TaskType && t.Event == ctx.Event && t.Enabled).ToListAsync();
      if (tasks.Count == 0) return;
      var robotIds = tasks.Select(t => t.RobotId).ToList();
      var robots = await _db.MessageRobots.IgnoreQueryFilters().Where(r => robotIds.Contains(r.Id) && r.Enabled).ToDictionaryAsync(r => r.Id);
      var zh = await DefaultLocaleIsChineseAsync(_db);
      var vars = new Dictionary<string, string?>(ctx.Variables) { ["OPERATOR"] = ctx.OperatorName, ["name"] = ctx.Name, ["updateTime"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") };
      foreach (var task in tasks)
      {
        if (!robots.TryGetValue(task.RobotId, out var robot)) continue;
        var receivers = await ReceiversAsync(projectId, task.ReceiversJson, ctx);
        var content = Render(task.UseDefaultTemplate || string.IsNullOrWhiteSpace(task.Template) ? MessageCatalog.DefaultTemplate(ctx.TaskType, ctx.Event, zh) : task.Template!, vars);
        var subject = Render(task.UseDefaultTemplate || string.IsNullOrWhiteSpace(task.Title) ? MessageCatalog.DefaultSubject(ctx.TaskType, zh) : task.Title!, vars);
        switch (robot.Platform)
        {
          case RobotPlatforms.InSite:
            foreach (var uid in receivers)
              _db.Notifications.Add(new Notification
              {
                ProjectId = projectId, ReceiverId = uid, OperatorId = ctx.OperatorId, OperatorName = ctx.OperatorName, TaskType = ctx.TaskType, Event = ctx.Event,
                ResourceType = ctx.ResourceType, ResourceId = ctx.ResourceId, ResourceName = ctx.Name, Title = subject, Content = content,
              });
            await _db.SaveChangesAsync();
            break;
          case RobotPlatforms.Mail:
            var emails = await _db.Users.Where(u => receivers.Contains(u.Id) && u.Email != null && u.Email != "").Select(u => u.Email!).ToListAsync();
            if (emails.Count > 0) { var smtp = await SmtpSettings.LoadAsync(_db); if (smtp.Configured) _ = Task.Run(() => SendMailAsync(smtp, emails, subject, content)); }
            break;
          default:
            if (!string.IsNullOrWhiteSpace(robot.Webhook)) { var r = robot; _ = Task.Run(() => SendWebhookAsync(r, subject, content, ctx)); }
            break;
        }
      }
    }
    catch (Exception ex) { _log.LogWarning(ex, "Notification for {Task}/{Event} failed", ctx.TaskType, ctx.Event); }
  }

  private async Task<HashSet<int>> ReceiversAsync(int projectId, string receiversJson, NoticeContext ctx)
  {
    var ids = new HashSet<int>();
    List<string> items;
    try { items = JsonSerializer.Deserialize<List<string>>(receiversJson) ?? new(); } catch (JsonException) { items = new(); }
    foreach (var item in items)
    {
      switch (item)
      {
        case "CREATE_USER":
          if (!string.IsNullOrEmpty(ctx.CreateUser)) { var u = await _db.Users.Where(x => x.Username == ctx.CreateUser).Select(x => (int?)x.Id).FirstOrDefaultAsync(); if (u != null) ids.Add(u.Value); }
          break;
        case "FOLLOW_PEOPLE":
          foreach (var u in await _db.QaFollowers.IgnoreQueryFilters().Where(f => f.ProjectId == projectId && f.ResourceType == ctx.ResourceType && f.ResourceId == ctx.ResourceId).Select(f => f.UserId).ToListAsync()) ids.Add(u);
          break;
        case "HANDLE_USER":
          if (ctx.HandleUserId != null) ids.Add(ctx.HandleUserId.Value);
          break;
        case "OPERATOR":
          ids.Add(ctx.OperatorId);
          break;
        default:
          if (int.TryParse(item, out var id)) ids.Add(id);
          break;
      }
    }
    // 只发给项目成员；操作人自己不收（OPERATOR 显式选中时除外）
    var members = (await _db.UserGroupMembers.Where(m => m.Scope == Scopes.Project && m.ScopeId == projectId).Select(m => m.UserId).Distinct().ToListAsync()).ToHashSet();
    ids.IntersectWith(members);
    if (!items.Contains("OPERATOR")) ids.Remove(ctx.OperatorId);
    return ids;
  }

  private async Task SendMailAsync(SmtpSettings smtp, List<string> to, string subject, string content)
  {
    try { await smtp.SendAsync(to, subject, content); }
    catch (Exception ex) { _log.LogWarning(ex, "Mail notification failed"); }
  }

  /// <summary>按平台拼消息体（企业微信 / 钉钉 / 飞书为文本消息；自定义为通用 JSON）。</summary>
  public static object WebhookPayload(string platform, string subject, string content, NoticeContext? ctx) => platform switch
  {
    RobotPlatforms.WeCom => new { msgtype = "text", text = new { content = $"{subject}\n{content}" } },
    RobotPlatforms.DingTalk => new { msgtype = "text", text = new { content = $"{subject}\n{content}" } },
    RobotPlatforms.Lark or RobotPlatforms.LarkSuite => new { msg_type = "text", content = new { text = $"{subject}\n{content}" } },
    _ => new { title = subject, content, taskType = ctx?.TaskType, @event = ctx?.Event, resourceType = ctx?.ResourceType, resourceId = ctx?.ResourceId, name = ctx?.Name, @operator = ctx?.OperatorName },
  };

  public async Task<(bool ok, string? error)> SendWebhookAsync(MessageRobot robot, string subject, string content, NoticeContext? ctx)
  {
    try
    {
      using var client = _http.CreateClient("webhook");
      client.Timeout = TimeSpan.FromSeconds(10);
      var body = new StringContent(JsonSerializer.Serialize(WebhookPayload(robot.Platform, subject, content, ctx), Json), Encoding.UTF8, "application/json");
      using var resp = await client.PostAsync(robot.Webhook, body);
      if (!resp.IsSuccessStatusCode) return (false, $"{(int)resp.StatusCode} {resp.ReasonPhrase}");
      return (true, null);
    }
    catch (Exception ex) { _log.LogWarning(ex, "Webhook notification to robot {Robot} failed", robot.Id); return (false, ex.Message); }
  }
}

/// <summary>
/// 系统设置 › 系统参数 › 邮件设置（SystemConf：smtp.*），与基线一致分 SSL（连接即加密，常见端口 465）与 TLS（STARTTLS，常见端口 587）。
/// 两个都关时，服务器支持 STARTTLS 就用、否则明文。用 MailKit 发信（System.Net.Mail 不支持 465 的隐式 SSL）。
/// </summary>
public class SmtpSettings
{
  public const string Host = "smtp.host", Port = "smtp.port", Account = "smtp.account", Password = "smtp.password", From = "smtp.from", Ssl = "smtp.ssl",
    Tls = "smtp.tls", Recipient = "smtp.recipient";
  public static readonly string[] Keys = { Host, Port, Account, Password, From, Ssl, Tls, Recipient };

  public string? HostValue { get; set; }
  public int PortValue { get; set; } = 25;
  public string? AccountValue { get; set; }
  public string? PasswordValue { get; set; }
  public string? FromValue { get; set; }
  public bool SslValue { get; set; }
  public bool TlsValue { get; set; }
  public string? RecipientValue { get; set; }
  public bool Configured => !string.IsNullOrWhiteSpace(HostValue) && !string.IsNullOrWhiteSpace(FromValue ?? AccountValue);

  public static async Task<SmtpSettings> LoadAsync(AppDbContext db)
  {
    var map = await db.SystemConfigs.Where(c => Keys.Contains(c.Name)).ToDictionaryAsync(c => c.Name, c => c.Value);
    return new SmtpSettings
    {
      HostValue = map.GetValueOrDefault(Host), PortValue = int.TryParse(map.GetValueOrDefault(Port), out var p) && p > 0 ? p : 25,
      AccountValue = map.GetValueOrDefault(Account), PasswordValue = map.GetValueOrDefault(Password), FromValue = map.GetValueOrDefault(From),
      SslValue = map.GetValueOrDefault(Ssl) == "true", TlsValue = map.GetValueOrDefault(Tls) == "true", RecipientValue = map.GetValueOrDefault(Recipient),
    };
  }

  public async Task SendAsync(IEnumerable<string> to, string subject, string body, bool html = false, CancellationToken ct = default)
  {
    var msg = new MimeKit.MimeMessage();
    var from = string.IsNullOrWhiteSpace(FromValue) ? AccountValue! : FromValue;
    msg.From.Add(MimeKit.MailboxAddress.Parse(from));
    foreach (var t in to) msg.To.Add(MimeKit.MailboxAddress.Parse(t));
    msg.Subject = subject;
    msg.Body = new MimeKit.TextPart(html ? "html" : "plain") { Text = body };
    using var client = new MailKit.Net.Smtp.SmtpClient { Timeout = 15000 };
    var security = SslValue ? MailKit.Security.SecureSocketOptions.SslOnConnect
      : TlsValue ? MailKit.Security.SecureSocketOptions.StartTls
      : MailKit.Security.SecureSocketOptions.StartTlsWhenAvailable;
    await client.ConnectAsync(HostValue, PortValue, security, ct);
    if (!string.IsNullOrWhiteSpace(AccountValue)) await client.AuthenticateAsync(AccountValue, PasswordValue ?? "", ct);
    await client.SendAsync(msg, ct);
    await client.DisconnectAsync(true, ct);
  }
}
