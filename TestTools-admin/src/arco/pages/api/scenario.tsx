import React, { useCallback, useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Checkbox, Drawer, Dropdown, Empty, Input, Menu, Message, Modal, Select, Space, Spin, Switch, Table, TableColumnProps, Tabs, Tag, TreeSelect,
} from '@arco-design/web-react';
import {
  IconArrowDown, IconArrowUp, IconCopy, IconDelete, IconDown, IconEdit, IconPlayArrow, IconPlus, IconRefresh, IconSave, IconUndo,
} from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList, confirmDanger, useRun } from '../common.tsx';
import {
  EnumSelect, EnumTag, HistoryPanel, ModuleKey, ModuleTree, RecycleEntry, TagsInput, post, put, usePagedList,
} from '../qa/qaCommon.tsx';
import { useModulePaths } from '../qa/caseMinder.tsx';
import { FollowButton } from '../workbench/follow.tsx';
import {
  ApiRequest, ApiStatusSelect, ApiStatusTag, KV, KeyValueTable, PathText, useProtocols, Protocol, ProtocolTag, RequestWorkbench, ResultTag, RunResult,
  emptyRequest, normalizeRequest, requestSummary, runRequest,
} from './apiCommon.tsx';
import { withEnvironment } from './apiEnv.tsx';
import { ApiReportDrawer } from './report.tsx';
import { ReportHistory } from './management.tsx';

type Step = {
  _k: string; id?: string; type: 'API_CASE' | 'API' | 'CUSTOM'; refId?: number; name?: string; protocol: Protocol; request?: ApiRequest; enabled: boolean;
  refInfo?: { num: number; name: string; deleted: boolean; method?: string; path?: string } | null;
};
type ScenarioRow = {
  id: number; num: number; name: string; priority: string; status: string; tags: string[]; stepCount: number; lastReportStatus: string; lastReportId?: number;
  createdBy?: string; updatedAt: string; deletedBy?: string; deletedAt?: string;
};

let seq = 0;
const k = () => `s${Date.now()}-${++seq}`;

/** Pick API definitions or API cases to reference as steps. */
const RefPickerModal = ({ kind, onClose, onOk }: { kind: 'API' | 'API_CASE'; onClose: () => void; onOk: (rows: any[]) => void }) => {
  const translate = useTranslate();
  const [module, setModule] = useState<ModuleKey>('all');
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<any[]>([]);
  const list = usePagedList<any>(kind === 'API' ? '/api-definitions' : '/api-cases', {
    keyword, moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined,
  });
  return (
    <Modal visible style={{ width: 1100 }} title={translate(kind === 'API' ? 'apiTest.scenario.pickApi' : 'apiTest.scenario.pickCase')} onCancel={onClose}
      okButtonProps={{ disabled: !selected.length }} okText={translate('apiTest.scenario.addCount', { count: selected.length })} onOk={() => onOk(selected)}>
      <div style={{ display: 'flex', gap: 16, height: 500 }}>
        <div style={{ width: 240, borderRight: '1px solid var(--color-text-n8)', paddingRight: 12 }}>
          <ModuleTree api="/api-modules" selected={module} onSelect={setModule} editable={false} />
        </div>
        <div style={{ flex: 1, minWidth: 0, overflow: 'auto' }}>
          <Input.Search allowClear value={keyword} onChange={setKeyword} placeholder={translate('apiTest.api.search')} style={{ width: 280, marginBottom: 12 }} />
          <Table rowKey="id" size="small" loading={list.loading} data={list.data} pagination={list.pagination} border={false}
            rowSelection={{ type: 'checkbox', checkCrossPage: true, selectedRowKeys: selected.map((r) => r.id), onSelect: (checked, row: any) => setSelected((s) => (checked ? [...s, row] : s.filter((x) => x.id !== row.id))), onSelectAll: (checked, rows: any[]) => setSelected((s) => (checked ? [...s, ...rows.filter((r) => !s.some((x) => x.id === r.id))] : s.filter((x) => !list.data.some((d: any) => d.id === x.id)))) }}
            columns={[
              { title: 'ID', dataIndex: 'num', width: 90 },
              { title: translate('apiTest.name'), dataIndex: 'name', ellipsis: true },
              { title: translate('apiTest.path'), dataIndex: 'path', width: 300, render: (_v: any, r: any) => <PathText protocol={r.protocol} method={r.method} path={r.path} /> },
              kind === 'API'
                ? { title: translate('apiTest.statusLabel'), dataIndex: 'status', width: 100, render: (v: any) => <ApiStatusTag code={v} /> }
                : { title: translate('qa.case.priority'), dataIndex: 'priority', width: 80, render: (v: any) => <EnumTag kind="priority" code={v} /> },
            ]} />
        </div>
      </div>
    </Modal>
  );
};

/** Edit a custom (inline) request step. */
const CustomStepModal = ({ step, onClose, onOk }: { step: Step; onClose: () => void; onOk: (s: Step) => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [name, setName] = useState(step.name || '');
  const [request, setRequest] = useState<ApiRequest>(normalizeRequest(step.protocol, step.request));
  const [result, setResult] = useState<RunResult | null>(null);
  const [sending, setSending] = useState(false);
  return (
    <Modal visible style={{ width: 1200 }} title={<Space><ProtocolTag protocol={step.protocol} />{translate('apiTest.scenario.customStep')}</Space>} onCancel={onClose}
      onOk={() => onOk({ ...step, name: name.trim() || requestSummary(step.protocol, request).path || translate('apiTest.scenario.customStep'), request })}>
      <Input addBefore={translate('apiTest.scenario.stepName')} value={name} onChange={setName} maxLength={255} style={{ marginBottom: 12 }} />
      <RequestWorkbench protocol={step.protocol} value={request} onChange={setRequest} result={result} sending={sending}
        onSend={tenant.can('api.debug:execute') ? async () => { setSending(true); try { setResult(await runRequest(step.protocol, request)); } catch (e: any) { Message.error(e.message); } finally { setSending(false); } } : undefined} />
    </Modal>
  );
};

export const ScenarioDrawer = ({ id, moduleId, onClose, onSaved }: { id?: number; moduleId?: number | null; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const protocols = useProtocols();
  const { treeData } = useModulePaths('/scenario-modules');
  const [sid, setSid] = useState<number | undefined>(id);
  const [data, setData] = useState<any>(id ? null : {});
  const [form, setForm] = useState({ name: '', moduleId: moduleId ?? undefined as number | undefined, priority: 'P0', status: 'PROCESSING', tags: [] as string[], description: '', failStop: false });
  const [steps, setSteps] = useState<Step[]>([]);
  const [variables, setVariables] = useState<KV[]>([]);
  const [dirty, setDirty] = useState(false);
  const [picker, setPicker] = useState<'API' | 'API_CASE' | null>(null);
  const [editing, setEditing] = useState<Step | null>(null);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<number | null>(null);
  const [reportsKey, setReportsKey] = useState(0);
  const canEdit = tenant.can(sid ? 'api.scenario:update' : 'api.scenario:add');

  const load = useCallback(async () => {
    if (!sid) return;
    try {
      const s = await projectFetch<any>(`/api-scenarios/${sid}`);
      setData(s);
      setForm({ name: s.name, moduleId: s.moduleId ?? undefined, priority: s.priority, status: s.status, tags: s.tags, description: s.description || '', failStop: s.failStop });
      setSteps(s.steps.map((x: any) => ({ ...x, _k: k(), request: x.type === 'CUSTOM' ? normalizeRequest(x.protocol, x.request) : undefined })));
      setVariables((s.variables || []).map((v: any) => ({ key: v.key, value: v.value ?? '', enabled: v.enabled !== false })));
      setDirty(false);
    } catch (e: any) { Message.error(e.message); }
  }, [sid]);
  useEffect(() => { load(); }, [load]);
  const run = useRun();
  const change = (fn: () => void) => { fn(); setDirty(true); };

  const save = async (): Promise<number | undefined> => {
    if (!form.name.trim()) { Message.warning(translate('apiTest.nameRequired')); return undefined; }
    const body = {
      ...form, moduleId: form.moduleId ?? null,
      steps: steps.map((s) => ({ id: s.id, type: s.type, refId: s.refId, name: s.name, protocol: s.protocol, request: s.type === 'CUSTOM' ? s.request : undefined, enabled: s.enabled })),
      variables: variables.filter((v) => v.key.trim()),
    };
    let created: any;
    const ok = await run(async () => { if (sid) await put(`/api-scenarios/${sid}`, body); else created = await post('/api-scenarios', body); });
    if (!ok) return undefined;
    const newId = sid ?? created.id;
    if (created) setSid(created.id); else await load();
    setDirty(false); onSaved();
    return newId;
  };

  const execute = async () => {
    const target = dirty || !sid ? await save() : sid;
    if (!target) return;
    setRunning(true);
    try {
      const r = await post(withEnvironment(`/api-scenarios/${target}/run`));
      setReport(r.report.id); setReportsKey((x) => x + 1); onSaved();
    } catch (e: any) { Message.error(e.message); } finally { setRunning(false); }
  };

  const move = (i: number, d: number) => change(() => setSteps((s) => { const n = [...s]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); return n; }));
  const addRefs = (kind: 'API' | 'API_CASE', rows: any[]) => change(() => setSteps((s) => [...s, ...rows.map((r) => ({
    _k: k(), type: kind, refId: r.id, name: r.name, protocol: r.protocol, enabled: true, refInfo: { num: r.num, name: r.name, deleted: false, method: r.method, path: r.path },
  } as Step))]));
  const addCustom = (p: Protocol) => setEditing({ _k: k(), type: 'CUSTOM', protocol: p, enabled: true, request: emptyRequest(p), name: '' });

  const stepColumns: TableColumnProps<Step>[] = [
    { title: '#', width: 50, render: (_v, _r, i) => i + 1 },
    { title: translate('apiTest.scenario.enabled'), width: 80, render: (_v, r, i) => <Switch size="small" disabled={!canEdit} checked={r.enabled} onChange={(v) => change(() => setSteps((s) => s.map((x, j) => (j === i ? { ...x, enabled: v } : x))))} /> },
    { title: translate('apiTest.scenario.stepType'), width: 110, render: (_v, r) => <Tag size="small" color={r.type === 'CUSTOM' ? 'gray' : r.type === 'API' ? 'arcoblue' : 'green'}>{translate(`apiTest.stepType.${r.type}`)}</Tag> },
    {
      title: translate('apiTest.scenario.stepName'), render: (_v, r, i) => (
        <Space>
          <ProtocolTag protocol={r.protocol} />
          {canEdit && r.type !== 'CUSTOM'
            ? <Input size="mini" style={{ width: 240 }} value={r.name} onChange={(v) => change(() => setSteps((s) => s.map((x, j) => (j === i ? { ...x, name: v } : x))))} />
            : <span>{r.name}</span>}
          {r.refInfo?.deleted && <Tag size="small" color="red">{translate('apiTest.scenario.refDeleted')}</Tag>}
        </Space>
      ),
    },
    {
      title: translate('apiTest.path'), width: 300, render: (_v, r) => {
        const s = r.type === 'CUSTOM' ? requestSummary(r.protocol, r.request || {}) : { method: r.refInfo?.method, path: r.refInfo?.path };
        return <PathText protocol={r.protocol} method={s.method} path={s.path} />;
      },
    },
    {
      title: translate('common.actions'), width: 150, render: (_v, r, i) => canEdit && (
        <Space size={2}>
          {r.type === 'CUSTOM' && <Button size="mini" type="text" icon={<IconEdit />} aria-label="edit-step" onClick={() => setEditing(r)} />}
          <Button size="mini" type="text" icon={<IconArrowUp />} disabled={i === 0} aria-label="up" onClick={() => move(i, -1)} />
          <Button size="mini" type="text" icon={<IconArrowDown />} disabled={i === steps.length - 1} aria-label="down" onClick={() => move(i, 1)} />
          <Button size="mini" type="text" icon={<IconCopy />} aria-label="copy-step" onClick={() => change(() => setSteps((s) => { const n = [...s]; n.splice(i + 1, 0, { ...r, _k: k(), id: undefined }); return n; }))} />
          <Button size="mini" type="text" status="danger" icon={<IconDelete />} aria-label="delete-step" onClick={() => change(() => setSteps((s) => s.filter((_x, j) => j !== i)))} />
        </Space>
      ),
    },
  ];

  const addMenu = (
    <Menu onClickMenuItem={(key) => {
      if (key === 'API' || key === 'API_CASE') setPicker(key);
      else addCustom(key.replace('custom-', '') as Protocol);
    }}>
      <Menu.Item key="API">{translate('apiTest.scenario.addApi')}</Menu.Item>
      <Menu.Item key="API_CASE">{translate('apiTest.scenario.addCase')}</Menu.Item>
      <Menu.SubMenu key="custom" title={translate('apiTest.scenario.addCustom')}>
        {protocols.map((p) => <Menu.Item key={`custom-${p.protocol}`}><Space><ProtocolTag protocol={p.protocol} />{p.builtin ? translate(`apiTest.protocolDesc.${p.protocol}`) : p.name}</Space></Menu.Item>)}
      </Menu.SubMenu>
    </Menu>
  );

  return (
    <Drawer visible width={1240} unmountOnExit footer={null} onCancel={() => { if (dirty) Modal.confirm({ title: translate('apiTest.unsavedClose'), onOk: onClose }); else onClose(); }}
      title={sid ? `[${data?.num ?? ''}] ${data?.name ?? ''}` : translate('apiTest.scenario.create')}>
      {!data ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 240 }}>
              <div className="ms-label">{translate('apiTest.scenario.name')}</div>
              <Input disabled={!canEdit} maxLength={255} value={form.name} onChange={(v) => change(() => setForm({ ...form, name: v }))} />
            </div>
            <div style={{ width: 200 }}>
              <div className="ms-label">{translate('qa.case.module')}</div>
              <TreeSelect disabled={!canEdit} allowClear treeData={treeData} value={form.moduleId} onChange={(v) => change(() => setForm({ ...form, moduleId: v }))} placeholder={translate('qa.module.unplanned')} />
            </div>
            <div style={{ width: 100 }}>
              <div className="ms-label">{translate('qa.case.priority')}</div>
              <EnumSelect kind="priority" allowClear={false} value={form.priority} onChange={(v) => change(() => setForm({ ...form, priority: v }))} />
            </div>
            <div style={{ width: 130 }}>
              <div className="ms-label">{translate('apiTest.statusLabel')}</div>
              <ApiStatusSelect value={form.status} onChange={(v) => change(() => setForm({ ...form, status: v }))} />
            </div>
            <div style={{ width: 240 }}>
              <div className="ms-label">{translate('common.tags')}</div>
              <TagsInput value={form.tags} onChange={(v) => change(() => setForm({ ...form, tags: v }))} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
            <Input.TextArea disabled={!canEdit} value={form.description} onChange={(v) => change(() => setForm({ ...form, description: v }))} placeholder={translate('apiTest.scenario.descriptionPlaceholder')} autoSize={{ minRows: 1, maxRows: 3 }} style={{ flex: 1 }} />
            <Checkbox disabled={!canEdit} checked={form.failStop} onChange={(v) => change(() => setForm({ ...form, failStop: v }))}>{translate('apiTest.scenario.failStop')}</Checkbox>
            {sid && <FollowButton type="scenario" id={sid} />}
            {canEdit && <Button type="primary" icon={<IconSave />} onClick={save}>{translate('common.save')}</Button>}
            {tenant.can('api.scenario:execute') && <Button type="outline" icon={<IconPlayArrow />} loading={running} disabled={!steps.length} onClick={execute}>{translate('apiTest.scenario.run')}</Button>}
          </div>
          <Tabs defaultActiveTab="steps">
            <Tabs.TabPane key="steps" title={`${translate('apiTest.scenario.steps')} (${steps.length})`}>
              {canEdit && (
                <Dropdown droplist={addMenu} trigger="click" position="bl">
                  <Button type="outline" icon={<IconPlus />} style={{ marginBottom: 12 }}>{translate('apiTest.scenario.addStep')} <IconDown /></Button>
                </Dropdown>
              )}
              {steps.length === 0 ? <Empty description={translate('apiTest.scenario.noSteps')} /> : (
                <Table<Step> rowKey="_k" size="small" pagination={false} border={false} columns={stepColumns} data={steps} />
              )}
            </Tabs.TabPane>
            <Tabs.TabPane key="variables" title={`${translate('apiTest.scenario.variables')} (${variables.filter((v) => v.key).length})`}>
              <div style={{ color: 'var(--color-text-3)', marginBottom: 8 }}>{translate('apiTest.scenario.variablesHint')}</div>
              <KeyValueTable value={variables} onChange={(v) => change(() => setVariables(v))} keyPlaceholder={translate('apiTest.variableName')} />
            </Tabs.TabPane>
            {sid && <Tabs.TabPane key="reports" title={translate('apiTest.case.reports')}><ReportHistory key={reportsKey} path={`/api-scenarios/${sid}/reports`} onOpen={setReport} /></Tabs.TabPane>}
            {sid && <Tabs.TabPane key="history" title={translate('qa.history.title')}><HistoryPanel path={`/api-scenarios/${sid}/history`} /></Tabs.TabPane>}
          </Tabs>
        </div>
      )}
      {picker && <RefPickerModal kind={picker} onClose={() => setPicker(null)} onOk={(rows) => { addRefs(picker, rows); setPicker(null); }} />}
      {editing && (
        <CustomStepModal step={editing} onClose={() => setEditing(null)} onOk={(s) => {
          change(() => setSteps((list) => (list.some((x) => x._k === s._k) ? list.map((x) => (x._k === s._k ? s : x)) : [...list, s])));
          setEditing(null);
        }} />
      )}
      {report && <ApiReportDrawer id={report} onClose={() => setReport(null)} />}
    </Drawer>
  );
};

export const ApiScenarioPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [module, setModule] = useState<ModuleKey>('all');
  const [recycle, setRecycle] = useState(false);
  const [treeKey, setTreeKey] = useState(0);
  const [keyword, setKeyword] = useState('');
  const [priority, setPriority] = useState<string | undefined>();
  const [lastStatus, setLastStatus] = useState<string | undefined>();
  const [selected, setSelected] = useState<number[]>([]);
  const [drawer, setDrawer] = useState<{ id?: number } | null>(null);
  const [report, setReport] = useState<number | null>(null);
  const params = recycle ? { deleted: true } : { moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined };
  const list = usePagedList<ScenarioRow>('/api-scenarios', { ...params, keyword, priority, lastReportStatus: lastStatus });
  const refresh = () => { list.reload(); setTreeKey((x) => x + 1); setSelected([]); };
  const run = useRun(refresh);

  const columns: TableColumnProps<ScenarioRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 90 },
    { title: translate('apiTest.scenario.name'), dataIndex: 'name', ellipsis: true, render: (v, r) => (recycle ? v : <Button type="text" size="mini" style={{ padding: 0 }} onClick={() => setDrawer({ id: r.id })}>{v}</Button>) },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 80, render: (v) => <EnumTag kind="priority" code={v} /> },
    { title: translate('apiTest.statusLabel'), dataIndex: 'status', width: 100, render: (v) => <ApiStatusTag code={v} /> },
    {
      title: translate('apiTest.case.lastResult'), dataIndex: 'lastReportStatus', width: 110,
      render: (v, r) => (r.lastReportId ? <span style={{ cursor: 'pointer' }} onClick={() => setReport(r.lastReportId!)}><ResultTag code={v} /></span> : <ResultTag code={v} />),
    },
    { title: translate('apiTest.scenario.stepCount'), dataIndex: 'stepCount', width: 90 },
    { title: translate('common.tags'), dataIndex: 'tags', width: 140, render: (v) => <TagList items={v} /> },
    recycle ? { title: translate('qa.deletedBy'), dataIndex: 'deletedBy', width: 110 } : { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 110 },
    { title: translate(recycle ? 'qa.deletedAt' : 'common.updatedAt'), dataIndex: recycle ? 'deletedAt' : 'updatedAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), width: 170, fixed: 'right',
      render: (_v, r) => (recycle ? (
        <Space size={4}>
          {tenant.can('api.scenario:update') && <Button size="mini" type="text" icon={<IconUndo />} onClick={() => run(() => post('/api-scenarios/batch-restore', { ids: [r.id] }), 'common.restored')}>{translate('qa.restore')}</Button>}
          {tenant.can('api.scenario:delete') && <Button size="mini" type="text" status="danger" onClick={() => confirmDanger(translate('qa.purgeConfirm'), translate('qa.purgeHint'), translate('qa.purge'), () => run(() => post('/api-scenarios/batch-purge', { ids: [r.id] }), 'common.deleted'))}>{translate('qa.purge')}</Button>}
        </Space>
      ) : (
        <Space size={4}>
          {tenant.can('api.scenario:execute') && <Button size="mini" type="text" icon={<IconPlayArrow />} disabled={!r.stepCount}
            onClick={async () => { try { const x = await post(withEnvironment(`/api-scenarios/${r.id}/run`)); setReport(x.report.id); list.reload(); } catch (e: any) { Message.error(e.message); } }}>{translate('apiTest.scenario.run')}</Button>}
          {tenant.can('api.scenario:add') && <Button size="mini" type="text" icon={<IconCopy />} aria-label="copy" onClick={() => run(() => post(`/api-scenarios/${r.id}/copy`), 'common.copied')} />}
          {tenant.can('api.scenario:delete') && <Button size="mini" type="text" status="danger" icon={<IconDelete />} aria-label="delete"
            onClick={() => confirmDanger(translate('apiTest.scenario.deleteConfirm', { name: r.name }), translate('qa.toRecycleHint'), translate('common.delete'), () => run(() => post('/api-scenarios/batch-delete', { ids: [r.id] }), 'common.deleted'))} />}
        </Space>
      )),
    },
  ];

  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        <div className="ms-split-left" style={{ width: 280, padding: 16 }}>
          <ModuleTree api="/scenario-modules" selected={recycle ? ('none' as any) : module} onSelect={(x) => { setRecycle(false); setModule(x); }}
            editable={tenant.can('api.scenario:update')} refreshKey={treeKey} onChanged={list.reload}
            footer={<RecycleEntry active={recycle} onClick={() => setRecycle(true)} />} />
        </div>
        <div className="ms-split-right" style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            {!recycle && tenant.can('api.scenario:add') && <Button type="primary" icon={<IconPlus />} onClick={() => setDrawer({})}>{translate('apiTest.scenario.create')}</Button>}
            {!recycle && selected.length > 0 && tenant.can('api.scenario:execute') && (
              <Button type="outline" icon={<IconPlayArrow />} onClick={() => run(async () => {
                const x = await post(withEnvironment('/api-scenarios/batch-run'), { ids: selected });
                Message.info(translate('apiTest.scenario.batchDone', { count: x.count, success: x.success }));
              }, null)}>{translate('apiTest.scenario.batchRun', { count: selected.length })}</Button>
            )}
            {!recycle && selected.length > 0 && tenant.can('api.scenario:delete') && (
              <Button status="danger" onClick={() => confirmDanger(translate('apiTest.scenario.batchDeleteConfirm', { count: selected.length }), translate('qa.toRecycleHint'), translate('common.delete'),
                () => run(() => post('/api-scenarios/batch-delete', { ids: selected }), 'common.deleted'))}>{translate('qa.batchDelete')}</Button>
            )}
            <div style={{ flex: 1 }} />
            <EnumSelect kind="priority" value={priority} onChange={setPriority} placeholder={translate('qa.case.priority')} style={{ width: 120 }} />
            <Select allowClear value={lastStatus} onChange={setLastStatus} placeholder={translate('apiTest.case.lastResult')} style={{ width: 140 }}>
              {['PENDING', 'SUCCESS', 'ERROR'].map((s) => <Select.Option key={s} value={s}>{translate(`apiTest.result.${s}`)}</Select.Option>)}
            </Select>
            <Input.Search allowClear placeholder={translate('apiTest.scenario.search')} value={keyword} onChange={setKeyword} style={{ width: 240 }} />
            <Button icon={<IconRefresh />} onClick={list.reload} aria-label="refresh" />
          </div>
          <Table<ScenarioRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} border={false} scroll={{ x: 1200 }}
            rowSelection={{ type: 'checkbox', selectedRowKeys: selected, onChange: (x) => setSelected(x as number[]) }} />
        </div>
      </div>
      {drawer && <ScenarioDrawer id={drawer.id} moduleId={typeof module === 'number' ? module : null} onClose={() => { setDrawer(null); refresh(); }} onSaved={list.reload} />}
      {report && <ApiReportDrawer id={report} onClose={() => setReport(null)} />}
    </MsCard>
  );
};
