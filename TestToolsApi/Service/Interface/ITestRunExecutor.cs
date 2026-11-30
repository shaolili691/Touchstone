public interface ITestRunExecutor
{
  // 独立运行单个用例（仅使用 GlobalParameter，不关联 Version），不落库为 TestRunReport。
  Task<TestRunReportItem> RunStandaloneAsync(TestCase testCase);

  // 批量运行某个 Version 关联的一组用例（VersionParameter 覆盖 GlobalParameter 同名项），
  // 用例之间通过 ExtractRules 提取的变量按顺序链式传递给后续用例，运行结果落库为 TestRunReport + TestRunReportItem。
  Task<TestRunReport> RunBatchAsync(int versionId, IEnumerable<TestCase> testCases, TriggerSource triggeredBy, int? taskId = null);
}
