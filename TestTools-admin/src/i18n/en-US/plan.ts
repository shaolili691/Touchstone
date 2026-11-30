// Test plan aligned with the baseline (2026-11-23): planning mind map, API / scenario cases, plan execution & history, auto / custom reports.
const plan = {
  qa: {
    rd: {
      export: 'Export', exporting: 'Exporting PDF report...', exportSuccess: '%{name} report exported successfully', batchProgress: 'Export progress: %{current}/%{total}', batchExportDone: 'Batch export of PDF reports completed',
      shareCopied: 'The share link has been copied to the clipboard', copyNotSupport: 'Your browser does not support automatic copying, please copy manually',
      crumbReport: 'Report', crumbDetail: 'Report Detail', executionTime: 'Execution time', to: 'To', exportPdf: 'Export PDF',
      reportAnalysis: 'Report analysis', threshold: 'Pass threshold', completion: 'Perform completion', totalDefects: 'Total defects', number: 'number',
      executionAnalysis: 'Execution Analysis', total: 'total', fakeError: 'Fake error',
      functionalAnalysis: 'Function of use case analysis', apiAnalysis: 'Api use case analysis', scenarioAnalysis: 'Scenario use case analysis',
      reportSummary: 'Report summary', summaryPlaceholder: 'Please enter the report summary', oneClickSummary: 'One click report summary', summarySaved: 'Report summary saved',
      autoSummary: 'Test plan "%{name}" has %{total} cases (functional %{functional}, API %{api}, scenario %{scenario}). Perform completion %{completion}%, pass rate %{passRate}% (pass threshold %{threshold}%), %{bugs} defect(s) found. Conclusion: %{result}.',
      resultPass: 'the pass threshold is reached, the test passed', resultFail: 'the pass threshold is not reached, the test failed',
      bugDetails: 'Bug details', bugName: 'Bug name', bugStatus: 'Bug status', bugSeverity: 'Severity', bugHandler: 'Handler', caseCount: 'Use cases',
      caseDetails: 'Case details', apiDetails: 'Api details', scenarioDetails: 'Scenario details', detailSearch: 'Search by ID/ name/module name', bugCount: 'Bugs',
    },
    pickerSelected: 'Selected %{count}', pickerClear: 'Clear',
    pc: {
      crumbPlans: 'Test plan', crumbPlan: 'Test plan details', crumbCase: 'Case detail', searchHint: 'Search by ID or name', result: 'Execution result',
      basicInfo: 'Basic info', detail: 'Detail', bugs: 'Defect list', history: 'Execution history', textDescription: 'Text description', expectedResult: 'Expected result',
      contentPlaceholder: 'Actual result (double click for full screen input)', submit: 'Submit results', addBug: 'Add bug', submitted: 'Result submitted',
      autoNextTip: 'When on, submitting moves to the next case',
    },
    planx: {
      planning: 'Test plan', functionalCases: 'Feature case', apiCases: 'API case', scenarios: 'Scenario case', bugList: 'Defect list', executionHistory: 'Execution history', changeHistory: 'Change history',
      passingRate: 'Passing rate', modules: 'Module', allCases: 'All cases', 
      point: 'Test point', points: 'Set of tests', allPoints: 'All test points', pointHint: 'Runs follow the order of test points; associated cases go to the selected point.', defaultPoint: 'Basic function point', caseCount: 'Case count', defaultEnvironment: 'Default environment',
      executed: 'Executed', more: 'More', running: 'Running', executionStarted: 'Execution started; a report is generated when it finishes',
      autoReport: 'Generate automatically', customReport: 'Custom report', customTag: 'Custom',
      repeatCase: 'Allow repeated cases', repeatCaseHint: 'When on, the same API case / scenario can be put into several test points.',
      runConfig: 'Run configuration', inherit: 'Inherit branch configuration', inheritHint: 'Use the run configuration of the API / scenario branch.',
      environment: 'Environment', executeMethod: 'Run mode', serial: 'Serial', parallel: 'Parallel', stopOnFail: 'Stop on failure', retryOnFail: 'Retry on failure',
      retryTimes: 'Retry times', retryInterval: 'Retry interval', confirmConfig: 'OK',
      branchNeedsPoint: 'Each branch needs at least one test point.',
      planningHint: 'Add test points to the API / scenario branches and associate cases; executing the plan runs them point by point and generates a report.',
      associateApi: 'Associate API cases', associateScenario: 'Associate scenarios', associated: '%{count} associated', searchHint: 'Search by ID / name',
      caseName: 'Case name', scenarioName: 'Scenario name', request: 'Request', steps: 'Steps', deleted: 'Deleted', viewReport: 'View report',
      runDone: 'Done: %{ok}/%{count} passed',
      taskId: 'Task ID', triggerMode: 'Trigger', execStatus: 'Status', execResult: 'Result', execProgress: 'Progress', operator: 'Operator',
      startTime: 'Start time', endTime: 'End time', stop: 'Stop',
      execStatuses: { RUNNING: 'Running', COMPLETED: 'Completed', STOPPED: 'Stopped' },
      caseTotal: 'Total cases', reportCounts: 'Feature %{f} · API %{a} · Scenario %{s}',
      sections: 'Report content', sectionSummary: 'Overview', customBlock: 'Custom content', addBlock: 'Add custom content', blockTitle: 'Title', blockContent: 'Content',
      generate: 'Generate report', previewHint: 'Preview (the report snapshots the data when generated)', reportNameRequired: 'Report name is required',
    },
    report: { triggers: { MANUAL: 'Manual', BATCH: 'Batch', SCHEDULE: 'Scheduled' } },
  },
  apiTest: { trigger: { TEST_PLAN: 'Test plan' } },
  error: {
    plan: {
      invalidExecuteMethod: 'Run mode must be serial or parallel.', invalidRetryTimes: 'Retry times must be between 1 and 10.', invalidRetryInterval: 'Retry interval must be between 0 and 60000 ms.',
      environmentNotFound: 'The environment does not exist.', invalidCaseType: 'Unknown branch type.', functionalNoConfig: 'Feature case test points have no run configuration.',
      resourceNotRunnable: 'The case or scenario was deleted or has nothing to run.', groupEmpty: 'The plan group has no plans.', executionNotFound: 'The execution does not exist.',
    },
    report: { nameRequired: 'Report name is required (up to 255 characters).', layoutTooLarge: 'The report content is too large.' },
  },
};

export default plan;
