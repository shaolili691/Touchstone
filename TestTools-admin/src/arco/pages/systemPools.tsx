import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert, Button, Checkbox, Dropdown, Form, Input, InputNumber, Menu, Message, Radio, Select, Space, Switch, Table, TableColumnProps, Tag,
} from '@arco-design/web-react';
import { IconDelete, IconMore, IconPlus } from '@arco-design/web-react/icon';
import { apiFetch } from '../../services/api.ts';
import { useTenant } from '../../context/TenantContext.tsx';
import { formatDateTime } from '../../i18n/index.ts';
import { Loading, MsCard, TagList, confirmDanger, useRun } from './common.tsx';

/*
 * System › Resource pool (baseline "资源池"). Pools decide which organizations may run API tests on them and how many
 * requests run at once (per task and in total). This version still executes inside the TestTools server; the nodes /
 * Kubernetes settings are stored for the remote Runner of a later round.
 */

type PoolNode = { ip: string; port: number; concurrency: number };
type PoolConfig = { nodes: PoolNode[]; taskConcurrency: number; apiUrl?: string; token?: string; namespace?: string; deployName?: string; k8sConcurrency: number };
export type PoolRow = {
  id: number; name: string; description?: string; type: 'NODE' | 'K8S'; enabled: boolean; isDefault: boolean; allOrg: boolean; apiTest: boolean;
  orgIds: number[]; organizations: { id: number; name: string }[]; maxConcurrency: number; taskConcurrency: number; config: PoolConfig;
  createdBy?: string; createdAt: string; updatedAt: string;
};

const POOL_BASE = '/setting/system/resourcePool';

export const ResourcePoolPage = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const { can, basename } = useTenant() as any;
  const [rows, setRows] = useState<PoolRow[] | null>(null);
  const [keyword, setKeyword] = useState('');
  const load = useCallback(async () => {
    try { setRows(await apiFetch<PoolRow[]>(`/v1/system/resource-pools${keyword.trim() ? `?keyword=${encodeURIComponent(keyword.trim())}` : ''}`)); } catch (e: any) { setRows([]); Message.error(e.message); }
  }, [keyword]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  const go = (id?: number) => navigate(`${basename || ''}${POOL_BASE}/detail${id ? `?id=${id}` : ''}`);
  const toggle = (p: PoolRow) => {
    const act = () => run(() => apiFetch(`/v1/system/resource-pools/${p.id}/${p.enabled ? 'disable' : 'enable'}`, { method: 'POST' }), p.enabled ? 'sys.pool.disabled' : 'sys.pool.enabled');
    if (p.enabled) confirmDanger(translate('sys.pool.disableConfirm', { name: p.name }), translate('sys.pool.disableHint'), translate('common.disable'), act);
    else act();
  };
  const remove = (p: PoolRow) => confirmDanger(translate('sys.pool.deleteConfirm', { name: p.name }), translate('sys.pool.deleteHint'), translate('common.delete'),
    () => run(() => apiFetch(`/v1/system/resource-pools/${p.id}`, { method: 'DELETE' }), 'common.deleted'));

  const columns: TableColumnProps<PoolRow>[] = [
    {
      title: translate('sys.pool.name'), dataIndex: 'name', width: 200, ellipsis: true, fixed: 'left',
      render: (v, p) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
          <span className="ms-link ms-ellipsis" onClick={() => go(p.id)}>{v}</span>
          {p.isDefault && <Tag size="small" color="arcoblue">{translate('sys.pool.default')}</Tag>}
        </span>
      ),
    },
    {
      title: translate('common.status'), dataIndex: 'enabled', width: 100,
      render: (v) => <span className={v ? 'ms-state-on' : 'ms-state-off'}>{translate(v ? 'sys.state.on' : 'sys.state.off')}</span>,
    },
    { title: translate('sys.pool.maxConcurrency'), dataIndex: 'maxConcurrency', width: 120 },
    {
      title: translate('sys.pool.orgRange'), dataIndex: 'organizations', width: 200,
      render: (_: any, p) => (p.allOrg ? translate('sys.pool.allOrg') : <TagList items={p.organizations.map((o) => o.name)} />),
    },
    { title: translate('common.description'), dataIndex: 'description', width: 200, ellipsis: true, render: (v) => v || '-' },
    { title: translate('sys.pool.type'), dataIndex: 'type', width: 100, render: (v) => (v === 'K8S' ? 'Kubernetes' : 'Node') },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, render: (v) => v || '-' },
    { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 180, render: (v) => formatDateTime(v) },
    { title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 180, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 160, fixed: 'right',
      render: (_: any, p) => (
        <Space size={0}>
          {can('system.pool:update') && <Button type="text" size="small" onClick={() => go(p.id)}>{translate('common.edit')}</Button>}
          {can('system.pool:update') && !p.isDefault && (
            <Button type="text" size="small" onClick={() => toggle(p)}>{translate(p.enabled ? 'common.disable' : 'common.enable')}</Button>
          )}
          {can('system.pool:delete') && !p.isDefault && (
            <Dropdown trigger="click" position="br" droplist={<Menu onClickMenuItem={() => remove(p)}><Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item></Menu>}>
              <Button type="text" size="small" icon={<IconMore />} aria-label="more" />
            </Dropdown>
          )}
        </Space>
      ),
    },
  ];

  return (
    <MsCard full>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8 }}>
        {can('system.pool:add') ? <Button type="primary" onClick={() => go()} data-testid="pool-add">{translate('sys.pool.add')}</Button> : <span />}
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('sys.pool.search')} onSearch={setKeyword} onClear={() => setKeyword('')} />
      </div>
      <Table<PoolRow> rowKey="id" loading={rows === null} columns={columns} data={rows || []} scroll={{ x: 1460 }} border={false}
        rowClassName={(p) => (p.enabled ? '' : 'ms-row-disabled')} pagination={{ pageSize: 10, showTotal: true, sizeCanChange: true }} noDataElement={translate('common.empty')} />
    </MsCard>
  );
};

const emptyConfig = (): PoolConfig => ({ nodes: [{ ip: '', port: 8000, concurrency: 1 }], taskConcurrency: 3, k8sConcurrency: 1 });

/** Create / edit a resource pool (baseline detail page). */
export const ResourcePoolDetailPage = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const { basename } = useTenant() as any;
  const [search] = useSearchParams();
  const id = Number(search.get('id')) || null;
  const [orgs, setOrgs] = useState<{ id: number; name: string }[]>([]);
  const [pool, setPool] = useState<PoolRow | null>(null);
  const [form, setForm] = useState({
    name: '', description: '', type: 'NODE' as 'NODE' | 'K8S', allOrg: true, orgIds: [] as number[], apiTest: true, enabled: true, config: emptyConfig(),
  });
  const [batch, setBatch] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const run = useRun();
  useEffect(() => {
    apiFetch<any[]>('/v1/system/organizations').then((r) => setOrgs(r.filter((o) => !o.deletedAt).map((o) => ({ id: o.id, name: o.name })))).catch(() => {});
    if (id) {
      apiFetch<PoolRow>(`/v1/system/resource-pools/${id}`).then((p) => {
        setPool(p);
        setForm({
          name: p.name, description: p.description || '', type: p.type, allOrg: p.allOrg, orgIds: p.orgIds, apiTest: p.apiTest, enabled: p.enabled,
          config: { ...emptyConfig(), ...p.config, nodes: p.config.nodes?.length ? p.config.nodes : emptyConfig().nodes },
        });
      }).catch((e) => Message.error(e.message));
    }
  }, [id]);
  const back = () => navigate(`${basename || ''}${POOL_BASE}`);
  const cfg = form.config;
  const setCfg = (p: Partial<PoolConfig>) => setForm((f) => ({ ...f, config: { ...f.config, ...p } }));
  const setNode = (i: number, p: Partial<PoolNode>) => setCfg({ nodes: cfg.nodes.map((n, k) => (k === i ? { ...n, ...p } : n)) });
  const total = form.type === 'K8S' ? cfg.k8sConcurrency || 0 : cfg.nodes.reduce((s, n) => s + (n.concurrency || 0), 0);

  const parseBatch = (text: string): PoolNode[] => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [ip, port, conc] = l.split(/[,，\s]+/);
    return { ip: ip || '', port: Number(port) || 8000, concurrency: Number(conc) || 1 };
  });

  const valid = useMemo(() => {
    if (!form.name.trim() || !form.apiTest || (!form.allOrg && form.orgIds.length === 0) || !(cfg.taskConcurrency >= 1)) return false;
    if (form.type === 'NODE') return (batch === null ? cfg.nodes : parseBatch(batch)).length > 0 && (batch === null ? cfg.nodes : parseBatch(batch)).every((n) => n.ip.trim() && n.port >= 1 && n.port <= 65535 && n.concurrency >= 1);
    return !!(cfg.apiUrl?.trim() && cfg.token?.trim() && cfg.namespace?.trim() && cfg.deployName?.trim() && cfg.k8sConcurrency >= 1);
  }, [form, cfg, batch]);

  const save = async () => {
    setSaving(true);
    const body = { ...form, name: form.name.trim(), config: { ...cfg, nodes: batch === null ? cfg.nodes : parseBatch(batch) } };
    const ok = await run(() => apiFetch(id ? `/v1/system/resource-pools/${id}` : '/v1/system/resource-pools', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) }), 'common.saved');
    setSaving(false);
    if (ok) back();
  };

  if (id && !pool) return <MsCard full><Loading /></MsCard>;
  return (
    <MsCard full title={translate(id ? 'sys.pool.editTitle' : 'sys.pool.addTitle')} className="ms-pool-detail">
      <Alert type="info" content={translate('sys.pool.localHint')} style={{ marginBottom: 16 }} />
      <Form layout="vertical" style={{ maxWidth: 760 }}>
        <Form.Item label={translate('sys.pool.name')} required>
          <Input maxLength={100} value={form.name} placeholder={translate('sys.pool.namePlaceholder')} onChange={(v) => setForm((f) => ({ ...f, name: v }))} data-testid="pool-name" />
        </Form.Item>
        <Form.Item label={translate('common.description')}>
          <Input.TextArea maxLength={1000} autoSize={{ minRows: 2 }} value={form.description} onChange={(v) => setForm((f) => ({ ...f, description: v }))} />
        </Form.Item>
        <Form.Item label={translate('sys.pool.orgRange')} required extra={form.allOrg ? translate('sys.pool.orgRangeTip') : undefined}>
          <Radio.Group value={form.allOrg ? 'all' : 'some'} disabled={pool?.isDefault} onChange={(v) => setForm((f) => ({ ...f, allOrg: v === 'all' }))}>
            <Radio value="all">{translate('sys.pool.allOrg')}</Radio>
            <Radio value="some">{translate('sys.pool.someOrg')}</Radio>
          </Radio.Group>
          {!form.allOrg && (
            <Select mode="multiple" style={{ marginTop: 8 }} value={form.orgIds} placeholder={translate('sys.pool.orgPlaceholder')} onChange={(v) => setForm((f) => ({ ...f, orgIds: v }))}>
              {orgs.map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
            </Select>
          )}
        </Form.Item>
        <Form.Item label={translate('sys.pool.use')} required>
          <Checkbox checked={form.apiTest} onChange={(v) => setForm((f) => ({ ...f, apiTest: v }))}>{translate('sys.pool.apiTest')}</Checkbox>
        </Form.Item>
        <Form.Item label={translate('sys.pool.type')} required>
          <Radio.Group type="button" value={form.type} onChange={(v) => setForm((f) => ({ ...f, type: v }))} data-testid="pool-type">
            <Radio value="NODE">Node</Radio>
            <Radio value="K8S">Kubernetes</Radio>
          </Radio.Group>
        </Form.Item>
        {form.type === 'NODE' ? (
          <Form.Item label={(
            <span style={{ display: 'inline-flex', gap: 12, alignItems: 'center' }}>{translate('sys.pool.nodes')}
              <Radio.Group type="button" size="mini" value={batch === null ? 'single' : 'batch'}
                onChange={(v) => setBatch(v === 'batch' ? cfg.nodes.filter((n) => n.ip).map((n) => `${n.ip},${n.port},${n.concurrency}`).join('\n') : (setCfg({ nodes: parseBatch(batch || '').length ? parseBatch(batch || '') : emptyConfig().nodes }), null))}>
                <Radio value="single">{translate('sys.pool.singleAdd')}</Radio>
                <Radio value="batch">{translate('sys.pool.batchAdd')}</Radio>
              </Radio.Group>
            </span>
          )} required>
            {batch !== null ? (
              <>
                <Input.TextArea autoSize={{ minRows: 4, maxRows: 12 }} value={batch} onChange={setBatch} placeholder="192.168.1.10,8000,2" data-testid="pool-batch" style={{ fontFamily: 'Consolas, monospace' }} />
                <div style={{ color: 'var(--color-text-4)', marginTop: 4 }}>{translate('sys.pool.batchHint')}</div>
              </>
            ) : (
              <div data-testid="pool-nodes">
                {cfg.nodes.map((n, i) => (
                  <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                    <Input style={{ flex: 2 }} addBefore="IP" value={n.ip} placeholder={translate('sys.pool.ipPlaceholder')} onChange={(v) => setNode(i, { ip: v })} />
                    <InputNumber style={{ flex: 1 }} prefix="Port" min={1} max={65535} value={n.port} onChange={(v) => setNode(i, { port: v ?? 0 })} />
                    <InputNumber style={{ flex: 1.3 }} prefix={translate('sys.pool.concurrency')} min={1} max={10000} value={n.concurrency} onChange={(v) => setNode(i, { concurrency: v ?? 0 })} />
                    <Button type="text" icon={<IconDelete />} disabled={cfg.nodes.length === 1} aria-label="remove-node" onClick={() => setCfg({ nodes: cfg.nodes.filter((_x, k) => k !== i) })} />
                  </div>
                ))}
                <Button type="text" size="small" icon={<IconPlus />} onClick={() => setCfg({ nodes: [...cfg.nodes, { ip: '', port: 8000, concurrency: 1 }] })}>{translate('sys.pool.addNode')}</Button>
              </div>
            )}
          </Form.Item>
        ) : (
          <>
            <Form.Item label={translate('sys.pool.apiUrl')} required><Input value={cfg.apiUrl} placeholder="https://kubernetes.example.com:6443" onChange={(v) => setCfg({ apiUrl: v })} /></Form.Item>
            <Form.Item label="Token" required extra={cfg.token === '******' ? translate('sys.pool.tokenKept') : undefined}>
              <Input.Password value={cfg.token} onChange={(v) => setCfg({ token: v })} autoComplete="new-password" />
            </Form.Item>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
              <Form.Item label={translate('sys.pool.namespace')} required><Input value={cfg.namespace} onChange={(v) => setCfg({ namespace: v })} /></Form.Item>
              <Form.Item label="Deploy Name" required><Input value={cfg.deployName} onChange={(v) => setCfg({ deployName: v })} /></Form.Item>
            </div>
            <Form.Item label={translate('sys.pool.maxConcurrency')} required>
              <InputNumber min={1} max={10000} style={{ width: 200 }} value={cfg.k8sConcurrency} onChange={(v) => setCfg({ k8sConcurrency: v ?? 0 })} />
            </Form.Item>
          </>
        )}
        <Form.Item label={translate('sys.pool.taskConcurrency')} required extra={translate('sys.pool.taskConcurrencyTip', { total })}>
          <InputNumber min={1} max={1000} style={{ width: 200 }} value={cfg.taskConcurrency} onChange={(v) => setCfg({ taskConcurrency: v ?? 0 })} data-testid="pool-task" />
        </Form.Item>
        {!pool?.isDefault && (
          <Form.Item label={translate('common.status')}>
            <Switch checked={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} />
          </Form.Item>
        )}
      </Form>
      <div className="ms-pool-footer">
        <Button onClick={back}>{translate('common.cancel')}</Button>
        <Button type="primary" loading={saving} disabled={!valid} onClick={save} data-testid="pool-save">{translate(id ? 'common.save' : 'sys.pool.addSubmit')}</Button>
      </div>
    </MsCard>
  );
};
