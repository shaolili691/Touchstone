// 测试管理域：功能用例、用例评审、测试计划、缺陷（design.md §5.2 / §5.3 / §5.5）。
// 状态码与基线 MeterSphere 3.x 一致（大写下划线），显示文案由前端按语言翻译。
// 人员：创建人/更新人存用户名（显示用）；处理人、评审人、执行人存用户 ID。

/// <summary>模块树节点（用例、计划共用一张表，Kind 区分）。扁平存储，ParentId 为空即根。</summary>
public class ModuleNode : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  /// <summary>case / plan</summary>
  public string Kind { get; set; } = ModuleKinds.Case;
  public string Name { get; set; } = string.Empty;
  public int? ParentId { get; set; }
  public int Pos { get; set; }
}

public class FunctionalCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  /// <summary>项目内业务编号，从 100001 起（基线的 num）。</summary>
  public int Num { get; set; }
  /// <summary>列表的自定义顺序（拖拽排序），越大越靠前；新用例取当前最大值 + 间隔。</summary>
  public long Pos { get; set; }
  public string Name { get; set; } = string.Empty;
  public int? ModuleId { get; set; }
  public string Priority { get; set; } = "P2";
  /// <summary>所用模板（组织级）；空 = 组织默认模板</summary>
  public int? TemplateId { get; set; }
  /// <summary>STEP：逐步骤；TEXT：一段文本描述 + 预期</summary>
  public string EditMode { get; set; } = QaCodes.EditStep;
  public string? Precondition { get; set; }
  public string? TextDescription { get; set; }
  public string? TextExpected { get; set; }
  public string? Remark { get; set; }
  /// <summary>标签 JSON 数组</summary>
  public string? TagsJson { get; set; }
  public string ReviewStatus { get; set; } = QaCodes.UnReviewed;
  public string LastExecuteResult { get; set; } = QaCodes.Pending;
  public bool Deleted { get; set; }
  public DateTime? DeletedAt { get; set; }
  public string? DeletedBy { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class CaseStep : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int CaseId { get; set; }
  public int Num { get; set; }
  public string? Description { get; set; }
  public string? Expected { get; set; }
}

/// <summary>评论（用例、缺陷共用）。</summary>
public class QaComment : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  /// <summary>case / bug</summary>
  public string ResourceType { get; set; } = string.Empty;
  public int ResourceId { get; set; }
  public string Content { get; set; } = string.Empty;
  public int UserId { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>变更历史（用例、缺陷、计划、评审共用）。</summary>
public class OperationHistory : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public string ResourceType { get; set; } = string.Empty;
  public int ResourceId { get; set; }
  /// <summary>create / update / delete / restore / review / execute / status / associate / disassociate / comment</summary>
  public string Action { get; set; } = string.Empty;
  /// <summary>简短的变更说明（字段名=新值；… 或评审/执行结果）。</summary>
  public string? Detail { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

// ---------------- 用例评审 ----------------

public class CaseReview : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int Num { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>评审模块（ModuleNode Kind=review）；空 = 未规划评审</summary>
  public int? ModuleId { get; set; }
  public string Status { get; set; } = QaCodes.Prepared;
  /// <summary>SINGLE：一人通过即通过；MULTIPLE：全部评审人通过才通过</summary>
  public string PassRule { get; set; } = QaCodes.RuleSingle;
  public DateTime? StartAt { get; set; }
  public DateTime? EndAt { get; set; }
  public string? Description { get; set; }
  public string? TagsJson { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>评审单的默认评审人（关联用例时作为每条用例的评审人）。</summary>
public class CaseReviewUser : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReviewId { get; set; }
  public int UserId { get; set; }
}

public class CaseReviewItem : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReviewId { get; set; }
  public int CaseId { get; set; }
  public string Status { get; set; } = QaCodes.UnReviewed;
  public int Pos { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>某条评审用例的某个评审人及其结论。</summary>
public class CaseReviewItemUser : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ItemId { get; set; }
  public int UserId { get; set; }
  public string Status { get; set; } = QaCodes.UnReviewed;
}

public class CaseReviewHistory : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReviewId { get; set; }
  public int CaseId { get; set; }
  public int UserId { get; set; }
  public string? Username { get; set; }
  public string Status { get; set; } = string.Empty;
  public string? Content { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

// ---------------- 测试计划 ----------------

public class TestPlan : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int Num { get; set; }
  public string Name { get; set; } = string.Empty;
  /// <summary>TEST_PLAN / GROUP（计划组：只装计划，不直接关联用例）</summary>
  public string Type { get; set; } = PlanTypes.Plan;
  /// <summary>所属计划组</summary>
  public int? GroupId { get; set; }
  public int? ModuleId { get; set; }
  public string Status { get; set; } = QaCodes.Prepared;
  public string? TagsJson { get; set; }
  public string? Description { get; set; }
  public DateTime? PlannedStart { get; set; }
  public DateTime? PlannedEnd { get; set; }
  public DateTime? ActualStart { get; set; }
  public DateTime? ActualEnd { get; set; }
  /// <summary>通过阈值（%），报告通过率达到即判定通过（基线 test_plan_config.pass_threshold）。</summary>
  public double PassThreshold { get; set; } = 100;
  /// <summary>允许关联重复用例（接口 / 场景：同一用例可放在多个测试点）</summary>
  public bool RepeatCase { get; set; }
  /// <summary>接口 / 场景分支的运行配置：键为类型（API / SCENARIO），值见 PlanRunConfig</summary>
  public string? RunConfigJson { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class PlanFunctionalCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int PlanId { get; set; }
  public int CaseId { get; set; }
  /// <summary>所属测试集</summary>
  public int? CollectionId { get; set; }
  public int? ExecutorId { get; set; }
  public string LastExecResult { get; set; } = QaCodes.Pending;
  public DateTime? LastExecutedAt { get; set; }
  public int Pos { get; set; }
}

/// <summary>计划内功能用例的逐次执行记录（基线 test_plan_case_execute_history）。</summary>
public class PlanCaseExecution : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int PlanId { get; set; }
  public int CaseId { get; set; }
  public string Result { get; set; } = string.Empty;
  public string? Content { get; set; }
  /// <summary>[{ "num": 1, "result": "SUCCESS", "actual": "" }]</summary>
  public string? StepResultsJson { get; set; }
  public int UserId { get; set; }
  public string? Executor { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>计划报告：生成时的快照。</summary>
public class TestPlanReport : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int PlanId { get; set; }
  public string Name { get; set; } = string.Empty;
  public int Total { get; set; }
  public int Success { get; set; }
  public int Error { get; set; }
  public int Blocked { get; set; }
  public int Pending { get; set; }
  public double PassRate { get; set; }
  public double ExecuteRate { get; set; }
  public double PassThreshold { get; set; }
  public int BugCount { get; set; }
  /// <summary>SUCCESS（达到阈值）/ ERROR</summary>
  public string Result { get; set; } = string.Empty;
  public string TriggerMode { get; set; } = QaCodes.Manual;
  public bool IsGroup { get; set; }
  // 接口用例 / 场景的统计（功能用例沿用 Total / Success …）
  public int ApiTotal { get; set; }
  public int ApiSuccess { get; set; }
  public int ApiError { get; set; }
  public int ScenarioTotal { get; set; }
  public int ScenarioSuccess { get; set; }
  public int ScenarioError { get; set; }
  /// <summary>由计划执行自动生成时的执行记录</summary>
  public int? ExecutionId { get; set; }
  /// <summary>自定义报告的布局与内容（null = 默认布局），见 PlanReportBuilder</summary>
  public string? LayoutJson { get; set; }
  /// <summary>报告总结（富文本 HTML，报告详情里编辑）。</summary>
  public string? Summary { get; set; }
  /// <summary>执行时间段：计划执行的开始 / 结束；手动生成时取用例最早 / 最晚的执行时间。</summary>
  public DateTime? StartTime { get; set; }
  public DateTime? EndTime { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class TestPlanReportCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int ReportId { get; set; }
  public int CaseId { get; set; }
  public int CaseNum { get; set; }
  public string Name { get; set; } = string.Empty;
  public string Priority { get; set; } = string.Empty;
  public string? ModuleName { get; set; }
  public string? CollectionName { get; set; }
  /// <summary>计划组报告里标明来自哪个计划</summary>
  public string? PlanName { get; set; }
  public string Result { get; set; } = QaCodes.Pending;
  public string? Executor { get; set; }
  public DateTime? ExecutedAt { get; set; }
  public int BugCount { get; set; }
}

// ---------------- 缺陷 ----------------

public class Bug : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int Num { get; set; }
  public string Title { get; set; } = string.Empty;
  public string? Content { get; set; }
  public string Status { get; set; } = QaCodes.BugNew;
  public string Severity { get; set; } = QaCodes.SeverityNormal;
  public int? HandlerId { get; set; }
  public int? TemplateId { get; set; }
  public string? TagsJson { get; set; }
  public string Platform { get; set; } = "Local";
  public bool Deleted { get; set; }
  public DateTime? DeletedAt { get; set; }
  public string? DeletedBy { get; set; }
  public string? CreatedBy { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public string? UpdatedBy { get; set; }
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>缺陷与用例的关联（基线 bug_relation_case）；在计划里执行时提的缺陷带上 PlanId。</summary>
public class BugCase : IProjectScoped
{
  public int Id { get; set; }
  public int ProjectId { get; set; }
  public int BugId { get; set; }
  public int CaseId { get; set; }
  public int? PlanId { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public static class ModuleKinds
{
  public const string Case = "case", Plan = "plan", Api = "api", Scenario = "scenario", Debug = "api-debug", Review = "review", File = "file";
}

/// <summary>库里存的枚举代码，与基线一致。</summary>
public static class QaCodes
{
  // 用例
  public const string EditStep = "STEP", EditText = "TEXT";
  public static readonly string[] Priorities = { "P0", "P1", "P2", "P3" };
  // 评审
  public const string UnReviewed = "UN_REVIEWED", UnderReviewed = "UNDER_REVIEWED", Pass = "PASS", UnPass = "UN_PASS", ReReviewed = "RE_REVIEWED";
  public static readonly string[] ReviewDecisions = { Pass, UnPass, UnderReviewed };
  public const string RuleSingle = "SINGLE", RuleMultiple = "MULTIPLE";
  // 执行结果
  public const string Pending = "PENDING", Success = "SUCCESS", Error = "ERROR", Blocked = "BLOCKED";
  public static readonly string[] ExecResults = { Pending, Success, Error, Blocked };
  // 计划、评审单状态
  public const string Prepared = "PREPARED", Underway = "UNDERWAY", Completed = "COMPLETED", Archived = "ARCHIVED";
  public const string Manual = "MANUAL";
  // 缺陷
  public const string BugNew = "NEW", BugInProcess = "IN_PROCESS", BugResolved = "RESOLVED", BugRejected = "REJECTED", BugClosed = "CLOSED";
  public static readonly string[] BugStatuses = { BugNew, BugInProcess, BugResolved, BugRejected, BugClosed };
  public const string SeverityCritical = "CRITICAL", SeverityMajor = "MAJOR", SeverityNormal = "NORMAL", SeverityTrivial = "TRIVIAL";
  public static readonly string[] BugSeverities = { SeverityCritical, SeverityMajor, SeverityNormal, SeverityTrivial };

  /// <summary>
  /// 缺陷状态流（基线模板里的默认工作流）：当前状态 → 可流转到的状态。
  /// 新建时只能是 NEW；同一状态保存不算流转。
  /// </summary>
  public static readonly Dictionary<string, string[]> BugFlow = new()
  {
    [BugNew] = new[] { BugInProcess, BugRejected, BugResolved, BugClosed },
    [BugInProcess] = new[] { BugResolved, BugRejected, BugClosed },
    [BugResolved] = new[] { BugClosed, BugInProcess },
    [BugRejected] = new[] { BugClosed, BugNew },
    [BugClosed] = new[] { BugNew },
  };

  public static bool IsOpenBug(string status) => status is not (BugClosed or BugRejected);
}
