// 项目管理（2026-11-23，基线 /project-management 的七个横向菜单）：公共脚本、环境、文件、消息、项目模板。

// ---------------- 公共脚本（D19：受限 JavaScript） ----------------

public class CommonScript : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Name { get; set; } = string.Empty;
  public string? Description { get; set; }
  /// <summary>DRAFT 草稿 / PASSED 测试通过（只有测试通过的脚本能被前后置引用）</summary>
  public string Status { get; set; } = ScriptStatuses.Draft;
  public string Type { get; set; } = ScriptRunner.LanguageJavaScript;
  public string? TagsJson { get; set; }
  /// <summary>传递参数 [{ name, value, required, description }]</summary>
  public string? ParamsJson { get; set; }
  public string Script { get; set; } = string.Empty;
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>公共脚本的变更历史（每次保存一个快照，可恢复）。</summary>
public class CommonScriptHistory : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ScriptId { get; set; }
  public int Version { get; set; }
  /// <summary>ADD / UPDATE / RECOVER</summary>
  public string Action { get; set; } = "ADD";
  public string SnapshotJson { get; set; } = "{}";
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public static class ScriptStatuses
{
  public const string Draft = "DRAFT", Passed = "PASSED";
}

// ---------------- 环境 ----------------

/// <summary>
/// 项目环境（基线 environment + environment_blob）。Kind=GLOBAL 的一条是项目的"全局参数"（全局请求头 + 全局变量），
/// 其余是普通环境。配置整体存 JSON（见 EnvironmentConfig）。
/// </summary>
public class ProjectEnvironment : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Kind { get; set; } = EnvironmentKinds.Environment;
  public string Name { get; set; } = string.Empty;
  public string? Description { get; set; }
  public int Pos { get; set; }
  public string ConfigJson { get; set; } = "{}";
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public static class EnvironmentKinds
{
  public const string Global = "GLOBAL", Environment = "ENVIRONMENT";
}

// ---------------- 文件管理 ----------------

/// <summary>项目文件（基线 file_metadata）。模块用 ModuleNode（Kind=file）；Repository 不为空时来自 Git 存储库。</summary>
public class ProjectFile : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int? ModuleId { get; set; }
  /// <summary>文件别名（不含扩展名）</summary>
  public string Name { get; set; } = string.Empty;
  public string OriginalName { get; set; } = string.Empty;
  /// <summary>扩展名（小写，不含点）</summary>
  public string Ext { get; set; } = string.Empty;
  public long Size { get; set; }
  public string StoragePath { get; set; } = string.Empty;
  public string? ContentType { get; set; }
  public string? TagsJson { get; set; }
  public string? Description { get; set; }
  /// <summary>JAR 等接口测试用文件可单独启用 / 禁用</summary>
  public bool Enabled { get; set; } = true;
  public int Version { get; set; } = 1;
  public int? RepositoryId { get; set; }
  public string? Branch { get; set; }
  public string? RepositoryPath { get; set; }
  public string? CommitId { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>文件的历史版本（更换文件 / 从存储库拉取新提交时记一条）。</summary>
public class ProjectFileVersion : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int FileId { get; set; }
  public int Version { get; set; }
  public string OriginalName { get; set; } = string.Empty;
  public long Size { get; set; }
  public string StoragePath { get; set; } = string.Empty;
  public string? CommitId { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>文件存储库（基线 file_module_repository）：GitHub / Gitee / GitLab，按分支 + 路径拉取文件。</summary>
public class FileRepository : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>GITHUB / GITEE / GITLAB</summary>
  public string Platform { get; set; } = "GITHUB";
  public string Url { get; set; } = string.Empty;
  public string? UserName { get; set; }
  public string? Token { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

// ---------------- 消息管理 ----------------

/// <summary>消息机器人（基线 project_robot）。每个项目内置"站内信"和"邮件"两个，其余为 Webhook 机器人。</summary>
public class MessageRobot : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>IN_SITE / MAIL / WE_COM / DING_TALK / LARK / LARK_SUITE / CUSTOM</summary>
  public string Platform { get; set; } = RobotPlatforms.Custom;
  public string? Webhook { get; set; }
  /// <summary>钉钉：CUSTOM 自定义机器人 / ENTERPRISE 企业内部应用</summary>
  public string? DingType { get; set; }
  public string? AppKey { get; set; }
  public string? AppSecret { get; set; }
  public string? Description { get; set; }
  public bool Enabled { get; set; } = true;
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public static class RobotPlatforms
{
  public const string InSite = "IN_SITE", Mail = "MAIL", WeCom = "WE_COM", DingTalk = "DING_TALK", Lark = "LARK", LarkSuite = "LARK_SUITE", Custom = "CUSTOM";
  public static readonly string[] Webhooks = { WeCom, DingTalk, Lark, LarkSuite, Custom };
}

/// <summary>消息设置（基线 message_task + message_task_blob）：某个功能的某个事件，通过某个机器人发给哪些人、用什么模板。</summary>
public class MessageTask : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string TaskType { get; set; } = string.Empty;
  public string Event { get; set; } = string.Empty;
  public int RobotId { get; set; }
  public bool Enabled { get; set; }
  /// <summary>接收人：内置角色（CREATE_USER / FOLLOW_PEOPLE / HANDLE_USER / OPERATOR）或用户 ID 的字符串</summary>
  public string ReceiversJson { get; set; } = "[]";
  public bool UseDefaultTemplate { get; set; } = true;
  public string? Title { get; set; }
  public string? Template { get; set; }
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>站内信（基线 notification）。按接收人查询，跨项目，所以不是项目级实体。</summary>
public class Notification
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReceiverId { get; set; }
  public int? OperatorId { get; set; }
  public string? OperatorName { get; set; }
  public string TaskType { get; set; } = string.Empty;
  public string Event { get; set; } = string.Empty;
  public string ResourceType { get; set; } = string.Empty;
  public int ResourceId { get; set; }
  public string? ResourceName { get; set; }
  public string Title { get; set; } = string.Empty;
  public string Content { get; set; } = string.Empty;
  public bool Read { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

// ---------------- 项目模板 ----------------

/// <summary>组织对某个场景是否启用项目模板（基线组织模板页的"启用项目模板"开关）。启用后各项目维护自己的字段、模板、缺陷工作流。</summary>
public class OrgTemplateSetting
{
  public int Id { get; set; }
  public int OrganizationId { get; set; }
  public string Scene { get; set; } = TemplateScenes.Case;
  public bool ProjectEnabled { get; set; }
}
