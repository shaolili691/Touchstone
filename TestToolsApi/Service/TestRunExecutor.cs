using System.Text.Json;

public class TestRunExecutor : ITestRunExecutor
{
  // 断言/提取规则由前端以任一大小写保存，读取时不区分
  private static readonly JsonSerializerOptions CaseInsensitive = new() { PropertyNameCaseInsensitive = true };

  private readonly IProtocolClientResolver _resolver;
  private readonly VariableResolver _variableResolver;
  private readonly AssertionEvaluator _assertionEvaluator;
  private readonly IGlobalParameterRepository _globalParamRepo;
  private readonly IVersionParameterRepository _versionParamRepo;
  private readonly ITestRunReportRepository _reportRepo;
  private readonly ITestRunReportItemRepository _reportItemRepo;
  private readonly MessageProtocolRunner _messageRunner;

  public TestRunExecutor(
      IProtocolClientResolver resolver,
      VariableResolver variableResolver,
      AssertionEvaluator assertionEvaluator,
      IGlobalParameterRepository globalParamRepo,
      IVersionParameterRepository versionParamRepo,
      ITestRunReportRepository reportRepo,
      ITestRunReportItemRepository reportItemRepo,
      MessageProtocolRunner messageRunner)
  {
    _messageRunner = messageRunner;
    _resolver = resolver;
    _variableResolver = variableResolver;
    _assertionEvaluator = assertionEvaluator;
    _globalParamRepo = globalParamRepo;
    _versionParamRepo = versionParamRepo;
    _reportRepo = reportRepo;
    _reportItemRepo = reportItemRepo;
  }

  private async Task<Dictionary<string, string>> BuildScopeAsync(int? versionId)
  {
    var globals = await _globalParamRepo.GetAllAsync();
    var scope = globals.ToDictionary(g => g.Key, g => g.Value);

    if (versionId.HasValue)
    {
      var versionParams = _versionParamRepo.GetAllQueryable().Where(p => p.VersionId == versionId.Value).ToList();
      foreach (var p in versionParams) scope[p.Key] = p.Value; // 同名覆盖 Global
    }

    return scope;
  }

  private async Task<(TestRunReportItem Item, Dictionary<string, string> Extracted)> RunCoreAsync(TestCase testCase, Dictionary<string, string> scope)
  {
    var item = new TestRunReportItem
    {
      TestCaseId = testCase.Id,
      TestCaseName = testCase.Name,
      RequestSnapshot = "{}",
    };
    var extracted = new Dictionary<string, string>();

    try
    {
      if (MessageProtocolRunner.IsMessageProtocol(testCase.Protocol))
      {
        await RunMessageCaseAsync(testCase, scope, item, extracted);
        return (item, extracted);
      }

      var rawRequest = JsonSerializer.Deserialize<ProbeRequest>(testCase.ProtocolRequestSnapshot)
                        ?? throw new InvalidOperationException("Test case has no request definition.");

      var resolvedRequest = _variableResolver.ResolveRequest(rawRequest, scope);
      item.RequestSnapshot = JsonSerializer.Serialize(resolvedRequest);

      var client = _resolver.Resolve(resolvedRequest.Protocol);
      var probeResult = await client.SendAsync(resolvedRequest);
      item.ResponseSnapshot = JsonSerializer.Serialize(probeResult);
      item.DurationMs = (int)probeResult.DurationMs;

      if (!probeResult.Success)
      {
        item.Status = RunStatus.Error;
        item.ErrorMessage = probeResult.ErrorMessage;
        item.AssertionResults = "[]";
        return (item, extracted);
      }

      var rules = string.IsNullOrWhiteSpace(testCase.Assertions)
          ? new List<AssertionRule>()
          : (JsonSerializer.Deserialize<List<AssertionRule>>(testCase.Assertions, CaseInsensitive) ?? new List<AssertionRule>());

      var outcomes = _assertionEvaluator.Evaluate(rules, probeResult);
      item.AssertionResults = JsonSerializer.Serialize(outcomes);
      item.Status = outcomes.All(o => o.Passed) ? RunStatus.Pass : RunStatus.Fail;

      if (!string.IsNullOrWhiteSpace(testCase.ExtractRules))
      {
        var extractRules = JsonSerializer.Deserialize<List<ExtractRule>>(testCase.ExtractRules, CaseInsensitive) ?? new List<ExtractRule>();
        foreach (var rule in extractRules)
        {
          string? value = null;
          if (string.Equals(rule.Source, "Header", StringComparison.OrdinalIgnoreCase))
          {
            probeResult.Headers.TryGetValue(rule.Path, out value);
          }
          else
          {
            JsonPathLite.TryGetValue(probeResult.Body ?? string.Empty, rule.Path, out value);
          }
          if (value != null) extracted[rule.VariableName] = value;
        }
      }
    }
    catch (Exception ex)
    {
      item.Status = RunStatus.Error;
      item.ErrorMessage = ex.Message;
    }

    return (item, extracted);
  }

  // DNS / DHCP 用例：规格走变量替换 → 发送 → 协议专属断言与提取；快照保存实际发出的规格与完整的报文交换结果
  private async Task RunMessageCaseAsync(TestCase testCase, Dictionary<string, string> scope, TestRunReportItem item, Dictionary<string, string> extracted)
  {
    var rules = string.IsNullOrWhiteSpace(testCase.Assertions) ? new List<AssertionRule>()
      : JsonSerializer.Deserialize<List<AssertionRule>>(testCase.Assertions, CaseInsensitive) ?? new List<AssertionRule>();
    var extractRules = string.IsNullOrWhiteSpace(testCase.ExtractRules) ? new List<ExtractRule>()
      : JsonSerializer.Deserialize<List<ExtractRule>>(testCase.ExtractRules, CaseInsensitive) ?? new List<ExtractRule>();

    var outcome = await _messageRunner.RunAsync(testCase.Protocol, testCase.RequestSpec ?? "{}", scope, rules, extractRules);
    item.RequestSnapshot = outcome.ResolvedSpec;
    item.ResponseSnapshot = JsonSerializer.Serialize(outcome.Result, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
    item.DurationMs = (int)outcome.Result.DurationMs;
    item.AssertionResults = JsonSerializer.Serialize(outcome.Outcomes);
    if (outcome.Result.Replies.Count == 0)
    {
      item.Status = RunStatus.Error;
      item.ErrorMessage = outcome.Result.Error;
      return;
    }
    item.Status = outcome.Passed ? RunStatus.Pass : RunStatus.Fail;
    foreach (var kv in outcome.Extracted) extracted[kv.Key] = kv.Value;
  }

  public async Task<TestRunReportItem> RunStandaloneAsync(TestCase testCase)
  {
    var scope = await BuildScopeAsync(null);
    var (item, _) = await RunCoreAsync(testCase, scope);
    return item;
  }

  public async Task<TestRunReport> RunBatchAsync(int versionId, IEnumerable<TestCase> testCases, TriggerSource triggeredBy, int? taskId = null)
  {
    var report = new TestRunReport
    {
      VersionId = versionId,
      TaskId = taskId,
      TriggeredBy = triggeredBy,
      StartedAt = DateTime.UtcNow,
      Status = "Running",
    };
    await _reportRepo.AddAsync(report);
    await _reportRepo.SaveAsync();

    var scope = await BuildScopeAsync(versionId);
    int pass = 0, fail = 0, error = 0;

    foreach (var testCase in testCases)
    {
      var (item, extracted) = await RunCoreAsync(testCase, scope);
      item.ReportId = report.Id;
      await _reportItemRepo.AddAsync(item);

      foreach (var kv in extracted) scope[kv.Key] = kv.Value; // 链式传递给后续用例

      switch (item.Status)
      {
        case RunStatus.Pass: pass++; break;
        case RunStatus.Fail: fail++; break;
        default: error++; break;
      }
    }
    await _reportItemRepo.SaveAsync();

    report.TotalCount = pass + fail + error;
    report.PassCount = pass;
    report.FailCount = fail;
    report.ErrorCount = error;
    report.FinishedAt = DateTime.UtcNow;
    report.Status = "Completed";
    await _reportRepo.UpdateAsync(report);
    await _reportRepo.SaveAsync();

    return report;
  }
}
