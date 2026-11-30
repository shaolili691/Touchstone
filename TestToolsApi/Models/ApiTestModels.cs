// R3 接口测试（design.md §7）：调试、接口定义、接口用例、场景、报告。
// 协议：HTTP / DNS / DHCP 同级（新建请求时三选一）。请求内容统一存 JSON（RequestJson），形状见 ApiRequestRunner。
// 另含工作台用到的"关注"和项目"应用设置"。

/// <summary>调试：保存在调试集合（模块树 Kind = api-debug）里的一次性请求。</summary>
public class ApiDebug : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int? ModuleId { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>HTTP / DNS / DHCP</summary>
  public string Protocol { get; set; } = ApiCodes.Http;
  /// <summary>HTTP 方法；DNS 为记录类型；DHCP 为报文类型（列表显示用）</summary>
  public string? Method { get; set; }
  /// <summary>HTTP 为 URL；DNS 为"服务器 域名"；DHCP 为目标地址（列表显示用）</summary>
  public string? Path { get; set; }
  public string RequestJson { get; set; } = "{}";
  public int Pos { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>接口定义（基线 api_definition）。</summary>
public class ApiDefinition : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int Num { get; set; }
  public int? ModuleId { get; set; }
  public string Name { get; set; } = string.Empty;
  public string Protocol { get; set; } = ApiCodes.Http;
  public string? Method { get; set; }
  public string? Path { get; set; }
  /// <summary>PROCESSING / DEBUGGING / DONE / DEPRECATED</summary>
  public string Status { get; set; } = ApiCodes.Processing;
  public string? TagsJson { get; set; }
  public string? Description { get; set; }
  public string RequestJson { get; set; } = "{}";
  public bool Deleted { get; set; }
  public DateTime? DeletedAt { get; set; }
  public string? DeletedBy { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>接口用例（基线 api_test_case）：某个接口定义的一组具体参数与断言。</summary>
public class ApiTestCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int Num { get; set; }
  public int DefinitionId { get; set; }
  public string Name { get; set; } = string.Empty;
  public string Priority { get; set; } = "P0";
  public string Status { get; set; } = ApiCodes.Processing;
  public string? TagsJson { get; set; }
  public string RequestJson { get; set; } = "{}";
  /// <summary>PENDING / SUCCESS / ERROR</summary>
  public string LastReportStatus { get; set; } = QaCodes.Pending;
  public int? LastReportId { get; set; }
  public bool Deleted { get; set; }
  public DateTime? DeletedAt { get; set; }
  public string? DeletedBy { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>接口场景（基线 api_scenario）：有序步骤 + 场景变量。</summary>
public class ApiScenario : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int Num { get; set; }
  public int? ModuleId { get; set; }
  public string Name { get; set; } = string.Empty;
  public string Priority { get; set; } = "P0";
  public string Status { get; set; } = ApiCodes.Processing;
  public string? TagsJson { get; set; }
  public string? Description { get; set; }
  /// <summary>[{ "id": "uuid", "type": "API_CASE|API|CUSTOM", "refId": 1, "name": "", "protocol": "HTTP", "request": {..}, "enabled": true }]</summary>
  public string StepsJson { get; set; } = "[]";
  /// <summary>[{ "key": "token", "value": "x" }]</summary>
  public string? VariablesJson { get; set; }
  /// <summary>某一步失败后停止执行后续步骤</summary>
  public bool FailStop { get; set; }
  public int StepCount { get; set; }
  public string LastReportStatus { get; set; } = QaCodes.Pending;
  public int? LastReportId { get; set; }
  public bool Deleted { get; set; }
  public DateTime? DeletedAt { get; set; }
  public string? DeletedBy { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>接口报告：一次用例或场景执行的结果（基线 api_report / api_scenario_report）。</summary>
public class ApiReport : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>API_CASE / SCENARIO</summary>
  public string Type { get; set; } = ApiCodes.ReportCase;
  public int ResourceId { get; set; }
  public int ResourceNum { get; set; }
  /// <summary>SUCCESS / ERROR</summary>
  public string Status { get; set; } = QaCodes.Pending;
  /// <summary>MANUAL / BATCH</summary>
  public string TriggerMode { get; set; } = QaCodes.Manual;
  public DateTime StartTime { get; set; } = DateTime.UtcNow;
  public DateTime? EndTime { get; set; }
  public long DurationMs { get; set; }
  public int StepTotal { get; set; }
  public int StepSuccess { get; set; }
  public int StepError { get; set; }
  public int StepSkipped { get; set; }
  public int AssertionTotal { get; set; }
  public int AssertionPass { get; set; }
  /// <summary>执行时选用的环境（名称快照）</summary>
  public int? EnvironmentId { get; set; }
  public string? EnvironmentName { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class ApiReportStep : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReportId { get; set; }
  public int Sort { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>API_CASE / API / CUSTOM</summary>
  public string StepType { get; set; } = "CUSTOM";
  public string Protocol { get; set; } = ApiCodes.Http;
  /// <summary>SUCCESS / ERROR / SKIPPED</summary>
  public string Status { get; set; } = QaCodes.Pending;
  public long DurationMs { get; set; }
  public string? RequestJson { get; set; }
  public string? ResponseJson { get; set; }
  public string? AssertionsJson { get; set; }
  public string? ExtractedJson { get; set; }
  /// <summary>前后置脚本的输出 [{ level, message, time }]</summary>
  public string? LogsJson { get; set; }
  public string? Error { get; set; }
}

/// <summary>关注（我关注的）：用例、评审、计划、缺陷、接口用例、场景。</summary>
public class QaFollower : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  /// <summary>case / review / plan / bug / apiCase / scenario</summary>
  public string ResourceType { get; set; } = string.Empty;
  public int ResourceId { get; set; }
  public int UserId { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>项目的应用设置（基线 project_application）：Type → Value。</summary>
public class ProjectAppSetting
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string Type { get; set; } = string.Empty;
  public string Value { get; set; } = string.Empty;
}

public static class ApiCodes
{
  public const string Http = "HTTP", Dns = "DNS", Dhcp = "DHCP";
  public static readonly string[] Protocols = { Http, Dns, Dhcp };
  public const string Processing = "PROCESSING", Debugging = "DEBUGGING", Done = "DONE", Deprecated = "DEPRECATED";
  public static readonly string[] Statuses = { Processing, Debugging, Done, Deprecated };
  public const string ReportCase = "API_CASE", ReportScenario = "SCENARIO";
  public const string StepCase = "API_CASE", StepApi = "API", StepCustom = "CUSTOM";
  public const string Skipped = "SKIPPED";
  public const string Batch = "BATCH";
  /// <summary>由测试计划执行触发</summary>
  public const string TestPlan = "TEST_PLAN";
}

/// <summary>应用设置的键与默认值（与基线菜单管理一致的部分）。</summary>
public static class AppSettingKeys
{
  public const string PlanCleanReport = "TEST_PLAN_CLEAN_REPORT", PlanShareReport = "TEST_PLAN_SHARE_REPORT";
  public const string CaseReReview = "CASE_RE_REVIEW";
  public const string ApiUrlRepeatable = "API_URL_REPEATABLE", ApiCleanReport = "API_CLEAN_REPORT", ApiShareReport = "API_SHARE_REPORT", ApiSyncCase = "API_SYNC_CASE";
  public const string WorkstationSyncRule = "WORKSTATION_SYNC_RULE";

  public static readonly Dictionary<string, string> Defaults = new()
  {
    [WorkstationSyncRule] = "false",
    [PlanCleanReport] = "3M",
    [PlanShareReport] = "1D",
    [CaseReReview] = "true",
    [ApiUrlRepeatable] = "false",
    [ApiCleanReport] = "3M",
    [ApiShareReport] = "1D",
    [ApiSyncCase] = "false",
  };

  /// <summary>布尔型设置</summary>
  public static readonly HashSet<string> Switches = new() { WorkstationSyncRule, CaseReReview, ApiUrlRepeatable, ApiSyncCase };

  /// <summary>"3M" / "7D" / "12H" / "1Y" → 时长；不合法返回 null。</summary>
  public static TimeSpan? Duration(string? value)
  {
    if (string.IsNullOrWhiteSpace(value) || value.Length < 2) return null;
    if (!int.TryParse(value[..^1], out var n) || n <= 0 || n > 9999) return null;
    return char.ToUpperInvariant(value[^1]) switch
    {
      'H' => TimeSpan.FromHours(n),
      'D' => TimeSpan.FromDays(n),
      'M' => TimeSpan.FromDays(30.0 * n),
      'Y' => TimeSpan.FromDays(365.0 * n),
      _ => null,
    };
  }
}
