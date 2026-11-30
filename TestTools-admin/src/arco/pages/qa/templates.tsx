import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Checkbox, Drawer, Form, Input, Message, Modal, Select, Space, Switch, Table, TableColumnProps, Tabs, Tag,
} from '@arco-design/web-react';
import { IconArrowDown, IconArrowUp, IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { apiFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, confirmDanger, useRun } from '../common.tsx';
import { FieldInput, FieldView } from './qaExtras.tsx';
import { useEnumLabel } from './qaCommon.tsx';

/**
 * 组织设置 › 模板（基线 /setting/organization/template）：
 *   用例 / 缺陷 两个场景，各有 字段、模板；缺陷另有 工作流（状态与流转）。
 */

const TYPES = ['INPUT', 'TEXTAREA', 'SELECT', 'MULTIPLE_SELECT', 'RADIO', 'CHECKBOX', 'MEMBER', 'MULTIPLE_MEMBER', 'DATE', 'DATETIME', 'INT', 'FLOAT', 'MULTIPLE_INPUT'];
const WITH_OPTIONS = ['SELECT', 'MULTIPLE_SELECT', 'RADIO', 'CHECKBOX'];

type Field = { id: number; scene: string; name: string; type: string; options: { value: string; text: string }[]; remark?: string; createdBy: string; createdAt: string; templateCount: number };
type Template = { id: number; name: string; description?: string; isDefault: boolean; internal: boolean; fields: FieldView[]; usage: number };

/**
 * Where the template screens read and write: the organization (/organizations/{id}/qa-templates, org.template:*) or a project
 * (/projects/{id}/project-templates, project.template:*). A project that uses the organization's templates sees them read-only.
 */
type TemplateScope = { base: string; can: (action: string) => boolean };
const TemplateScopeContext = React.createContext<TemplateScope | null>(null);
const useScope = (): TemplateScope => {
  const tenant = useTenant();
  const scope = React.useContext(TemplateScopeContext);
  return scope || { base: `/v1/organizations/${tenant.organizationId}/qa-templates`, can: (a) => tenant.can(`org.template:${a}`) };
};
const useOrgApi = () => {
  const { base } = useScope();
  return useCallback((path: string, init?: RequestInit) => apiFetch<any>(`${base}${path}`, init), [base]);
};
const body = (method: string, data?: any): RequestInit => ({ method, body: data === undefined ? undefined : JSON.stringify(data) });

/* ================= fields ================= */

const FieldModal = ({ scene, row, onClose, onSaved }: { scene: string; row: Field | null; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const api = useOrgApi();
  const [name, setName] = useState(row?.name || '');
  const [type, setType] = useState(row?.type || 'INPUT');
  const [options, setOptions] = useState<{ value: string; text: string }[]>(row?.options || [{ value: '', text: '' }]);
  const [remark, setRemark] = useState(row?.remark || '');
  const run = useRun(onSaved);
  const needOptions = WITH_OPTIONS.includes(type);
  return (
    <Modal visible title={translate(row ? 'qa.field.edit' : 'qa.field.create')} style={{ width: 600 }} onCancel={onClose}
      okButtonProps={{ disabled: !name.trim() || (needOptions && !options.some((o) => o.text.trim())) }}
      onOk={async () => {
        const data = { scene, name, type, remark, options: needOptions ? options.filter((o) => o.text.trim()) : [] };
        if (await run(() => (row ? api(`/fields/${row.id}`, body('PUT', data)) : api('/fields', body('POST', data))))) onClose();
      }}>
      <Form layout="vertical">
        <Form.Item label={translate('qa.field.name')} required><Input autoFocus value={name} onChange={setName} maxLength={100} /></Form.Item>
        <Form.Item label={translate('qa.field.type')} required extra={row ? translate('qa.field.typeLocked') : undefined}>
          <Select value={type} onChange={setType} disabled={!!row}>
            {TYPES.map((t) => <Select.Option key={t} value={t}>{translate(`qa.field.types.${t}`)}</Select.Option>)}
          </Select>
        </Form.Item>
        {needOptions && (
          <Form.Item label={translate('qa.field.options')} required>
            {options.map((o, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                <Input value={o.text} placeholder={translate('qa.field.optionText')} maxLength={100} onChange={(v) => setOptions((s) => s.map((x, j) => (j === i ? { ...x, text: v } : x)))} />
                <Button icon={<IconDelete />} disabled={options.length === 1} onClick={() => setOptions((s) => s.filter((_, j) => j !== i))} aria-label="remove-option" />
              </div>
            ))}
            <Button type="text" icon={<IconPlus />} onClick={() => setOptions((s) => [...s, { value: '', text: '' }])}>{translate('qa.field.addOption')}</Button>
          </Form.Item>
        )}
        <Form.Item label={translate('qa.field.remark')}><Input.TextArea value={remark} onChange={setRemark} maxLength={500} autoSize={{ minRows: 2 }} /></Form.Item>
      </Form>
    </Modal>
  );
};

const FieldsTab = ({ scene }: { scene: string }) => {
  const translate = useTranslate();
  const api = useOrgApi();
  const scope = useScope();
  const [rows, setRows] = useState<Field[] | null>(null);
  const [editing, setEditing] = useState<Field | null | 'new'>(null);
  const load = useCallback(() => api(`/fields?scene=${scene}`).then(setRows).catch((e) => { setRows([]); Message.error(e.message); }), [api, scene]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  const columns: TableColumnProps<Field>[] = [
    { title: translate('qa.field.name'), dataIndex: 'name', width: 200 },
    { title: translate('qa.field.type'), dataIndex: 'type', width: 140, render: (v) => translate(`qa.field.types.${v}`) },
    { title: translate('qa.field.options'), dataIndex: 'options', render: (_: any, f) => (f.options.length ? <Space wrap size={4}>{f.options.map((o) => <Tag key={o.value} size="small" className="ms-tag-gray">{o.text}</Tag>)}</Space> : '-') },
    { title: translate('qa.field.remark'), dataIndex: 'remark', width: 200, ellipsis: true, render: (v) => v || '-' },
    { title: translate('qa.field.usedBy'), dataIndex: 'templateCount', width: 120 },
    { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 140,
      render: (_: any, f) => (
        <Space size={0}>
          {scope.can('update') && <Button type="text" size="small" onClick={() => setEditing(f)}>{translate('common.edit')}</Button>}
          {scope.can('delete') && (
            <Button type="text" size="small" status="danger" onClick={() => confirmDanger(translate('qa.field.deleteConfirm', { name: f.name }), translate('qa.field.deleteHint'), translate('common.delete'),
              () => run(() => api(`/fields/${f.id}`, body('DELETE')), 'common.deleted'))}>{translate('common.delete')}</Button>
          )}
        </Space>
      ),
    },
  ];
  return (
    <div>
      {scope.can('add') && <Button type="primary" icon={<IconPlus />} style={{ marginBottom: 12 }} onClick={() => setEditing('new')}>{translate('qa.field.create')}</Button>}
      <Table<Field> rowKey="id" loading={rows === null} data={rows || []} columns={columns} pagination={false} border={false} noDataElement={translate('qa.field.empty')} />
      {editing && <FieldModal scene={scene} row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
};

/* ================= templates ================= */

type TplField = { fieldId: number; required: boolean; defaultValue?: any };

const TemplateDrawer = ({ scene, row, fields, onClose, onSaved }: { scene: string; row: Template | null; fields: Field[]; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const api = useOrgApi();
  const [name, setName] = useState(row?.name || '');
  const [description, setDescription] = useState(row?.description || '');
  const [items, setItems] = useState<TplField[]>((row?.fields || []).map((f) => ({ fieldId: f.id, required: f.required, defaultValue: f.defaultValue ? JSON.parse(f.defaultValue) : undefined })));
  const run = useRun(onSaved);
  const byId = useMemo(() => new Map(fields.map((f) => [f.id, f])), [fields]);
  const set = (i: number, patch: Partial<TplField>) => setItems((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) => setItems((s) => { const a = [...s]; const t = a[i]; a[i] = a[i + d]; a[i + d] = t; return a; });
  return (
    <Drawer visible width={860} title={translate(row ? 'qa.template.edit' : 'qa.template.create')} onCancel={onClose}
      footer={<Space><Button onClick={onClose}>{translate('common.cancel')}</Button>
        <Button type="primary" disabled={!name.trim() && !row?.internal} onClick={async () => {
          const data = { scene, name: row?.internal ? row.name : name, description, fields: items.map((x) => ({ fieldId: x.fieldId, required: x.required, defaultValue: x.defaultValue ?? null })) };
          if (await run(() => (row ? api(`/templates/${row.id}`, body('PUT', data)) : api('/templates', body('POST', data))))) onClose();
        }}>{translate('common.save')}</Button></Space>}>
      <Form layout="vertical">
        <Form.Item label={translate('qa.template.name')} required>
          <Input value={row?.internal ? translate('qa.template.defaultName') : name} disabled={row?.internal} onChange={setName} maxLength={100} />
        </Form.Item>
        <Form.Item label={translate('common.description')}><Input.TextArea value={description} onChange={setDescription} maxLength={500} autoSize={{ minRows: 2 }} /></Form.Item>
        <Form.Item label={translate('qa.template.fields')} extra={translate('qa.template.fieldsHint')}>
          <Table size="small" rowKey="fieldId" data={items} pagination={false} border={{ wrapper: true, cell: true }} noDataElement={translate('qa.template.noFields')}
            columns={[
              { title: translate('qa.field.name'), dataIndex: 'fieldId', width: 160, render: (v) => byId.get(v)?.name },
              { title: translate('qa.field.type'), dataIndex: 'type', width: 120, render: (_: any, x) => translate(`qa.field.types.${byId.get(x.fieldId)?.type}`) },
              { title: translate('qa.template.required'), dataIndex: 'required', width: 80, render: (v, _x, i) => <Checkbox checked={v} onChange={(c) => set(i, { required: c })} /> },
              {
                title: translate('qa.template.defaultValue'), dataIndex: 'defaultValue',
                render: (v, x, i) => {
                  const f = byId.get(x.fieldId);
                  if (!f || f.type.includes('MEMBER')) return <span style={{ color: 'var(--color-text-4)' }}>-</span>;
                  return <FieldInput field={{ ...f, required: false } as any} members={[]} value={v} onChange={(nv) => set(i, { defaultValue: nv })} />;
                },
              },
              {
                title: '', dataIndex: 'op', width: 100, render: (_: any, _x, i) => (
                  <Space size={0}>
                    <Button size="mini" type="text" icon={<IconArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} />
                    <Button size="mini" type="text" icon={<IconArrowDown />} disabled={i === items.length - 1} onClick={() => move(i, 1)} />
                    <Button size="mini" type="text" status="danger" icon={<IconDelete />} onClick={() => setItems((s) => s.filter((_, j) => j !== i))} />
                  </Space>
                ),
              },
            ]} />
          <Select style={{ marginTop: 8, width: 300 }} placeholder={translate('qa.template.addField')} value={undefined as any}
            onChange={(fid: number) => setItems((s) => [...s, { fieldId: fid, required: false }])}>
            {fields.filter((f) => !items.some((x) => x.fieldId === f.id)).map((f) => <Select.Option key={f.id} value={f.id}>{f.name}</Select.Option>)}
          </Select>
        </Form.Item>
      </Form>
    </Drawer>
  );
};

const TemplatesTab = ({ scene }: { scene: string }) => {
  const translate = useTranslate();
  const api = useOrgApi();
  const scope = useScope();
  const [rows, setRows] = useState<Template[] | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [editing, setEditing] = useState<Template | null | 'new'>(null);
  const load = useCallback(() => {
    api(`/templates?scene=${scene}`).then(setRows).catch((e) => { setRows([]); Message.error(e.message); });
    api(`/fields?scene=${scene}`).then(setFields).catch(() => setFields([]));
  }, [api, scene]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  const columns: TableColumnProps<Template>[] = [
    {
      title: translate('qa.template.name'), dataIndex: 'name', width: 220,
      render: (v, t) => <span>{t.internal ? translate('qa.template.defaultName') : v}{t.isDefault && <Tag size="small" color="purple" style={{ marginLeft: 6 }}>{translate('qa.template.isDefault')}</Tag>}</span>,
    },
    { title: translate('common.description'), dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
    { title: translate('qa.template.fields'), dataIndex: 'fields', width: 260, render: (_: any, t) => (t.fields.length ? <Space wrap size={4}>{t.fields.map((f) => <Tag key={f.id} size="small" className="ms-tag-gray">{f.name}{f.required ? ' *' : ''}</Tag>)}</Space> : '-') },
    { title: translate('qa.template.usage'), dataIndex: 'usage', width: 100 },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 220,
      render: (_: any, t) => (
        <Space size={0}>
          {scope.can('update') && <Button type="text" size="small" onClick={() => setEditing(t)}>{translate('common.edit')}</Button>}
          {!t.isDefault && scope.can('enable') && <Button type="text" size="small" onClick={() => run(() => api(`/templates/${t.id}/default`, body('POST')))}>{translate('qa.template.setDefault')}</Button>}
          {!t.isDefault && !t.internal && scope.can('delete') && (
            <Button type="text" size="small" status="danger" onClick={() => confirmDanger(translate('qa.template.deleteConfirm', { name: t.name }), translate('qa.template.deleteHint'), translate('common.delete'),
              () => run(() => api(`/templates/${t.id}`, body('DELETE')), 'common.deleted'))}>{translate('common.delete')}</Button>
          )}
        </Space>
      ),
    },
  ];
  return (
    <div>
      {scope.can('add') && <Button type="primary" icon={<IconPlus />} style={{ marginBottom: 12 }} onClick={() => setEditing('new')}>{translate('qa.template.create')}</Button>}
      <Table<Template> rowKey="id" loading={rows === null} data={rows || []} columns={columns} pagination={false} border={false} />
      {editing && <TemplateDrawer scene={scene} row={editing === 'new' ? null : editing} fields={fields} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
};

/* ================= bug workflow ================= */

type Status = { code: string; name?: string | null; pos: number; internal: boolean; isEnd: boolean; usage: number };

const WorkflowTab = () => {
  const translate = useTranslate();
  const api = useOrgApi();
  const scope = useScope();
  const label = useEnumLabel();
  const [statuses, setStatuses] = useState<Status[] | null>(null);
  const [flow, setFlow] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState<Record<string, string[]>>({});
  const [naming, setNaming] = useState<Status | null | 'new'>(null);
  const [form, setForm] = useState({ name: '', isEnd: false });
  const editable = scope.can('update');
  const load = useCallback(() => api('/bug-statuses').then((r) => { setStatuses(r.statuses); setFlow(r.flow); setSaved(r.flow); }).catch((e) => { setStatuses([]); Message.error(e.message); }), [api]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  const nameOf = (s: Status) => (s.internal ? label('bug', s.code) : s.name || s.code);
  const dirty = JSON.stringify(flow) !== JSON.stringify(saved);
  const toggle = (from: string, to: string, on: boolean) => setFlow((f) => ({ ...f, [from]: on ? [...(f[from] || []), to] : (f[from] || []).filter((x) => x !== to) }));
  const move = (i: number, d: number) => {
    const codes = statuses!.map((s) => s.code); const t = codes[i]; codes[i] = codes[i + d]; codes[i + d] = t;
    run(() => api('/bug-statuses/order', body('PUT', { codes })), null);
  };
  if (!statuses) return null;
  return (
    <div>
      <div className="ms-section-title">{translate('qa.workflow.statuses')}</div>
      <div style={{ color: 'var(--color-text-3)', marginBottom: 8 }}>{translate('qa.workflow.statusesHint')}</div>
      <Table<Status> size="small" rowKey="code" data={statuses} pagination={false} border={false} style={{ marginBottom: 12 }}
        columns={[
          { title: '#', dataIndex: 'pos', width: 50, render: (_: any, _s, i) => i + 1 },
          { title: translate('qa.workflow.status'), dataIndex: 'name', render: (_: any, s, i) => <span>{nameOf(s)}{i === 0 && <Tag size="small" color="arcoblue" style={{ marginLeft: 6 }}>{translate('qa.workflow.initial')}</Tag>}{s.internal && <Tag size="small" className="ms-tag-gray" style={{ marginLeft: 6 }}>{translate('platform.groups.builtin')}</Tag>}</span> },
          { title: translate('qa.workflow.isEnd'), dataIndex: 'isEnd', width: 120, render: (v, s) => <Switch size="small" checked={v} disabled={!editable} onChange={(c) => run(() => api(`/bug-statuses/${s.code}`, body('PUT', { name: s.name || '', isEnd: c })))} /> },
          { title: translate('qa.workflow.usage'), dataIndex: 'usage', width: 100 },
          {
            title: translate('common.actions'), dataIndex: 'op', width: 200,
            render: (_: any, s, i) => editable && (
              <Space size={0}>
                <Button size="mini" type="text" icon={<IconArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} aria-label="up" />
                <Button size="mini" type="text" icon={<IconArrowDown />} disabled={i === statuses.length - 1} onClick={() => move(i, 1)} aria-label="down" />
                {!s.internal && <Button size="mini" type="text" onClick={() => { setForm({ name: s.name || '', isEnd: s.isEnd }); setNaming(s); }}>{translate('platform.groups.rename')}</Button>}
                {!s.internal && i > 0 && <Button size="mini" type="text" status="danger" onClick={() => confirmDanger(translate('qa.workflow.deleteConfirm', { name: nameOf(s) }), translate('qa.workflow.deleteHint'), translate('common.delete'),
                  () => run(() => api(`/bug-statuses/${s.code}`, body('DELETE')), 'common.deleted'))}>{translate('common.delete')}</Button>}
              </Space>
            ),
          },
        ]} />
      {editable && <Button icon={<IconPlus />} onClick={() => { setForm({ name: '', isEnd: false }); setNaming('new'); }}>{translate('qa.workflow.addStatus')}</Button>}

      <div className="ms-section-title" style={{ marginTop: 24 }}>{translate('qa.workflow.flow')}</div>
      <div style={{ color: 'var(--color-text-3)', marginBottom: 8 }}>{translate('qa.workflow.flowHint')}</div>
      <div style={{ overflow: 'auto' }}>
        <table className="ms-flow-table" data-testid="flow-matrix">
          <thead><tr><th>{translate('qa.workflow.fromTo')}</th>{statuses.map((s) => <th key={s.code}>{nameOf(s)}</th>)}</tr></thead>
          <tbody>
            {statuses.map((from) => (
              <tr key={from.code}>
                <th>{nameOf(from)}</th>
                {statuses.map((to) => (
                  <td key={to.code}>
                    {from.code === to.code ? <span style={{ color: 'var(--color-text-4)' }}>-</span>
                      : <Checkbox disabled={!editable} checked={(flow[from.code] || []).includes(to.code)} onChange={(c) => toggle(from.code, to.code, c)} aria-label={`${from.code}->${to.code}`} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editable && (
        <Space style={{ marginTop: 12 }}>
          <Button disabled={!dirty} onClick={() => setFlow(saved)}>{translate('common.cancel')}</Button>
          <Button type="primary" disabled={!dirty} onClick={() => run(() => api('/bug-flow', body('PUT', { flow })))}>{translate('common.save')}</Button>
        </Space>
      )}
      {naming && (
        <Modal visible title={translate(naming === 'new' ? 'qa.workflow.addStatus' : 'platform.groups.rename')} onCancel={() => setNaming(null)} okButtonProps={{ disabled: !form.name.trim() }}
          onOk={async () => {
            const ok = await run(() => (naming === 'new' ? api('/bug-statuses', body('POST', form)) : api(`/bug-statuses/${naming.code}`, body('PUT', form))));
            if (ok) setNaming(null);
          }}>
          <Form layout="vertical">
            <Form.Item label={translate('qa.workflow.status')} required><Input autoFocus value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} maxLength={50} /></Form.Item>
            <Form.Item label={translate('qa.workflow.isEnd')} extra={translate('qa.workflow.isEndHint')}><Switch checked={form.isEnd} onChange={(c) => setForm((f) => ({ ...f, isEnd: c }))} /></Form.Item>
          </Form>
        </Modal>
      )}
    </div>
  );
};

/** Scene tabs + fields / templates / workflow tabs (shared by the organization and project pages). */
const TemplateTabs = ({ scene, setScene, extra, keyPrefix }: { scene: string; setScene: (s: string) => void; extra?: React.ReactNode; keyPrefix: string }) => {
  const translate = useTranslate();
  const [tab, setTab] = useState('fields');
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 12, flexWrap: 'wrap' }}>
        <Tabs activeTab={scene} onChange={(s) => { setScene(s); setTab('fields'); }} type="capsule">
          <Tabs.TabPane key="case" title={translate('qa.template.sceneCase')} />
          <Tabs.TabPane key="bug" title={translate('qa.template.sceneBug')} />
        </Tabs>
        {extra}
      </div>
      <Tabs key={`${scene}-${keyPrefix}`} activeTab={tab} onChange={setTab}>
        <Tabs.TabPane key="fields" title={translate('qa.field.title')}><FieldsTab scene={scene} /></Tabs.TabPane>
        <Tabs.TabPane key="templates" title={translate('qa.template.title')}><TemplatesTab scene={scene} /></Tabs.TabPane>
        {scene === 'bug' && <Tabs.TabPane key="workflow" title={translate('qa.workflow.title')}><WorkflowTab /></Tabs.TabPane>}
      </Tabs>
    </>
  );
};

/** 组织设置 › 模板：另有"启用项目模板"开关（基线组织模板卡片上的开关）。 */
export const OrganizationTemplatePage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [scene, setScene] = useState('case');
  const [status, setStatus] = useState<Record<string, boolean>>({});
  const [version, setVersion] = useState(0);
  const base = `/v1/organizations/${tenant.organizationId}/qa-templates`;
  useEffect(() => { apiFetch<Record<string, boolean>>(`${base}/status`).then(setStatus).catch(() => setStatus({})); }, [base, version]);
  const run = useRun(() => setVersion((v) => v + 1));
  const enabled = !!status[scene];
  const toggle = (on: boolean) => Modal.confirm({
    title: translate(on ? 'pm.template.enableTitle' : 'pm.template.disableTitle'),
    content: translate(on ? 'pm.template.enableContent' : 'pm.template.disableContent'),
    onOk: () => run(() => apiFetch(`${base}/project-template`, body('PUT', { scene, enabled: on }))),
  });
  return (
    <MsCard full>
      <TemplateTabs scene={scene} setScene={setScene} keyPrefix={`org-${tenant.organizationId}-${version}`}
        extra={tenant.can('org.template:enable') ? (
          <Space data-testid="project-template-switch">
            <Switch size="small" checked={enabled} onChange={toggle} />
            <span>{translate('pm.template.enableProject')}</span>
            <Tag size="small" color={enabled ? 'green' : 'gray'}>{translate(enabled ? 'pm.template.projectMode' : 'pm.template.orgMode')}</Tag>
          </Space>
        ) : undefined} />
    </MsCard>
  );
};

/** 项目管理 › 模板管理：组织为该场景启用了项目模板时可编辑项目自己的副本，否则只读展示组织模板。 */
export const ProjectTemplatePage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [scene, setScene] = useState('case');
  const [status, setStatus] = useState<Record<string, boolean> | null>(null);
  const base = `/v1/projects/${tenant.projectId}/project-templates`;
  useEffect(() => { apiFetch<Record<string, boolean>>(`${base}/status`).then(setStatus).catch(() => setStatus({})); }, [base]);
  const enabled = !!status?.[scene];
  const scope = useMemo<TemplateScope>(() => ({
    base, can: (a: string) => (a === 'read' || enabled) && tenant.can(`project.template:${a === 'enable' ? 'update' : a}`),
  }), [base, enabled, tenant]);
  return (
    <MsCard full>
      <TemplateScopeContext.Provider value={scope}>
        <TemplateTabs scene={scene} setScene={setScene} keyPrefix={`project-${tenant.projectId}-${enabled}`}
          extra={status && <Tag color={enabled ? 'green' : 'gray'} data-testid="template-mode">{translate(enabled ? 'pm.template.projectMode' : 'pm.template.orgMode')}</Tag>} />
        {status && !enabled && <div className="ms-form-hint" style={{ marginTop: 8 }} data-testid="template-readonly-hint">{translate('pm.template.readonlyHint')}</div>}
      </TemplateScopeContext.Provider>
    </MsCard>
  );
};
