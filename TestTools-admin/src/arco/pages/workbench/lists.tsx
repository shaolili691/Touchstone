import React, { useCallback, useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, Input, Message, Radio, Select, Space, Table, TableColumnProps, Tooltip } from '@arco-design/web-react';
import { IconRefresh } from '@arco-design/web-react/icon';
import { apiFetch } from '../../../services/api.ts';
import { scopePath, useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard } from '../common.tsx';
import { EnumTag } from '../qa/qaCommon.tsx';
import { BugStatusTag, useBugStatuses } from '../qa/qaExtras.tsx';
import { CaseDetailDrawer, CaseEditDrawer } from '../qa/cases.tsx';
import { BugDetailDrawer, BugEditDrawer } from '../qa/bugs.tsx';
import { ApiStatusTag, PathText, ResultTag } from '../api/apiCommon.tsx';
import { ApiCaseDrawer } from '../api/management.tsx';
import { ScenarioDrawer } from '../api/scenario.tsx';

/* Baseline workbench "My to-do / My followed / My created": a project + feature filter on top, one table per feature. */

type Tab = 'wait' | 'followed' | 'created';
type Feature = 'testPlan' | 'caseReview' | 'testCase' | 'apiCase' | 'apiScenario' | 'bug';

const FEATURES: Record<Tab, Feature[]> = {
  wait: ['testPlan', 'caseReview', 'bug'],
  followed: ['testPlan', 'testCase', 'caseReview', 'apiCase', 'apiScenario', 'bug'],
  created: ['testPlan', 'testCase', 'caseReview', 'apiCase', 'apiScenario', 'bug'],
};
const FEATURE_MODULE: Record<Feature, string> = { testPlan: 'plan', caseReview: 'case', testCase: 'case', apiCase: 'api', apiScenario: 'api', bug: 'bug' };
const FEATURE_PERMISSION: Record<Feature, string> = {
  testPlan: 'plan:read', caseReview: 'case.review:read', testCase: 'case:read', apiCase: 'api.case:read', apiScenario: 'api.scenario:read', bug: 'bug:read',
};

const listFetch = (body: any) => apiFetch<{ items: any[]; total: number; noPermission?: boolean }>('/v1/workstation/list', { method: 'POST', body: JSON.stringify(body) });

const FeatureTable = ({ tab, feature, projectId, refreshKey, onOpen }: { tab: Tab; feature: Feature; projectId: number; refreshKey: number; onOpen: (f: Feature, row: any) => void }) => {
  const translate = useTranslate();
  const bs = useBugStatuses();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [keyword, setKeyword] = useState('');
  const [planType, setPlanType] = useState('ALL');
  const [data, setData] = useState<{ items: any[]; total: number; noPermission?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await listFetch({ tab, feature, projectId, page, pageSize, keyword, planType })); } catch (e: any) { Message.error(e.message); setData({ items: [], total: 0 }); } finally { setLoading(false); }
  }, [tab, feature, projectId, page, pageSize, keyword, planType]);
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { setPage(1); }, [projectId, keyword, planType]);

  const name = (v: string, r: any) => <Button type="text" size="mini" style={{ padding: 0, maxWidth: '100%' }} onClick={() => onOpen(feature, r)}><span className="one-line-text">{v}</span></Button>;
  const created = [
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120 },
    { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v: any) => formatDateTime(v) },
  ];
  const columns: Record<Feature, TableColumnProps[]> = {
    testPlan: [
      { title: 'ID', dataIndex: 'num', width: 90 },
      { title: translate('qa.plan.name'), dataIndex: 'name', ellipsis: true, render: name },
      { title: translate('wb.planType'), dataIndex: 'type', width: 100, render: (v) => translate(v === 'GROUP' ? 'wb.typeGroup' : 'wb.typePlan') },
      { title: translate('qa.plan.status'), dataIndex: 'status', width: 100, render: (v) => <EnumTag kind="plan" code={v} /> },
      { title: translate('wb.passRate'), dataIndex: 'passRate', width: 90, render: (v) => `${v}%` },
      { title: translate('wb.functionalCaseCount'), dataIndex: 'caseCount', width: 110 },
      ...created,
    ],
    caseReview: [
      { title: 'ID', dataIndex: 'num', width: 90 },
      { title: translate('qa.review.name'), dataIndex: 'name', ellipsis: true, render: name },
      { title: translate('qa.review.status'), dataIndex: 'status', width: 100, render: (v) => <EnumTag kind="plan" code={v} /> },
      { title: translate('wb.passRate'), dataIndex: 'passRate', width: 90, render: (v) => `${v}%` },
      { title: translate('wb.caseCount'), dataIndex: 'caseCount', width: 90 },
      { title: translate('wb.passRule'), dataIndex: 'passRule', width: 120, render: (v) => translate(v === 'MULTIPLE' ? 'qa.review.ruleMultiple' : 'qa.review.ruleSingle') },
      ...created,
    ],
    testCase: [
      { title: 'ID', dataIndex: 'num', width: 90 },
      { title: translate('qa.case.name'), dataIndex: 'name', ellipsis: true, render: name },
      { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
      { title: translate('qa.case.reviewStatus'), dataIndex: 'reviewStatus', width: 110, render: (v) => <EnumTag kind="review" code={v} /> },
      { title: translate('qa.case.execResult'), dataIndex: 'lastExecuteResult', width: 110, render: (v) => <EnumTag kind="exec" code={v} /> },
      ...created,
    ],
    apiCase: [
      { title: 'ID', dataIndex: 'num', width: 90 },
      { title: translate('apiTest.case.name'), dataIndex: 'name', ellipsis: true, render: name },
      { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
      { title: translate('apiTest.statusLabel'), dataIndex: 'status', width: 100, render: (v) => <ApiStatusTag code={v} /> },
      { title: translate('apiTest.case.lastResult'), dataIndex: 'lastReportStatus', width: 110, render: (v) => <ResultTag code={v} /> },
      { title: translate('apiTest.path'), dataIndex: 'path', width: 240, render: (_v, r: any) => <PathText protocol={r.protocol} method={r.method} path={r.path} /> },
      ...created,
    ],
    apiScenario: [
      { title: 'ID', dataIndex: 'num', width: 90 },
      { title: translate('apiTest.scenario.name'), dataIndex: 'name', ellipsis: true, render: name },
      { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
      { title: translate('apiTest.statusLabel'), dataIndex: 'status', width: 100, render: (v) => <ApiStatusTag code={v} /> },
      { title: translate('apiTest.case.lastResult'), dataIndex: 'lastReportStatus', width: 110, render: (v) => <ResultTag code={v} /> },
      { title: translate('apiTest.scenario.stepCount'), dataIndex: 'stepCount', width: 90 },
      ...created,
    ],
    bug: [
      { title: 'ID', dataIndex: 'num', width: 90 },
      { title: translate('qa.bug.title'), dataIndex: 'title', ellipsis: true, render: name },
      { title: translate('qa.bug.status'), dataIndex: 'status', width: 110, render: (v) => <BugStatusTag code={v} labelOf={bs.labelOf} statuses={bs.statuses} /> },
      { title: translate('qa.bug.handler'), dataIndex: 'handler', width: 120, render: (v) => v || '-' },
      ...created,
      { title: translate('qa.updatedBy'), dataIndex: 'updatedBy', width: 120 },
      { title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 170, render: (v: any) => formatDateTime(v) },
    ],
  };

  return (
    <MsCard title={<Space>{translate(`wb.features.${feature}`)}<span style={{ color: 'var(--color-text-4)', fontWeight: 400 }}>({data?.total ?? 0})</span></Space>}
      extra={(
        <Space>
          {feature === 'testPlan' && (
            <Radio.Group type="button" size="small" value={planType} onChange={setPlanType}>
              <Radio value="ALL">{translate('wb.typeAll')}</Radio>
              <Radio value="TEST_PLAN">{translate('wb.typePlan')}</Radio>
              <Radio value="GROUP">{translate('wb.typeGroup')}</Radio>
            </Radio.Group>
          )}
          <Input.Search size="small" allowClear placeholder={translate('wb.searchHint')} style={{ width: 220 }} onSearch={setKeyword} onClear={() => setKeyword('')} />
        </Space>
      )}>
      {data?.noPermission ? <Empty description={translate('wb.noPermission')} /> : (
        <Table rowKey="id" size="small" loading={loading} border={false} data={data?.items || []} columns={columns[feature]} scroll={{ x: 1000 }}
          pagination={{ current: page, pageSize, total: data?.total || 0, showTotal: true, sizeCanChange: true, sizeOptions: [5, 10, 20, 50], onChange: (p, s) => { setPage(p); setPageSize(s); } }} />
      )}
    </MsCard>
  );
};

export const WorkbenchListPage = ({ tab }: { tab: Tab }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const projects = tenant.organization?.projects || [];
  const [projectId, setProjectId] = useState<number>(tenant.projectId || projects[0]?.id || 0);
  const project = projects.find((p) => p.id === projectId);
  const available = FEATURES[tab].filter((f) => !project || (project.enabledModules.includes(FEATURE_MODULE[f]) && project.permissions.includes(FEATURE_PERMISSION[f])));
  const [features, setFeatures] = useState<Feature[]>(FEATURES[tab]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [drawer, setDrawer] = useState<{ feature: Feature; id: number; edit?: boolean } | null>(null);
  const shown = available.filter((f) => features.includes(f));
  const sameProject = projectId === tenant.projectId;

  const open = (feature: Feature, row: any) => {
    const path: Record<Feature, string> = {
      testPlan: `/test-plan/testPlanDetail/${row.id}`, caseReview: `/case-management/caseManagementReviewDetail/${row.id}`, testCase: '/case-management/featureCase',
      apiCase: '/api-test/management', apiScenario: '/api-test/scenario', bug: '/bug-management/index',
    };
    // details that open in a drawer stay on this page when the row belongs to the current project
    if (sameProject && ['testCase', 'apiCase', 'apiScenario', 'bug'].includes(feature)) setDrawer({ feature, id: row.id });
    else navigate(scopePath(tenant.organizationId, projectId, path[feature]));
  };
  const close = () => { setDrawer(null); setRefreshKey((k) => k + 1); };

  if (!projects.length) return <MsCard full><Empty description={translate('wb.noProject')} style={{ paddingTop: 80 }} /></MsCard>;
  return (
    <div>
      <MsCard bodyStyle={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }} className="ms-wb-sticky">
        <Select style={{ width: 240 }} value={projectId} prefix={translate('wb.project')} onChange={setProjectId} showSearch>
          {projects.map((p) => <Select.Option key={p.id} value={p.id}>{p.name}</Select.Option>)}
        </Select>
        <Select mode="multiple" style={{ minWidth: 320, maxWidth: 640 }} value={features} prefix={translate('wb.feature')} maxTagCount={4}
          onChange={(v: Feature[]) => setFeatures(v.length ? v : FEATURES[tab])}>
          {FEATURES[tab].map((f) => <Select.Option key={f} value={f}>{translate(`wb.features.${f}`)}</Select.Option>)}
        </Select>
        <div style={{ flex: 1 }} />
        <Tooltip content={translate('ra.action.refresh')} mini><Button icon={<IconRefresh />} aria-label={translate('ra.action.refresh')} onClick={() => setRefreshKey((k) => k + 1)} /></Tooltip>
      </MsCard>
      {shown.length === 0 && <MsCard full><Empty description={translate('wb.noFeature')} style={{ paddingTop: 60 }} /></MsCard>}
      {shown.map((f) => <FeatureTable key={`${f}-${projectId}`} tab={tab} feature={f} projectId={projectId} refreshKey={refreshKey} onOpen={open} />)}
      {drawer?.feature === 'testCase' && !drawer.edit && <CaseDetailDrawer id={drawer.id} onClose={close} onChanged={() => setRefreshKey((k) => k + 1)} onEdit={(id) => setDrawer({ feature: 'testCase', id, edit: true })} />}
      {drawer?.feature === 'testCase' && drawer.edit && <CaseEditDrawer id={drawer.id} onClose={close} onSaved={close} />}
      {drawer?.feature === 'bug' && !drawer.edit && <BugDetailDrawer id={drawer.id} onClose={close} onChanged={() => setRefreshKey((k) => k + 1)} onEdit={(id) => setDrawer({ feature: 'bug', id, edit: true })} />}
      {drawer?.feature === 'bug' && drawer.edit && <BugEditDrawer id={drawer.id} onClose={close} onSaved={close} />}
      {drawer?.feature === 'apiCase' && <ApiCaseDrawer id={drawer.id} onClose={close} onSaved={() => setRefreshKey((k) => k + 1)} />}
      {drawer?.feature === 'apiScenario' && <ScenarioDrawer id={drawer.id} onClose={close} onSaved={() => setRefreshKey((k) => k + 1)} />}
    </div>
  );
};

export const WorkbenchWaitPage = () => <WorkbenchListPage key="wait" tab="wait" />;
export const WorkbenchFollowedPage = () => <WorkbenchListPage key="followed" tab="followed" />;
export const WorkbenchCreatedPage = () => <WorkbenchListPage key="created" tab="created" />;
