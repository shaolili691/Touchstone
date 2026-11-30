import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Button, Drawer, Dropdown, Form, Input, InputNumber, Menu, Message, Modal, Radio, Select, Space, Spin, Switch, Table, TableColumnProps, Tabs, Tag, Tooltip,
} from '@arco-design/web-react';
import { IconArrowDown, IconArrowUp, IconCopy, IconDelete, IconDown, IconEdit, IconLeft, IconMore, IconPlayArrow, IconPlus, IconSettings } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime, formatLocalDateTime } from '../../../i18n/index.ts';
import { MsCard, confirmDanger, useRun } from '../common.tsx';
import { FollowButton } from '../workbench/follow.tsx';
import { EnumTag, HistoryPanel, MemberSelect, RESULT_COLORS, StackBar, del, post, put, useMembers, usePagedList } from './qaCommon.tsx';
import { MindMap, Topic, TopicStyle } from './mindmap/MindMap.tsx';
import { ApiReportDrawer } from '../api/report.tsx';
import {
  Collection, CollectionsPanel, FunctionalCasesTab, PlanBugsTab, PlanModal, PlanRow, ProgressCell, ReportSection, ReportView, defaultSections, execParts, isGroup,
} from './plans.tsx';

type Kind = 'api-cases' | 'api-scenarios';
const TYPE_OF: Record<Kind, 'API' | 'SCENARIO'> = { 'api-cases': 'API', 'api-scenarios': 'SCENARIO' };
type RunConfig = {
  extended?: boolean; environmentId?: number | null; executeMethod: string; stopOnFail: boolean; retryOnFail: boolean; retryTimes: number; retryInterval: number;
  resourcePoolId?: number | null;
};
const defaultConfig = (): RunConfig => ({ extended: true, environmentId: null, executeMethod: 'SERIAL', stopOnFail: false, retryOnFail: false, retryTimes: 1, retryInterval: 1000, resourcePoolId: null });
type PoolOption = { id: number; name: string; isDefault: boolean };
type TreePoint = RunConfig & { id: number; name: string; pos: number; caseCount: number };
type Branch = { type: 'FUNCTIONAL' | 'API' | 'SCENARIO'; config?: RunConfig | null; collections: TreePoint[] };
type TreeData = { branches: Branch[]; environments: { id: number; name: string }[]; resourcePools?: PoolOption[] };

/** Tab title with the count in a badge (baseline "Feature Case (214)"). */
const TabTitle = ({ label, count }: { label: string; count?: number }) => (
  <span>{label}{count ? <span className="ms-tab-count">{count}</span> : null}</span>
);

const planPath = (basename: string, id: number) => `${basename}/test-plan/testPlanDetail/${id}`;

/* ================= header ================= */

const PlanDetailHeader = ({ plan, group, onBack, onEdit, onChanged, onExecute, tabs }: {
  plan: PlanRow; group?: { id: number; num: number; name: string } | null; onBack: () => void; onEdit?: () => void; onChanged: () => void; onExecute?: () => void;
  /** The tab bar, shown at the bottom of the header card (baseline); the tab content goes in the card below. */
  tabs?: React.ReactNode;
}) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const run = useRun(onChanged);
  const archived = plan.status === 'ARCHIVED';
  const canReport = !archived && tenant.can('plan:execute') && tenant.can('plan.report:read');
  const generate = async () => {
    let r: any;
    if (await run(async () => { r = await post(`/test-plans/${plan.id}/report`); }, null)) {
      Message.success(translate('qa.plan.reportGenerated'));
      navigate(`${tenant.basename}/test-plan/testPlanReportDetail/${r.id}`);
    }
  };
  const parts = execParts(plan, translate);
  return (
    <MsCard>
      <div className="ms-plan-head">
        <div className="ms-plan-head-title">
          <Button size="mini" shape="circle" icon={<IconLeft />} onClick={onBack} aria-label="back" />
          <EnumTag kind="plan" code={plan.status} />
          {isGroup(plan) && <Tag size="small" color="purple">{translate('qa.plan.groupTag')}</Tag>}
          <Tooltip content={plan.name}><span className="ms-plan-head-name">[{plan.num}] {plan.name}</span></Tooltip>
        </div>
        <Space size={4} wrap>
          {onEdit && <Button type="text" icon={<IconEdit />} onClick={onEdit}>{translate('common.edit')}</Button>}
          {onExecute && <Button type="text" icon={<IconPlayArrow />} disabled={plan.running} onClick={onExecute} data-testid="plan-execute">{translate(plan.running ? 'qa.planx.running' : 'qa.plan.execute')}</Button>}
          {canReport && (
            <Dropdown trigger="click" droplist={(
              <Menu onClickMenuItem={(k) => { if (k === 'auto') generate(); else navigate(`${tenant.basename}/test-plan/testPlanReportCustom/${plan.id}`); }}>
                <Menu.Item key="auto">{translate('qa.planx.autoReport')}</Menu.Item>
                <Menu.Item key="custom">{translate('qa.planx.customReport')}</Menu.Item>
              </Menu>
            )}>
              <Button type="text" data-testid="plan-generate-report">{translate('qa.plan.generateReport')} <IconDown /></Button>
            </Dropdown>
          )}
          {!isGroup(plan) && tenant.can('plan:add') && (
            <Button type="text" icon={<IconCopy />} onClick={async () => {
              let r: any;
              if (await run(async () => { r = await post(`/test-plans/${plan.id}/copy`); }, 'common.copied')) navigate(planPath(tenant.basename, r.id));
            }}>{translate('common.copy')}</Button>
          )}
          <FollowButton type="plan" id={plan.id} size="default" />
          {(tenant.can('plan:update') || tenant.can('plan:delete')) && (
            <Dropdown trigger="click" position="br" droplist={(
              <Menu onClickMenuItem={(key) => {
                if (key === 'archive') confirmDanger(translate('qa.plan.archiveConfirm', { name: plan.name }), translate(isGroup(plan) ? 'qa.plan.archiveGroupHint' : 'qa.plan.archiveHint'), translate('qa.archive'), () => run(() => post(`/test-plans/${plan.id}/archive`)));
                if (key === 'delete') confirmDanger(translate('qa.plan.deleteConfirm', { name: plan.name }), translate(isGroup(plan) ? 'qa.plan.deleteGroupHint' : 'qa.plan.deleteHint'), translate('common.delete'), async () => { if (await run(() => del(`/test-plans/${plan.id}`), 'common.deleted')) onBack(); });
              }}>
                {tenant.can('plan:update') && !archived && <Menu.Item key="archive">{translate('qa.archive')}</Menu.Item>}
                {tenant.can('plan:delete') && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
              </Menu>
            )}><Button type="text" icon={<IconMore />}>{translate('qa.planx.more')}</Button></Dropdown>
          )}
        </Space>
      </div>
      {/* baseline: "Executed n / m   Passing rate x%" on one line, the coloured progress bar below */}
      <div className="ms-plan-head-stats">
        <span className="ms-plan-stat"><span>{translate('qa.planx.executed')}</span><b data-testid="plan-executed">{plan.executedCount}<i> / {plan.caseCount}</i></b></span>
        <span className="ms-plan-stat"><span>{translate('qa.planx.passingRate')}</span><b>{plan.passRate}%</b></span>
      </div>
      <Tooltip content={parts.map((p) => `${p.label}: ${p.value}`).join('  ')}>
        <div className="ms-plan-progress" data-testid="plan-progress">
          {plan.caseCount > 0 && parts.filter((p) => p.value > 0).map((p, i) => <div key={i} style={{ width: `${(100 * p.value) / plan.caseCount}%`, background: p.color }} />)}
        </div>
      </Tooltip>
      <div>
        <div>
          <div className="ms-plan-head-meta">
            {group && <>{translate('qa.plan.group')}: <span className="ms-link" role="link" tabIndex={0} onClick={() => navigate(planPath(tenant.basename, group.id))}>[{group.num}] {group.name}</span> · </>}
            {plan.plannedStart ? `${translate('qa.plan.plannedPeriod')}: ${formatDateTime(plan.plannedStart)} ~ ${formatDateTime(plan.plannedEnd)}` : translate('qa.plan.noPeriod')}
            {' · '}{translate('qa.plan.passThreshold')}: {plan.passThreshold}%
          </div>
        </div>
      </div>
      {tabs && <div className="ms-plan-head-tabs">{tabs}</div>}
    </MsCard>
  );
};

/* ================= run config ================= */

const RunConfigForm = ({ value, onChange, environments, pools, inheritable }: {
  value: RunConfig; onChange: (v: RunConfig) => void; environments: { id: number; name: string }[]; pools: PoolOption[]; inheritable: boolean;
}) => {
  const translate = useTranslate();
  const set = (k: keyof RunConfig) => (v: any) => onChange({ ...value, [k]: v });
  const disabled = inheritable && value.extended !== false;
  return (
    <Form layout="vertical">
      {inheritable && (
        <Form.Item label={translate('qa.planx.inherit')} extra={translate('qa.planx.inheritHint')}>
          <Switch checked={value.extended !== false} onChange={set('extended')} data-testid="config-inherit" />
        </Form.Item>
      )}
      <Form.Item label={translate('qa.planx.environment')}>
        <Select disabled={disabled} allowClear value={value.environmentId ?? undefined} onChange={(v) => set('environmentId')(v ?? null)} placeholder={translate('pm.env.noEnvironment')}>
          {environments.map((e) => <Select.Option key={e.id} value={e.id}>{e.name}</Select.Option>)}
        </Select>
      </Form.Item>
      <Form.Item label={translate('sys.pool.resourcePool')}>
        <Select disabled={disabled} value={value.resourcePoolId ?? pools.find((x) => x.isDefault)?.id ?? undefined} data-testid="config-pool"
          onChange={(v) => set('resourcePoolId')(pools.find((x) => x.id === v)?.isDefault ? null : v)}>
          {pools.map((x) => <Select.Option key={x.id} value={x.id}>{x.name}</Select.Option>)}
        </Select>
      </Form.Item>
      <Form.Item label={translate('qa.planx.executeMethod')}>
        <Radio.Group disabled={disabled} value={value.executeMethod} onChange={set('executeMethod')}>
          <Radio value="SERIAL">{translate('qa.planx.serial')}</Radio>
          <Radio value="PARALLEL">{translate('qa.planx.parallel')}</Radio>
        </Radio.Group>
      </Form.Item>
      {value.executeMethod === 'SERIAL' && (
        <Form.Item label={translate('qa.planx.stopOnFail')}><Switch disabled={disabled} checked={value.stopOnFail} onChange={set('stopOnFail')} /></Form.Item>
      )}
      <Form.Item label={translate('qa.planx.retryOnFail')}><Switch disabled={disabled} checked={value.retryOnFail} onChange={set('retryOnFail')} /></Form.Item>
      {value.retryOnFail && (
        <Space size={16}>
          <Form.Item label={translate('qa.planx.retryTimes')}><InputNumber disabled={disabled} min={1} max={10} value={value.retryTimes} onChange={(v) => set('retryTimes')(v ?? 1)} style={{ width: 140 }} /></Form.Item>
          <Form.Item label={translate('qa.planx.retryInterval')}><InputNumber disabled={disabled} min={0} max={60000} step={100} suffix="ms" value={value.retryInterval} onChange={(v) => set('retryInterval')(v ?? 0)} style={{ width: 160 }} /></Form.Item>
        </Space>
      )}
    </Form>
  );
};

/* ================= test planning (mind map) ================= */

const BRANCH_TITLE: Record<string, string> = { FUNCTIONAL: 'qa.planx.functionalCases', API: 'qa.planx.apiCases', SCENARIO: 'qa.planx.scenarios' };

const PlanningTab = ({ plan, onSaved, onAssociate }: { plan: PlanRow; onSaved: () => void; onAssociate: (type: string, collectionId: number) => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [data, setData] = useState<TreeData | null>(null);
  const [root, setRoot] = useState<Topic | null>(null);
  const [configs, setConfigs] = useState<Record<string, RunConfig>>({});
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [configOf, setConfigOf] = useState<string | null>(null);
  const editable = tenant.can('plan:update') && plan.status !== 'ARCHIVED';
  const load = useCallback(() => projectFetch<TreeData>(`/test-plans/${plan.id}/tree`).then((d) => {
    setData(d);
    const cfg: Record<string, RunConfig> = {}; const cnt: Record<string, number> = {};
    const tree: Topic = {
      id: 'root', title: translate('qa.planx.planning'), children: d.branches.map((b) => {
        if (b.config) cfg[`b-${b.type}`] = { ...defaultConfig(), ...b.config };
        return {
          id: `b-${b.type}`, title: b.type, children: b.collections.map((c) => {
            cfg[`c-${c.id}`] = { extended: c.extended, environmentId: c.environmentId, executeMethod: c.executeMethod, stopOnFail: c.stopOnFail, retryOnFail: c.retryOnFail, retryTimes: c.retryTimes, retryInterval: c.retryInterval, resourcePoolId: c.resourcePoolId };
            cnt[`c-${c.id}`] = c.caseCount;
            return { id: `c-${c.id}`, title: c.name, children: [] };
          }),
        };
      }),
    };
    setConfigs(cfg); setCounts(cnt); setRoot(tree); setDirty(false);
  }).catch((e) => Message.error(e.message)), [plan.id, translate]);
  useEffect(() => { load(); }, [load]);

  const branchOf = useCallback((id: string): string | null => {
    if (!root) return null;
    const b = root.children.find((x) => x.id === id || x.children.some((c) => c.id === id));
    return b ? b.id.slice(2) : null;
  }, [root]);
  const envName = (id?: number | null) => data?.environments.find((e) => e.id === id)?.name;
  const poolName = (id?: number | null) => (data?.resourcePools || []).find((x) => (id ? x.id === id : x.isDefault))?.name;

  const decorate = useCallback((t: Topic, depth: number): TopicStyle => {
    if (depth === 0) return { kind: 'root', locked: true };
    if (depth === 1) return { kind: 'module', label: translate(BRANCH_TITLE[t.title] || t.title), fixed: true };
    const type = branchOf(t.id);
    const tags = [{ text: `${translate('qa.planx.caseCount')} ${counts[t.id] ?? 0}`, color: 'rgb(var(--primary-6))', bg: 'rgb(var(--primary-1))' }];
    if (type && type !== 'FUNCTIONAL') {
      const own = configs[t.id] || defaultConfig();
      const eff = own.extended !== false ? (configs[`b-${type}`] || defaultConfig()) : own;
      tags.push({ text: envName(eff.environmentId) || translate('qa.planx.defaultEnvironment'), color: 'rgb(var(--success-6))', bg: 'rgb(var(--success-1))' });
      tags.push({ text: poolName(eff.resourcePoolId) || translate('sys.pool.poolDefault'), color: 'rgb(var(--link-6))', bg: 'rgb(var(--link-1))' });
      tags.push({ text: translate(eff.executeMethod === 'PARALLEL' ? 'qa.planx.parallel' : 'qa.planx.serial'), color: 'rgb(var(--orange-6))', bg: 'rgb(var(--orange-1))' });
    }
    return { kind: 'case', label: t.title || translate('qa.planx.defaultPoint'), tags };
  }, [translate, branchOf, counts, configs, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (cfgs: Record<string, RunConfig> = configs) => {
    if (!root) return;
    const branches = root.children.map((b) => {
      const type = b.id.slice(2);
      return {
        type, config: type === 'FUNCTIONAL' ? null : cfgs[b.id] || defaultConfig(),
        collections: b.children.map((c) => ({ id: c.id.startsWith('c-') ? Number(c.id.slice(2)) : null, name: c.title === translate('qa.minder.newTopic') ? '' : c.title, ...defaultConfig(), ...(cfgs[c.id] || {}) })),
      };
    });
    if (branches.some((b) => b.collections.length === 0)) { Message.warning(translate('qa.planx.branchNeedsPoint')); return; }
    setSaving(true);
    try { await put(`/test-plans/${plan.id}/tree`, { branches }); Message.success(translate('common.saved')); await load(); onSaved(); } catch (e: any) { Message.error(e.message); } finally { setSaving(false); }
  };

  if (!root || !data) return <Spin style={{ display: 'block', margin: 48 }} />;
  const configType = configOf ? (configOf.startsWith('b-') ? configOf.slice(2) : branchOf(configOf)) : null;
  return (
    <div data-testid="plan-planning">
      <MindMap root={root} height={560} readOnly={!editable} decorate={decorate} dirty={dirty} saving={saving} onSave={editable ? () => save() : undefined}
        onChange={editable ? (t) => { setRoot(t); setDirty(true); } : undefined}
        childOptions={(t, depth) => (depth === 1 ? [{ key: 'point', label: translate('qa.planx.point'), title: '' }] : [])}
        siblingOptions={(t, depth) => (depth === 2 ? [{ key: 'point', label: translate('qa.planx.point'), title: '' }] : [])}
        canDrop={(dragged, target) => branchOf(target.id) === branchOf(dragged.id) && target.id.startsWith('b-')}
        nodeMenuExtra={(t, depth) => {
          const type = depth === 1 ? t.id.slice(2) : branchOf(t.id);
          return (
            <>
              {depth === 2 && t.id.startsWith('c-') && tenant.can('plan:associate') && plan.status !== 'ARCHIVED' && (
                <Tooltip content={translate('qa.plan.associateCases')} mini>
                  <Button size="small" type="text" icon={<IconPlus />} className="ms-minder-icon-btn" aria-label="associate-cases" onClick={() => onAssociate(type!, Number(t.id.slice(2)))} />
                </Tooltip>
              )}
              {type && type !== 'FUNCTIONAL' && depth >= 1 && (
                <Tooltip content={translate('qa.planx.runConfig')} mini>
                  <Button size="small" type="text" icon={<IconSettings />} className="ms-minder-icon-btn" aria-label="run-config" onClick={() => setConfigOf(t.id)} />
                </Tooltip>
              )}
            </>
          );
        }} />
      {configOf && configType && (
        <ConfigDrawer title={`${translate('qa.planx.runConfig')} · ${configOf.startsWith('b-') ? translate(BRANCH_TITLE[configType]) : (root.children.flatMap((b) => b.children).find((c) => c.id === configOf)?.title || translate('qa.planx.defaultPoint'))}`}
          initial={configs[configOf] || defaultConfig()} inheritable={!configOf.startsWith('b-')} environments={data.environments} pools={data.resourcePools || []} readOnly={!editable}
          onClose={() => setConfigOf(null)} onOk={(v) => { const next = { ...configs, [configOf]: v }; setConfigs(next); setConfigOf(null); save(next); }} />
      )}
    </div>
  );
};

const ConfigDrawer = ({ title, initial, inheritable, environments, pools, readOnly, onClose, onOk }: {
  title: string; initial: RunConfig; inheritable: boolean; environments: { id: number; name: string }[]; pools: PoolOption[]; readOnly: boolean; onClose: () => void; onOk: (v: RunConfig) => void;
}) => {
  const translate = useTranslate();
  const [value, setValue] = useState(initial);
  return (
    <Drawer visible width={480} title={title} onCancel={onClose} onOk={() => onOk(value)} okText={translate('qa.planx.confirmConfig')} footer={readOnly ? null : undefined} unmountOnExit>
      <RunConfigForm value={value} onChange={setValue} environments={environments} pools={pools} inheritable={inheritable} />
    </Drawer>
  );
};

/* ================= API cases / scenarios ================= */

type AutoRow = {
  id: number; resourceId: number; num: number; name: string; priority: string; protocol?: string; method?: string; path?: string; stepCount?: number; deleted: boolean;
  collectionId: number; collectionName: string; moduleName?: string; executorId?: number; executorName?: string; result: string; reportId?: number; executedAt?: string;
};

/** Picks API cases or scenarios (any page) to associate with a test point. */
export const AutoPickerModal = ({ kind, planId, collectionId, onClose, onDone }: { kind: Kind; planId: number; collectionId?: number | null; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [points, setPoints] = useState<Collection[]>([]);
  const [point, setPoint] = useState<number | undefined>(collectionId ?? undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    projectFetch<Collection[]>(`/test-plans/${planId}/collections?type=${TYPE_OF[kind]}`).then((p) => { setPoints(p); setPoint((x) => x ?? p[0]?.id); }).catch(() => setPoints([]));
  }, [planId, kind]);
  const list = usePagedList<any>(kind === 'api-cases' ? '/api-cases' : '/api-scenarios', { keyword });
  const columns: TableColumnProps<any>[] = kind === 'api-cases' ? [
    { title: 'ID', dataIndex: 'num', width: 90 },
    { title: translate('qa.planx.caseName'), dataIndex: 'name', ellipsis: true },
    { title: translate('qa.planx.request'), dataIndex: 'path', ellipsis: true, render: (v, r) => <span><Tag size="small" color="arcoblue">{r.method || r.protocol}</Tag> {v || r.definitionName}</span> },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
  ] : [
    { title: 'ID', dataIndex: 'num', width: 90 },
    { title: translate('qa.planx.scenarioName'), dataIndex: 'name', ellipsis: true },
    { title: translate('qa.planx.steps'), dataIndex: 'stepCount', width: 90 },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
  ];
  return (
    <Modal visible style={{ width: 900 }} title={translate(kind === 'api-cases' ? 'qa.planx.associateApi' : 'qa.planx.associateScenario')} onCancel={onClose}
      okButtonProps={{ disabled: selected.length === 0 || !point, loading: busy }}
      onOk={async () => {
        setBusy(true);
        try {
          const r: any = await post(`/test-plans/${planId}/${kind}`, { ids: selected, collectionId: point });
          Message.success(translate('qa.planx.associated', { count: r?.added ?? 0 })); onDone(); onClose();
        } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
      }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
        <Select prefix={translate('qa.planx.point')} value={point} onChange={setPoint} style={{ width: 280 }} data-testid="picker-point">
          {points.map((c) => <Select.Option key={c.id} value={c.id}>{c.name || translate('qa.planx.defaultPoint')}</Select.Option>)}
        </Select>
        <Input.Search allowClear style={{ width: 260 }} placeholder={translate('qa.planx.searchHint')} onSearch={setKeyword} onClear={() => setKeyword('')} />
      </div>
      <Table rowKey="id" size="small" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} border={false}
        rowSelection={{ type: 'checkbox', selectedRowKeys: selected, preserveSelectedRowKeys: true, onChange: (k) => setSelected(k as number[]) } as any} noDataElement={translate('common.empty')} />
      <div style={{ color: 'var(--color-text-3)', marginTop: 8 }}>{translate('platform.users.selectedCount', { count: selected.length })}</div>
    </Modal>
  );
};

const AutoCasesTab = ({ plan, kind, onChanged, refreshKey, onPick }: { plan: PlanRow; kind: Kind; onChanged: () => void; refreshKey: number; onPick: (collectionId: number | null) => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const members = useMembers();
  const id = plan.id;
  const type = TYPE_OF[kind];
  const [points, setPoints] = useState<Collection[]>([]);
  const [point, setPoint] = useState<number | null>(null);
  const [filters, setFilters] = useState({ keyword: '', result: undefined as string | undefined });
  const [selected, setSelected] = useState<number[]>([]);
  const [report, setReport] = useState<number | null>(null);
  const [running, setRunning] = useState<number[]>([]);
  const [batch, setBatch] = useState<null | 'assign' | 'move'>(null);
  const [batchExecutor, setBatchExecutor] = useState<number | undefined>();
  const [batchPoint, setBatchPoint] = useState<number | undefined>();
  const loadPoints = useCallback(() => projectFetch<Collection[]>(`/test-plans/${id}/collections?type=${type}`).then(setPoints).catch(() => setPoints([])), [id, type]);
  useEffect(() => { loadPoints(); }, [loadPoints, refreshKey]);
  const params = useMemo(() => ({ ...filters, collectionId: point ?? undefined }), [filters, point]);
  const list = usePagedList<AutoRow>(`/test-plans/${id}/${kind}`, params);
  useEffect(() => { list.reload(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = useCallback(() => { list.reload(); loadPoints(); setSelected([]); onChanged(); }, [list, loadPoints, onChanged]);
  const run = useRun(refresh);
  const archived = plan.status === 'ARCHIVED';
  const canExecute = tenant.can('plan:execute') && !archived;
  const canAssociate = tenant.can('plan:associate') && !archived;
  const canUpdate = tenant.can('plan:update') && !archived;
  const runRows = async (ids: number[]) => {
    setRunning((r) => [...r, ...ids]);
    let ok = 0;
    for (const rid of ids) {
      try { const r: any = await post(`/test-plans/${id}/${kind}/${rid}/run`); if (r?.result === 'SUCCESS') ok++; } catch (e: any) { Message.error(e.message); }
      setRunning((r) => r.filter((x) => x !== rid));
    }
    Message.info(translate('qa.planx.runDone', { ok, count: ids.length }));
    refresh();
  };
  const columns: TableColumnProps<AutoRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 100 },
    { title: translate(kind === 'api-cases' ? 'qa.planx.caseName' : 'qa.planx.scenarioName'), dataIndex: 'name', width: 220, ellipsis: true, render: (v, r) => <span>{v}{r.deleted && <Tag size="small" style={{ marginLeft: 6 }}>{translate('qa.planx.deleted')}</Tag>}</span> },
    ...(kind === 'api-cases'
      ? [{ title: translate('qa.planx.request'), dataIndex: 'path', ellipsis: true, render: (v: string, r: AutoRow) => <span><Tag size="small" color="arcoblue">{r.method || r.protocol}</Tag> {v || '-'}</span> }]
      : [{ title: translate('qa.planx.steps'), dataIndex: 'stepCount', width: 90 }]),
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
    { title: translate('qa.planx.point'), dataIndex: 'collectionName', width: 140, ellipsis: true, render: (v) => v || translate('qa.planx.defaultPoint') },
    { title: translate('qa.plan.result'), dataIndex: 'result', width: 100, render: (v, r) => (running.includes(r.id) ? <Tag color="arcoblue">{translate('qa.planx.running')}</Tag> : <EnumTag kind="exec" code={v} />) },
    { title: translate('qa.plan.executor'), dataIndex: 'executorName', width: 120, render: (v) => v || '-' },
    { title: translate('qa.plan.executedAt'), dataIndex: 'executedAt', width: 170, render: (v) => (v ? formatDateTime(v) : '-') },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 200, fixed: 'right',
      render: (_: any, r) => (
        <Space size={0}>
          {canExecute && <Button type="text" size="small" disabled={running.includes(r.id) || r.deleted} onClick={() => runRows([r.id])}>{translate('qa.plan.execute')}</Button>}
          {r.reportId && <Button type="text" size="small" onClick={() => setReport(r.reportId!)}>{translate('qa.planx.viewReport')}</Button>}
          {canAssociate && <Button type="text" size="small" onClick={() => run(() => post(`/test-plans/${id}/${kind}/remove`, { ids: [r.id] }))}>{translate('qa.disassociate')}</Button>}
        </Space>
      ),
    },
  ];
  return (
    <div style={{ display: 'flex', gap: 16 }} data-testid={`plan-${kind}`}>
      <CollectionsPanel planId={id} type={type} collections={points} selected={point} onSelect={setPoint} editable={canUpdate} onChanged={refresh} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8, flexWrap: 'wrap' }}>
          <Space>
            {canAssociate && <Button type="primary" icon={<IconPlus />} onClick={() => onPick(point)}>{translate(kind === 'api-cases' ? 'qa.planx.associateApi' : 'qa.planx.associateScenario')}</Button>}
          </Space>
          <Space>
            <Select allowClear placeholder={translate('qa.plan.result')} value={filters.result} onChange={(v) => setFilters((f) => ({ ...f, result: v }))} style={{ width: 120 }}>
              {['SUCCESS', 'ERROR', 'PENDING'].map((c) => <Select.Option key={c} value={c}>{translate(`qa.enum.exec.${c}`)}</Select.Option>)}
            </Select>
            <Input.Search allowClear style={{ width: 220 }} placeholder={translate('qa.planx.searchHint')} onSearch={(v) => setFilters((f) => ({ ...f, keyword: v }))} onClear={() => setFilters((f) => ({ ...f, keyword: '' }))} />
          </Space>
        </div>
        <Table<AutoRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} scroll={{ x: 1300 }} border={false}
          rowSelection={canExecute || canAssociate ? { type: 'checkbox', selectedRowKeys: selected, onChange: (keys) => setSelected(keys as number[]) } : undefined} noDataElement={translate('qa.plan.noCases')} />
        {selected.length > 0 && (
          <div className="ms-batch-bar">
            <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
            {canExecute && <Button size="small" onClick={() => { const ids = selected; setSelected([]); runRows(ids); }}>{translate('qa.plan.batchExecute')}</Button>}
            {canUpdate && <Button size="small" onClick={() => { setBatchExecutor(undefined); setBatch('assign'); }}>{translate('qa.plan.assign')}</Button>}
            {canUpdate && points.length > 1 && <Button size="small" onClick={() => { setBatchPoint(undefined); setBatch('move'); }}>{translate('qa.collection.moveTo')}</Button>}
            {canAssociate && <Button size="small" onClick={() => run(() => post(`/test-plans/${id}/${kind}/remove`, { ids: selected }))}>{translate('qa.disassociate')}</Button>}
            <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
          </div>
        )}
      </div>
      {report !== null && <ApiReportDrawer id={report} onClose={() => setReport(null)} />}
      {batch === 'assign' && (
        <Modal visible title={translate('qa.plan.assign')} onCancel={() => setBatch(null)}
          onOk={async () => { if (await run(() => post(`/test-plans/${id}/${kind}/assign`, { ids: selected, executorId: batchExecutor ?? null }))) setBatch(null); }}>
          <MemberSelect members={members} value={batchExecutor} onChange={setBatchExecutor} placeholder={translate('qa.plan.executor')} style={{ width: '100%' }} />
        </Modal>
      )}
      {batch === 'move' && (
        <Modal visible title={translate('qa.collection.moveTo')} onCancel={() => setBatch(null)} okButtonProps={{ disabled: !batchPoint }}
          onOk={async () => { if (await run(() => post(`/test-plans/${id}/${kind}/move`, { ids: selected, collectionId: batchPoint }))) setBatch(null); }}>
          <Select value={batchPoint} onChange={setBatchPoint} style={{ width: '100%' }}>
            {points.map((c) => <Select.Option key={c.id} value={c.id}>{c.name || translate('qa.planx.defaultPoint')}</Select.Option>)}
          </Select>
        </Modal>
      )}
    </div>
  );
};

/* ================= execution history ================= */

type ExecRow = {
  id: number; num: number; planId: number; planNum?: number; planName?: string; triggerMode: string; status: string; result: string; total: number; done: number;
  reportId?: number | null; operator?: string; startTime: string; endTime?: string; error?: string; resourcePoolName?: string;
};
const EXEC_COLORS: Record<string, string> = { RUNNING: 'arcoblue', COMPLETED: 'green', STOPPED: 'gray' };

const ExecutionHistoryTab = ({ plan, refreshKey, onChanged }: { plan: PlanRow; refreshKey: number; onChanged: () => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const [status, setStatus] = useState<string | undefined>();
  const params = useMemo(() => ({ status }), [status]);
  const list = usePagedList<ExecRow>(`/test-plans/${plan.id}/executions`, params);
  const run = useRun(() => list.reload());
  useEffect(() => { list.reload(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // keep polling while an execution is running; refresh the plan when one finishes
  const wasRunning = useRef(false);
  const anyRunning = list.data.some((r) => r.status === 'RUNNING');
  useEffect(() => {
    if (wasRunning.current && !anyRunning) onChanged();
    wasRunning.current = anyRunning;
    if (!anyRunning) return undefined;
    const t = setTimeout(() => list.reload(), 2000);
    return () => clearTimeout(t);
  }, [list.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns: TableColumnProps<ExecRow>[] = [
    { title: translate('qa.planx.taskId'), dataIndex: 'num', width: 110 },
    ...(isGroup(plan) ? [{ title: translate('qa.plan.name'), dataIndex: 'planName', width: 200, ellipsis: true, render: (v: string, r: ExecRow) => <span className="ms-link" role="link" tabIndex={0} onClick={() => navigate(planPath(tenant.basename, r.planId))}>[{r.planNum}] {v}</span> }] : []),
    { title: translate('qa.planx.triggerMode'), dataIndex: 'triggerMode', width: 110, render: (v) => translate(`qa.report.triggers.${v}`, { _: v }) },
    { title: translate('qa.planx.execStatus'), dataIndex: 'status', width: 110, render: (v, r) => <Tooltip content={r.error} disabled={!r.error}><Tag color={EXEC_COLORS[v]}>{translate(`qa.planx.execStatuses.${v}`)}</Tag></Tooltip> },
    { title: translate('qa.planx.execResult'), dataIndex: 'result', width: 100, render: (v, r) => (r.status === 'RUNNING' ? '-' : <EnumTag kind="exec" code={v} />) },
    { title: translate('qa.planx.execProgress'), dataIndex: 'done', width: 180, render: (_: any, r) => <Space><StackBar total={r.total || 1} width={100} parts={[{ value: r.total ? r.done : 1, color: RESULT_COLORS.SUCCESS, label: translate('qa.planx.executed') }]} /><span>{r.done}/{r.total}</span></Space> },
    { title: translate('sys.pool.resourcePool'), dataIndex: 'resourcePoolName', width: 150, ellipsis: true, render: (v) => v || '-' },
    { title: translate('qa.planx.operator'), dataIndex: 'operator', width: 120, render: (v) => v || '-' },
    { title: translate('qa.planx.startTime'), dataIndex: 'startTime', width: 170, render: (v) => formatDateTime(v) },
    { title: translate('qa.planx.endTime'), dataIndex: 'endTime', width: 170, render: (v) => (v ? formatDateTime(v) : '-') },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 140, fixed: 'right',
      render: (_: any, r) => (
        <Space size={0}>
          {r.reportId && <Button type="text" size="small" onClick={() => navigate(`${tenant.basename}/test-plan/testPlanReportDetail/${r.reportId}`)}>{translate('qa.planx.viewReport')}</Button>}
          {r.status === 'RUNNING' && tenant.can('plan:execute') && <Button type="text" size="small" status="danger" onClick={() => run(() => post(`/test-plans/executions/${r.id}/stop`), null)}>{translate('qa.planx.stop')}</Button>}
        </Space>
      ),
    },
  ];
  return (
    <div data-testid="plan-executions">
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        <Select allowClear placeholder={translate('qa.planx.execStatus')} value={status} onChange={setStatus} style={{ width: 140 }}>
          {['RUNNING', 'COMPLETED', 'STOPPED'].map((s) => <Select.Option key={s} value={s}>{translate(`qa.planx.execStatuses.${s}`)}</Select.Option>)}
        </Select>
      </div>
      <Table<ExecRow> rowKey="id" loading={list.loading && !anyRunning} columns={columns} data={list.data} pagination={list.pagination} scroll={{ x: 1300 }} border={false} noDataElement={translate('common.empty')} />
    </div>
  );
};

/* ================= page ================= */

export const PlanDetailPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const [plan, setPlan] = useState<PlanRow | null>(null);
  const [group, setGroup] = useState<{ id: number; num: number; name: string } | null>(null);
  const [tab, setTab] = useState('planning');
  const [editing, setEditing] = useState(false);
  const [addingPlan, setAddingPlan] = useState(false);
  const [picking, setPicking] = useState<{ kind: Kind; collectionId?: number | null } | null>(null);
  const [pickingFunctional, setPickingFunctional] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const loadPlan = useCallback(() => projectFetch<{ plan: PlanRow; group: any }>(`/test-plans/${id}`).then((r) => { setPlan(r.plan); setGroup(r.group); }).catch((e) => Message.error(e.message)), [id]);
  useEffect(() => { setPlan(null); setTab('planning'); loadPlan(); }, [loadPlan]);
  const refreshAll = useCallback(() => { loadPlan(); setRefreshKey((k) => k + 1); }, [loadPlan]);
  const run = useRun(refreshAll);
  const back = () => navigate(`${tenant.basename}/test-plan/testPlanIndex`);
  useEffect(() => { if (plan && isGroup(plan) && !['plans', 'bugs', 'executions', 'history'].includes(tab)) setTab('plans'); }, [plan, tab]);
  // the plan's status / counts change while an execution runs
  useEffect(() => {
    if (!plan?.running) return undefined;
    const t = setTimeout(() => loadPlan(), 3000);
    return () => clearTimeout(t);
  }, [plan, loadPlan]);

  if (!plan) return <MsCard full><Spin style={{ display: 'block', margin: 48 }} /></MsCard>;
  const archived = plan.status === 'ARCHIVED';
  const autoCount = (plan.apiCaseCount || 0) + (plan.apiScenarioCount || 0);
  const execute = async () => {
    if (await run(() => post(`/test-plans/${id}/execute`), 'qa.planx.executionStarted')) setTab('executions');
  };
  const canRun = tenant.can('plan:execute') && !archived && (isGroup(plan) ? (plan.children || []).length > 0 : true);
  // the header card carries the tab bar (baseline); Tabs renders the content in its own card below
  const renderHeader = (props: any, DefaultHeader: any) => (
    <PlanDetailHeader plan={plan} group={group} onBack={back} onChanged={refreshAll} tabs={<DefaultHeader {...props} />}
      onEdit={tenant.can('plan:update') && !archived ? () => setEditing(true) : undefined} onExecute={canRun ? execute : undefined} />
  );
  const associateMenu = (
    <Menu onClickMenuItem={(k) => { if (k === 'FUNCTIONAL') setPickingFunctional(true); else setPicking({ kind: k as Kind }); }}>
      <Menu.Item key="FUNCTIONAL">{translate('qa.planx.functionalCases')}</Menu.Item>
      <Menu.Item key="api-cases">{translate('qa.planx.apiCases')}</Menu.Item>
      <Menu.Item key="api-scenarios">{translate('qa.planx.scenarios')}</Menu.Item>
    </Menu>
  );

  if (isGroup(plan)) {
    const kids = plan.children || [];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Tabs className="ms-plan-tabs" activeTab={tab} onChange={setTab} renderTabHeader={renderHeader}>
            <Tabs.TabPane key="plans" title={`${translate('qa.plan.plans')} ${kids.length}`}>
              {tenant.can('plan:add') && !archived && <Button type="primary" icon={<IconPlus />} style={{ marginBottom: 12 }} onClick={() => setAddingPlan(true)}>{translate('qa.plan.addPlanToGroup')}</Button>}
              <Table<PlanRow> rowKey="id" data={kids} pagination={false} border={false} noDataElement={translate('qa.plan.groupEmpty')}
                columns={[
                  { title: 'ID', dataIndex: 'num', width: 100 },
                  { title: translate('qa.plan.name'), dataIndex: 'name', ellipsis: true, render: (v, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => navigate(planPath(tenant.basename, r.id))}>{v}</span> },
                  { title: translate('qa.plan.status'), dataIndex: 'status', width: 100, render: (v) => <EnumTag kind="plan" code={v} /> },
                  { title: translate('qa.plan.passRate'), dataIndex: 'passRate', width: 100, render: (v) => `${v}%` },
                  { title: translate('qa.plan.progress'), dataIndex: 'executeRate', width: 220, render: (_: any, r) => <ProgressCell r={r} /> },
                  { title: translate('qa.plan.bugCount'), dataIndex: 'bugCount', width: 80 },
                  {
                    title: translate('common.actions'), dataIndex: 'op', width: 120,
                    render: (_: any, r) => tenant.can('plan:update') && !archived && (
                      <Button type="text" size="small" onClick={() => run(() => put(`/test-plans/${r.id}`, { ...r, groupId: null, type: r.type }))}>{translate('qa.plan.removeFromGroup')}</Button>
                    ),
                  },
                ]} />
            </Tabs.TabPane>
            <Tabs.TabPane key="bugs" title={<TabTitle label={translate('qa.planx.bugList')} count={plan.bugCount} />}><PlanBugsTab planId={id} refreshKey={refreshKey} /></Tabs.TabPane>
            <Tabs.TabPane key="executions" title={translate('qa.planx.executionHistory')}><ExecutionHistoryTab plan={plan} refreshKey={refreshKey} onChanged={loadPlan} /></Tabs.TabPane>
            <Tabs.TabPane key="history" title={translate('qa.planx.changeHistory')}><HistoryPanel path={`/test-plans/${id}/history`} /></Tabs.TabPane>
          </Tabs>
        {editing && <PlanModal row={plan} type="GROUP" onClose={() => setEditing(false)} onSaved={() => loadPlan()} />}
        {addingPlan && <PlanModal row={null} type="TEST_PLAN" defaultGroupId={id} onClose={() => setAddingPlan(false)} onSaved={() => loadPlan()} />}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Tabs className="ms-plan-tabs" activeTab={tab} onChange={setTab} destroyOnHide renderTabHeader={renderHeader}>
          <Tabs.TabPane key="planning" title={translate('qa.planx.planning')}>
            <PlanningTab plan={plan} onSaved={refreshAll}
              onAssociate={(type, collectionId) => (type === 'FUNCTIONAL' ? (setTab('functional'), setPickingFunctional(true)) : setPicking({ kind: type === 'API' ? 'api-cases' : 'api-scenarios', collectionId }))} />
            {autoCount === 0 && <div style={{ color: 'var(--color-text-3)', fontSize: 12, marginTop: 8 }}>{translate('qa.planx.planningHint')}</div>}
          </Tabs.TabPane>
          <Tabs.TabPane key="functional" title={<TabTitle label={translate('qa.planx.functionalCases')} count={plan.functionalCount ?? 0} />}>
            <FunctionalCasesTabWithPicker plan={plan} onChanged={refreshAll} refreshKey={refreshKey} associateMenu={associateMenu} picking={pickingFunctional} onPickingDone={() => setPickingFunctional(false)} />
          </Tabs.TabPane>
          {(plan.apiCaseCount || 0) > 0 && (
            <Tabs.TabPane key="api-cases" title={<TabTitle label={translate('qa.planx.apiCases')} count={plan.apiCaseCount} />}>
              <AutoCasesTab plan={plan} kind="api-cases" onChanged={refreshAll} refreshKey={refreshKey} onPick={(c) => setPicking({ kind: 'api-cases', collectionId: c })} />
            </Tabs.TabPane>
          )}
          {(plan.apiScenarioCount || 0) > 0 && (
            <Tabs.TabPane key="api-scenarios" title={<TabTitle label={translate('qa.planx.scenarios')} count={plan.apiScenarioCount} />}>
              <AutoCasesTab plan={plan} kind="api-scenarios" onChanged={refreshAll} refreshKey={refreshKey} onPick={(c) => setPicking({ kind: 'api-scenarios', collectionId: c })} />
            </Tabs.TabPane>
          )}
          <Tabs.TabPane key="bugs" title={<TabTitle label={translate('qa.planx.bugList')} count={plan.bugCount} />}><PlanBugsTab planId={id} refreshKey={refreshKey} /></Tabs.TabPane>
          <Tabs.TabPane key="executions" title={translate('qa.planx.executionHistory')}><ExecutionHistoryTab plan={plan} refreshKey={refreshKey} onChanged={refreshAll} /></Tabs.TabPane>
          <Tabs.TabPane key="history" title={translate('qa.planx.changeHistory')}><HistoryPanel path={`/test-plans/${id}/history`} /></Tabs.TabPane>
        </Tabs>
      {picking && (
        <AutoPickerModal kind={picking.kind} planId={id} collectionId={picking.collectionId} onClose={() => setPicking(null)}
          onDone={() => { refreshAll(); setTab(picking.kind); }} />
      )}
      {editing && <PlanModal row={plan} type="TEST_PLAN" onClose={() => setEditing(false)} onSaved={() => loadPlan()} />}
    </div>
  );
};

/** The functional tab, also opened with its case picker from the planning map / associate menu. */
const FunctionalCasesTabWithPicker = ({ picking, onPickingDone, ...rest }: React.ComponentProps<typeof FunctionalCasesTab> & { picking: boolean; onPickingDone: () => void }) => {
  const [key, setKey] = useState(0);
  useEffect(() => { if (picking) { setKey((k) => k + 1); onPickingDone(); } }, [picking]); // eslint-disable-line react-hooks/exhaustive-deps
  return <FunctionalCasesTab {...rest} openPicker={key} />;
};

/* ================= custom report ================= */

const SECTION_LABEL: Record<string, string> = {
  summary: 'qa.planx.sectionSummary', functional: 'qa.planx.functionalCases', api: 'qa.planx.apiCases', scenario: 'qa.planx.scenarios', custom: 'qa.planx.customBlock',
};

/** Generate report › Custom report (baseline custom report page): report name, sections in order / shown or hidden, custom text blocks. */
export const PlanCustomReportPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const [plan, setPlan] = useState<PlanRow | null>(null);
  const [name, setName] = useState('');
  const [sections, setSections] = useState<ReportSection[]>(defaultSections);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    projectFetch<{ plan: PlanRow }>(`/test-plans/${id}`).then((r) => {
      setPlan(r.plan);
      const d = new Date();
      setName(`${r.plan.name}-${formatLocalDateTime(d)}`);
    }).catch((e) => Message.error(e.message));
  }, [id]);
  const set = (i: number, patch: Partial<ReportSection>) => setSections((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) => setSections((s) => { const n = [...s]; const t = n[i]; n[i] = n[i + d]; n[i + d] = t; return n; });
  const preview = useMemo(() => plan && ({
    report: {
      id: 0, name, planId: id, total: plan.functionalCount ?? 0, success: 0, error: 0, blocked: 0, pending: plan.functionalCount ?? 0, passRate: plan.passRate, executeRate: plan.executeRate,
      passThreshold: plan.passThreshold, bugCount: plan.bugCount, result: 'PENDING', triggerMode: 'MANUAL', isGroup: isGroup(plan), createdBy: '-', createdAt: new Date().toISOString(),
      layoutJson: JSON.stringify(sections),
    } as any,
    plan: { id: plan.id, num: plan.num, name: plan.name }, cases: [], apiCases: [], apiScenarios: [],
  }), [plan, name, sections, id]);
  const submit = async () => {
    if (!name.trim()) { Message.warning(translate('qa.planx.reportNameRequired')); return; }
    setBusy(true);
    try {
      const r: any = await post(`/test-plans/${id}/report`, { name: name.trim(), layout: sections });
      Message.success(translate('qa.plan.reportGenerated'));
      navigate(`${tenant.basename}/test-plan/testPlanReportDetail/${r.id}`);
    } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
  };
  if (!plan || !preview) return <MsCard full><Spin style={{ display: 'block', margin: 48 }} /></MsCard>;
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }} data-testid="custom-report">
      <MsCard style={{ width: 380, flexShrink: 0 }} title={translate('qa.planx.customReport')}>
        <Form layout="vertical">
          <Form.Item label={translate('qa.report.name')} required><Input value={name} onChange={setName} maxLength={255} data-testid="custom-report-name" /></Form.Item>
        </Form>
        <div className="ms-section-title">{translate('qa.planx.sections')}</div>
        {sections.map((sec, i) => (
          <div key={sec.id || `${sec.key}-${i}`} className="ms-report-section-row" data-testid="custom-report-section">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Switch size="small" checked={sec.show} disabled={sec.key === 'summary'} onChange={(v) => set(i, { show: v })} />
              <span style={{ flex: 1 }}>{sec.key === 'custom' ? (sec.title || translate('qa.planx.customBlock')) : translate(SECTION_LABEL[sec.key])}</span>
              <Button size="mini" type="text" icon={<IconArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} aria-label="up" />
              <Button size="mini" type="text" icon={<IconArrowDown />} disabled={i === sections.length - 1} onClick={() => move(i, 1)} aria-label="down" />
              {sec.key === 'custom' && <Button size="mini" type="text" status="danger" icon={<IconDelete />} onClick={() => setSections((s) => s.filter((_, j) => j !== i))} aria-label="remove" />}
            </div>
            {sec.key === 'custom' && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Input size="small" placeholder={translate('qa.planx.blockTitle')} value={sec.title} onChange={(v) => set(i, { title: v })} maxLength={100} />
                <Input.TextArea placeholder={translate('qa.planx.blockContent')} value={sec.content} onChange={(v) => set(i, { content: v })} autoSize={{ minRows: 3, maxRows: 10 }} maxLength={20000} data-testid="custom-block-content" />
              </div>
            )}
          </div>
        ))}
        <Button long type="dashed" icon={<IconPlus />} style={{ marginTop: 8 }} data-testid="add-custom-block"
          onClick={() => setSections((s) => [...s, { key: 'custom', show: true, title: '', content: '', id: `c${Date.now()}` }])}>{translate('qa.planx.addBlock')}</Button>
        <Space style={{ marginTop: 16 }}>
          <Button onClick={() => navigate(planPath(tenant.basename, id))}>{translate('common.cancel')}</Button>
          <Button type="primary" loading={busy} onClick={submit} data-testid="custom-report-submit">{translate('qa.planx.generate')}</Button>
        </Space>
      </MsCard>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: 'var(--color-text-3)', marginBottom: 8 }}>{translate('qa.planx.previewHint')}</div>
        <ReportView data={preview} translate={translate} />
      </div>
    </div>
  );
};
