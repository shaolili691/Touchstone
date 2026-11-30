import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Button, Drawer, Form, Input, Modal, Select, Space, Table, TableColumnProps } from '@arco-design/web-react';
import { IconPlus } from '@arco-design/web-react/icon';
import { apiFetch } from '../../services/api.ts';
import { useTenant } from '../../context/TenantContext.tsx';
import { formatDateTime } from '../../i18n/index.ts';
import { GroupRef, StateTag, TagList, confirmDanger, useGroupName, useRun } from './common.tsx';

export type Member = {
  userId: number; username: string; name?: string; email?: string; phone?: string; isActive: boolean; joinedAt: string;
  groups: GroupRef[]; projects?: { id: number; name: string }[];
};
type UserOption = { userId: number; username: string; name?: string };

/** Add users to an organization/project with one or more user groups. */
const AddMembersModal = ({ base, groups, onClose, onDone }: { base: string; groups: GroupRef[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const groupName = useGroupName();
  const [options, setOptions] = useState<UserOption[]>([]);
  const [userIds, setUserIds] = useState<number[]>([]);
  const [groupIds, setGroupIds] = useState<number[]>(() => groups.filter((g) => g.code === 'project_member' || g.code === 'organization_member').map((g) => g.id));
  const run = useRun(onDone);
  useEffect(() => { apiFetch<UserOption[]>(`${base}/user-options`).then(setOptions).catch(() => setOptions([])); }, [base]);
  return (
    <Modal visible title={translate('platform.members.add')} onCancel={onClose} okText={translate('common.add')}
      okButtonProps={{ disabled: !userIds.length || !groupIds.length }}
      onOk={async () => { if (await run(() => apiFetch(`${base}/members`, { method: 'POST', body: JSON.stringify({ userIds, groupIds }) }))) onClose(); }}>
      <Form layout="vertical">
        <Form.Item label={translate('platform.members.addUsers')} required>
          <Select mode="multiple" showSearch allowClear value={userIds} onChange={setUserIds} placeholder={translate('platform.members.pickUsers')}
            notFoundContent={translate('platform.members.noCandidates')}
            filterOption={(input, option: any) => String(option?.props?.extra ?? '').toLowerCase().includes(input.toLowerCase())}>
            {options.map((o) => <Select.Option key={o.userId} value={o.userId} extra={`${o.username} ${o.name || ''}`}>{o.name ? `${o.name} (${o.username})` : o.username}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item label={translate('platform.members.groups')} required>
          <Select mode="multiple" value={groupIds} onChange={setGroupIds} placeholder={translate('platform.members.chooseGroups')}>
            {groups.map((g) => <Select.Option key={g.id} value={g.id}>{groupName(g)}</Select.Option>)}
          </Select>
        </Form.Item>
      </Form>
    </Modal>
  );
};

/** Organization members → add to projects of the organization. */
const AddToProjectsModal = ({ organizationId, userIds, onClose, onDone }: { organizationId: number; userIds: number[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const [projects, setProjects] = useState<{ id: number; name: string; deletedAt?: string }[]>([]);
  const [projectIds, setProjectIds] = useState<number[]>([]);
  const run = useRun(onDone);
  useEffect(() => { apiFetch<any[]>(`/v1/organizations/${organizationId}/projects`).then((r) => setProjects(r.filter((p) => !p.deletedAt))).catch(() => setProjects([])); }, [organizationId]);
  return (
    <Modal visible title={translate('platform.members.addToProject')} onCancel={onClose} okButtonProps={{ disabled: !projectIds.length }}
      onOk={async () => {
        if (await run(() => apiFetch(`/v1/organizations/${organizationId}/members/add-to-projects`, { method: 'POST', body: JSON.stringify({ userIds, projectIds }) }))) onClose();
      }}>
      <div style={{ marginBottom: 8, color: 'var(--color-text-2)' }}>{translate('platform.members.selectedCount', { count: userIds.length })}</div>
      <Select mode="multiple" value={projectIds} onChange={setProjectIds} placeholder={translate('platform.members.pickProjects')}>
        {projects.map((p) => <Select.Option key={p.id} value={p.id}>{p.name}</Select.Option>)}
      </Select>
    </Modal>
  );
};

/**
 * Member list of one organization or project: search, add people with user groups, change their groups inline,
 * remove them, and (organization only) add selected members to projects.
 * `outside` = opened from system settings for an organization/project other than the current one: the client-side
 * permission check does not apply there, so the controls are shown and the server decides.
 */
export const MembersTable = ({ kind, id, outside, onChanged }: { kind: 'organizations' | 'projects'; id: number; outside?: boolean; onChanged?: () => void }) => {
  const translate = useTranslate();
  const groupName = useGroupName();
  const tenant = useTenant();
  const prefix = kind === 'organizations' ? 'org.member' : 'project.member';
  const base = `/v1/${kind}/${id}`;
  const allow = (action: string) => outside || tenant.can(`${prefix}:${action}`);
  const [rows, setRows] = useState<Member[] | null>(null);
  const [groups, setGroups] = useState<GroupRef[]>([]);
  const [keyword, setKeyword] = useState('');
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [toProjects, setToProjects] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ members: Member[]; groups: GroupRef[] }>(`${base}/members`);
      setRows(data.members); setGroups(data.groups);
    } catch (e: any) { setRows([]); }
  }, [base]);
  useEffect(() => { load(); }, [load]);
  const refresh = useCallback(() => { load(); onChanged?.(); }, [load, onChanged]);
  const run = useRun(refresh);

  const filtered = useMemo(() => {
    const k = keyword.trim().toLowerCase();
    return (rows || []).filter((m) => !k || [m.username, m.name, m.email, m.phone].some((x) => (x || '').toLowerCase().includes(k)));
  }, [rows, keyword]);

  const columns: TableColumnProps<Member>[] = [
    { title: translate('platform.users.username'), dataIndex: 'username', width: 160, ellipsis: true },
    { title: translate('platform.users.name'), dataIndex: 'name', width: 140, ellipsis: true, render: (v) => v || '-' },
    { title: translate('platform.users.email'), dataIndex: 'email', width: 200, ellipsis: true, render: (v) => v || '-' },
    { title: translate('platform.users.phone'), dataIndex: 'phone', width: 140, render: (v) => v || '-' },
    ...(kind === 'organizations' ? [{
      title: translate('platform.members.projects'), dataIndex: 'projects', width: 200,
      render: (_: any, m: Member) => <TagList items={(m.projects || []).map((p) => p.name)} />,
    }] : []),
    {
      title: translate('platform.members.groups'), dataIndex: 'groups', width: 260,
      render: (_: any, m: Member) => (allow('update') ? (
        <Select mode="multiple" size="small" value={m.groups.map((g) => g.id)} maxTagCount={2} style={{ width: 240 }}
          onChange={(ids: number[]) => { if (ids.length) run(() => apiFetch(`${base}/members/${m.userId}`, { method: 'PUT', body: JSON.stringify({ groupIds: ids }) })); }}>
          {groups.map((g) => <Select.Option key={g.id} value={g.id}>{groupName(g)}</Select.Option>)}
        </Select>
      ) : <TagList items={m.groups.map(groupName)} />),
    },
    { title: translate('common.status'), dataIndex: 'isActive', width: 100, render: (_: any, m: Member) => <StateTag row={m} /> },
    { title: translate('platform.members.joinedAt'), dataIndex: 'joinedAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 90, fixed: 'right',
      render: (_: any, m: Member) => allow('delete') && (
        <Button type="text" size="small" status="danger" onClick={() => confirmDanger(
          translate('platform.members.removeConfirm', { name: m.username }),
          translate(kind === 'organizations' ? 'platform.members.removeOrgHint' : 'platform.members.removeProjectHint'),
          translate('common.remove'),
          () => run(() => apiFetch(`${base}/members/${m.userId}`, { method: 'DELETE' }), 'common.deleted'),
        )}>{translate('common.remove')}</Button>
      ),
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8 }}>
        <Space>
          {allow('add') && <Button type="primary" icon={<IconPlus />} onClick={() => setAdding(true)}>{translate('platform.members.add')}</Button>}
        </Space>
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('platform.members.searchHint')} value={keyword} onChange={setKeyword} />
      </div>
      <Table<Member> rowKey="userId" loading={rows === null} columns={columns} data={filtered} scroll={{ x: 1200 }} border={false}
        rowSelection={kind === 'organizations' && (outside || tenant.can('org.project:add_member')) ? { type: 'checkbox', selectedRowKeys: selected, onChange: (keys) => setSelected(keys as number[]) } : undefined}
        pagination={{ pageSize: 10, showTotal: true, sizeCanChange: true, hideOnSinglePage: false }} noDataElement={translate('common.empty')} />
      {selected.length > 0 && (
        <div className="ms-batch-bar">
          <span>{translate('platform.members.selectedCount', { count: selected.length })}</span>
          <Button size="small" onClick={() => setToProjects(true)}>{translate('platform.members.addToProject')}</Button>
          <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
        </div>
      )}
      {adding && <AddMembersModal base={base} groups={groups} onClose={() => setAdding(false)} onDone={refresh} />}
      {toProjects && <AddToProjectsModal organizationId={id} userIds={selected} onClose={() => setToProjects(false)} onDone={() => { setSelected([]); refresh(); }} />}
    </div>
  );
};

export const MembersDrawer = ({ kind, id, name, onClose, onChanged }: { kind: 'organizations' | 'projects'; id: number; name: string; onClose: () => void; onChanged?: () => void }) => {
  const translate = useTranslate();
  return (
    <Drawer visible width={1000} title={translate('platform.members.title', { name })} footer={null} onCancel={onClose} unmountOnExit>
      <MembersTable kind={kind} id={id} outside onChanged={onChanged} />
    </Drawer>
  );
};
