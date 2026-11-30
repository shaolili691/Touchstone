using System.Text.Json;
using Microsoft.EntityFrameworkCore;

/// <summary>环境配置（ProjectEnvironment.ConfigJson）。全局参数（Kind=GLOBAL）只用 Variables 和 Headers。</summary>
public class EnvConfig
{
  public List<EnvVariable> Variables { get; set; } = new();
  /// <summary>请求头：全局参数里是全局请求头；普通环境里对所有 HTTP 请求生效</summary>
  public List<ApiRequestRunner.KeyValueItem> Headers { get; set; } = new();
  public List<EnvHttp> Http { get; set; } = new();
  public List<EnvHost> Hosts { get; set; } = new();
  public List<EnvProcessor> PreProcessors { get; set; } = new();
  public List<EnvProcessor> PostProcessors { get; set; } = new();
  public List<AssertionRule> Assertions { get; set; } = new();
}

public class EnvVariable
{
  public string Key { get; set; } = string.Empty;
  public string? Value { get; set; }
  public bool Enabled { get; set; } = true;
  public string? Description { get; set; }
  public List<string>? Tags { get; set; }
}

/// <summary>HTTP 配置（基线环境的 HTTP 页签）：域名 + 启用条件（无 / 模块 / 路径）+ 该域名专用请求头。</summary>
public class EnvHttp
{
  public string? Id { get; set; }
  public string Protocol { get; set; } = "http";
  /// <summary>域名（可带端口和基础路径），例如 api.example.com:8080/v1</summary>
  public string Host { get; set; } = string.Empty;
  /// <summary>NONE / MODULE / PATH</summary>
  public string Condition { get; set; } = "NONE";
  public List<int>? ModuleIds { get; set; }
  public string? Path { get; set; }
  public List<ApiRequestRunner.KeyValueItem>? Headers { get; set; }
  public string? Description { get; set; }
}

public class EnvHost
{
  public string Ip { get; set; } = string.Empty;
  public string Domain { get; set; } = string.Empty;
  public bool Enabled { get; set; } = true;
  public string? Description { get; set; }
}

/// <summary>前后置处理器（环境与单个请求共用）：SCRIPT 脚本（内联或引用公共脚本）/ WAIT 等待。</summary>
public class EnvProcessor
{
  public string? Id { get; set; }
  public string Type { get; set; } = "SCRIPT";
  public string? Name { get; set; }
  public bool Enabled { get; set; } = true;
  /// <summary>INLINE / COMMON</summary>
  public string Source { get; set; } = "INLINE";
  public string? Script { get; set; }
  public int? CommonScriptId { get; set; }
  public List<ApiRequestRunner.KeyValueItem>? Params { get; set; }
  public int? WaitMs { get; set; }
}

public static class EnvironmentService
{
  public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

  public static EnvConfig Parse(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return new();
    try { return JsonSerializer.Deserialize<EnvConfig>(json, Json) ?? new(); } catch (JsonException) { return new(); }
  }

  public static string Serialize(EnvConfig c) => JsonSerializer.Serialize(c, Json);

  /// <summary>
  /// 项目的全局参数（一条 Kind=GLOBAL 的记录）。第一次用到时创建，并把旧的"全局参数"表（v1 GlobalParameters）里的键值带过来。
  /// </summary>
  public static async Task<ProjectEnvironment> EnsureGlobalAsync(AppDbContext db, string? user = null)
  {
    var g = await db.ProjectEnvironments.FirstOrDefaultAsync(e => e.Kind == EnvironmentKinds.Global);
    if (g != null) return g;
    var legacy = await db.GlobalParameters.AsNoTracking().ToListAsync();
    var config = new EnvConfig
    {
      Variables = legacy.GroupBy(p => p.Key).Select(grp => new EnvVariable { Key = grp.Key, Value = grp.First().Value, Enabled = true }).ToList(),
    };
    g = new ProjectEnvironment { Kind = EnvironmentKinds.Global, Name = "GLOBAL", ConfigJson = Serialize(config), CreatedBy = user ?? "system" };
    db.ProjectEnvironments.Add(g);
    await db.SaveChangesAsync();
    return g;
  }
}
