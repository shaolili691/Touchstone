// 测试计划对齐基线（2026-11-23）：测试规划脑图、接口 / 场景用例、计划执行与执行历史、自动 / 自定义报告。
const plan = {
  qa: {
    rd: {
      export: '导出', exporting: 'PDF 报告导出中...', exportSuccess: '%{name} 报告导出成功', batchProgress: '导出进度：%{current}/%{total}', batchExportDone: '批量导出 PDF 报告已完成',
      shareCopied: '分享链接已复制到剪贴板', copyNotSupport: '您的浏览器不支持自动复制，请手动复制',
      crumbReport: '报告', crumbDetail: '报告详情', executionTime: '执行时间', to: '至', exportPdf: '导出 PDF',
      reportAnalysis: '报告分析', threshold: '通过阈值', completion: '执行完成率', totalDefects: '缺陷总数', number: '个',
      executionAnalysis: '执行分析', total: '总数', fakeError: '误报',
      functionalAnalysis: '功能用例分析', apiAnalysis: '接口用例分析', scenarioAnalysis: '场景用例分析',
      reportSummary: '报告总结', summaryPlaceholder: '请输入报告总结', oneClickSummary: '一键填写报告总结', summarySaved: '报告总结已保存',
      autoSummary: '本次测试计划"%{name}"共 %{total} 条用例（功能用例 %{functional}、接口用例 %{api}、场景 %{scenario}），执行完成率 %{completion}%，通过率 %{passRate}%（通过阈值 %{threshold}%），发现缺陷 %{bugs} 个。结论：%{result}。',
      resultPass: '达到通过阈值，测试通过', resultFail: '未达到通过阈值，测试未通过',
      bugDetails: '缺陷明细', bugName: '缺陷名称', bugStatus: '缺陷状态', bugSeverity: '严重程度', bugHandler: '处理人', caseCount: '用例数',
      caseDetails: '用例明细', apiDetails: '接口明细', scenarioDetails: '场景明细', detailSearch: '通过 ID/名称/模块名称搜索', bugCount: '缺陷数',
    },
    pickerSelected: '已选 %{count} 条', pickerClear: '清空',
    pc: {
      crumbPlans: '测试计划', crumbPlan: '测试计划详情', crumbCase: '用例详情', searchHint: '通过 ID 或名称搜索', result: '执行结果',
      basicInfo: '基本信息', detail: '详情', bugs: '缺陷列表', history: '执行历史', textDescription: '文本描述', expectedResult: '预期结果',
      contentPlaceholder: '实际结果（双击全屏输入）', submit: '提交结果', addBug: '新建缺陷', submitted: '已提交执行结果',
      autoNextTip: '开启后，提交结果自动跳到下一条用例',
    },
    planx: {
      planning: '测试规划', functionalCases: '功能用例', apiCases: '接口用例', scenarios: '场景用例', bugList: '缺陷列表', executionHistory: '执行历史', changeHistory: '变更历史',
      passingRate: '通过率', modules: '模块', allCases: '全部用例', 
      point: '测试点', points: '测试集', allPoints: '全部测试点', pointHint: '执行时按测试点顺序运行；关联用例时加入当前选中的测试点。', defaultPoint: '基本功能点', caseCount: '用例数', defaultEnvironment: '默认环境',
      executed: '已执行', more: '更多', running: '执行中', executionStarted: '已开始执行，执行完成后会自动生成报告',
      autoReport: '自动生成', customReport: '自定义报告', customTag: '自定义',
      repeatCase: '允许关联重复用例', repeatCaseHint: '开启后，同一个接口用例 / 场景可以放进多个测试点。',
      runConfig: '运行配置', inherit: '继承分支配置', inheritHint: '开启时使用“接口用例 / 场景用例”分支上的运行配置。',
      environment: '运行环境', executeMethod: '运行方式', serial: '串行', parallel: '并行', stopOnFail: '失败停止', retryOnFail: '失败重试',
      retryTimes: '重试次数', retryInterval: '重试间隔', confirmConfig: '确定',
      branchNeedsPoint: '每个分支至少保留一个测试点。',
      planningHint: '在测试规划里给“接口用例 / 场景用例”分支添加测试点并关联用例，执行计划时会按测试点顺序运行并自动生成报告。',
      associateApi: '关联接口用例', associateScenario: '关联场景用例', associated: '已关联 %{count} 条', searchHint: '通过 ID / 名称搜索',
      caseName: '用例名称', scenarioName: '场景名称', request: '请求', steps: '步骤数', deleted: '已删除', viewReport: '查看报告',
      runDone: '执行完成：%{ok}/%{count} 通过',
      taskId: '任务 ID', triggerMode: '触发方式', execStatus: '执行状态', execResult: '执行结果', execProgress: '执行进度', operator: '操作人',
      startTime: '开始时间', endTime: '结束时间', stop: '停止',
      execStatuses: { RUNNING: '执行中', COMPLETED: '已完成', STOPPED: '已停止' },
      caseTotal: '用例总数', reportCounts: '功能 %{f} · 接口 %{a} · 场景 %{s}',
      sections: '报告内容', sectionSummary: '报告概览', customBlock: '自定义内容', addBlock: '添加自定义内容', blockTitle: '标题', blockContent: '内容',
      generate: '生成报告', previewHint: '预览（生成时按当前数据快照）', reportNameRequired: '请填写报告名称',
    },
    report: { triggers: { MANUAL: '手动', BATCH: '批量执行', SCHEDULE: '定时执行' } },
  },
  apiTest: { trigger: { TEST_PLAN: '测试计划' } },
  error: {
    plan: {
      invalidExecuteMethod: '运行方式只能是串行或并行。', invalidRetryTimes: '重试次数应在 1 到 10 之间。', invalidRetryInterval: '重试间隔应在 0 到 60000 毫秒之间。',
      environmentNotFound: '环境不存在。', invalidCaseType: '分支类型不正确。', functionalNoConfig: '功能用例测试点没有运行配置。',
      resourceNotRunnable: '用例或场景已删除，或没有可执行的内容。', groupEmpty: '计划组里还没有计划。', executionNotFound: '执行记录不存在。',
    },
    report: { nameRequired: '请填写报告名称（最多 255 个字符）。', layoutTooLarge: '报告内容太大。' },
  },
};

export default plan;
