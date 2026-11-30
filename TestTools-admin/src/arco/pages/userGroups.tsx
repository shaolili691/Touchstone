import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Checkbox, Drawer, Dropdown, Empty, Form, Input, Menu, Message, Modal, Select, Space, Table, TableColumnProps, Tabs, Tag, Tooltip,
} from '@arco-design/web-react';
import { IconMore, IconPlus } from '@arco-design/web-react/icon';
import { apiFetch } from '../../services/api.ts';
import { useTenant } from '../../context/TenantContext.tsx';
import { formatDateTime } from '../../i18n/index.ts';
import { GroupRef, Loading, MsCard, StateTag, confirmDanger, useGroupName, useRun } from './common.tsx';

type CatalogEntry = { scope: string; feature: string; resource: string; actions: string[]; module?: string | null };
type Group = GroupRef & {
  scope: string; isBuiltin: boolean; isAdminGroup: boolean; editable: boolean; ownerId?: number | null;
  description?: string; permissions: string[]; memberCount: number;
};
type GroupMember = { userId: number; username: string; name?: string; email?: string; phone?: string; isActive: boolean; joinedAt: string };
export type Level = 'system' | 'organization' | 'project';

const SCOPES = ['System', 'Organization', 'Project'];
const levelScope: Record<Level, string> = { system: 'System', organization: 'Organization', project: 'Project' };
const resourceOf: Record<Level, string> = { system: 'system.group', organization: 'org.group', project: 'project.group' };
const resKey = (r: string) => r.replace(/\./g, '_');

/* ---------------- create / rename ---------------- */

const GroupNameModal = ({ entry, group, scope, onClose, onSaved }: { entry: string; group: Group | null; scope: string; onClose: () => void; onSaved: (id?: number) => void }) => {
  const translate = useTranslate();
  const [name, setName] = useState(group?.name || '');
  const [description, setDescription] = useState(group?.description || '');
  const run = useRun();
  return (
    <Modal visible title={translate(group ? 'platform.groups.rename' : 'platform.groups.create')} onCancel={onClose} okButtonProps={{ disabled: !name.trim() }}
      onOk={async () => {
        let created: any;
        const body = JSON.stringify({ name: name.trim(), description, scope });
        const ok = await run(async () => { created = group ? await apiFetch(`${entry}/${group.id}`, { method: 'PUT', body }) : await apiFetch(entry, { method: 'POST', body }); });
        if (ok) { onSaved(group ? group.id : created?.id); onClose(); }
      }}>
      <Form layout="vertical">
        <Form.Item label={translate('platform.groups.name')} required>
          <Input autoFocus maxLength={100} showWordLimit value={name} onChange={setName} placeholder={translate('platform.groups.namePlaceholder')} />
        </Form.Item>
        {!group && <Form.Item label={translate('platform.groups.scope')}><Tag>{translate(`platform.groups.scopes.${scope}`)}</Tag></Form.Item>}
        <Form.Item label={translate('common.description')}>
          <Input.TextArea maxLength={500} value={description} onChange={setDescription} autoSize={{ minRows: 2 }} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

/* ---------------- permission matrix ---------------- */

const PermissionMatrix = ({ entry, group, catalog, canEdit, onSaved }: { entry: string; group: Group; catalog: CatalogEntry[]; canEdit: boolean; onSaved: () => void }) => {
  const translate = useTranslate();
  const [draft, setDraft] = useState<string[]>(group.permissions);
  useEffect(() => { setDraft(group.permissions); }, [group]);
  const run = useRun(onSaved);
  const rows = useMemo(() => catalog.filter((c) => c.scope === group.scope), [catalog, group.scope]);
  const allPerms = useMemo(() => rows.flatMap((c) => c.actions.map((a) => `${c.resource}:${a}`)), [rows]);
  const dirty = draft.length !== group.permissions.length || draft.some((p) => !group.permissions.includes(p));

  /** Any action implies "read"; removing "read" removes the other actions of that object (MeterSphere behaviour). */
  const toggle = (c: CatalogEntry, action: string, on: boolean) => setDraft((d) => {
    const set = new Set(d);
    const p = `${c.resource}:${action}`;
    if (on) { set.add(p); if (action !== 'read' && c.actions.includes('read')) set.add(`${c.resource}:read`); }
    else { set.delete(p); if (action === 'read') c.actions.forEach((a) => set.delete(`${c.resource}:${a}`)); }
    return Array.from(set);
  });
  const toggleRow = (c: CatalogEntry, on: boolean) => setDraft((d) => {
    const all = c.actions.map((a) => `${c.resource}:${a}`);
    return on ? Array.from(new Set([...d, ...all])) : d.filter((p) => !all.includes(p));
  });
  const checkedAll = allPerms.length > 0 && allPerms.every((p) => draft.includes(p));
  const someChecked = allPerms.some((p) => draft.includes(p));

  const featureSpan = (i: number) => {
    if (i > 0 && rows[i - 1].feature === rows[i].feature) return 0;
    let n = 1; while (rows[i + n] && rows[i + n].feature === rows[i].feature) n++;
    return n;
  };

  const columns: TableColumnProps<CatalogEntry>[] = [
    {
      title: translate('platform.groups.feature'), dataIndex: 'feature', width: 140,
      render: (v, _c, i) => ({ children: <span style={{ fontWeight: 500 }}>{translate(`permission.feature.${v}`)}</span>, props: { rowSpan: featureSpan(i) } }) as any,
    },
    { title: translate('platform.groups.object'), dataIndex: 'resource', width: 180, render: (v) => translate(`permission.resource.${resKey(v)}`) },
    {
      title: translate('platform.groups.permissions'), dataIndex: 'actions',
      render: (_: any, c: CatalogEntry) => (
        <div className="ms-perm-actions">
          {c.actions.map((a) => (
            <Checkbox key={a} disabled={!canEdit} checked={draft.includes(`${c.resource}:${a}`)} onChange={(on) => toggle(c, a, on)}
              aria-label={`${c.resource}:${a}`}>{translate(`permission.action.${a}`)}</Checkbox>
          ))}
        </div>
      ),
    },
    {
      title: <Checkbox disabled={!canEdit} checked={checkedAll} indeterminate={!checkedAll && someChecked} onChange={(on) => setDraft(on ? allPerms : [])} />,
      dataIndex: 'all', width: 60, align: 'center',
      render: (_: any, c: CatalogEntry) => {
        const all = c.actions.map((a) => `${c.resource}:${a}`);
        const n = all.filter((p) => draft.includes(p)).length;
        return <Checkbox disabled={!canEdit} checked={n === all.length} indeterminate={n > 0 && n < all.length} onChange={(on) => toggleRow(c, on)} />;
      },
    },
  ];

  return (
    <div>
      {!canEdit && (
        <div style={{ marginBottom: 12, color: 'var(--color-text-4)' }}>
          {translate(group.isAdminGroup ? 'platform.groups.adminLocked' : !group.editable ? 'platform.groups.definedAtSystem' : 'platform.groups.noEditPermission')}
        </div>
      )}
      <Table<CatalogEntry> className="ms-perm-table" rowKey="resource" columns={columns} data={rows} pagination={false} border={{ wrapper: true, cell: true }} data-testid="permission-matrix" />
      {canEdit && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <Button disabled={!dirty} onClick={() => setDraft(group.permissions)}>{translate('common.cancel')}</Button>
          <Button type="primary" disabled={!dirty} onClick={() => run(() => apiFetch(`${entry}/${group.id}/permissions`, { method: 'PUT', body: JSON.stringify({ permissions: draft }) }))}>
            {translate('common.save')}
          </Button>
        </div>
      )}
    </div>
  );
};

/* ---------------- members of a group ---------------- */

const GroupMembers = ({ entry, group, canEdit, onChanged }: { entry: string; group: Group; canEdit: boolean; onChanged: () => void }) => {
  const translate = useTranslate();
  const [rows, setRows] = useState<GroupMember[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [options, setOptions] = useState<{ userId: number; username: string; name?: string }[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [keyword, setKeyword] = useState('');
  const load = useCallback(async () => {
    try { setRows(await apiFetch<GroupMember[]>(`${entry}/${group.id}/members`)); } catch (e: any) { setRows([]); Message.error(e.message); }
  }, [entry, group.id]);
  useEffect(() => { load(); }, [load]);
  const refresh = useCallback(() => { load(); onChanged(); }, [load, onChanged]);
  const run = useRun(refresh);
  const openAdd = () => {
    setPicked([]); setAdding(true);
    apiFetch<any[]>(`${entry}/${group.id}/member-options`).then(setOptions).catch((e) => { setOptions([]); Message.error(e.message); });
  };
  const k = keyword.trim().toLowerCase();
  const data = (rows || []).filter((m) => !k || [m.username, m.name, m.email].some((x) => (x || '').toLowerCase().includes(k)));
  const columns: TableColumnProps<GroupMember>[] = [
    { title: translate('platform.users.username'), dataIndex: 'username', ellipsis: true },
    { title: translate('platform.users.name'), dataIndex: 'name', render: (v) => v || '-' },
    { title: translate('platform.users.email'), dataIndex: 'email', ellipsis: true, render: (v) => v || '-' },
    { title: translate('common.status'), dataIndex: 'isActive', width: 100, render: (_: any, m) => <StateTag row={m} /> },
    { title: translate('platform.members.joinedAt'), dataIndex: 'joinedAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 90,
      render: (_: any, m) => canEdit && (
        <Button type="text" size="small" status="danger" onClick={() => confirmDanger(
          translate('platform.groups.removeMemberConfirm', { name: m.username }), '', translate('common.remove'),
          () => run(() => apiFetch(`${entry}/${group.id}/members/${m.userId}`, { method: 'DELETE' }), 'common.deleted'),
        )}>{translate('common.remove')}</Button>
      ),
    },
  ];
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Space>{canEdit && <Button type="primary" icon={<IconPlus />} onClick={openAdd}>{translate('platform.groups.addMember')}</Button>}</Space>
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('platform.members.searchHint')} value={keyword} onChange={setKeyword} />
      </div>
      <Table<GroupMember> rowKey="userId" loading={rows === null} columns={columns} data={data} pagination={{ pageSize: 10, showTotal: true }} noDataElement={translate('common.empty')} />
      {adding && (
        <Modal visible title={translate('platform.groups.addMember')} onCancel={() => setAdding(false)} okButtonProps={{ disabled: !picked.length }}
          onOk={async () => { if (await run(() => apiFetch(`${entry}/${group.id}/members`, { method: 'POST', body: JSON.stringify({ userIds: picked }) }))) setAdding(false); }}>
          <Select mode="multiple" showSearch value={picked} onChange={setPicked} placeholder={translate('platform.members.pickUsers')} notFoundContent={translate('platform.members.noCandidates')}
            filterOption={(input, option: any) => String(option?.props?.extra ?? '').toLowerCase().includes(input.toLowerCase())}>
            {options.map((o) => <Select.Option key={o.userId} value={o.userId} extra={`${o.username} ${o.name || ''}`}>{o.name ? `${o.name} (${o.username})` : o.username}</Select.Option>)}
          </Select>
        </Modal>
      )}
    </div>
  );
};

/* ---------------- project settings › user group (table + drawers, baseline layout) ---------------- */

const ProjectUserGroupsTable = () => {
  const translate = useTranslate();
  const groupName = useGroupName();
  const tenant = useTenant();
  const entry = `/v1/projects/${tenant.projectId}/user-groups`;
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [keyword, setKeyword] = useState('');
  const [naming, setNaming] = useState<{ group: Group | null } | null>(null);
  const [authId, setAuthId] = useState<number | null>(null);
  const [membersId, setMembersId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [g, c] = await Promise.all([apiFetch<Group[]>(entry), apiFetch<CatalogEntry[]>('/v1/permissions/catalog')]);
      setGroups(g); setCatalog(c);
    } catch (e: any) { setGroups([]); Message.error(e.message); }
  }, [entry]);
  useEffect(() => { load(); }, [load]);
  const refresh = useCallback(() => { load(); tenant.reload(); }, [load, tenant]);
  const run = useRun(refresh);

  const canAdd = tenant.can('project.group:add');
  const canUpdate = tenant.can('project.group:update');
  const canDelete = tenant.can('project.group:delete');
  const authGroup = groups?.find((g) => g.id === authId) || null;
  const membersGroup = groups?.find((g) => g.id === membersId) || null;
  const k = keyword.trim().toLowerCase();
  const data = (groups || []).filter((g) => !k || groupName(g).toLowerCase().includes(k));

  const columns: TableColumnProps<Group>[] = [
    {
      title: translate('platform.groups.name'), dataIndex: 'name',
      render: (_: any, g) => (
        <span>
          {groupName(g)}
          {(g.isBuiltin || !g.editable) && <span style={{ color: 'var(--color-text-4)', marginLeft: 6 }}>({translate('platform.groups.systemInternal')})</span>}
        </span>
      ),
    },
    {
      title: translate('platform.groups.memberCountCol'), dataIndex: 'memberCount', width: 200,
      render: (v, g) => <Button type="text" size="small" style={{ padding: 0 }} onClick={() => setMembersId(g.id)} aria-label={`members-${g.id}`}>{v}</Button>,
    },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 240,
      render: (_: any, g) => {
        const own = g.editable && !g.isBuiltin;
        const editAuth = g.editable && !g.isAdminGroup && canUpdate;
        return (
          <Space size={4}>
            <Button type="text" size="small" onClick={() => setAuthId(g.id)}>{translate(editAuth ? 'platform.groups.editAuth' : 'platform.groups.viewAuth')}</Button>
            {own && canUpdate && <Button type="text" size="small" onClick={() => setNaming({ group: g })}>{translate('platform.groups.rename')}</Button>}
            {own && canDelete && (
              <Button type="text" size="small" status="danger" onClick={() => confirmDanger(translate('platform.groups.deleteConfirm', { name: g.name }), translate('platform.groups.deleteHint'), translate('common.delete'),
                () => run(() => apiFetch(`${entry}/${g.id}`, { method: 'DELETE' }), 'common.deleted'))}>{translate('common.delete')}</Button>
            )}
          </Space>
        );
      },
    },
  ];

  if (groups === null) return <Loading />;
  return (
    <div data-testid="project-user-groups">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <Space>{canAdd && <Button type="primary" onClick={() => setNaming({ group: null })}>{translate('platform.groups.add')}</Button>}</Space>
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('platform.groups.searchGroup')} value={keyword} onChange={setKeyword} />
      </div>
      <Table<Group> rowKey="id" columns={columns} data={data} pagination={{ pageSize: 10, showTotal: true, hideOnSinglePage: false }} noDataElement={<Empty />} />
      <Drawer visible={!!authGroup} width={1000} title={authGroup ? groupName(authGroup) : ''} footer={null} onCancel={() => setAuthId(null)} unmountOnExit>
        {authGroup && (
          <PermissionMatrix entry={entry} group={authGroup} catalog={catalog}
            canEdit={authGroup.editable && !authGroup.isAdminGroup && canUpdate} onSaved={() => { refresh(); setAuthId(null); }} />
        )}
      </Drawer>
      <Drawer visible={!!membersGroup} width={900} title={membersGroup ? translate('platform.groups.membersOf', { name: groupName(membersGroup) }) : ''} footer={null} onCancel={() => setMembersId(null)} unmountOnExit>
        {membersGroup && <GroupMembers key={membersGroup.id} entry={entry} group={membersGroup} canEdit={canUpdate} onChanged={refresh} />}
      </Drawer>
      {naming && <GroupNameModal entry={entry} group={naming.group} scope="Project" onClose={() => setNaming(null)} onSaved={(id) => { refresh(); if (!naming.group && id) setAuthId(id); }} />}
    </div>
  );
};

/* ---------------- page ---------------- */

/** One component for the three places: system settings (all global groups), an organization, a project. */
export const UserGroupsView = ({ level, embedded }: { level: Level; embedded?: boolean }) => {
  const translate = useTranslate();
  const groupName = useGroupName();
  const tenant = useTenant();
  const entry = level === 'system' ? '/v1/system/user-groups' : level === 'organization' ? `/v1/organizations/${tenant.organizationId}/user-groups` : `/v1/projects/${tenant.projectId}/user-groups`;
  const resource = resourceOf[level];
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [naming, setNaming] = useState<{ group: Group | null; scope: string } | null>(null);
  const [tab, setTab] = useState('permission');
  const [keyword, setKeyword] = useState('');

  const load = useCallback(async () => {
    try {
      const [g, c] = await Promise.all([apiFetch<Group[]>(entry), apiFetch<CatalogEntry[]>('/v1/permissions/catalog')]);
      setGroups(g); setCatalog(c);
      setSelectedId((cur) => (cur && g.some((x) => x.id === cur) ? cur : g[0]?.id ?? null));
    } catch (e: any) { setGroups([]); Message.error(e.message); }
  }, [entry]);
  useEffect(() => { load(); }, [load]);
  const refresh = useCallback(() => { load(); tenant.reload(); }, [load, tenant]);
  const run = useRun(refresh);

  const selected = useMemo(() => groups?.find((g) => g.id === selectedId) || null, [groups, selectedId]);
  const canUpdate = tenant.can(`${resource}:update`);
  const canEditPermissions = !!selected && selected.editable && !selected.isAdminGroup && canUpdate;
  const showMembers = !!selected && selected.scope === levelScope[level];
  useEffect(() => { if (!showMembers) setTab('permission'); }, [showMembers]);

  const sections = level === 'system' ? SCOPES : [levelScope[level]];
  const k = keyword.trim().toLowerCase();

  const itemMenu = (g: Group) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'rename') setNaming({ group: g, scope: g.scope });
      if (key === 'delete') confirmDanger(translate('platform.groups.deleteConfirm', { name: g.name }), translate('platform.groups.deleteHint'), translate('common.delete'),
        () => run(() => apiFetch(`${entry}/${g.id}`, { method: 'DELETE' }), 'common.deleted'));
    }}>
      {canUpdate && <Menu.Item key="rename">{translate('platform.groups.rename')}</Menu.Item>}
      {tenant.can(`${resource}:delete`) && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
    </Menu>
  );

  const body = groups === null ? <Loading /> : (
    <div className="ms-split" style={embedded ? { height: 'auto', minHeight: 560 } : undefined}>
      <div className="ms-split-left">
        <Input.Search allowClear placeholder={translate('platform.groups.searchHint')} value={keyword} onChange={setKeyword} style={{ marginBottom: 16 }} />
        {sections.map((s) => (
          <div className="ms-group-section" key={s}>
            <div className="ms-group-section-title">
              <span>{translate(`platform.groups.sections.${s}`)}</span>
              {tenant.can(`${resource}:add`) && (
                <Tooltip content={translate('platform.groups.create')}><Button size="mini" type="text" icon={<IconPlus />} aria-label={`create-${s}`} onClick={() => setNaming({ group: null, scope: s })} /></Tooltip>
              )}
            </div>
            {groups.filter((g) => g.scope === s && (!k || groupName(g).toLowerCase().includes(k))).map((g) => (
              <div key={g.id} className={`ms-group-item${g.id === selectedId ? ' ms-group-item-active' : ''}`} onClick={() => setSelectedId(g.id)}>
                <span className="ms-group-item-name">{groupName(g)}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {g.isBuiltin ? <Tag size="small" className="ms-tag-gray">{translate('platform.groups.builtin')}</Tag>
                    : g.ownerId ? <Tag size="small" color="arcoblue">{translate('platform.groups.local')}</Tag> : null}
                  {g.editable && !g.isBuiltin && (canUpdate || tenant.can(`${resource}:delete`)) && (
                    <Dropdown droplist={itemMenu(g)} trigger="click" position="br">
                      <Button size="mini" type="text" icon={<IconMore />} onClick={(e) => e.stopPropagation()} />
                    </Dropdown>
                  )}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="ms-split-right">
        {!selected ? <Empty /> : (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
              <span style={{ fontSize: 16, fontWeight: 500 }}>{groupName(selected)}</span>
              <span style={{ color: 'var(--color-text-4)', fontSize: 12 }}>{translate(`platform.groups.scopes.${selected.scope}`)} · {translate('platform.groups.memberCount', { count: selected.memberCount })}</span>
            </div>
            {selected.description && <div style={{ color: 'var(--color-text-3)', marginBottom: 8 }}>{selected.description}</div>}
            <Tabs activeTab={tab} onChange={setTab}>
              <Tabs.TabPane key="permission" title={translate('platform.groups.permissionTab')}>
                <PermissionMatrix entry={entry} group={selected} catalog={catalog} canEdit={canEditPermissions} onSaved={refresh} />
              </Tabs.TabPane>
              {showMembers && (
                <Tabs.TabPane key="members" title={translate('platform.groups.membersTab')}>
                  <GroupMembers key={selected.id} entry={entry} group={selected} canEdit={canUpdate} onChanged={refresh} />
                </Tabs.TabPane>
              )}
            </Tabs>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      {embedded ? body : <MsCard className="ms-split-card">{body}</MsCard>}
      {naming && <GroupNameModal entry={entry} group={naming.group} scope={naming.scope} onClose={() => setNaming(null)} onSaved={(id) => { if (id) setSelectedId(id); refresh(); }} />}
    </>
  );
};

export const ProjectUserGroupsPanel = ProjectUserGroupsTable;
export const SystemUserGroupPage =() => <UserGroupsView level="system" />;
export const OrganizationUserGroupPage = () => { const t = useTenant(); return <UserGroupsView key={t.organizationId} level="organization" />; };
