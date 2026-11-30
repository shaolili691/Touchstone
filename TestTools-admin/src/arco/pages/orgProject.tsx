import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Button, Checkbox, Dropdown, Form, Input, Menu, Message, Modal, Radio, Select, Space, Switch, Table, TableColumnProps, Tabs, Tag, Tooltip,
} from '@arco-design/web-react';
import { IconMore, IconPlus, IconQuestionCircle } from '@arco-design/web-react/icon';
import { apiFetch } from '../../services/api.ts';
import { scopePath, useTenant } from '../../context/TenantContext.tsx';
import { formatDateTime } from '../../i18n/index.ts';
import { MsCard, StateTag, TagList, confirmByName, useRun } from './common.tsx';
import { MembersDrawer } from './members.tsx';

const PURGE_DAYS = 30;
/** Same order as the left menu (backend ProjectModules.All). */
export const MODULES = ['workbench', 'plan', 'case', 'api', 'bug'];

type UserRef = { id: number; username: string };
export type OrganizationRow = {
  id: number; name: string; description?: string; enabled: boolean; isDefault: boolean; deletedAt?: string; purgeAt?: string;
  createdBy?: string; createdAt: string; memberCount: number; projectCount: number; admins: UserRef[];
};
export type ProjectRow = {
  id: number; organizationId: number; organizationName?: string; name: string; description?: string; enabled: boolean; isDefault: boolean;
  enabledModules: string[]; deletedAt?: string; purgeAt?: string; createdBy?: string; createdAt: string; memberCount: number; admins: UserRef[];
  allResourcePools?: boolean; resourcePoolIds?: number[];
};

/* ---------------- project ---------------- */

/** Modules shown in the project dialog, in the baseline order (the workbench is not a choice there and keeps its value). */
const DIALOG_MODULES = ['plan', 'bug', 'case', 'api'];
type FormOptions = { users: { id: number; username: string; name?: string; email?: string }[]; pools: { id: number; name: string; isDefault: boolean }[] };

/**
 * Create / edit project (baseline addProjectModal): name, affiliated organization (fixed inside an organization), project
 * administrators, enabled modules, resource pool (all / specified; only with API Test), description; status in the footer.
 */
export const ProjectModal = ({ organizationId, organizations, row, onClose, onSaved }: {
  organizationId: number; organizations?: { id: number; name: string }[]; row: ProjectRow | null; onClose: () => void; onSaved: () => void;
}) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [orgId, setOrgId] = useState(organizationId);
  const [name, setName] = useState(row?.name || '');
  const [description, setDescription] = useState(row?.description || '');
  const [enabled, setEnabled] = useState(row?.enabled ?? true);
  const [modules, setModules] = useState<string[]>(row?.enabledModules || MODULES);
  const [admins, setAdmins] = useState<number[]>(row ? row.admins.map((a) => a.id) : (tenant.me?.userId ? [tenant.me.userId] : []));
  const [allPools, setAllPools] = useState(row?.allResourcePools ?? true);
  const [poolIds, setPoolIds] = useState<number[]>(row?.resourcePoolIds || []);
  const [options, setOptions] = useState<FormOptions>({ users: [], pools: [] });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!orgId) return;
    apiFetch<FormOptions>(`/v1/organizations/${orgId}/project-form-options`).then((o) => {
      setOptions(o);
      setPoolIds((ids) => ids.filter((id) => o.pools.some((p) => p.id === id))); // pools of another organization do not apply
    }).catch((e) => Message.error(e.message));
  }, [orgId]);

  const chooseOrg = !row && !!organizations?.length;
  const orgName = organizations?.find((o) => o.id === orgId)?.name || row?.organizationName || tenant.organization?.name || '';
  const showPool = modules.includes('api');
  const errors = {
    name: !name.trim() ? translate('platform.projects.nameRequired') : '',
    admins: admins.length === 0 ? translate('platform.projects.adminRequired') : '',
    pool: showPool && !allPools && poolIds.length === 0 ? translate('platform.projects.poolRequired') : '',
  };
  const invalid = !!(errors.name || errors.admins || errors.pool);
  const userLabel = (u: FormOptions['users'][number]) => (u.name && u.name !== u.username ? `${u.name} (${u.username})` : u.username);

  const submit = async () => {
    setTouched(true);
    if (invalid) return;
    setBusy(true);
    try {
      const body = JSON.stringify({
        name: name.trim(), description, enabled, adminUserIds: admins,
        // the workbench is not offered here: keep whatever the project had (on for new projects)
        enabledModules: [...(row ? row.enabledModules.filter((m) => m === 'workbench') : ['workbench']), ...modules.filter((m) => DIALOG_MODULES.includes(m))],
        allResourcePools: allPools, resourcePoolIds: allPools ? [] : poolIds,
      });
      if (row) await apiFetch(`/v1/projects/${row.id}`, { method: 'PUT', body });
      else await apiFetch(`/v1/organizations/${orgId}/projects`, { method: 'POST', body });
      Message.success(translate(row ? 'platform.projects.updated' : 'platform.projects.created'));
      onSaved(); onClose();
    } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal visible title={translate(row ? 'platform.projects.edit' : 'platform.projects.create')} onCancel={onClose} style={{ width: 680 }} className="ms-project-modal"
      footer={(
        <div className="ms-project-modal-footer">
          <div className="ms-project-modal-status">
            <Switch size="small" checked={enabled} onChange={setEnabled} data-testid="project-status" />
            <span>{translate('common.status')}</span>
            <Tooltip content={translate('platform.projects.statusTip')}><IconQuestionCircle className="ms-plugin-help" /></Tooltip>
          </div>
          <Space>
            <Button type="secondary" onClick={onClose} disabled={busy}>{translate('ra.action.cancel')}</Button>
            <Button type="primary" onClick={submit} loading={busy} data-testid="project-submit">{translate(row ? 'platform.projects.update' : 'platform.projects.createButton')}</Button>
          </Space>
        </div>
      )}>
      <Form layout="vertical" className="ms-project-form" requiredSymbol={{ position: 'end' }}>
        <Form.Item label={translate('platform.projects.name')} required validateStatus={touched && errors.name ? 'error' : undefined} help={touched ? errors.name || undefined : undefined}>
          <Input autoFocus maxLength={100} value={name} onChange={setName} placeholder={translate('platform.projects.namePlaceholder')} data-testid="project-name" />
        </Form.Item>
        <Form.Item label={translate('platform.projects.organization')}>
          <Select value={orgId || undefined} disabled={!chooseOrg} placeholder={translate('platform.projects.organizationPlaceholder')} onChange={(v: number) => setOrgId(v)} data-testid="project-org">
            {(chooseOrg ? organizations! : [{ id: orgId, name: orgName }]).map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item label={translate('platform.projects.admin')} required validateStatus={touched && errors.admins ? 'error' : undefined} help={touched ? errors.admins || undefined : undefined}>
          <Select mode="multiple" showSearch allowClear value={admins} onChange={setAdmins} placeholder={translate('platform.projects.adminPlaceholder')} data-testid="project-admins"
            filterOption={(input, opt: any) => String(opt?.props?.extra ?? '').toLowerCase().includes(input.toLowerCase())}>
            {options.users.map((u) => <Select.Option key={u.id} value={u.id} extra={`${u.username} ${u.name ?? ''} ${u.email ?? ''}`}>{userLabel(u)}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item label={translate('platform.projects.enableModules')}>
          <div data-testid="project-modules">
            <Checkbox.Group value={modules.filter((m) => DIALOG_MODULES.includes(m))} onChange={(v: string[]) => setModules(v)}
              options={DIALOG_MODULES.map((m) => ({ label: translate(`platform.projects.moduleNames.${m}`), value: m }))} />
          </div>
        </Form.Item>
        {showPool && (
          <Form.Item label={translate('platform.projects.resourcePool')} required validateStatus={touched && errors.pool ? 'error' : undefined} help={touched ? errors.pool || undefined : undefined}>
            <Radio.Group value={allPools ? 'all' : 'some'} onChange={(v) => setAllPools(v === 'all')} data-testid="project-pool-mode">
              <Radio value="all">{translate('platform.projects.allPools')}</Radio>
              <Radio value="some">{translate('platform.projects.somePools')}</Radio>
            </Radio.Group>
            {!allPools && (
              <Select mode="multiple" style={{ marginTop: 8 }} value={poolIds} onChange={setPoolIds} placeholder={translate('platform.projects.poolPlaceholder')} data-testid="project-pools">
                {options.pools.map((p) => <Select.Option key={p.id} value={p.id}>{p.name}</Select.Option>)}
              </Select>
            )}
          </Form.Item>
        )}
        <Form.Item label={translate('common.description')}>
          <Input.TextArea maxLength={500} value={description} onChange={setDescription} autoSize={{ minRows: 1, maxRows: 4 }} placeholder={translate('platform.projects.descriptionPlaceholder')} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

const ProjectTable = ({ rows, loading, showOrganization, outside, reload }: { rows: ProjectRow[]; loading?: boolean; showOrganization?: boolean; outside?: boolean; reload: () => void }) => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const tenant = useTenant();
  const [editing, setEditing] = useState<ProjectRow | null>(null);
  const [members, setMembers] = useState<ProjectRow | null>(null);
  const run = useRun(reload);
  // Opened from system settings: the server decides; inside an organization: the organization permission points apply
  const can = (action: string) => outside || tenant.can(`org.project:${action}`);
  const canMembers = outside || tenant.can('org.project:add_member') || tenant.can('org.project:update_member');

  const moreMenu = (p: ProjectRow) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'enter') navigate(scopePath(p.organizationId, p.id));
      if (key === 'delete') confirmByName({
        title: translate('platform.projects.deleteTitle', { name: p.name }), body: translate('platform.projects.deleteBody', { days: PURGE_DAYS }),
        name: p.name, okText: translate('common.delete'), placeholder: translate('platform.confirmName', { name: p.name }),
        onOk: (typed) => run(() => apiFetch(`/v1/projects/${p.id}?confirmName=${encodeURIComponent(typed)}`, { method: 'DELETE' }), 'common.deleted'),
      });
    }}>
      <Menu.Item key="enter" disabled={!p.enabled}>{translate('platform.projects.enter')}</Menu.Item>
      {!p.isDefault && can('delete') && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
    </Menu>
  );

  const columns: TableColumnProps<ProjectRow>[] = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    {
      title: translate('platform.projects.name'), dataIndex: 'name', width: 200, ellipsis: true,
      render: (v, p) => <span>{v}{p.isDefault && <Tag size="small" className="ms-tag-gray" style={{ marginLeft: 6 }}>{translate('platform.projects.default')}</Tag>}</span>,
    },
    ...(showOrganization ? [{ title: translate('platform.projects.organization'), dataIndex: 'organizationName', width: 160, ellipsis: true }] : []),
    {
      title: translate('platform.projects.memberCount'), dataIndex: 'memberCount', width: 90,
      render: (v: number, p: ProjectRow) => (canMembers && !p.deletedAt ? <Button type="text" size="mini" onClick={() => setMembers(p)}>{v}</Button> : v),
    },
    { title: translate('common.status'), dataIndex: 'enabled', width: 110, render: (_: any, p) => <StateTag row={p} /> },
    { title: translate('platform.projects.modules'), dataIndex: 'enabledModules', width: 220, render: (_: any, p) => <TagList max={4} items={p.enabledModules.map((m) => translate(`enum.module.${m}`))} /> },
    { title: translate('platform.projects.admins'), dataIndex: 'admins', width: 160, render: (_: any, p) => <TagList items={p.admins.map((a) => a.username)} /> },
    { title: translate('common.description'), dataIndex: 'description', width: 180, ellipsis: true, render: (v) => v || '-' },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, render: (v) => v || '-' },
    { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 230, fixed: 'right',
      render: (_: any, p) => (p.deletedAt ? (
        can('recover') && (
          <Tooltip content={translate('platform.state.purgeAt', { date: formatDateTime(p.purgeAt) })}>
            <Button type="text" size="small" onClick={() => run(() => apiFetch(`/v1/projects/${p.id}/restore`, { method: 'POST' }), 'common.restored')}>{translate('common.restore')}</Button>
          </Tooltip>
        )
      ) : (
        <Space size={0}>
          {can('update') && <Button type="text" size="small" onClick={() => setEditing(p)}>{translate('common.edit')}</Button>}
          {canMembers && <Button type="text" size="small" onClick={() => setMembers(p)}>{translate('platform.members.add')}</Button>}
          {can('update') && (
            <Button type="text" size="small" onClick={() => run(() => apiFetch(`/v1/projects/${p.id}/${p.enabled ? 'disable' : 'enable'}`, { method: 'POST' }))}>
              {translate(p.enabled ? 'common.disable' : 'common.enable')}
            </Button>
          )}
          <Dropdown droplist={moreMenu(p)} trigger="click" position="br"><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>
        </Space>
      )),
    },
  ];
  return (
    <>
      <Table<ProjectRow> rowKey="id" loading={loading} columns={columns} data={rows} scroll={{ x: 1400 }} border={false}
        pagination={{ pageSize: 10, showTotal: true, sizeCanChange: true }} noDataElement={translate('common.empty')} />
      {editing && <ProjectModal organizationId={editing.organizationId} row={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {members && <MembersDrawer kind="projects" id={members.id} name={members.name} onClose={() => setMembers(null)} onChanged={reload} />}
    </>
  );
};

const useKeyword = <T extends { name: string; description?: string }>(rows: T[] | null) => {
  const [keyword, setKeyword] = useState('');
  const k = keyword.trim().toLowerCase();
  const data = useMemo(() => (rows || []).filter((r) => !k || r.name.toLowerCase().includes(k) || (r.description || '').toLowerCase().includes(k)), [rows, k]);
  return { keyword, setKeyword, data };
};

/* ---------------- organization ---------------- */

const OrganizationModal = ({ row, onClose, onSaved }: { row: OrganizationRow | null; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const [name, setName] = useState(row?.name || '');
  const [description, setDescription] = useState(row?.description || '');
  const [enabled, setEnabled] = useState(row?.enabled ?? true);
  const run = useRun(onSaved);
  return (
    <Modal visible title={translate(row ? 'platform.organizations.edit' : 'platform.organizations.create')} onCancel={onClose} okButtonProps={{ disabled: !name.trim() }}
      onOk={async () => {
        const body = JSON.stringify({ name: name.trim(), description, enabled });
        if (await run(() => (row ? apiFetch(`/v1/system/organizations/${row.id}`, { method: 'PUT', body }) : apiFetch('/v1/system/organizations', { method: 'POST', body })))) onClose();
      }}>
      <Form layout="vertical">
        <Form.Item label={translate('platform.organizations.name')} required><Input autoFocus maxLength={100} showWordLimit value={name} onChange={setName} /></Form.Item>
        <Form.Item label={translate('common.description')}><Input.TextArea maxLength={500} value={description} onChange={setDescription} autoSize={{ minRows: 2 }} /></Form.Item>
        <Form.Item label={translate('common.status')}><Switch checked={enabled} onChange={setEnabled} /></Form.Item>
      </Form>
    </Modal>
  );
};

/** 系统设置 › 组织与项目：两个页签（组织 / 项目），对应基线 organization-and-project。 */
export const SystemOrgProjectPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [tab, setTab] = useState('organization');
  const [orgs, setOrgs] = useState<OrganizationRow[] | null>(null);
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [editing, setEditing] = useState<OrganizationRow | null | 'new'>(null);
  const [members, setMembers] = useState<OrganizationRow | null>(null);
  const [newProjectIn, setNewProjectIn] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, p] = await Promise.all([apiFetch<OrganizationRow[]>('/v1/system/organizations'), apiFetch<ProjectRow[]>('/v1/system/projects')]);
      setOrgs(o); setProjects(p);
    } catch (e: any) { setOrgs([]); setProjects([]); Message.error(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const refresh = useCallback(() => { load(); tenant.reload(); }, [load, tenant]);
  const run = useRun(refresh);
  const orgFilter = useKeyword(orgs);
  const projectFilter = useKeyword(projects);
  const can = (a: string) => tenant.can(`system.org:${a}`);

  const orgMore = (o: OrganizationRow) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'project') setNewProjectIn(o.id);
      if (key === 'delete') confirmByName({
        title: translate('platform.organizations.deleteTitle', { name: o.name }), body: translate('platform.organizations.deleteBody', { days: PURGE_DAYS }),
        name: o.name, okText: translate('common.delete'), placeholder: translate('platform.confirmName', { name: o.name }),
        onOk: (typed) => run(() => apiFetch(`/v1/system/organizations/${o.id}?confirmName=${encodeURIComponent(typed)}`, { method: 'DELETE' }), 'common.deleted'),
      });
    }}>
      {can('add') && <Menu.Item key="project">{translate('platform.projects.create')}</Menu.Item>}
      {!o.isDefault && can('delete') && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
    </Menu>
  );

  const orgColumns: TableColumnProps<OrganizationRow>[] = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    {
      title: translate('platform.organizations.name'), dataIndex: 'name', width: 200, ellipsis: true,
      render: (v, o) => <span>{v}{o.isDefault && <Tag size="small" className="ms-tag-gray" style={{ marginLeft: 6 }}>{translate('platform.organizations.default')}</Tag>}</span>,
    },
    { title: translate('platform.organizations.memberCount'), dataIndex: 'memberCount', width: 90, render: (v, o) => (o.deletedAt ? v : <Button type="text" size="mini" onClick={() => setMembers(o)}>{v}</Button>) },
    { title: translate('platform.organizations.projectCount'), dataIndex: 'projectCount', width: 90, render: (v, o) => <Button type="text" size="mini" onClick={() => { projectFilter.setKeyword(''); setTab('project'); }}>{v}</Button> },
    { title: translate('platform.organizations.admins'), dataIndex: 'admins', width: 180, render: (_: any, o) => <TagList items={o.admins.map((a) => a.username)} /> },
    { title: translate('common.status'), dataIndex: 'enabled', width: 110, render: (_: any, o) => <StateTag row={o} /> },
    { title: translate('common.description'), dataIndex: 'description', width: 180, ellipsis: true, render: (v) => v || '-' },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, render: (v) => v || '-' },
    { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 230, fixed: 'right',
      render: (_: any, o) => (o.deletedAt ? (
        can('recover') && (
          <Tooltip content={translate('platform.state.purgeAt', { date: formatDateTime(o.purgeAt) })}>
            <Button type="text" size="small" onClick={() => run(() => apiFetch(`/v1/system/organizations/${o.id}/restore`, { method: 'POST' }), 'common.restored')}>{translate('common.restore')}</Button>
          </Tooltip>
        )
      ) : (
        <Space size={0}>
          {can('update') && <Button type="text" size="small" onClick={() => setEditing(o)}>{translate('common.edit')}</Button>}
          {can('add_member') && <Button type="text" size="small" onClick={() => setMembers(o)}>{translate('platform.members.add')}</Button>}
          {can('update') && (
            <Button type="text" size="small" onClick={() => run(() => apiFetch(`/v1/system/organizations/${o.id}/${o.enabled ? 'disable' : 'enable'}`, { method: 'POST' }))}>
              {translate(o.enabled ? 'common.disable' : 'common.enable')}
            </Button>
          )}
          {(can('add') || (!o.isDefault && can('delete'))) && <Dropdown droplist={orgMore(o)} trigger="click" position="br"><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>}
        </Space>
      )),
    },
  ];

  const filter = tab === 'organization' ? orgFilter : projectFilter;
  return (
    <MsCard full>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
        <Tabs activeTab={tab} onChange={setTab} type="text">
          <Tabs.TabPane key="organization" title={translate('platform.organizations.tabOrganizations', { count: orgs?.length ?? 0 })} />
          <Tabs.TabPane key="project" title={translate('platform.organizations.tabProjects', { count: projects?.length ?? 0 })} />
        </Tabs>
        <Space>
          <Input.Search allowClear style={{ width: 240 }} placeholder={translate('platform.organizations.searchHint')} value={filter.keyword} onChange={filter.setKeyword} />
          {tab === 'organization' && can('add') && <Button type="primary" icon={<IconPlus />} onClick={() => setEditing('new')}>{translate('platform.organizations.create')}</Button>}
          {tab === 'project' && can('add') && <Button type="primary" icon={<IconPlus />} onClick={() => setNewProjectIn(tenant.organizationId || orgs?.find((o) => !o.deletedAt)?.id || 0)}>{translate('platform.projects.create')}</Button>}
        </Space>
      </div>
      {tab === 'organization'
        ? <Table<OrganizationRow> rowKey="id" loading={orgs === null} columns={orgColumns} data={orgFilter.data} scroll={{ x: 1300 }} border={false} pagination={{ pageSize: 10, showTotal: true, sizeCanChange: true }} />
        : <ProjectTable rows={projectFilter.data} loading={projects === null} showOrganization outside reload={refresh} />}
      {editing && <OrganizationModal row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {members && <MembersDrawer kind="organizations" id={members.id} name={members.name} onClose={() => setMembers(null)} onChanged={refresh} />}
      {newProjectIn !== null && <ProjectModal organizationId={newProjectIn} organizations={(orgs || []).filter((o) => !o.deletedAt).map((o) => ({ id: o.id, name: o.name }))} row={null} onClose={() => setNewProjectIn(null)} onSaved={refresh} />}
    </MsCard>
  );
};

/** 组织设置 › 项目：当前组织的项目。支持 ?create=1 直接打开新建。 */
export const OrganizationProjectPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const location = useLocation();
  const navigate = useNavigate();
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [creating, setCreating] = useState(() => new URLSearchParams(location.search).get('create') === '1');
  const organizationId = tenant.organizationId;

  const load = useCallback(async () => {
    if (!organizationId) { setRows([]); return; }
    try { setRows(await apiFetch<ProjectRow[]>(`/v1/organizations/${organizationId}/projects`)); } catch (e: any) { setRows([]); Message.error(e.message); }
  }, [organizationId]);
  useEffect(() => { load(); }, [load]);
  const refresh = useCallback(() => { load(); tenant.reload(); }, [load, tenant]);
  const filter = useKeyword(rows);
  const close = () => { setCreating(false); if (location.search) navigate({ search: '' }, { replace: true }); };

  return (
    <MsCard full>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8 }}>
        <Space>{tenant.can('org.project:add') && <Button type="primary" icon={<IconPlus />} onClick={() => setCreating(true)}>{translate('platform.projects.create')}</Button>}</Space>
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('platform.organizations.searchHint')} value={filter.keyword} onChange={filter.setKeyword} />
      </div>
      <ProjectTable rows={filter.data} loading={rows === null} reload={refresh} />
      {creating && organizationId !== 0 && <ProjectModal organizationId={organizationId} row={null} onClose={close} onSaved={refresh} />}
    </MsCard>
  );
};
