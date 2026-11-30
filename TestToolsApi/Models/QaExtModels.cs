// R2-b：模板与自定义字段、缺陷状态流、附件、测试集、分享链接（design.md §5.2 / §5.3 / §5.5 / §8）。

/// <summary>组织级自定义字段（基线 custom_field）。Scene：case / bug。</summary>
public class CustomField
{
  public int Id { get; set; }
  public int OrganizationId { get; set; }
  /// <summary>项目模板：属于该项目（组织为该场景启用了项目模板）；空 = 组织级</summary>
  public int? ProjectId { get; set; }
  /// <summary>项目副本对应的组织字段（启用项目模板时复制，用于迁移字段值）</summary>
  public int? SourceId { get; set; }
  public string Scene { get; set; } = TemplateScenes.Case;
  public string Name { get; set; } = string.Empty;
  /// <summary>见 FieldTypes</summary>
  public string Type { get; set; } = FieldTypes.Input;
  /// <summary>选项 JSON 数组：[{ "value": "a", "text": "A" }]（选择类字段）</summary>
  public string? OptionsJson { get; set; }
  public string? Remark { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>组织级模板（基线 template）：一组自定义字段及其必填、默认值。每个场景有且只有一个默认模板。</summary>
public class QaTemplate
{
  public int Id { get; set; }
  public int OrganizationId { get; set; }
  public int? ProjectId { get; set; }
  public int? SourceId { get; set; }
  public string Scene { get; set; } = TemplateScenes.Case;
  public string Name { get; set; } = string.Empty;
  public string? Description { get; set; }
  public bool IsDefault { get; set; }
  /// <summary>安装时创建的默认模板，不可删除。</summary>
  public bool Internal { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class QaTemplateField
{
  public int Id { get; set; }
  public int TemplateId { get; set; }
  public int FieldId { get; set; }
  public bool Required { get; set; }
  /// <summary>默认值 JSON（字符串、数字或数组）</summary>
  public string? DefaultValue { get; set; }
  public int Pos { get; set; }
}

/// <summary>用例 / 缺陷的自定义字段值（基线 functional_case_custom_field / bug_custom_field）。Value 为 JSON。</summary>
public class QaFieldValue : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string ResourceType { get; set; } = string.Empty;
  public int ResourceId { get; set; }
  public int FieldId { get; set; }
  public string? Value { get; set; }
}

/// <summary>组织的缺陷状态（基线模板工作流里的状态项）。内置状态的显示名按代码翻译；自定义状态用 Name。</summary>
public class BugStatusDef
{
  public int Id { get; set; }
  public int OrganizationId { get; set; }
  public int? ProjectId { get; set; }
  public string Code { get; set; } = string.Empty;
  public string? Name { get; set; }
  public int Pos { get; set; }
  public bool Internal { get; set; }
  /// <summary>终态（已关闭、已拒绝之类）：不算"未关闭缺陷"，不进待办。</summary>
  public bool IsEnd { get; set; }
}

/// <summary>状态流：From 可流转到 To。</summary>
public class BugStatusFlow
{
  public int Id { get; set; }
  public int OrganizationId { get; set; }
  public int? ProjectId { get; set; }
  public string FromCode { get; set; } = string.Empty;
  public string ToCode { get; set; } = string.Empty;
}

/// <summary>附件（用例、缺陷共用）。文件保存在 FileStorage:Root 下。</summary>
public class QaAttachment : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string ResourceType { get; set; } = string.Empty;
  public int ResourceId { get; set; }
  public string FileName { get; set; } = string.Empty;
  public long Size { get; set; }
  public string? ContentType { get; set; }
  /// <summary>相对存储根目录的路径</summary>
  public string StoragePath { get; set; } = string.Empty;
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>测试集（基线 test_plan_collection）：在计划内给用例分组并决定执行顺序。</summary>
public class PlanCollection : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int PlanId { get; set; }
  /// <summary>测试点类型：FUNCTIONAL 功能用例 / API 接口用例 / SCENARIO 场景用例（基线测试规划的三个分支）</summary>
  public string Type { get; set; } = PlanCaseTypes.Functional;
  public string Name { get; set; } = string.Empty;
  public int Pos { get; set; }
  // 运行配置（接口 / 场景测试点）：Extended = 继承所属类型的配置
  public bool Extended { get; set; } = true;
  public int? EnvironmentId { get; set; }
  /// <summary>SERIAL 串行 / PARALLEL 并行</summary>
  public string ExecuteMethod { get; set; } = PlanRunConfig.Serial;
  public bool StopOnFail { get; set; }
  public bool RetryOnFail { get; set; }
  public int RetryTimes { get; set; } = 1;
  public int RetryInterval { get; set; } = 1000;
  /// <summary>资源池；空 = 项目组织可用的默认资源池。</summary>
  public int? ResourcePoolId { get; set; }
}

public static class PlanCaseTypes
{
  public const string Functional = "FUNCTIONAL", Api = "API", Scenario = "SCENARIO";
  public static readonly string[] All = { Functional, Api, Scenario };
}

/// <summary>接口 / 场景分支的运行配置（TestPlan.RunConfigJson 里按类型存一份，测试点可继承）。</summary>
public class PlanRunConfig
{
  public const string Serial = "SERIAL", Parallel = "PARALLEL";
  public int? EnvironmentId { get; set; }
  public string ExecuteMethod { get; set; } = Serial;
  public bool StopOnFail { get; set; }
  public bool RetryOnFail { get; set; }
  public int RetryTimes { get; set; } = 1;
  public int RetryInterval { get; set; } = 1000;
  public int? ResourcePoolId { get; set; }
}

/// <summary>计划内的接口用例（基线 test_plan_api_case）。"允许关联重复用例"时同一用例可在多个测试点。</summary>
public class PlanApiCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int PlanId { get; set; }
  public int CollectionId { get; set; }
  public int ApiCaseId { get; set; }
  public int? ExecutorId { get; set; }
  public string LastExecResult { get; set; } = QaCodes.Pending;
  public int? LastReportId { get; set; }
  public DateTime? LastExecutedAt { get; set; }
  public int Pos { get; set; }
}

/// <summary>计划内的场景（基线 test_plan_api_scenario）。</summary>
public class PlanApiScenario : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int PlanId { get; set; }
  public int CollectionId { get; set; }
  public int ScenarioId { get; set; }
  public int? ExecutorId { get; set; }
  public string LastExecResult { get; set; } = QaCodes.Pending;
  public int? LastReportId { get; set; }
  public DateTime? LastExecutedAt { get; set; }
  public int Pos { get; set; }
}

/// <summary>计划执行记录（基线 exec_task，计划详情的"执行历史"）。一次执行跑完接口 / 场景测试点后自动生成报告。</summary>
public class PlanExecution : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int PlanId { get; set; }
  public int Num { get; set; }
  /// <summary>MANUAL 手动执行 / BATCH 批量执行</summary>
  public string TriggerMode { get; set; } = QaCodes.Manual;
  /// <summary>RUNNING / COMPLETED / STOPPED</summary>
  public string Status { get; set; } = PlanExecutionStatus.Running;
  /// <summary>PENDING / SUCCESS / ERROR（报告结果）</summary>
  public string Result { get; set; } = QaCodes.Pending;
  public int Total { get; set; }
  public int Done { get; set; }
  public int? ReportId { get; set; }
  public string? Operator { get; set; }
  public DateTime StartTime { get; set; } = DateTime.UtcNow;
  public DateTime? EndTime { get; set; }
  public string? Error { get; set; }
  /// <summary>实际使用的资源池（名称快照）。</summary>
  public int? ResourcePoolId { get; set; }
  public string? ResourcePoolName { get; set; }
}

public static class PlanExecutionStatus
{
  public const string Running = "RUNNING", Completed = "COMPLETED", Stopped = "STOPPED";
}

/// <summary>报告里的接口用例 / 场景快照。</summary>
public class TestPlanReportApiItem : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReportId { get; set; }
  /// <summary>API / SCENARIO</summary>
  public string Type { get; set; } = PlanCaseTypes.Api;
  public int ResourceId { get; set; }
  public int Num { get; set; }
  public string Name { get; set; } = string.Empty;
  public string? Priority { get; set; }
  public string? CollectionName { get; set; }
  public string? PlanName { get; set; }
  public string Result { get; set; } = QaCodes.Pending;
  public int? ApiReportId { get; set; }
  public string? Executor { get; set; }
  public DateTime? ExecutedAt { get; set; }
}

/// <summary>分享链接（基线 share_info）。凭 Token 免登录查看，过期失效。</summary>
public class ShareLink
{
  public int Id { get; set; }
  public string Token { get; set; } = string.Empty;
  public int ProjectId { get; set; }
  public string ResourceType { get; set; } = string.Empty;
  public int ResourceId { get; set; }
  public DateTime ExpiresAt { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public static class TemplateScenes
{
  public const string Case = "case", Bug = "bug";
  public static readonly string[] All = { Case, Bug };
}

public static class FieldTypes
{
  public const string Input = "INPUT", Textarea = "TEXTAREA", Select = "SELECT", MultipleSelect = "MULTIPLE_SELECT", Radio = "RADIO",
    Checkbox = "CHECKBOX", Member = "MEMBER", MultipleMember = "MULTIPLE_MEMBER", Date = "DATE", DateTime = "DATETIME", Int = "INT",
    Float = "FLOAT", MultipleInput = "MULTIPLE_INPUT";
  public static readonly string[] All = { Input, Textarea, Select, MultipleSelect, Radio, Checkbox, Member, MultipleMember, Date, DateTime, Int, Float, MultipleInput };
  public static readonly string[] WithOptions = { Select, MultipleSelect, Radio, Checkbox };
  public static readonly string[] Multiple = { MultipleSelect, Checkbox, MultipleMember, MultipleInput };
}

public static class PlanTypes
{
  public const string Plan = "TEST_PLAN", Group = "GROUP";
}
