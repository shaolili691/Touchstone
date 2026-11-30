import React, { useCallback, useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Dropdown, Form, Input, Link, Menu, Message, Modal, Popover, Radio, Select, Space, Switch, Table, TableColumnProps, Tag, Tooltip, Upload,
} from '@arco-design/web-react';
import { IconDelete, IconExclamationCircle, IconMore, IconQuestionCircle } from '@arco-design/web-react/icon';
import { API_URL, apiFetch, authHeaders, toApiError } from '../../services/api.ts';
import { fileSizeLimitBytes, useTenant } from '../../context/TenantContext.tsx';
import { formatDateTime } from '../../i18n/index.ts';
import { MsCard, TagList, confirmDanger, useRun } from './common.tsx';

/*
 * System › Plugin (baseline "插件管理"). A plugin is a .NET protocol plugin (.dll, or a .zip with its dependencies) that adds a
 * protocol next to HTTP / DNS / DHCP. Uploading the same protocol again upgrades it. Plugins run inside the server.
 */

type PluginField = { key: string; label: string; type: string; required: boolean; default?: string; options?: string[]; placeholder?: string };
type PluginRow = {
  id: number; protocol: string; name: string; description?: string; version: string; fileName: string; scenario: string; enabled: boolean; global: boolean;
  orgIds: number[]; organizations: { id: number; name: string }[]; loaded: boolean; loadError?: string; fields?: PluginField[];
  createdBy?: string; createdAt: string; updatedAt: string;
};

const ScopeFields = ({ orgs, global, orgIds, onChange }: { orgs: { id: number; name: string }[]; global: boolean; orgIds: number[]; onChange: (p: { global?: boolean; orgIds?: number[] }) => void }) => {
  const translate = useTranslate();
  return (
    <Form.Item label={translate('sys.plugin.scope')} required>
      <Radio.Group value={global ? 'all' : 'some'} onChange={(v) => onChange({ global: v === 'all' })}>
        <Radio value="all">{translate('sys.pool.allOrg')}</Radio>
        <Radio value="some">{translate('sys.pool.someOrg')}</Radio>
      </Radio.Group>
      {!global && (
        <Select mode="multiple" style={{ marginTop: 8 }} value={orgIds} placeholder={translate('sys.pool.orgPlaceholder')} onChange={(v) => onChange({ orgIds: v })}>
          {orgs.map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
        </Select>
      )}
    </Form.Item>
  );
};

/** Plugin file glyph for the drag area ("DLL" on a page, drawn here). */
const DllGlyph = () => (
  <svg width="1em" height="1em" viewBox="0 0 32 32" fill="none" aria-hidden>
    <path d="M8 3.5h11l6.5 6.5v6" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
    <path d="M19 3.5V10h6.5" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
    <path d="M8 3.5v12.5M8 25v3.5h17.5V25" stroke="currentColor" strokeWidth="2.2" />
    <rect x="3" y="15" width="26" height="11" rx="2" fill="currentColor" />
    <text x="16" y="23.6" textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="Arial, sans-serif" fill="var(--color-bg-2)">DLL</text>
  </svg>
);

/** "Get more plugins": there is no plugin market, so it explains how to build one. */
const MorePlugins = () => {
  const translate = useTranslate();
  return (
    <Popover position="br" trigger="click" content={<div className="ms-plugin-more">{translate('sys.plugin.moreBody')}</div>}>
      <Link className="ms-plugin-more-link" data-testid="plugin-more">{translate('sys.plugin.more')}</Link>
    </Popover>
  );
};

/**
 * Baseline "Upload Plugin": name (default = package name) with "Get more plugins", application organization, description,
 * one-file drag area; footer: status switch on the left, Cancel / Save & Continue / Save on the right.
 */
const UploadModal = ({ orgs, onClose, onDone }: { orgs: { id: number; name: string }[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const blank = () => ({ name: '', description: '', global: true, orgIds: [] as number[], enabled: true });
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState<'' | 'save' | 'continue'>('');
  const limitMb = Math.round(fileSizeLimitBytes() / 1048576);
  const ok = !!file && (form.global || form.orgIds.length > 0);
  const pick = (f?: File) => {
    if (!f) return;
    if (!/\.(dll|zip)$/i.test(f.name)) { Message.warning(translate('sys.plugin.wrongType')); return; }
    if (f.size > fileSizeLimitBytes()) { Message.warning(translate('sys.import.tooLarge', { size: limitMb })); return; }
    setFile(f);
  };
  const submit = async (again: boolean) => {
    if (!file) return;
    setBusy(again ? 'continue' : 'save');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', form.name.trim()); fd.append('description', form.description.trim());
      fd.append('global', String(form.global)); fd.append('orgIds', form.orgIds.join(',')); fd.append('enabled', String(form.enabled));
      const r = await fetch(`${API_URL}/v1/system/plugins`, { method: 'POST', headers: authHeaders(), body: fd });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw toApiError(r.status, body);
      Message.success(translate(body.replaced ? 'sys.plugin.upgraded' : 'sys.plugin.uploaded', { name: body.name, version: body.version }));
      if (body.loadError) Message.warning(translate('sys.plugin.loadFailed', { error: body.loadError }));
      onDone();
      if (again) { setFile(null); setForm(blank()); } else onClose();
    } catch (e: any) { Message.error(e.message); } finally { setBusy(''); }
  };
  return (
    <Modal visible title={translate('sys.plugin.uploadTitle')} onCancel={onClose} style={{ width: 600 }} maskClosable={!busy} className="ms-uimp-modal ms-plugin-upload"
      footer={(
        <div className="ms-plugin-upload-footer">
          <div className="ms-plugin-status">
            <Switch size="small" checked={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} data-testid="plugin-status" />
            <span>{translate('sys.plugin.status')}</span>
            <Tooltip content={translate('sys.plugin.statusTip')}><IconQuestionCircle className="ms-plugin-help" /></Tooltip>
          </div>
          <Space>
            <Button type="secondary" disabled={!!busy} onClick={onClose}>{translate('sys.import.cancel')}</Button>
            <Button className="ms-btn-light" disabled={!ok || !!busy} loading={busy === 'continue'} onClick={() => submit(true)} data-testid="plugin-save-continue">{translate('sys.plugin.saveContinue')}</Button>
            <Button type="primary" disabled={!ok || !!busy} loading={busy === 'save'} onClick={() => submit(false)} data-testid="plugin-save">{translate('sys.plugin.save')}</Button>
          </Space>
        </div>
      )}>
      <Form layout="vertical" className="ms-plugin-form" requiredSymbol={{ position: 'end' }}>
        <Form.Item label={<div className="ms-plugin-name-label"><span>{translate('sys.plugin.nameLabel')}</span><MorePlugins /></div>} className="ms-plugin-name-item">
          <Input maxLength={100} value={form.name} placeholder={translate('sys.plugin.namePlaceholder')} onChange={(v) => setForm((f) => ({ ...f, name: v }))} data-testid="plugin-name" />
        </Form.Item>
        <Form.Item label={translate('sys.plugin.appOrg')} required>
          <Radio.Group value={form.global ? 'all' : 'some'} onChange={(v) => setForm((f) => ({ ...f, global: v === 'all' }))}>
            <Radio value="all">
              {translate('sys.plugin.allOrg')}
              <Tooltip content={translate('sys.plugin.allOrgTip')}><IconQuestionCircle className="ms-plugin-help" /></Tooltip>
            </Radio>
            <Radio value="some">{translate('sys.plugin.someOrg')}</Radio>
          </Radio.Group>
          {!form.global && (
            <Select mode="multiple" style={{ marginTop: 8 }} value={form.orgIds} placeholder={translate('sys.pool.orgPlaceholder')} onChange={(v) => setForm((f) => ({ ...f, orgIds: v }))}>
              {orgs.map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
            </Select>
          )}
        </Form.Item>
        <Form.Item label={translate('common.description')}>
          <Input.TextArea maxLength={1000} autoSize={{ minRows: 2, maxRows: 4 }} placeholder={translate('sys.plugin.descPlaceholder')} value={form.description}
            onChange={(v) => setForm((f) => ({ ...f, description: v }))} />
        </Form.Item>
      </Form>
      {file ? (
        <div className="ms-uimp-file" data-testid="plugin-file">
          <span className="ms-uimp-file-icon ms-plugin-file-icon"><DllGlyph /></span>
          <div className="ms-uimp-file-info">
            <div className="ms-uimp-file-name">{file.name}</div>
            <div className="ms-uimp-sub">{file.size < 1048576 ? `${(file.size / 1024).toFixed(1)} KB` : `${(file.size / 1048576).toFixed(2)} MB`}</div>
          </div>
          {!busy && <Button type="text" size="mini" icon={<IconDelete />} onClick={() => setFile(null)} aria-label={translate('sys.import.remove')} />}
        </div>
      ) : (
        <Upload drag accept=".dll,.zip" showUploadList={false} fileList={[]} autoUpload={false} className="ms-uimp-drop" onChange={(_l, f) => pick(f?.originFile)}>
          <div className="ms-uimp-drop-inner">
            <span className="ms-uimp-drop-icon"><DllGlyph /></span>
            <div className="ms-uimp-drop-text">{translate('sys.import.dragText')}</div>
            <div className="ms-uimp-sub">{translate('sys.plugin.fileTip', { size: limitMb })}</div>
          </div>
        </Upload>
      )}
    </Modal>
  );
};

const EditModal = ({ row, orgs, onClose, onDone }: { row: PluginRow; orgs: { id: number; name: string }[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const [form, setForm] = useState({ name: row.name, description: row.description || '', global: row.global, orgIds: row.orgIds, enabled: row.enabled });
  const run = useRun(onDone);
  return (
    <Modal visible title={translate('sys.plugin.editTitle')} onCancel={onClose} okButtonProps={{ disabled: !form.name.trim() || (!form.global && !form.orgIds.length) }}
      onOk={async () => { if (await run(() => apiFetch(`/v1/system/plugins/${row.id}`, { method: 'PUT', body: JSON.stringify(form) }))) onClose(); }}>
      <Form layout="vertical">
        <Form.Item label={translate('sys.plugin.name')} required><Input maxLength={100} value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} /></Form.Item>
        <ScopeFields orgs={orgs} global={form.global} orgIds={form.orgIds} onChange={(p) => setForm((f) => ({ ...f, ...p }))} />
        <Form.Item label={translate('common.description')}>
          <Input.TextArea maxLength={1000} autoSize={{ minRows: 2 }} value={form.description} onChange={(v) => setForm((f) => ({ ...f, description: v }))} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export const PluginManagerPage = () => {
  const translate = useTranslate();
  const { can } = useTenant();
  const [rows, setRows] = useState<PluginRow[] | null>(null);
  const [orgs, setOrgs] = useState<{ id: number; name: string }[]>([]);
  const [keyword, setKeyword] = useState('');
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<PluginRow | null>(null);
  const load = useCallback(async () => {
    try { setRows(await apiFetch<PluginRow[]>(`/v1/system/plugins${keyword.trim() ? `?keyword=${encodeURIComponent(keyword.trim())}` : ''}`)); } catch (e: any) { setRows([]); Message.error(e.message); }
  }, [keyword]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { apiFetch<any[]>('/v1/system/organizations').then((r) => setOrgs(r.filter((o) => !o.deletedAt).map((o) => ({ id: o.id, name: o.name })))).catch(() => {}); }, []);
  const run = useRun(load);
  const toggle = (p: PluginRow) => {
    const act = () => run(async () => {
      const r = await apiFetch<{ loadError?: string }>(`/v1/system/plugins/${p.id}/${p.enabled ? 'disable' : 'enable'}`, { method: 'POST' });
      if (r?.loadError) Message.warning(translate('sys.plugin.loadFailed', { error: r.loadError }));
    }, p.enabled ? 'sys.plugin.disabled' : 'sys.plugin.enabled');
    if (p.enabled) confirmDanger(translate('sys.plugin.disableConfirm', { name: p.name }), translate('sys.plugin.disableHint'), translate('common.disable'), act);
    else act();
  };
  const remove = (p: PluginRow) => confirmDanger(translate('sys.plugin.deleteConfirm', { name: p.name }), translate('sys.plugin.deleteHint'), translate('common.delete'),
    () => run(() => apiFetch(`/v1/system/plugins/${p.id}`, { method: 'DELETE' }), 'common.deleted'));

  const columns: TableColumnProps<PluginRow>[] = [
    {
      title: translate('sys.plugin.name'), dataIndex: 'name', width: 200, ellipsis: true, fixed: 'left',
      render: (v, p) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
          <span className="ms-ellipsis">{v}</span>
          {p.enabled && !p.loaded && <Tooltip content={p.loadError || translate('sys.plugin.notLoaded')}><IconExclamationCircle style={{ color: 'rgb(var(--danger-6))' }} /></Tooltip>}
        </span>
      ),
    },
    { title: translate('common.description'), dataIndex: 'description', width: 220, ellipsis: true, render: (v) => v || '-' },
    {
      title: translate('common.status'), dataIndex: 'enabled', width: 100,
      render: (v, p) => (
        <Space size={6}>
          <Switch size="small" checked={v} disabled={!can('system.plugin:update')} onChange={() => toggle(p)} />
          <span>{translate(v ? 'sys.state.on' : 'sys.state.off')}</span>
        </Space>
      ),
    },
    { title: translate('sys.plugin.scenario'), dataIndex: 'scenario', width: 120, render: () => <Tag size="small" className="ms-tag-gray">{translate('sys.plugin.scenarioApi')}</Tag> },
    { title: translate('sys.plugin.protocol'), dataIndex: 'protocol', width: 110, render: (v) => <Tag size="small" color="purple">{v}</Tag> },
    { title: translate('sys.plugin.orgs'), dataIndex: 'organizations', width: 180, render: (_: any, p) => (p.global ? translate('sys.pool.allOrg') : <TagList items={p.organizations.map((o) => o.name)} />) },
    { title: translate('sys.plugin.file'), dataIndex: 'fileName', width: 220, ellipsis: true },
    { title: translate('sys.plugin.version'), dataIndex: 'version', width: 110 },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, render: (v) => v || '-' },
    { title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 180, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 110, fixed: 'right',
      render: (_: any, p) => (
        <Space size={0}>
          {can('system.plugin:update') && <Button type="text" size="small" onClick={() => setEditing(p)}>{translate('common.edit')}</Button>}
          {can('system.plugin:delete') && (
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
        {can('system.plugin:add') ? <Button type="primary" onClick={() => setUploading(true)} data-testid="plugin-upload">{translate('sys.plugin.upload')}</Button> : <span />}
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('sys.plugin.search')} onSearch={setKeyword} onClear={() => setKeyword('')} />
      </div>
      <Table<PluginRow> rowKey="id" loading={rows === null} columns={columns} data={rows || []} scroll={{ x: 1700 }} border={false}
        rowClassName={(p) => (p.enabled ? '' : 'ms-row-disabled')} pagination={{ pageSize: 10, showTotal: true }}
        noDataElement={<div style={{ padding: 24, color: 'var(--color-text-4)' }}>{translate('sys.plugin.empty')}</div>}
        expandedRowRender={(p) => (p.fields?.length ? (
          <div data-testid={`plugin-fields-${p.id}`}>
            <div style={{ color: 'var(--color-text-3)', marginBottom: 8 }}>{translate('sys.plugin.fields')}</div>
            <Space wrap>{p.fields.map((f) => <Tag key={f.key} className="ms-tag-gray">{f.label} · {f.type}{f.required ? ' *' : ''}</Tag>)}</Space>
          </div>
        ) : <span style={{ color: 'var(--color-text-4)' }}>{p.loadError || translate('sys.plugin.notLoaded')}</span>)} />
      {uploading && <UploadModal orgs={orgs} onClose={() => setUploading(false)} onDone={load} />}
      {editing && <EditModal row={editing} orgs={orgs} onClose={() => setEditing(null)} onDone={load} />}
    </MsCard>
  );
};
