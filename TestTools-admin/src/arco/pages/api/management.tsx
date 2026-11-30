import React, { useCallback, useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Drawer, Form, Input, Message, Modal, Select, Space, Spin, Table, TableColumnProps, Tabs, TreeSelect,
} from '@arco-design/web-react';
import { IconCopy, IconDelete, IconEdit, IconPlayArrow, IconPlus, IconRefresh, IconSave, IconUndo } from '@arco-design/web-react/icon';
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
  ApiRequest, ApiStatusSelect, ApiStatusTag, NewRequestButton, PathText, Protocol, ProtocolTag, RequestWorkbench, ResultTag, RunResult,
  emptyRequest, normalizeRequest, runRequest,
} from './apiCommon.tsx';
import { getApiEnvironment, withEnvironment } from './apiEnv.tsx';
import { ApiReportDrawer } from './report.tsx';

type DefRow = {
  id: number; num: number; name: string; moduleId: number | null; protocol: Protocol; method?: string; path?: string; status: string; tags: string[];
  caseCount: number; createdBy?: string; updatedBy?: string; updatedAt: string; deletedBy?: string; deletedAt?: string;
};
type CaseRow = {
  id: number; num: number; name: string; priority: string; status: string; tags: string[]; lastReportStatus: string; lastReportId?: number;
  definitionId: number; definitionNum: number; definitionName: string; protocol: Protocol; method?: string; path?: string;
  createdBy?: string; updatedAt: string; deletedBy?: string; deletedAt?: string;
};

const moduleParams = (m: ModuleKey) => ({ moduleId: typeof m === 'number' ? m : undefined, unplanned: m === 'unplanned' || undefined });

/* ================= case drawer ================= */

export const ApiCaseDrawer = ({ id, definitionId, onClose, onSaved }: { id?: number; definitionId?: number; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [caseId, setCaseId] = useState<number | undefined>(id);
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState({ name: '', priority: 'P0', status: 'PROCESSING', tags: [] as string[] });
  const [request, setRequest] = useState<ApiRequest | null>(null);
  const [protocol, setProtocol] = useState<Protocol>('HTTP');
  const [result, setResult] = useState<RunResult | null>(null);
  const [sending, setSending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [report, setReport] = useState<number | null>(null);
  const [reportsKey, setReportsKey] = useState(0);
  const canEdit = tenant.can(caseId ? 'api.case:update' : 'api.case:add');

  const load = useCallback(async () => {
    try {
      if (caseId) {
        const c = await projectFetch<any>(`/api-cases/${caseId}`);
        setData(c); setProtocol(c.protocol); setRequest(normalizeRequest(c.protocol, c.request));
        setForm({ name: c.name, priority: c.priority, status: c.status, tags: c.tags });
      } else if (definitionId) {
        const d = await projectFetch<any>(`/api-definitions/${definitionId}`);
        setData({ definitionId: d.id, definitionNum: d.num, definitionName: d.name, protocol: d.protocol, method: d.method, path: d.path });
        setProtocol(d.protocol); setRequest(normalizeRequest(d.protocol, d.request));
        setForm((f) => ({ ...f, name: `${d.name}_case` }));
      }
      setDirty(false);
    } catch (e: any) { Message.error(e.message); }
  }, [caseId, definitionId]);
  useEffect(() => { load(); }, [load]);
  const run = useRun();

  const save = async () => {
    if (!form.name.trim()) { Message.warning(translate('apiTest.nameRequired')); return false; }
    const body = { ...form, definitionId: data.definitionId, request };
    let newId: number | undefined;
    const ok = await run(async () => {
      if (caseId) await put(`/api-cases/${caseId}`, body);
      else newId = (await post('/api-cases', body)).id;
    });
    if (ok) { if (newId) setCaseId(newId); setDirty(false); onSaved(); }
    return ok;
  };

  const send = async () => {
    setSending(true);
    try { setResult(await runRequest(protocol, request!)); } catch (e: any) { Message.error(e.message); } finally { setSending(false); }
  };
  const execute = async () => {
    if (dirty && !(await save())) return;
    setSending(true);
    try {
      const r = await post(withEnvironment(`/api-cases/${caseId}/run`));
      const step = r.steps[0];
      setResult(step ? { protocol, status: step.status, durationMs: step.durationMs, request: step.request, response: step.response, assertions: step.assertions || [], extracted: step.extracted || {}, error: step.error } : null);
      Message.success(translate('apiTest.case.executed', { status: translate(`apiTest.result.${r.report.status}`) }));
      setReportsKey((k) => k + 1); onSaved();
    } catch (e: any) { Message.error(e.message); } finally { setSending(false); }
  };

  return (
    <Drawer visible width={1200} title={caseId ? `[${data?.num ?? ''}] ${data?.name ?? ''}` : translate('apiTest.case.create')} onCancel={onClose} footer={null} unmountOnExit>
      {!data || !request ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 260 }}>
              <div className="ms-label">{translate('apiTest.case.name')}</div>
              <Input disabled={!canEdit} maxLength={255} value={form.name} onChange={(v) => { setForm({ ...form, name: v }); setDirty(true); }} />
            </div>
            <div style={{ width: 110 }}>
              <div className="ms-label">{translate('qa.case.priority')}</div>
              <EnumSelect kind="priority" allowClear={false} value={form.priority} onChange={(v) => { setForm({ ...form, priority: v }); setDirty(true); }} />
            </div>
            <div style={{ width: 130 }}>
              <div className="ms-label">{translate('apiTest.statusLabel')}</div>
              <ApiStatusSelect value={form.status} onChange={(v) => { setForm({ ...form, status: v }); setDirty(true); }} />
            </div>
            <div style={{ width: 280 }}>
              <div className="ms-label">{translate('common.tags')}</div>
              <TagsInput value={form.tags} onChange={(v) => { setForm({ ...form, tags: v }); setDirty(true); }} />
            </div>
            <Space>
              {caseId && <FollowButton type="apiCase" id={caseId} />}
              {canEdit && <Button type="primary" icon={<IconSave />} onClick={save}>{translate('common.save')}</Button>}
              {caseId && tenant.can('api.case:execute') && <Button type="outline" icon={<IconPlayArrow />} loading={sending} onClick={execute}>{translate('apiTest.case.execute')}</Button>}
            </Space>
          </div>
          <div style={{ color: 'var(--color-text-3)', marginBottom: 12 }}>
            {translate('apiTest.case.belongsTo')}: <ProtocolTag protocol={protocol} /> [{data.definitionNum}] {data.definitionName}
          </div>
          <Tabs defaultActiveTab="request">
            <Tabs.TabPane key="request" title={translate('apiTest.case.request')}>
              <RequestWorkbench protocol={protocol} value={request} result={result} sending={sending} readOnly={!canEdit}
                onChange={(v) => { setRequest(v); setDirty(true); }} onSend={tenant.can('api.debug:execute') ? send : undefined} sendLabel={translate('apiTest.case.debug')} />
            </Tabs.TabPane>
            {caseId && (
              <Tabs.TabPane key="reports" title={translate('apiTest.case.reports')}>
                <ReportHistory key={reportsKey} path={`/api-cases/${caseId}/reports`} onOpen={setReport} />
              </Tabs.TabPane>
            )}
            {caseId && <Tabs.TabPane key="history" title={translate('qa.history.title')}><HistoryPanel path={`/api-cases/${caseId}/history`} /></Tabs.TabPane>}
          </Tabs>
        </div>
      )}
      {report && <ApiReportDrawer id={report} onClose={() => setReport(null)} />}
    </Drawer>
  );
};

export const ReportHistory = ({ path, onOpen }: { path: string; onOpen: (id: number) => void }) => {
  const translate = useTranslate();
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { projectFetch<any[]>(path).then(setRows).catch(() => setRows([])); }, [path]);
  return (
    <Table size="small" rowKey="id" loading={rows === null} data={rows || []} pagination={{ pageSize: 10 }} border={false}
      onRow={(r: any) => ({ onClick: () => onOpen(r.id), style: { cursor: 'pointer' } })}
      columns={[
        { title: translate('apiTest.report.status'), dataIndex: 'status', width: 100, render: (v) => <ResultTag code={v} /> },
        { title: translate('apiTest.report.trigger'), dataIndex: 'triggerMode', width: 110, render: (v) => translate(`apiTest.trigger.${v}`, { _: v }) },
        { title: translate('apiTest.duration'), dataIndex: 'durationMs', width: 110, render: (v) => `${v} ms` },
        { title: translate('apiTest.report.operator'), dataIndex: 'createdBy', width: 140 },
        { title: translate('apiTest.report.startTime'), dataIndex: 'startTime', render: (v) => formatDateTime(v) },
      ]} />
  );
};

/* ================= case table ================= */

const CaseTable = ({ params, recycle, onChanged, toolbar }: { params: Record<string, any>; recycle?: boolean; onChanged?: () => void; toolbar?: React.ReactNode }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [keyword, setKeyword] = useState('');
  const [priority, setPriority] = useState<string | undefined>();
  const [lastStatus, setLastStatus] = useState<string | undefined>();
  const [selected, setSelected] = useState<number[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [report, setReport] = useState<number | null>(null);
  const list = usePagedList<CaseRow>('/api-cases', { ...params, keyword, priority, lastReportStatus: lastStatus, deleted: recycle || undefined });
  const reload = () => { list.reload(); onChanged?.(); setSelected([]); };
  const run = useRun(reload);

  const columns: TableColumnProps<CaseRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 90 },
    { title: translate('apiTest.case.name'), dataIndex: 'name', ellipsis: true, render: (v, r) => (recycle ? v : <Button type="text" size="mini" style={{ padding: 0 }} onClick={() => setOpen(r.id)}>{v}</Button>) },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 80, render: (v) => <EnumTag kind="priority" code={v} /> },
    { title: translate('apiTest.statusLabel'), dataIndex: 'status', width: 100, render: (v) => <ApiStatusTag code={v} /> },
    {
      title: translate('apiTest.case.lastResult'), dataIndex: 'lastReportStatus', width: 110,
      render: (v, r) => (r.lastReportId ? <span style={{ cursor: 'pointer' }} onClick={() => setReport(r.lastReportId!)}><ResultTag code={v} /></span> : <ResultTag code={v} />),
    },
    { title: translate('apiTest.path'), dataIndex: 'path', width: 260, render: (_v, r) => <PathText protocol={r.protocol} method={r.method} path={r.path} /> },
    { title: translate('common.tags'), dataIndex: 'tags', width: 140, render: (v) => <TagList items={v} /> },
    recycle
      ? { title: translate('qa.deletedBy'), dataIndex: 'deletedBy', width: 110 }
      : { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 110 },
    { title: translate(recycle ? 'qa.deletedAt' : 'common.updatedAt'), dataIndex: recycle ? 'deletedAt' : 'updatedAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), width: recycle ? 150 : 170, fixed: 'right',
      render: (_v, r) => (recycle ? (
        <Space size={4}>
          {tenant.can('api.case:update') && <Button size="mini" type="text" icon={<IconUndo />} onClick={() => run(() => post('/api-cases/batch-restore', { ids: [r.id] }), 'common.restored')}>{translate('qa.restore')}</Button>}
          {tenant.can('api.case:delete') && <Button size="mini" type="text" status="danger" onClick={() => confirmDanger(translate('qa.purgeConfirm'), translate('qa.purgeHint'), translate('qa.purge'), () => run(() => post('/api-cases/batch-purge', { ids: [r.id] }), 'common.deleted'))}>{translate('qa.purge')}</Button>}
        </Space>
      ) : (
        <Space size={4}>
          {tenant.can('api.case:execute') && <Button size="mini" type="text" icon={<IconPlayArrow />} onClick={() => run(() => post(withEnvironment(`/api-cases/${r.id}/run`)), 'apiTest.case.executedShort')}>{translate('apiTest.case.execute')}</Button>}
          {tenant.can('api.case:add') && <Button size="mini" type="text" icon={<IconCopy />} aria-label="copy" onClick={() => run(() => post(`/api-cases/${r.id}/copy`), 'common.copied')} />}
          {tenant.can('api.case:delete') && <Button size="mini" type="text" status="danger" icon={<IconDelete />} aria-label="delete"
            onClick={() => confirmDanger(translate('apiTest.case.deleteConfirm', { name: r.name }), translate('qa.toRecycleHint'), translate('common.delete'), () => run(() => post('/api-cases/batch-delete', { ids: [r.id] }), 'common.deleted'))} />}
        </Space>
      )),
    },
  ];
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        {toolbar}
        {!recycle && selected.length > 0 && tenant.can('api.case:execute') && (
          <Button type="outline" icon={<IconPlayArrow />} onClick={() => run(async () => {
            const r = await post(withEnvironment('/api-cases/batch-run'), { ids: selected });
            Message.info(translate('apiTest.case.batchDone', { count: r.count, success: r.success }));
          }, null)}>{translate('apiTest.case.batchRun', { count: selected.length })}</Button>
        )}
        {!recycle && selected.length > 0 && tenant.can('api.case:delete') && (
          <Button status="danger" onClick={() => confirmDanger(translate('apiTest.case.batchDeleteConfirm', { count: selected.length }), translate('qa.toRecycleHint'), translate('common.delete'),
            () => run(() => post('/api-cases/batch-delete', { ids: selected }), 'common.deleted'))}>{translate('qa.batchDelete')}</Button>
        )}
        <div style={{ flex: 1 }} />
        <EnumSelect kind="priority" value={priority} onChange={setPriority} placeholder={translate('qa.case.priority')} style={{ width: 120 }} />
        <Select allowClear value={lastStatus} onChange={setLastStatus} placeholder={translate('apiTest.case.lastResult')} style={{ width: 140 }}>
          {['PENDING', 'SUCCESS', 'ERROR'].map((s) => <Select.Option key={s} value={s}>{translate(`apiTest.result.${s}`)}</Select.Option>)}
        </Select>
        <Input.Search allowClear placeholder={translate('apiTest.case.search')} value={keyword} onChange={setKeyword} style={{ width: 240 }} />
        <Button icon={<IconRefresh />} onClick={list.reload} aria-label="refresh" />
      </div>
      <Table<CaseRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} border={false} scroll={{ x: 1300 }}
        rowSelection={{ type: 'checkbox', selectedRowKeys: selected, onChange: (k) => setSelected(k as number[]) }} />
      {open && <ApiCaseDrawer id={open} onClose={() => setOpen(null)} onSaved={list.reload} />}
      {report && <ApiReportDrawer id={report} onClose={() => setReport(null)} />}
    </div>
  );
};

/* ================= definition drawer ================= */

export const DefinitionDrawer = ({ id, protocol: initialProtocol, moduleId, onClose, onSaved }: {
  id?: number; protocol?: Protocol; moduleId?: number | null; onClose: () => void; onSaved: () => void;
}) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const { treeData } = useModulePaths('/api-modules');
  const [defId, setDefId] = useState<number | undefined>(id);
  const [data, setData] = useState<any>(id ? null : {});
  const [protocol, setProtocol] = useState<Protocol>(initialProtocol || 'HTTP');
  const [form, setForm] = useState({ name: '', moduleId: moduleId ?? undefined as number | undefined, status: 'PROCESSING', tags: [] as string[], description: '' });
  const [request, setRequest] = useState<ApiRequest>(emptyRequest(initialProtocol || 'HTTP'));
  const [result, setResult] = useState<RunResult | null>(null);
  const [sending, setSending] = useState(false);
  const [newCase, setNewCase] = useState(false);
  const [casesKey, setCasesKey] = useState(0);
  const canEdit = tenant.can(defId ? 'api.definition:update' : 'api.definition:add');

  const load = useCallback(async () => {
    if (!defId) return;
    try {
      const d = await projectFetch<any>(`/api-definitions/${defId}`);
      setData(d); setProtocol(d.protocol); setRequest(normalizeRequest(d.protocol, d.request));
      setForm({ name: d.name, moduleId: d.moduleId ?? undefined, status: d.status, tags: d.tags, description: d.description || '' });
    } catch (e: any) { Message.error(e.message); }
  }, [defId]);
  useEffect(() => { load(); }, [load]);
  const run = useRun();

  const save = async () => {
    if (!form.name.trim()) { Message.warning(translate('apiTest.nameRequired')); return; }
    const body = { ...form, moduleId: form.moduleId ?? null, protocol, request };
    let created: any;
    const ok = await run(async () => {
      if (defId) {
        const r = await put(`/api-definitions/${defId}`, body);
        if (r?.synced) Message.info(translate('apiTest.api.synced', { count: r.synced }));
      } else created = await post('/api-definitions', body);
    });
    if (ok) { if (created) setDefId(created.id); onSaved(); }
  };
  const send = async () => {
    setSending(true);
    try { setResult(defId ? await post(`/api-definitions/${defId}/run`, { request, environmentId: getApiEnvironment() }) : await runRequest(protocol, request)); } catch (e: any) { Message.error(e.message); } finally { setSending(false); }
  };

  return (
    <Drawer visible width={1240} unmountOnExit footer={null} onCancel={onClose}
      title={defId ? <Space><ProtocolTag protocol={protocol} />[{data?.num}] {data?.name}</Space> : <Space><ProtocolTag protocol={protocol} />{translate('apiTest.api.create')}</Space>}>
      {!data ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <Tabs defaultActiveTab="definition">
          <Tabs.TabPane key="definition" title={translate('apiTest.api.definition')}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 240 }}>
                <div className="ms-label">{translate('apiTest.api.name')}</div>
                <Input disabled={!canEdit} maxLength={255} value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
              </div>
              <div style={{ width: 200 }}>
                <div className="ms-label">{translate('qa.case.module')}</div>
                <TreeSelect disabled={!canEdit} allowClear treeData={treeData} value={form.moduleId} onChange={(v) => setForm({ ...form, moduleId: v })} placeholder={translate('qa.module.unplanned')} />
              </div>
              <div style={{ width: 130 }}>
                <div className="ms-label">{translate('apiTest.statusLabel')}</div>
                <ApiStatusSelect value={form.status} onChange={(v) => setForm({ ...form, status: v })} />
              </div>
              <div style={{ width: 260 }}>
                <div className="ms-label">{translate('common.tags')}</div>
                <TagsInput value={form.tags} onChange={(v) => setForm({ ...form, tags: v })} />
              </div>
              {canEdit && <Button type="primary" icon={<IconSave />} onClick={save}>{translate('common.save')}</Button>}
            </div>
            <Input.TextArea disabled={!canEdit} value={form.description} onChange={(v) => setForm({ ...form, description: v })} placeholder={translate('apiTest.api.descriptionPlaceholder')}
              autoSize={{ minRows: 1, maxRows: 4 }} style={{ marginBottom: 12 }} />
            <RequestWorkbench protocol={protocol} value={request} onChange={setRequest} result={result} sending={sending} readOnly={!canEdit}
              onSend={(defId ? tenant.can('api.definition:execute') : tenant.can('api.debug:execute')) ? send : undefined} />
          </Tabs.TabPane>
          {defId && (
            <Tabs.TabPane key="cases" title={`${translate('apiTest.api.cases')} (${data.caseCount ?? 0})`}>
              <CaseTable key={casesKey} params={{ definitionId: defId }} onChanged={load}
                toolbar={tenant.can('api.case:add') && <Button type="primary" icon={<IconPlus />} onClick={() => setNewCase(true)}>{translate('apiTest.case.create')}</Button>} />
            </Tabs.TabPane>
          )}
          {defId && <Tabs.TabPane key="history" title={translate('qa.history.title')}><HistoryPanel path={`/api-definitions/${defId}/history`} /></Tabs.TabPane>}
        </Tabs>
      )}
      {newCase && defId && <ApiCaseDrawer definitionId={defId} onClose={() => { setNewCase(false); setCasesKey((k) => k + 1); load(); }} onSaved={() => setCasesKey((k) => k + 1)} />}
    </Drawer>
  );
};

/* ================= page ================= */

export const ApiManagementPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [module, setModule] = useState<ModuleKey>('all');
  const [recycle, setRecycle] = useState(false);
  const [tab, setTab] = useState<'api' | 'case'>(tenant.can('api.definition:read') ? 'api' : 'case');
  const [treeKey, setTreeKey] = useState(0);
  const [keyword, setKeyword] = useState('');
  const [protocolFilter, setProtocolFilter] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [selected, setSelected] = useState<number[]>([]);
  const [drawer, setDrawer] = useState<{ id?: number; protocol?: Protocol } | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const params = recycle ? { deleted: true } : moduleParams(module);
  const list = usePagedList<DefRow>(tab === 'api' ? '/api-definitions' : null, { ...params, keyword, protocol: protocolFilter, status });
  const refresh = () => { list.reload(); setTreeKey((k) => k + 1); setSelected([]); };
  const run = useRun(refresh);

  const columns: TableColumnProps<DefRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 90 },
    { title: translate('apiTest.api.name'), dataIndex: 'name', ellipsis: true, render: (v, r) => (recycle ? v : <Button type="text" size="mini" style={{ padding: 0 }} onClick={() => setDrawer({ id: r.id })}>{v}</Button>) },
    { title: translate('apiTest.path'), dataIndex: 'path', width: 300, render: (_v, r) => <PathText protocol={r.protocol} method={r.method} path={r.path} /> },
    { title: translate('apiTest.statusLabel'), dataIndex: 'status', width: 100, render: (v) => <ApiStatusTag code={v} /> },
    { title: translate('apiTest.api.caseCount'), dataIndex: 'caseCount', width: 90 },
    { title: translate('common.tags'), dataIndex: 'tags', width: 140, render: (v) => <TagList items={v} /> },
    recycle
      ? { title: translate('qa.deletedBy'), dataIndex: 'deletedBy', width: 110 }
      : { title: translate('qa.updatedBy'), dataIndex: 'updatedBy', width: 110 },
    { title: translate(recycle ? 'qa.deletedAt' : 'common.updatedAt'), dataIndex: recycle ? 'deletedAt' : 'updatedAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), width: 150, fixed: 'right',
      render: (_v, r) => (recycle ? (
        <Space size={4}>
          {tenant.can('api.definition:update') && <Button size="mini" type="text" icon={<IconUndo />} onClick={() => run(async () => {
            const x = await post('/api-definitions/batch-restore', { ids: [r.id] });
            if (x.skipped) Message.warning(translate('apiTest.api.restoreSkipped', { count: x.skipped }));
          }, 'common.restored')}>{translate('qa.restore')}</Button>}
          {tenant.can('api.definition:delete') && <Button size="mini" type="text" status="danger" onClick={() => confirmDanger(translate('qa.purgeConfirm'), translate('apiTest.api.purgeHint'), translate('qa.purge'), () => run(() => post('/api-definitions/batch-purge', { ids: [r.id] }), 'common.deleted'))}>{translate('qa.purge')}</Button>}
        </Space>
      ) : (
        <Space size={4}>
          <Button size="mini" type="text" icon={<IconEdit />} aria-label="edit" onClick={() => setDrawer({ id: r.id })} />
          {tenant.can('api.definition:add') && <Button size="mini" type="text" icon={<IconCopy />} aria-label="copy" onClick={() => run(() => post(`/api-definitions/${r.id}/copy`), 'common.copied')} />}
          {tenant.can('api.definition:delete') && <Button size="mini" type="text" status="danger" icon={<IconDelete />} aria-label="delete"
            onClick={() => confirmDanger(translate('apiTest.api.deleteConfirm', { name: r.name }), translate('apiTest.api.deleteHint'), translate('common.delete'), () => run(() => post('/api-definitions/batch-delete', { ids: [r.id] }), 'common.deleted'))} />}
        </Space>
      )),
    },
  ];

  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        <div className="ms-split-left" style={{ width: 280, padding: 16 }}>
          <ModuleTree api="/api-modules" selected={recycle ? ('none' as any) : module} onSelect={(k) => { setRecycle(false); setModule(k); }}
            editable={tenant.can('api.definition:update')} refreshKey={treeKey} onChanged={list.reload}
            footer={<RecycleEntry active={recycle} onClick={() => setRecycle(true)} />} />
        </div>
        <div className="ms-split-right" style={{ minWidth: 0 }}>
          <Tabs activeTab={tab} onChange={(k) => { setTab(k as any); setSelected([]); }} type="rounded" style={{ marginBottom: 12 }}>
            {tenant.can('api.definition:read') && <Tabs.TabPane key="api" title={translate('apiTest.api.tab')} />}
            {tenant.can('api.case:read') && <Tabs.TabPane key="case" title={translate('apiTest.case.tab')} />}
          </Tabs>
          {tab === 'api' ? (
            <>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                {!recycle && tenant.can('api.definition:add') && <NewRequestButton label={translate('apiTest.api.create')} onCreate={(p) => setDrawer({ protocol: p })} />}
                {!recycle && selected.length > 0 && tenant.can('api.definition:update') && <Button onClick={() => setMoveOpen(true)}>{translate('qa.batchMove')}</Button>}
                {selected.length > 0 && !recycle && tenant.can('api.definition:delete') && (
                  <Button status="danger" onClick={() => confirmDanger(translate('apiTest.api.batchDeleteConfirm', { count: selected.length }), translate('apiTest.api.deleteHint'), translate('common.delete'),
                    () => run(() => post('/api-definitions/batch-delete', { ids: selected }), 'common.deleted'))}>{translate('qa.batchDelete')}</Button>
                )}
                <div style={{ flex: 1 }} />
                <Select allowClear value={protocolFilter} onChange={setProtocolFilter} placeholder={translate('apiTest.protocol')} style={{ width: 120 }}>
                  {['HTTP', 'DNS', 'DHCP'].map((p) => <Select.Option key={p} value={p}>{p}</Select.Option>)}
                </Select>
                <ApiStatusSelect allowClear value={status} onChange={setStatus} placeholder={translate('apiTest.statusLabel')} style={{ width: 130 }} />
                <Input.Search allowClear placeholder={translate('apiTest.api.search')} value={keyword} onChange={setKeyword} style={{ width: 240 }} />
                <Button icon={<IconRefresh />} onClick={list.reload} aria-label="refresh" />
              </div>
              <Table<DefRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} border={false} scroll={{ x: 1200 }}
                rowSelection={{ type: 'checkbox', selectedRowKeys: selected, onChange: (k) => setSelected(k as number[]) }} />
            </>
          ) : (
            <CaseTable key={`${recycle}-${String(module)}`} params={recycle ? {} : moduleParams(module)} recycle={recycle} onChanged={() => setTreeKey((k) => k + 1)} />
          )}
        </div>
      </div>
      {drawer && <DefinitionDrawer id={drawer.id} protocol={drawer.protocol} moduleId={typeof module === 'number' ? module : null} onClose={() => { setDrawer(null); refresh(); }} onSaved={list.reload} />}
      {moveOpen && <MoveModal ids={selected} onClose={() => setMoveOpen(false)} onDone={() => { setMoveOpen(false); refresh(); }} />}
    </MsCard>
  );
};

const MoveModal = ({ ids, onClose, onDone }: { ids: number[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const { treeData } = useModulePaths('/api-modules');
  const [target, setTarget] = useState<number | undefined>();
  const run = useRun(onDone);
  return (
    <Modal visible title={translate('qa.batchMove')} onCancel={onClose} onOk={() => run(() => put('/api-definitions/batch-move', { ids, moduleId: target ?? null }))}>
      <Form layout="vertical">
        <Form.Item label={translate('qa.case.module')}><TreeSelect allowClear treeData={treeData} value={target} onChange={setTarget} placeholder={translate('qa.module.unplanned')} /></Form.Item>
      </Form>
    </Modal>
  );
};
