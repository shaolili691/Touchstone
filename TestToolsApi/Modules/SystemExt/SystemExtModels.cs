/// <summary>
/// 系统设置 › 资源池（基线 test_resource_pool）。本版不做远程 Runner：执行仍在主服务内，
/// 资源池决定"谁能用"（应用组织、用途）以及并发数（节点最大并发之和 / K8S 最大并发，单任务并发上限）。
/// </summary>
public class ResourcePool
{
  public int Id { get; set; }
  public string Name { get; set; } = string.Empty;
  public string? Description { get; set; }
  /// <summary>NODE / K8S</summary>
  public string Type { get; set; } = ResourcePoolTypes.Node;
  public bool Enabled { get; set; } = true;
  /// <summary>默认资源池（安装时创建，不可删除、不可停用）。</summary>
  public bool IsDefault { get; set; }
  /// <summary>应用于全部组织（含之后新建的）；否则只给 OrgIdsJson 里的组织。</summary>
  public bool AllOrg { get; set; } = true;
  public string OrgIdsJson { get; set; } = "[]";
  /// <summary>用途：接口测试。</summary>
  public bool ApiTest { get; set; } = true;
  /// <summary>节点 / K8S 配置（JSON，见 ResourcePoolConfig）。</summary>
  public string ConfigJson { get; set; } = "{}";
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public static class ResourcePoolTypes
{
  public const string Node = "NODE", K8s = "K8S";
}

public class ResourcePoolNode
{
  public string Ip { get; set; } = string.Empty;
  public int Port { get; set; } = 8000;
  public int Concurrency { get; set; } = 1;
}

public class ResourcePoolConfig
{
  public List<ResourcePoolNode> Nodes { get; set; } = new();
  /// <summary>单任务最大并发（一次计划 / 批量执行同时跑的条数上限）。</summary>
  public int TaskConcurrency { get; set; } = 3;
  // ---- K8S ----
  public string? ApiUrl { get; set; }
  public string? Token { get; set; }
  public string? Namespace { get; set; }
  public string? DeployName { get; set; }
  public int K8sConcurrency { get; set; } = 1;
}

/// <summary>系统设置 › 插件：上传的协议插件（.dll 或 .zip）。文件存在 ContentRoot/plugins/{Id}/。</summary>
public class PluginPackage
{
  public int Id { get; set; }
  /// <summary>插件提供的协议名（IProtocolPlugin.Protocol），唯一。</summary>
  public string Protocol { get; set; } = string.Empty;
  public string Name { get; set; } = string.Empty;
  public string? Description { get; set; }
  public string Version { get; set; } = string.Empty;
  /// <summary>上传的文件名。</summary>
  public string FileName { get; set; } = string.Empty;
  /// <summary>入口程序集（相对插件目录）。</summary>
  public string EntryAssembly { get; set; } = string.Empty;
  /// <summary>应用场景：API（接口协议）。</summary>
  public string Scenario { get; set; } = "API";
  public bool Enabled { get; set; } = true;
  public bool Global { get; set; } = true;
  public string OrgIdsJson { get; set; } = "[]";
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>系统设置 › 用户 › 邮件邀请：链接里带令牌，受邀人打开后设置姓名与密码完成注册。</summary>
public class UserInvite
{
  public int Id { get; set; }
  public string Token { get; set; } = string.Empty;
  public string Email { get; set; } = string.Empty;
  /// <summary>注册后加入的系统用户组。</summary>
  public string GroupIdsJson { get; set; } = "[]";
  public int InviterId { get; set; }
  public string? InviterName { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public DateTime ExpiresAt { get; set; }
  public DateTime? AcceptedAt { get; set; }
}
