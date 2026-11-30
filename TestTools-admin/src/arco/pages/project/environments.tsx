import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Checkbox, Drawer, Dropdown, Empty, Form, Input, Menu, Message, Modal, Radio, Select, Space, Spin, Switch, Table, TableColumnProps, Tabs, Tooltip, TreeSelect, Upload,
} from '@arco-design/web-react';
import { IconDelete, IconDownload, IconImport, IconMore, IconPlus, IconSearch, IconSettings } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { MsCard, useRun } from '../common.tsx';
import { del, post, put } from '../qa/qaCommon.tsx';
import { useModuleOptions } from '../qa/cases.tsx';
import { AssertionsEditor } from '../api/apiCommon.tsx';
import { KvRow, KvTable, Processor, ProcessorList, saveBlob } from './pmCommon.tsx';

type EnvItem = { id: number; name: string; description?: string; pos: number };
type EnvHttp = { id?: string; protocol: 'http' | 'https'; host: string; condition: 'NONE' | 'MODULE' | 'PATH'; moduleIds?: number[]; path?: string; headers?: KvRow[]; description?: string };
type EnvHost = { ip: string; domain: string; enabled: boolean; description?: string };
type EnvConfig = {
  variables: KvRow[]; headers: KvRow[]; http: EnvHttp[]; hosts: EnvHost[]; preProcessors: Processor[]; postProcessors: Processor[];
  assertions: { type: string; path?: string; operator: string; expectedValue: string }[];
};
type EnvDetail = EnvItem & { config: EnvConfig };

const emptyConfig = (): EnvConfig => ({ variables: [], headers: [], http: [], hosts: [], preProcessors: [], postProcessors: [], assertions: [] });
const normalize = (c: Partial<EnvConfig> | undefined): EnvConfig => ({ ...emptyConfig(), ...(c || {}) });
const clean = (rows: KvRow[]) => rows.filter((r) => r.key && r.key.trim()).map(({ __new, ...r }) => ({ ...r, key: r.key.trim() }));

/** HTTP config drawer: protocol + domain, enable condition (none / module / path), domain headers. */
const HttpDrawer = ({ value, onClose, onOk }: { value: EnvHttp | null; onClose: () => void; onOk: (v: EnvHttp) => void }) => {
  const translate = useTranslate();
  const modules = useModuleOptions('/api-modules');
  const [form, setForm] = useState<EnvHttp>(() => value || { protocol: 'http', host: '', condition: 'NONE', headers: [] });
  const set = (k: keyof EnvHttp) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const ok = () => {
    if (!form.host.trim()) { Message.warning(translate('pm.env.hostRequired')); return; }
    if (form.condition === 'MODULE' && !(form.moduleIds || []).length) { Message.warning(translate('pm.env.moduleRequired')); return; }
    if (form.condition === 'PATH' && !(form.path || '').trim()) { Message.warning(translate('pm.env.pathRequired')); return; }
    onOk({ ...form, host: form.host.trim(), headers: clean(form.headers || []) });
  };
  return (
    <Drawer visible width={720} title={translate(value ? 'pm.env.editHttp' : 'pm.env.addHttp')} onCancel={onClose} onOk={ok} unmountOnExit>
      <Form layout="vertical">
        <Form.Item label={translate('pm.env.host')} required>
          <Input value={form.host} onChange={set('host')} placeholder="api.example.com:8080/v1"
            addBefore={<Select value={form.protocol} onChange={set('protocol')} bordered={false} style={{ width: 96 }}><Select.Option value="http">http://</Select.Option><Select.Option value="https">https://</Select.Option></Select>} />
        </Form.Item>
        <Form.Item label={translate('pm.env.condition')}>
          <Radio.Group value={form.condition} onChange={set('condition')}>
            <Radio value="NONE">{translate('pm.env.conditions.NONE')}</Radio>
            <Radio value="MODULE">{translate('pm.env.conditions.MODULE')}</Radio>
            <Radio value="PATH">{translate('pm.env.conditions.PATH')}</Radio>
          </Radio.Group>
          <div className="ms-form-hint">{translate('pm.env.conditionHint')}</div>
        </Form.Item>
        {form.condition === 'MODULE' && (
          <Form.Item label={translate('pm.env.modules')} required>
            <TreeSelect multiple allowClear treeCheckable treeData={modules} value={form.moduleIds} onChange={set('moduleIds')} placeholder={translate('pm.env.pickModules')} />
          </Form.Item>
        )}
        {form.condition === 'PATH' && (
          <Form.Item label={translate('pm.env.path')} required><Input value={form.path} onChange={set('path')} placeholder="/api/user" /></Form.Item>
        )}
        <Form.Item label={translate('pm.env.domainHeaders')}><KvTable value={form.headers || []} onChange={set('headers')} keyTitle={translate('pm.env.headerName')} /></Form.Item>
        <Form.Item label={translate('common.description')}><Input.TextArea value={form.description} onChange={set('description')} maxLength={500} /></Form.Item>
      </Form>
    </Drawer>
  );
};

const HostTable = ({ value, onChange }: { value: EnvHost[]; onChange: (v: EnvHost[]) => void }) => {
  const translate = useTranslate();
  const rows = [...value, { ip: '', domain: '', enabled: true, description: '', __new: true } as any];
  const set = (i: number, patch: Partial<EnvHost>) => (i >= value.length ? onChange([...value, { ip: '', domain: '', enabled: true, ...patch }]) : onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r))));
  const columns: TableColumnProps<any>[] = [
    { title: '', dataIndex: 'enabled', width: 44, render: (_: any, r: any, i) => (r.__new ? null : <Checkbox checked={r.enabled} onChange={(c) => set(i, { enabled: c })} />) },
    { title: 'IP', dataIndex: 'ip', render: (_: any, r: EnvHost, i) => <Input size="small" value={r.ip} onChange={(v) => set(i, { ip: v })} placeholder="127.0.0.1" /> },
    { title: translate('pm.env.domain'), dataIndex: 'domain', render: (_: any, r: EnvHost, i) => <Input size="small" value={r.domain} onChange={(v) => set(i, { domain: v })} placeholder="api.example.com" /> },
    { title: translate('common.description'), dataIndex: 'description', render: (_: any, r: EnvHost, i) => <Input size="small" value={r.description} onChange={(v) => set(i, { description: v })} /> },
    { title: '', dataIndex: 'op', width: 44, render: (_: any, r: any, i) => (r.__new ? null : <Button size="mini" type="text" status="danger" icon={<IconDelete />} onClick={() => onChange(value.filter((_x, j) => j !== i))} aria-label="remove-host" />) },
  ];
  return <Table size="small" rowKey={(r) => String(rows.indexOf(r))} columns={columns} data={rows} pagination={false} border={{ wrapper: true, cell: true }} className="ms-kv-table" />;
};

/** Right side for one environment: name / description and the config tabs. */
const EnvEditor = ({ id, onSaved, canEdit }: { id: number; onSaved: () => void; canEdit: boolean }) => {
  const translate = useTranslate();
  const [env, setEnv] = useState<EnvDetail | null>(null);
  const [tab, setTab] = useState('variables');
  const [httpEdit, setHttpEdit] = useState<{ index: number; value: EnvHttp | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const apiModules = useModuleOptions('/api-modules');
  useEffect(() => {
    setEnv(null);
    projectFetch<EnvDetail>(`/environments/${id}`).then((e) => setEnv({ ...e, config: normalize(e.config) })).catch((e) => Message.error(e.message));
  }, [id]);
  if (!env) return <Spin style={{ display: 'block', margin: 48 }} />;
  const c = env.config;
  const setC = (patch: Partial<EnvConfig>) => setEnv({ ...env, config: { ...c, ...patch } });
  const moduleName = (mid: number) => {
    const find = (nodes: any[]): string | undefined => { for (const n of nodes) { if (n.key === mid) return n.title; const t = find(n.children || []); if (t) return t; } return undefined; };
    return find(apiModules) || `#${mid}`;
  };
  const save = async () => {
    if (!env.name.trim()) { Message.warning(translate('pm.env.nameRequired')); return; }
    setSaving(true);
    try {
      await put(`/environments/${id}`, { name: env.name.trim(), description: env.description, config: { ...c, variables: clean(c.variables), headers: clean(c.headers), hosts: c.hosts.filter((h) => h.ip.trim() || h.domain.trim()) } });
      Message.success(translate('common.saved')); onSaved();
    } catch (e: any) { Message.error(e.message); } finally { setSaving(false); }
  };
  const httpColumns: TableColumnProps<EnvHttp>[] = [
    { title: translate('pm.env.host'), dataIndex: 'host', render: (v, r) => `${r.protocol}://${v}` },
    {
      title: translate('pm.env.condition'), dataIndex: 'condition', width: 260,
      render: (v, r) => (v === 'MODULE' ? <span>{translate('pm.env.conditions.MODULE')}：{(r.moduleIds || []).map(moduleName).join('、')}</span>
        : v === 'PATH' ? <span>{translate('pm.env.conditions.PATH')}：{r.path}</span> : translate('pm.env.conditions.NONE')),
    },
    { title: translate('pm.env.domainHeaders'), dataIndex: 'headers', width: 100, render: (h) => (h || []).length },
    { title: translate('common.description'), dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 140,
      render: (_: any, r, i) => (canEdit ? (
        <Space size={0}>
          <Button type="text" size="small" onClick={() => setHttpEdit({ index: i, value: r })}>{translate('common.edit')}</Button>
          <Button type="text" size="small" onClick={() => setC({ http: [...c.http, { ...r, id: undefined, condition: r.condition === 'NONE' ? 'PATH' : r.condition, path: r.path || '/' }] })}>{translate('common.copy')}</Button>
          <Button type="text" size="small" status="danger" icon={<IconDelete />} onClick={() => setC({ http: c.http.filter((_x, j) => j !== i) })} aria-label="remove-http" />
        </Space>
      ) : null),
    },
  ];
  return (
    <div className="ms-env-editor" data-testid="env-editor">
      <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
        <Input value={env.name} onChange={(v) => setEnv({ ...env, name: v })} maxLength={255} readOnly={!canEdit} placeholder={translate('pm.env.namePlaceholder')} style={{ width: 300 }} data-testid="env-name" />
        <Input value={env.description} onChange={(v) => setEnv({ ...env, description: v })} maxLength={500} readOnly={!canEdit} placeholder={translate('pm.env.descPlaceholder')} style={{ flex: 1 }} />
      </div>
      <Tabs activeTab={tab} onChange={setTab}>
        <Tabs.TabPane key="variables" title={translate('pm.env.tabs.variables')}>
          <KvTable value={c.variables} onChange={(v) => setC({ variables: v })} readOnly={!canEdit} keyTitle={translate('pm.env.varName')} valueTitle={translate('pm.env.varValue')} />
          <div className="ms-form-hint">{translate('pm.env.variablesHint')}</div>
        </Tabs.TabPane>
        <Tabs.TabPane key="http" title={translate('pm.env.tabs.http')}>
          <div className="ms-form-hint" style={{ marginBottom: 8 }}>{translate('pm.env.httpHint')}</div>
          {canEdit && <Button type="outline" size="small" icon={<IconPlus />} onClick={() => setHttpEdit({ index: -1, value: null })} style={{ marginBottom: 8 }} data-testid="add-http">{translate('pm.env.addHttp')}</Button>}
          <Table<EnvHttp> rowKey={(r) => r.id || String(c.http.indexOf(r))} size="small" columns={httpColumns} data={c.http} pagination={false} border={false} noDataElement={<Empty />} />
          <div className="ms-section-title" style={{ marginTop: 16 }}>{translate('pm.env.requestHeaders')}</div>
          <KvTable value={c.headers} onChange={(v) => setC({ headers: v })} readOnly={!canEdit} keyTitle={translate('pm.env.headerName')} />
        </Tabs.TabPane>
        <Tabs.TabPane key="host" title={translate('pm.env.tabs.host')}>
          <div className="ms-form-hint" style={{ marginBottom: 8 }}>{translate('pm.env.hostHint')}</div>
          <HostTable value={c.hosts} onChange={(v) => setC({ hosts: v })} />
        </Tabs.TabPane>
        <Tabs.TabPane key="pre" title={`${translate('pm.env.tabs.pre')}${c.preProcessors.length ? ` (${c.preProcessors.length})` : ''}`}>
          <div className="ms-form-hint" style={{ marginBottom: 8 }}>{translate('pm.env.preHint')}</div>
          <ProcessorList value={c.preProcessors} onChange={(v) => setC({ preProcessors: v })} readOnly={!canEdit} />
        </Tabs.TabPane>
        <Tabs.TabPane key="post" title={`${translate('pm.env.tabs.post')}${c.postProcessors.length ? ` (${c.postProcessors.length})` : ''}`}>
          <div className="ms-form-hint" style={{ marginBottom: 8 }}>{translate('pm.env.postHint')}</div>
          <ProcessorList value={c.postProcessors} onChange={(v) => setC({ postProcessors: v })} readOnly={!canEdit} />
        </Tabs.TabPane>
        <Tabs.TabPane key="assert" title={`${translate('pm.env.tabs.assert')}${c.assertions.length ? ` (${c.assertions.length})` : ''}`}>
          <div className="ms-form-hint" style={{ marginBottom: 8 }}>{translate('pm.env.assertHint')}</div>
          <AssertionsEditor protocol="HTTP" value={c.assertions} onChange={(v) => setC({ assertions: v })} />
        </Tabs.TabPane>
      </Tabs>
      {canEdit && (
        <div className="ms-page-footer">
          <Button type="primary" loading={saving} onClick={save} data-testid="env-save">{translate('common.save')}</Button>
        </div>
      )}
      {httpEdit && (
        <HttpDrawer value={httpEdit.value} onClose={() => setHttpEdit(null)}
          onOk={(v) => {
            const others = c.http.filter((_x, j) => j !== httpEdit.index);
            if (v.condition === 'NONE' && others.some((h) => h.condition === 'NONE')) { Message.warning(translate('error.environment.noneExists')); return; }
            setC({ http: httpEdit.index < 0 ? [...c.http, v] : c.http.map((h, j) => (j === httpEdit.index ? v : h)) });
            setHttpEdit(null);
          }} />
      )}
    </div>
  );
};

/** Global parameters: request headers + variables used by every environment. */
const GlobalEditor = ({ canEdit }: { canEdit: boolean }) => {
  const translate = useTranslate();
  const [data, setData] = useState<{ headers: KvRow[]; variables: KvRow[] } | null>(null);
  const [tab, setTab] = useState('headers');
  const [saving, setSaving] = useState(false);
  useEffect(() => { projectFetch('/environments/global').then((d: any) => setData({ headers: d.headers || [], variables: d.variables || [] })).catch((e) => Message.error(e.message)); }, []);
  if (!data) return <Spin style={{ display: 'block', margin: 48 }} />;
  const save = async () => {
    setSaving(true);
    try { await put('/environments/global', { headers: clean(data.headers), variables: clean(data.variables) }); Message.success(translate('common.saved')); }
    catch (e: any) { Message.error(e.message); } finally { setSaving(false); }
  };
  return (
    <div data-testid="global-editor">
      <div className="ms-section-title">{translate('pm.env.global')}</div>
      <div className="ms-form-hint" style={{ marginBottom: 8 }}>{translate('pm.env.globalHint')}</div>
      <Tabs activeTab={tab} onChange={setTab}>
        <Tabs.TabPane key="headers" title={translate('pm.env.requestHeaders')}>
          <KvTable value={data.headers} onChange={(v) => setData({ ...data, headers: v })} readOnly={!canEdit} keyTitle={translate('pm.env.headerName')} />
        </Tabs.TabPane>
        <Tabs.TabPane key="variables" title={translate('pm.env.globalVariables')}>
          <KvTable value={data.variables} onChange={(v) => setData({ ...data, variables: v })} readOnly={!canEdit} keyTitle={translate('pm.env.varName')} valueTitle={translate('pm.env.varValue')} />
        </Tabs.TabPane>
      </Tabs>
      {canEdit && <div className="ms-page-footer"><Button type="primary" loading={saving} onClick={save} data-testid="global-save">{translate('common.save')}</Button></div>}
    </div>
  );
};

/** Project management › Environment (baseline environmentManagement). */
export const EnvironmentPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [list, setList] = useState<EnvItem[] | null>(null);
  const [current, setCurrent] = useState<number | 'global'>('global');
  const [keyword, setKeyword] = useState('');
  const [importing, setImporting] = useState(false);
  const [cover, setCover] = useState(false);
  const canAdd = tenant.can('project.env:add');
  const canEdit = tenant.can('project.env:update');
  const load = useCallback(() => projectFetch<EnvItem[]>('/environments').then(setList).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  const shown = useMemo(() => (list || []).filter((e) => !keyword || e.name.toLowerCase().includes(keyword.toLowerCase())), [list, keyword]);

  const create = async () => {
    const base = translate('pm.env.newEnv');
    const taken = new Set((list || []).map((e) => e.name));
    let name = base; let n = 1;
    while (taken.has(name)) name = `${base}${++n}`;
    try { const r: any = await post('/environments', { name, config: {} }); await load(); setCurrent(r.id); } catch (e: any) { Message.error(e.message); }
  };
  const exportEnv = async (ids: number[]) => {
    try { const r: any = await post('/environments/export', { ids }); saveBlob(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }), 'environments.json'); }
    catch (e: any) { Message.error(e.message); }
  };
  const move = (id: number, d: number) => {
    const ids = (list || []).map((e) => e.id); const i = ids.indexOf(id); const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run(() => put('/environments/order', { ids }), null);
  };
  const menu = (e: EnvItem) => (
    <Menu onClickMenuItem={(k) => {
      if (k === 'copy') run(async () => { const r: any = await post(`/environments/${e.id}/copy`); setCurrent(r.id); }, 'pm.env.copied');
      if (k === 'export') exportEnv([e.id]);
      if (k === 'up') move(e.id, -1);
      if (k === 'down') move(e.id, 1);
      if (k === 'delete') Modal.confirm({
        title: translate('pm.env.deleteTitle', { name: e.name }), content: translate('pm.env.deleteContent'), okButtonProps: { status: 'danger' },
        onOk: () => run(async () => { await del(`/environments/${e.id}`); if (current === e.id) setCurrent('global'); }, 'common.deleted'),
      });
    }}>
      {canAdd && <Menu.Item key="copy">{translate('common.copy')}</Menu.Item>}
      {tenant.can('project.env:export') && <Menu.Item key="export">{translate('pm.env.export')}</Menu.Item>}
      {canEdit && <Menu.Item key="up">{translate('pm.env.moveUp')}</Menu.Item>}
      {canEdit && <Menu.Item key="down">{translate('pm.env.moveDown')}</Menu.Item>}
      {tenant.can('project.env:delete') && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
    </Menu>
  );

  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        <div className="ms-split-left" style={{ width: 280, display: 'flex', flexDirection: 'column' }}>
          <Input prefix={<IconSearch />} allowClear placeholder={translate('pm.env.searchHint')} value={keyword} onChange={setKeyword} style={{ marginBottom: 12 }} />
          <div className={`ms-group-item${current === 'global' ? ' ms-group-item-active' : ''}`} onClick={() => setCurrent('global')} data-testid="env-global">
            <span className="ms-group-item-name"><IconSettings style={{ marginRight: 6 }} />{translate('pm.env.global')}</span>
          </div>
          <div className="ms-env-list-head">
            <span>{translate('pm.env.environments')}</span>
            <Space size={2}>
              {tenant.can('project.env:import') && <Tooltip content={translate('pm.env.import')} mini><Button size="mini" type="text" icon={<IconImport />} onClick={() => setImporting(true)} aria-label="env-import" /></Tooltip>}
              {tenant.can('project.env:export') && (list || []).length > 0 && <Tooltip content={translate('pm.env.exportAll')} mini><Button size="mini" type="text" icon={<IconDownload />} onClick={() => exportEnv([])} aria-label="env-export" /></Tooltip>}
              {canAdd && <Tooltip content={translate('pm.env.add')} mini><Button size="mini" type="text" icon={<IconPlus />} onClick={create} aria-label="env-add" data-testid="env-add" /></Tooltip>}
            </Space>
          </div>
          <div style={{ flex: 1, overflow: 'auto' }}>
            {list === null ? <Spin /> : shown.length === 0 ? <div className="ms-processor-empty">{translate('pm.env.empty')}</div> : shown.map((e) => (
              <div key={e.id} className={`ms-group-item${current === e.id ? ' ms-group-item-active' : ''}`} onClick={() => setCurrent(e.id)} data-testid={`env-item-${e.id}`}>
                <Tooltip content={e.name} mini position="right"><span className="ms-group-item-name">{e.name}</span></Tooltip>
                <span onClick={(ev) => ev.stopPropagation()}>
                  <Dropdown droplist={menu(e)} trigger="click" position="br"><Button size="mini" type="text" icon={<IconMore />} aria-label="env-more" /></Dropdown>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="ms-split-right">
          {current === 'global' ? <GlobalEditor canEdit={canEdit} /> : <EnvEditor key={current} id={current} canEdit={canEdit} onSaved={load} />}
        </div>
      </div>
      {importing && (
        <Modal visible title={translate('pm.env.import')} footer={null} onCancel={() => setImporting(false)}>
          <Space style={{ marginBottom: 12 }}><Switch size="small" checked={cover} onChange={setCover} />{translate('pm.env.cover')}</Space>
          <div className="ms-form-hint" style={{ marginBottom: 12 }}>{translate(cover ? 'pm.env.coverOn' : 'pm.env.coverOff')}</div>
          <Upload drag accept=".json" limit={1} autoUpload={false} showUploadList={false}
            onChange={async (files) => {
              const f = files[files.length - 1]?.originFile; if (!f) return;
              try {
                const data = JSON.parse(await f.text());
                const r: any = await post('/environments/import', { environments: Array.isArray(data) ? data : data.environments || [], cover });
                Message.success(translate('pm.env.imported', { created: r.created, updated: r.updated, skipped: r.skipped }));
                setImporting(false); load();
              } catch (e: any) { Message.error(e instanceof SyntaxError ? translate('pm.env.invalidFile') : e.message); }
            }} tip={translate('pm.env.importTip')} />
        </Modal>
      )}
    </MsCard>
  );
};

