// 平台域：组织、项目、用户组与权限点、个人偏好（design.md §5.1）

/// <summary>属于某个项目的数据。实现该接口的实体由 AppDbContext 自动按当前项目过滤、新增时自动写入项目。</summary>
public interface IProjectScoped
{
  int ProjectId { get; set; }
}

public class Organization
{
  public int Id { get; set; }
  public string Name { get; set; } = string.Empty;
  public string? Description { get; set; }
  public bool Enabled { get; set; } = true;
  /// <summary>安装时自动创建的默认组织，不可删除。</summary>
  public bool IsDefault { get; set; }
  /// <summary>非空表示"待删除"，保留期满后由后台任务彻底清除。</summary>
  public DateTime? DeletedAt { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Project
{
  public int Id { get; set; }
  public int OrganizationId { get; set; }
  public string Name { get; set; } = string.Empty;
  public string? Description { get; set; }
  public bool Enabled { get; set; } = true;
  public bool IsDefault { get; set; }
  /// <summary>启用的功能模块，逗号分隔：case,plan,bug,api。</summary>
  public string EnabledModules { get; set; } = ProjectModules.AllCsv;
  /// <summary>资源池（基线 allResourcePool / resourcePoolIds）：true = 组织可用的全部资源池；false = 只用 ResourcePoolIdsJson 里的。</summary>
  public bool AllResourcePools { get; set; } = true;
  public string? ResourcePoolIdsJson { get; set; }
  public DateTime? DeletedAt { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>用户组：权限给用户组，不直接给人（design.md §5.1.8）。</summary>
public class UserGroup
{
  public int Id { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>内置组的稳定代码（如 project_admin），前端据此显示多语言名称；自定义组为空。</summary>
  public string? Code { get; set; }
  /// <summary>System / Organization / Project：决定能勾选哪些权限点、能在哪一级被分配。</summary>
  public string Scope { get; set; } = Scopes.Project;
  public bool IsBuiltin { get; set; }
  /// <summary>空 = 全局可用（在系统设置里创建）；非空 = 只在这个组织或项目里可用（在那里创建的自定义组）。</summary>
  public int? OwnerId { get; set; }
  public string? Description { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class UserGroupPermission
{
  public int Id { get; set; }
  public int GroupId { get; set; }
  /// <summary>权限点，格式 "资源:操作"，取值见 Permissions.Catalog。</summary>
  public string Permission { get; set; } = string.Empty;
}

/// <summary>用户在"系统 / 某组织 / 某项目"里属于某个用户组。成员身份 = 在那里至少属于一个用户组。</summary>
public class UserGroupMember
{
  public int Id { get; set; }
  public int UserId { get; set; }
  public int GroupId { get; set; }
  public string Scope { get; set; } = Scopes.Project;
  /// <summary>组织 ID 或项目 ID；系统级为 0。</summary>
  public int ScopeId { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class UserPreference
{
  public int Id { get; set; }
  public int UserId { get; set; }
  public string? Locale { get; set; }
  public string? TimeZone { get; set; }
  public int? LastOrganizationId { get; set; }
  public int? LastProjectId { get; set; }
  /// <summary>每个组织里上次使用的项目：{"组织ID": 项目ID}。</summary>
  public string? LastProjectsJson { get; set; }
  /// <summary>工作台首页的卡片布局：[{ "key": "PROJECT_VIEW", "fullScreen": true, "projectIds": [1], "selectAll": false }]</summary>
  public string? WorkbenchLayoutJson { get; set; }
}

public static class Scopes
{
  public const string System = "System";
  public const string Organization = "Organization";
  public const string Project = "Project";
  public static readonly string[] All = { System, Organization, Project };
}

public static class BuiltinGroups
{
  public const string SystemAdmin = "system_admin";
  public const string SystemMember = "system_member";
  public const string OrganizationAdmin = "organization_admin";
  public const string OrganizationMember = "organization_member";
  public const string ProjectAdmin = "project_admin";
  public const string ProjectMember = "project_member";
  public const string ProjectViewer = "project_viewer";

  /// <summary>管理员组固定拥有本作用域的全部权限点，权限不可编辑。</summary>
  public static bool IsAdmin(string? code) => code is SystemAdmin or OrganizationAdmin or ProjectAdmin;

  public static readonly (string Code, string Scope, string Name)[] All =
  {
    (SystemAdmin, Scopes.System, "System administrator"),
    (SystemMember, Scopes.System, "System member"),
    (OrganizationAdmin, Scopes.Organization, "Organization administrator"),
    (OrganizationMember, Scopes.Organization, "Organization member"),
    (ProjectAdmin, Scopes.Project, "Project administrator"),
    (ProjectMember, Scopes.Project, "Project member"),
    (ProjectViewer, Scopes.Project, "Read-only member"),
  };
}

public static class ProjectModules
{
  public const string Case = "case";
  public const string Plan = "plan";
  public const string Bug = "bug";
  public const string Api = "api";
  public const string Workbench = "workbench";
  /// <summary>顺序即左侧菜单与"应用设置"里的顺序。</summary>
  public static readonly string[] All = { Workbench, Plan, Case, Api, Bug };
  public const string AllCsv = "workbench,plan,case,api,bug";

  public static string Normalize(IEnumerable<string>? modules) =>
    modules == null ? AllCsv : string.Join(",", All.Where(m => modules.Contains(m)));

  public static string[] Parse(string? csv) =>
    (csv ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}

public static class PlatformConst
{
  /// <summary>待删除的组织/项目保留天数，期满彻底清除。</summary>
  public const int PurgeAfterDays = 30;
  public const string DefaultLocaleConfig = "default_locale";
  public const string FallbackLocale = "en-US";
}
