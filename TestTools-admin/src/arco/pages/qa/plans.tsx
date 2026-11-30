import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Breadcrumb, Button, DatePicker, Dropdown, Form, Input, InputNumber, Menu, Message, Modal, Radio, Select, Space, Spin, Switch, Table, TableColumnProps, Tag, TreeSelect,
} from '@arco-design/web-react';
import { IconArrowDown, IconArrowUp, IconDown, IconEdit, IconExport, IconLink, IconMore, IconPlus } from '@arco-design/web-react/icon';
import { ReportData, ReportView } from './reportView.tsx';
import { exportReportPdf } from './reportPdf.ts';
import { projectFetch } from '../../../services/api.ts';
import { scopePath, useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList, confirmDanger, useRun } from '../common.tsx';
import {
  CasePickerModal, EnumSelect, EnumTag, MemberSelect, ModuleKey, ModuleTree, RESULT_COLORS, StackBar, TagsInput,
  del, post, put, useMembers, usePagedList,
} from './qaCommon.tsx';
import { BugStatusTag, useBugStatuses } from './qaExtras.tsx';
import { useModuleOptions } from './cases.tsx';

export type PlanRow = {
  id: number; num: number; name: string; type: 'TEST_PLAN' | 'GROUP'; groupId?: number; status: string; moduleId?: number; moduleName?: string; tags: string[]; description?: string;
  plannedStart?: string; plannedEnd?: string; actualStart?: string; actualEnd?: string; passThreshold: number; createdBy: string; createdAt: string;
  caseCount: number; successCount: number; errorCount: number; blockedCount: number; pendingCount: number; executedCount: number;
  passRate: number; executeRate: number; bugCount: number; planCount: number; children?: PlanRow[] | null;
  repeatCase?: boolean; functionalCount?: number; apiCaseCount?: number; apiScenarioCount?: number; running?: boolean;
};

const toIso = (v?: string) => (v ? new Date(v).toISOString() : null);
export const isGroup = (p?: { type?: string } | null) => p?.type === 'GROUP';

export const execParts = (r: { successCount: number; errorCount: number; blockedCount: number; pendingCount: number }, t: (k: string) => string) => [
  { value: r.successCount, color: RESULT_COLORS.SUCCESS, label: t('qa.enum.exec.SUCCESS') },
  { value: r.errorCount, color: RESULT_COLORS.ERROR, label: t('qa.enum.exec.ERROR') },
  { value: r.blockedCount, color: RESULT_COLORS.BLOCKED, label: t('qa.enum.exec.BLOCKED') },
  { value: r.pendingCount, color: RESULT_COLORS.PENDING, label: t('qa.enum.exec.PENDING') },
];

const useGroups = () => {
  const [groups, setGroups] = useState<{ id: number; num: number; name: string }[]>([]);
  useEffect(() => { projectFetch<any[]>('/test-plans/groups').then(setGroups).catch(() => setGroups([])); }, []);
  return groups;
};

export const PlanModal = ({ row, type, defaultModuleId, defaultGroupId, onClose, onSaved }: {
  row: PlanRow | null; type: 'TEST_PLAN' | 'GROUP'; defaultModuleId?: number; defaultGroupId?: number; onClose: () => void; onSaved: (id: number) => void;
}) => {
  const translate = useTranslate();
  const moduleOptions = useModuleOptions('/plan-modules');
  const groups = useGroups();
  const group = type === 'GROUP';
  const [form, setForm] = useState({
    name: row?.name || '', moduleId: row?.moduleId ?? defaultModuleId, groupId: row?.groupId ?? defaultGroupId, tags: row?.tags || [] as string[], description: row?.description || '',
    period: (row?.plannedStart && row?.plannedEnd ? [row.plannedStart, row.plannedEnd] : []) as string[], passThreshold: row?.passThreshold ?? 100,
    repeatCase: row?.repeatCase ?? false,
  });
  const run = useRun();
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const titleKey = row ? (group ? 'qa.plan.editGroup' : 'qa.plan.edit') : (group ? 'qa.plan.createGroup' : 'qa.plan.create');
  return (
    <Modal visible title={translate(titleKey)} style={{ width: 640 }} onCancel={onClose} okButtonProps={{ disabled: !form.name.trim() }}
      onOk={async () => {
        let created: any;
        const body = {
          name: form.name, type, groupId: group ? null : form.groupId ?? null, moduleId: form.moduleId ?? null, tags: form.tags, description: form.description,
          plannedStart: toIso(form.period[0]), plannedEnd: toIso(form.period[1]), passThreshold: form.passThreshold, repeatCase: form.repeatCase,
        };
        if (await run(async () => { created = row ? await put(`/test-plans/${row.id}`, body) : await post('/test-plans', body); })) { onSaved(row?.id || created?.id); onClose(); }
      }}>
      <Form layout="vertical">
        <Form.Item label={translate(group ? 'qa.plan.groupName' : 'qa.plan.name')} required><Input autoFocus value={form.name} onChange={set('name')} maxLength={200} showWordLimit /></Form.Item>
        {!group && (
          <Form.Item label={translate('qa.plan.group')} extra={translate('qa.plan.groupHint')}>
            <Select allowClear value={form.groupId} onChange={set('groupId')} placeholder={translate('qa.plan.noGroup')}>
              {groups.filter((g) => g.id !== row?.id).map((g) => <Select.Option key={g.id} value={g.id}>[{g.num}] {g.name}</Select.Option>)}
            </Select>
          </Form.Item>
        )}
        <Form.Item label={translate('qa.case.module')}><TreeSelect allowClear treeData={moduleOptions} value={form.moduleId} onChange={set('moduleId')} placeholder={translate('qa.module.unplanned')} /></Form.Item>
        <Form.Item label={translate('qa.plan.plannedPeriod')}><DatePicker.RangePicker showTime style={{ width: '100%' }} value={form.period} onChange={(v) => set('period')(v || [])} /></Form.Item>
        <Form.Item label={translate('qa.plan.passThreshold')} extra={translate('qa.plan.passThresholdHint')}>
          <InputNumber min={0} max={100} suffix="%" value={form.passThreshold} onChange={(v) => set('passThreshold')(v ?? 100)} style={{ width: 160 }} />
        </Form.Item>
        {!group && (
          <Form.Item label={translate('qa.planx.repeatCase')} extra={translate('qa.planx.repeatCaseHint')}>
            <Switch checked={form.repeatCase} onChange={set('repeatCase')} />
          </Form.Item>
        )}
        <Form.Item label={translate('common.tags')}><TagsInput value={form.tags} onChange={set('tags')} /></Form.Item>
        <Form.Item label={translate('common.description')}><Input.TextArea value={form.description} onChange={set('description')} autoSize={{ minRows: 2 }} maxLength={1000} /></Form.Item>
      </Form>
    </Modal>
  );
};

/* ================= list ================= */

export const ProgressCell = ({ r }: { r: PlanRow }) => {
  const translate = useTranslate();
  return <Space><StackBar total={r.caseCount} parts={execParts(r, translate)} /><span>{r.executedCount}/{r.caseCount}</span></Space>;
};

export const PlanListPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const [module, setModule] = useState<ModuleKey>('all');
  const [filters, setFilters] = useState({ keyword: '', status: undefined as string | undefined, type: undefined as string | undefined });
  const [editing, setEditing] = useState<{ row: PlanRow | null; type: 'TEST_PLAN' | 'GROUP'; groupId?: number } | null>(null);
  const [treeKey, setTreeKey] = useState(0);
  const params = useMemo(() => ({ ...filters, moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined }), [filters, module]);
  const list = usePagedList<PlanRow>('/test-plans', params);
  const refresh = useCallback(() => { list.reload(); setTreeKey((k) => k + 1); }, [list]);
  const run = useRun(refresh);
  const open = (id: number) => navigate(`${tenant.basename}/test-plan/testPlanDetail/${id}`);

  const columns: TableColumnProps<PlanRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 130 },
    {
      title: translate('qa.plan.name'), dataIndex: 'name', width: 260, ellipsis: true,
      render: (v, r) => (
        <span>
          {isGroup(r) && <Tag size="small" color="purple" style={{ marginRight: 6 }}>{translate('qa.plan.groupTag')}</Tag>}
          <span className="ms-link" role="link" tabIndex={0} onClick={() => open(r.id)}>{v}</span>
        </span>
      ),
    },
    { title: translate('qa.plan.status'), dataIndex: 'status', width: 100, render: (v) => <EnumTag kind="plan" code={v} /> },
    { title: translate('qa.plan.passRate'), dataIndex: 'passRate', width: 100, render: (v) => `${v}%` },
    { title: translate('qa.plan.progress'), dataIndex: 'executeRate', width: 220, render: (_: any, r) => <ProgressCell r={r} /> },
    { title: translate('qa.plan.caseCount'), dataIndex: 'caseCount', width: 90 },
    { title: translate('qa.plan.bugCount'), dataIndex: 'bugCount', width: 80 },
    { title: translate('qa.case.module'), dataIndex: 'moduleName', width: 140, ellipsis: true, render: (v) => v || translate('qa.module.unplanned') },
    { title: translate('common.tags'), dataIndex: 'tags', width: 160, render: (_: any, r) => <TagList items={r.tags} /> },
    { title: translate('qa.plan.plannedPeriod'), dataIndex: 'plannedStart', width: 300, render: (_: any, r) => (r.plannedStart ? `${formatDateTime(r.plannedStart)} ~ ${formatDateTime(r.plannedEnd)}` : '-') },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120 },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 190, fixed: 'right',
      render: (_: any, r) => (
        <Space size={0}>
          {(r.apiCaseCount || 0) + (r.apiScenarioCount || 0) > 0 && tenant.can('plan:execute') && r.status !== 'ARCHIVED'
            ? <Button type="text" size="small" disabled={r.running} onClick={() => run(() => post(`/test-plans/${r.id}/execute`), 'qa.planx.executionStarted')}>{translate(r.running ? 'qa.planx.running' : 'qa.plan.execute')}</Button>
            : <Button type="text" size="small" onClick={() => open(r.id)}>{translate(isGroup(r) ? 'common.view' : 'qa.plan.execute')}</Button>}
          {tenant.can('plan:update') && r.status !== 'ARCHIVED' && <Button type="text" size="small" onClick={() => setEditing({ row: r, type: r.type })}>{translate('common.edit')}</Button>}
          <Dropdown trigger="click" position="br" droplist={(
            <Menu onClickMenuItem={(key) => {
              if (key === 'addPlan') setEditing({ row: null, type: 'TEST_PLAN', groupId: r.id });
              if (key === 'copy') run(() => post(`/test-plans/${r.id}/copy`));
              if (key === 'archive') confirmDanger(translate('qa.plan.archiveConfirm', { name: r.name }), translate(isGroup(r) ? 'qa.plan.archiveGroupHint' : 'qa.plan.archiveHint'), translate('qa.archive'), () => run(() => post(`/test-plans/${r.id}/archive`)));
              if (key === 'delete') confirmDanger(translate('qa.plan.deleteConfirm', { name: r.name }), translate(isGroup(r) ? 'qa.plan.deleteGroupHint' : 'qa.plan.deleteHint'), translate('common.delete'), () => run(() => del(`/test-plans/${r.id}`), 'common.deleted'));
            }}>
              {isGroup(r) && tenant.can('plan:add') && r.status !== 'ARCHIVED' && <Menu.Item key="addPlan">{translate('qa.plan.addPlanToGroup')}</Menu.Item>}
              {!isGroup(r) && tenant.can('plan:add') && <Menu.Item key="copy">{translate('common.copy')}</Menu.Item>}
              {tenant.can('plan:update') && r.status !== 'ARCHIVED' && <Menu.Item key="archive">{translate('qa.archive')}</Menu.Item>}
              {tenant.can('plan:delete') && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
            </Menu>
          )}><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>
        </Space>
      ),
    },
  ];

  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        <div className="ms-split-left">
          <ModuleTree api="/plan-modules" selected={module} onSelect={setModule} editable={tenant.can('plan:update') && tenant.can('plan:add')} refreshKey={treeKey} onChanged={list.reload} allLabel={translate('qa.plan.all')} />
        </div>
        <div className="ms-split-right">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8, flexWrap: 'wrap' }}>
            <Space>
              {tenant.can('plan:add') && (
                <Dropdown.Button type="primary" onClick={() => setEditing({ row: null, type: 'TEST_PLAN' })} icon={<IconDown />}
                  droplist={<Menu onClickMenuItem={() => setEditing({ row: null, type: 'GROUP' })}><Menu.Item key="group">{translate('qa.plan.createGroup')}</Menu.Item></Menu>}>
                  <IconPlus /> {translate('qa.plan.create')}
                </Dropdown.Button>
              )}
              <Radio.Group type="button" value={filters.type || ''} onChange={(v) => setFilters((f) => ({ ...f, type: v || undefined }))}>
                <Radio value="">{translate('qa.plan.all')}</Radio>
                <Radio value="TEST_PLAN">{translate('qa.plan.plans')}</Radio>
                <Radio value="GROUP">{translate('qa.plan.groups')}</Radio>
              </Radio.Group>
            </Space>
            <Space>
              <EnumSelect kind="plan" placeholder={translate('qa.plan.status')} value={filters.status} onChange={(v) => setFilters((f) => ({ ...f, status: v }))} style={{ width: 130 }} />
              <Input.Search allowClear style={{ width: 240 }} placeholder={translate('qa.plan.searchHint')} onSearch={(v) => setFilters((f) => ({ ...f, keyword: v }))} onClear={() => setFilters((f) => ({ ...f, keyword: '' }))} />
            </Space>
          </div>
          <Table<PlanRow> rowKey="id" loading={list.loading} columns={columns} data={list.data.map((r) => (r.children && r.children.length ? r : { ...r, children: undefined }))}
            pagination={list.pagination} scroll={{ x: 1900 }} border={false} noDataElement={translate('common.empty')} />
        </div>
      </div>
      {editing && (
        <PlanModal row={editing.row} type={editing.type} defaultGroupId={editing.groupId} defaultModuleId={typeof module === 'number' ? module : undefined} onClose={() => setEditing(null)}
          onSaved={(id) => { if (!editing.row && id && !editing.groupId) open(id); else refresh(); }} />
      )}
    </MsCard>
  );
};

type PlanCaseRow = {
  caseId: number; num: number; name: string; priority: string; moduleName?: string; collectionId: number; collectionName: string;
  result: string; executorId?: number; executorName?: string; executedAt?: string; bugCount: number; deleted: boolean;
};
/* ================= collections (test sets) ================= */

export type Collection = { id: number; name: string; pos: number; type?: string; caseCount: number; executedCount: number; successCount: number };

/** Test points of one branch (FUNCTIONAL / API / SCENARIO) on the left of a case tab. */
export const CollectionsPanel = ({ planId, collections, selected, onSelect, editable, onChanged, type = 'FUNCTIONAL', bare }: {
  planId: number; collections: Collection[]; selected: number | null; onSelect: (id: number | null) => void; editable: boolean; onChanged: () => void; type?: string;
  /** Without its own width / border (when placed inside another side panel). */
  bare?: boolean;
}) => {
  const translate = useTranslate();
  const run = useRun(onChanged);
  const nameOf = (c: Collection) => c.name || translate('qa.planx.defaultPoint');
  const prompt = (title: string, initial: string, onOk: (name: string) => Promise<any>) => {
    let value = initial;
    Modal.confirm({
      title, icon: null, content: <Input autoFocus defaultValue={initial} maxLength={100} onChange={(v) => { value = v; }} />,
      onOk: async () => { if (!value.trim()) throw new Error('empty'); if (!(await run(() => onOk(value.trim())))) throw new Error('failed'); },
    });
  };
  const move = (i: number, d: number) => {
    const ids = collections.map((c) => c.id); const t = ids[i]; ids[i] = ids[i + d]; ids[i + d] = t;
    run(() => put(`/test-plans/${planId}/collections/order?type=${type}`, { ids }), null);
  };
  const total = collections.reduce((s, c) => s + c.caseCount, 0);
  return (
    <div style={bare ? undefined : { width: 230, flexShrink: 0, borderRight: '1px solid var(--color-text-n8)', paddingRight: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontWeight: 500 }}>{translate('qa.planx.points')}</span>
        {editable && <Button size="mini" type="text" icon={<IconPlus />} aria-label="add-collection" onClick={() => prompt(translate('qa.collection.add'), '', (name) => post(`/test-plans/${planId}/collections`, { name, type }))} />}
      </div>
      <div className={`ms-group-item${selected === null ? ' ms-group-item-active' : ''}`} onClick={() => onSelect(null)}>
        <span className="ms-group-item-name">{translate('qa.planx.allPoints')}</span><span style={{ color: 'var(--color-text-4)' }}>{total}</span>
      </div>
      {collections.map((c, i) => (
        <div key={c.id} className={`ms-group-item${selected === c.id ? ' ms-group-item-active' : ''}`} onClick={() => onSelect(c.id)} data-testid="collection-item">
          <span className="ms-group-item-name">{i + 1}. {nameOf(c)}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <span style={{ color: 'var(--color-text-4)', marginRight: 4 }}>{c.executedCount}/{c.caseCount}</span>
            {editable && (
              <Dropdown trigger="click" position="br" droplist={(
                <Menu onClickMenuItem={(key, e) => {
                  e.stopPropagation();
                  if (key === 'rename') prompt(translate('qa.collection.rename'), c.name, (name) => put(`/test-plans/${planId}/collections/${c.id}`, { name }));
                  if (key === 'up') move(i, -1);
                  if (key === 'down') move(i, 1);
                  if (key === 'delete') confirmDanger(translate('qa.collection.deleteConfirm', { name: nameOf(c) }), translate('qa.collection.deleteHint'), translate('common.delete'),
                    () => run(() => del(`/test-plans/${planId}/collections/${c.id}`), 'common.deleted').then(() => { if (selected === c.id) onSelect(null); }));
                }}>
                  <Menu.Item key="rename"><IconEdit /> {translate('qa.collection.rename')}</Menu.Item>
                  {i > 0 && <Menu.Item key="up"><IconArrowUp /> {translate('qa.collection.moveUp')}</Menu.Item>}
                  {i < collections.length - 1 && <Menu.Item key="down"><IconArrowDown /> {translate('qa.collection.moveDown')}</Menu.Item>}
                  {collections.length > 1 && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
                </Menu>
              )}><Button size="mini" type="text" icon={<IconMore />} onClick={(e) => e.stopPropagation()} /></Dropdown>
            )}
          </span>
        </div>
      ))}
      <div style={{ color: 'var(--color-text-4)', fontSize: 12, marginTop: 8 }}>{translate('qa.planx.pointHint')}</div>
    </div>
  );
};

/* ================= detail tabs ================= */

export const PlanBugsTab = ({ planId, refreshKey }: { planId: number; refreshKey: any }) => {
  const translate = useTranslate();
  const bs = useBugStatuses();
  const [bugs, setBugs] = useState<any[] | null>(null);
  useEffect(() => { projectFetch<any[]>(`/test-plans/${planId}/bugs`).then(setBugs).catch(() => setBugs([])); }, [planId, refreshKey]);
  return (
    <Table size="small" rowKey="id" loading={bugs === null} data={bugs || []} pagination={{ pageSize: 10 }} border={false} noDataElement={translate('common.empty')}
      columns={[
        { title: 'ID', dataIndex: 'num', width: 90 },
        { title: translate('qa.bug.title'), dataIndex: 'title', ellipsis: true },
        { title: translate('qa.bug.status'), dataIndex: 'status', width: 110, render: (v) => <BugStatusTag code={v} labelOf={bs.labelOf} statuses={bs.statuses} /> },
        { title: translate('qa.bug.severity'), dataIndex: 'severity', width: 100, render: (v) => <EnumTag kind="severity" code={v} /> },
        { title: translate('qa.bug.handler'), dataIndex: 'handlerName', width: 120, render: (v) => v || '-' },
        { title: translate('qa.plan.relatedCase'), dataIndex: 'caseName', ellipsis: true, render: (v, r: any) => `[${r.caseNum}] ${v}` },
        { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
      ]} />
  );
};

/** Plan detail › Functional cases: test points on the left, the plan's cases on the right (manual execution). */
export const FunctionalCasesTab = ({ plan, onChanged, refreshKey, associateMenu, openPicker }: {
  plan: PlanRow; onChanged: () => void; refreshKey: number; associateMenu?: React.ReactNode; openPicker?: number;
}) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const members = useMembers();
  const id = plan.id;
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collection, setCollection] = useState<number | null>(null);
  // left panel (baseline): "Test points" or "Module" (the case-management hierarchy, only modules holding the plan's cases)
  const [side, setSide] = useState<'points' | 'modules'>('points');
  const [module, setModule] = useState<ModuleKey>('all');
  const [filters, setFilters] = useState({ keyword: '', result: undefined as string | undefined, mine: false });
  const [selected, setSelected] = useState<number[]>([]);
  const [picking, setPicking] = useState(false);
  const navigate = useNavigate();
  // execution happens on its own page (baseline "Case detail"), opened on this case
  const openCase = (caseId: number) => navigate(`${tenant.basename}/test-plan/testPlanCaseDetail/${id}?caseId=${caseId}`);
  const [batch, setBatch] = useState<null | 'execute' | 'assign' | 'move'>(null);
  const [batchResult, setBatchResult] = useState('SUCCESS');
  const [batchExecutor, setBatchExecutor] = useState<number | undefined>();
  const [batchCollection, setBatchCollection] = useState<number | undefined>();
  useEffect(() => { if (openPicker) setPicking(true); }, [openPicker]);
  const loadCollections = useCallback(() => projectFetch<Collection[]>(`/test-plans/${id}/collections?type=FUNCTIONAL`).then(setCollections).catch(() => setCollections([])), [id]);
  useEffect(() => { loadCollections(); }, [loadCollections, refreshKey]);
  const caseParams = useMemo(() => (side === 'points'
    ? { ...filters, collectionId: collection ?? undefined }
    : { ...filters, moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined }), [filters, collection, side, module]);
  const list = usePagedList<PlanCaseRow>(`/test-plans/${id}/cases`, caseParams);
  useEffect(() => { list.reload(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = useCallback(() => { list.reload(); loadCollections(); setSelected([]); onChanged(); }, [list, loadCollections, onChanged]);
  const run = useRun(refresh);
  const archived = plan.status === 'ARCHIVED';
  const canExecute = tenant.can('plan:execute') && !archived;
  const canAssociate = tenant.can('plan:associate') && !archived;

  const columns: TableColumnProps<PlanCaseRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 100, render: (v, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => openCase(r.caseId)}>{v}</span> },
    { title: translate('qa.case.name'), dataIndex: 'name', ellipsis: true },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
    { title: translate('qa.planx.point'), dataIndex: 'collectionName', width: 130, ellipsis: true, render: (v) => v || translate('qa.planx.defaultPoint') },
    { title: translate('qa.plan.result'), dataIndex: 'result', width: 100, render: (v) => <EnumTag kind="exec" code={v} /> },
    { title: translate('qa.plan.executor'), dataIndex: 'executorName', width: 120, render: (v) => v || '-' },
    { title: translate('qa.plan.executedAt'), dataIndex: 'executedAt', width: 170, render: (v) => (v ? formatDateTime(v) : '-') },
    { title: translate('qa.plan.bugCount'), dataIndex: 'bugCount', width: 80 },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 160, fixed: 'right',
      render: (_: any, r) => (
        <Space size={0}>
          <Button type="text" size="small" onClick={() => openCase(r.caseId)}>{translate(canExecute ? 'qa.plan.execute' : 'common.view')}</Button>
          {canAssociate && <Button type="text" size="small" onClick={() => run(() => post(`/test-plans/${id}/cases/remove`, { caseIds: [r.caseId] }))}>{translate('qa.disassociate')}</Button>}
        </Space>
      ),
    },
  ];

  return (
    <>
      <div style={{ display: 'flex', gap: 16 }}>
        <div className="ms-plan-side" data-testid="plan-case-side">
          <Radio.Group type="button" value={side} onChange={setSide} className="ms-plan-side-switch">
            <Radio value="points">{translate('qa.planx.points')}</Radio>
            <Radio value="modules">{translate('qa.planx.modules')}</Radio>
          </Radio.Group>
          {side === 'points'
            ? <CollectionsPanel bare planId={id} collections={collections} selected={collection} onSelect={setCollection} editable={tenant.can('plan:update') && !archived} onChanged={refresh} />
            : <ModuleTree api={`/test-plans/${id}/case-modules`} selected={module} onSelect={setModule} editable={false} refreshKey={refreshKey} allLabel={translate('qa.planx.allCases')} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8, flexWrap: 'wrap' }}>
            <Space>
              {canAssociate && (associateMenu
                ? <Dropdown.Button type="primary" onClick={() => setPicking(true)} icon={<IconDown />} droplist={associateMenu}><IconPlus /> {translate('qa.plan.associateCases')}</Dropdown.Button>
                : <Button type="primary" icon={<IconPlus />} onClick={() => setPicking(true)}>{translate('qa.plan.associateCases')}</Button>)}
              <Radio.Group type="button" value={filters.mine ? 'mine' : 'all'} onChange={(v) => setFilters((f) => ({ ...f, mine: v === 'mine' }))}>
                <Radio value="all">{translate('qa.review.allCases')}</Radio>
                <Radio value="mine">{translate('qa.plan.assignedToMe')}</Radio>
              </Radio.Group>
            </Space>
            <Space>
              <EnumSelect kind="exec" placeholder={translate('qa.plan.result')} value={filters.result} onChange={(v) => setFilters((f) => ({ ...f, result: v }))} style={{ width: 120 }} />
              <Input.Search allowClear style={{ width: 220 }} placeholder={translate('qa.case.searchHint')} onSearch={(v) => setFilters((f) => ({ ...f, keyword: v }))} onClear={() => setFilters((f) => ({ ...f, keyword: '' }))} />
            </Space>
          </div>
          <Table<PlanCaseRow> rowKey="caseId" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} scroll={{ x: 1300 }} border={false}
            rowSelection={canExecute || canAssociate ? { type: 'checkbox', selectedRowKeys: selected, onChange: (keys) => setSelected(keys as number[]) } : undefined} noDataElement={translate('qa.plan.noCases')} />
          {selected.length > 0 && (
            <div className="ms-batch-bar">
              <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
              {canExecute && <Button size="small" onClick={() => setBatch('execute')}>{translate('qa.plan.batchExecute')}</Button>}
              {tenant.can('plan:update') && !archived && <Button size="small" onClick={() => { setBatchExecutor(undefined); setBatch('assign'); }}>{translate('qa.plan.assign')}</Button>}
              {tenant.can('plan:update') && !archived && collections.length > 1 && <Button size="small" onClick={() => { setBatchCollection(undefined); setBatch('move'); }}>{translate('qa.collection.moveTo')}</Button>}
              {canAssociate && <Button size="small" onClick={() => run(() => post(`/test-plans/${id}/cases/remove`, { caseIds: selected }))}>{translate('qa.disassociate')}</Button>}
              <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
            </div>
          )}
        </div>
      </div>
      {picking && (
        <CasePickerModal title={`${translate('qa.plan.associateCases')} → ${collections.find((c) => c.id === collection)?.name || translate('qa.planx.defaultPoint')}`}
          exclude={{ excludePlanId: id }} onClose={() => setPicking(false)} onOk={(ids) => run(() => post(`/test-plans/${id}/cases`, { caseIds: ids, collectionId: collection }))} />
      )}
      {batch === 'execute' && (
        <Modal visible title={translate('qa.plan.batchExecute')} onCancel={() => setBatch(null)}
          onOk={async () => { if (await run(() => post(`/test-plans/${id}/cases/batch-execute`, { caseIds: selected, result: batchResult }))) setBatch(null); }}>
          <Radio.Group value={batchResult} onChange={setBatchResult}>
            {['SUCCESS', 'ERROR', 'BLOCKED'].map((c) => <Radio key={c} value={c}>{translate(`qa.enum.exec.${c}`)}</Radio>)}
          </Radio.Group>
        </Modal>
      )}
      {batch === 'assign' && (
        <Modal visible title={translate('qa.plan.assign')} onCancel={() => setBatch(null)}
          onOk={async () => { if (await run(() => post(`/test-plans/${id}/cases/assign`, { caseIds: selected, executorId: batchExecutor ?? null }))) setBatch(null); }}>
          <MemberSelect members={members} value={batchExecutor} onChange={setBatchExecutor} placeholder={translate('qa.plan.executor')} style={{ width: '100%' }} />
        </Modal>
      )}
      {batch === 'move' && (
        <Modal visible title={translate('qa.collection.moveTo')} onCancel={() => setBatch(null)} okButtonProps={{ disabled: !batchCollection }}
          onOk={async () => { if (await run(() => post(`/test-plans/${id}/cases/move-collection`, { caseIds: selected, collectionId: batchCollection }))) setBatch(null); }}>
          <Select value={batchCollection} onChange={setBatchCollection} style={{ width: '100%' }}>
            {collections.map((c) => <Select.Option key={c.id} value={c.id}>{c.name || translate('qa.planx.defaultPoint')}</Select.Option>)}
          </Select>
        </Modal>
      )}
    </>
  );
};

/* ================= reports ================= */

type ReportRow = {
  id: number; name: string; planId: number; planName?: string; planNum?: number; total: number; success: number; error: number; blocked: number; pending: number;
  apiTotal?: number; apiSuccess?: number; apiError?: number; scenarioTotal?: number; scenarioSuccess?: number; scenarioError?: number; custom?: boolean; layoutJson?: string | null;
  passRate: number; executeRate: number; passThreshold: number; bugCount: number; result: string; triggerMode: string; isGroup: boolean; createdBy: string; createdAt: string;
};

/** Copies text; falls back to a hidden textarea where the async clipboard is unavailable (plain http). */
const copyText = async (text: string) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
};

/**
 * Baseline "Share": create a share link (validity = the project's "report link validity" setting) and copy it to the clipboard.
 */
export const shareReport = async (reportId: number, translate: (k: string, o?: any) => string) => {
  try {
    const r: any = await post(`/plan-reports/${reportId}/share`, { days: 0 });
    const url = `${window.location.origin}${window.location.pathname}#/share/plan-report/${r.token}`;
    if (await copyText(url)) Message.info(translate('qa.rd.shareCopied'));
    else Message.error({ content: `${translate('qa.rd.copyNotSupport')}: ${url}`, duration: 10000 });
  } catch (e: any) { Message.error(e.message); }
};

/** Baseline "Export": a full page in a new tab renders the report(s) and downloads one PDF per report. */
const openReportExport = (organizationId: number, projectId: number, ids: number[]) => {
  window.open(`${window.location.pathname}#${scopePath(organizationId, projectId, `/test-plan/testPlanReportExport?ids=${ids.join(',')}`)}`, '_blank');
};

export const PlanReportListPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ keyword: '', result: undefined as string | undefined });
  const [selected, setSelected] = useState<number[]>([]);
  const list = usePagedList<ReportRow>('/plan-reports', filters);
  const canExport = tenant.can('plan.report:export');
  const run = useRun(() => { list.reload(); setSelected([]); });
  const open = (id: number) => navigate(`${tenant.basename}/test-plan/testPlanReportDetail/${id}`);
  const columns: TableColumnProps<ReportRow>[] = [
    {
      title: translate('qa.report.name'), dataIndex: 'name', width: 300, ellipsis: true,
      render: (v, r) => (
        <span>
          {r.isGroup && <Tag size="small" color="purple" style={{ marginRight: 6 }}>{translate('qa.plan.groupTag')}</Tag>}
          {r.custom && <Tag size="small" color="arcoblue" style={{ marginRight: 6 }}>{translate('qa.planx.customTag')}</Tag>}
          <span className="ms-link" role="link" tabIndex={0} onClick={() => open(r.id)}>{v}</span>
        </span>
      ),
    },
    { title: translate('qa.report.result'), dataIndex: 'result', width: 100, render: (v) => <EnumTag kind="exec" code={v} /> },
    { title: translate('qa.plan.passRate'), dataIndex: 'passRate', width: 100, render: (v) => `${v}%` },
    { title: translate('qa.plan.passThreshold'), dataIndex: 'passThreshold', width: 100, render: (v) => `${v}%` },
    { title: translate('qa.plan.progress'), dataIndex: 'executeRate', width: 140, render: (v) => `${v}%` },
    { title: translate('qa.planx.caseTotal'), dataIndex: 'total', width: 200, render: (_: any, r) => translate('qa.planx.reportCounts', { f: r.total, a: r.apiTotal || 0, s: r.scenarioTotal || 0 }) },
    { title: translate('qa.plan.name'), dataIndex: 'planName', width: 200, ellipsis: true, render: (v) => v || '-' },
    { title: translate('qa.report.trigger'), dataIndex: 'triggerMode', width: 100, render: (v) => translate(`qa.report.triggers.${v}`, { _: v }) },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120 },
    { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 140, fixed: 'right',
      render: (_: any, r) => (
        <Space size={0}>
          {tenant.can('plan.report:delete') && <Button type="text" size="small" status="danger" onClick={() => confirmDanger(translate('qa.report.deleteConfirm', { name: r.name }), '', translate('common.delete'), () => run(() => del(`/plan-reports/${r.id}`), 'common.deleted'))}>{translate('common.delete')}</Button>}
          {canExport && <Button type="text" size="small" onClick={() => openReportExport(tenant.organizationId, tenant.projectId, [r.id])} data-testid="report-row-export">{translate('qa.rd.export')}</Button>}
        </Space>
      ),
    },
  ];
  return (
    <MsCard full>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16, gap: 8 }}>
        <EnumSelect kind="exec" options={['SUCCESS', 'ERROR']} placeholder={translate('qa.report.result')} value={filters.result} onChange={(v) => setFilters((f) => ({ ...f, result: v }))} style={{ width: 120 }} />
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('qa.report.searchHint')} onSearch={(v) => setFilters((f) => ({ ...f, keyword: v }))} onClear={() => setFilters((f) => ({ ...f, keyword: '' }))} />
      </div>
      <Table<ReportRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} scroll={{ x: 1600 }} border={false}
        rowSelection={tenant.can('plan.report:delete') || canExport ? { type: 'checkbox', selectedRowKeys: selected, onChange: (k) => setSelected(k as number[]) } : undefined} noDataElement={translate('common.empty')} />
      {selected.length > 0 && (
        <div className="ms-batch-bar">
          <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
          {tenant.can('plan.report:delete') && <Button size="small" status="danger" onClick={() => confirmDanger(translate('qa.report.batchDeleteConfirm', { count: selected.length }), '', translate('common.delete'), () => run(() => post('/plan-reports/batch-delete', { ids: selected }), 'common.deleted'))}>{translate('common.delete')}</Button>}
          {canExport && <Button size="small" onClick={() => openReportExport(tenant.organizationId, tenant.projectId, selected)} data-testid="report-batch-export">{translate('qa.rd.export')}</Button>}
          <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
        </div>
      )}
    </MsCard>
  );
};

export { ReportView, defaultSections, sectionsOf } from './reportView.tsx';
export type { ReportSection } from './reportView.tsx';

export const PlanReportDetailPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { id } = useParams();
  const [data, setData] = useState<ReportData | null>(null);
  const [sharing, setSharing] = useState(false);
  useEffect(() => { projectFetch<ReportData>(`/plan-reports/${id}`).then(setData).catch((e) => Message.error(e.message)); }, [id]);
  if (!data) return <MsCard full><Spin style={{ display: 'block', margin: 48 }} /></MsCard>;
  const saveSummary = async (html: string) => {
    try {
      const r: any = await put(`/plan-reports/${id}/summary`, { summary: html });
      setData((d) => (d ? { ...d, report: { ...d.report, summary: r.summary ?? null } } : d));
      Message.success(translate('qa.rd.summarySaved'));
    } catch (e: any) { Message.error(e.message); }
  };
  return (
    <div className="ms-rp-page">
      <Breadcrumb className="ms-rp-crumb">
        <Breadcrumb.Item><span className="ms-link" role="link" tabIndex={0} onClick={() => navigate(`${tenant.basename}/test-plan/testPlanReport`)}>{translate('qa.rd.crumbReport')}</span></Breadcrumb.Item>
        <Breadcrumb.Item>{translate('qa.rd.crumbDetail')}</Breadcrumb.Item>
      </Breadcrumb>
      <ReportView data={data} translate={translate}
        onSaveSummary={tenant.can('plan.report:update') ? saveSummary : undefined}
        actions={(
          <>
            {tenant.can('plan.report:share') && (
              <Button type="text" className="ms-rp-action" icon={<IconLink />} loading={sharing} data-testid="rp-share"
                onClick={async () => { setSharing(true); try { await shareReport(Number(id), translate); } finally { setSharing(false); } }}>
                {translate('qa.share.button')}
              </Button>
            )}
            {tenant.can('plan.report:export') && (
              <Button type="text" className="ms-rp-action" icon={<IconExport />} onClick={() => openReportExport(tenant.organizationId, tenant.projectId, [Number(id)])} data-testid="rp-export">
                {translate('qa.rd.exportPdf')}
              </Button>
            )}
          </>
        )} />
    </div>
  );
};

/**
 * Full page (opened in a new tab, no menus) that renders each requested report at the export width and downloads it as
 * "<name>.pdf" (baseline FULL_PAGE_TEST_PLAN_EXPORT_PDF): "Exporting PDF report..." or "Export progress: n/m" while it works.
 */
export const PlanReportExportPage = () => {
  const translate = useTranslate();
  const [params] = useSearchParams();
  const ids = useMemo(() => (params.get('ids') || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50), [params]);
  const [current, setCurrent] = useState<ReportData | null>(null);
  const [index, setIndex] = useState(0);
  const [working, setWorking] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; // React StrictMode runs effects twice in development: export only once
    started.current = true;
    (async () => {
      for (let i = 0; i < ids.length; i += 1) {
        setIndex(i);
        try {
          const d = await projectFetch<ReportData>(`/plan-reports/${ids[i]}`);
          setCurrent(d);
          await new Promise((r) => setTimeout(r, 800)); // let the report render
          if ((document as any).fonts?.ready) await (document as any).fonts.ready;
          const el = box.current?.querySelector('.ms-report') as HTMLElement | null;
          if (!el) throw new Error('render');
          await exportReportPdf(el, d.report.name);
          if (ids.length === 1) Message.success(translate('qa.rd.exportSuccess', { name: d.report.name.length > 50 ? `${d.report.name.slice(0, 50)}...` : d.report.name }));
        } catch (e: any) { Message.error(e.message); }
      }
      if (ids.length > 1) Message.success(translate('qa.rd.batchExportDone'));
      setWorking(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="ms-rp-export-page" data-testid="report-export-page" data-done={working ? '0' : '1'}>
      <Spin loading={working} block tip={ids.length > 1 ? translate('qa.rd.batchProgress', { current: index + 1, total: ids.length }) : translate('qa.rd.exporting')}>
        <div ref={box} className="ms-rp-export-box">
          {current ? <ReportView data={current} translate={translate} exportMode /> : <div style={{ height: 400 }} />}
        </div>
      </Spin>
    </div>
  );
};
