import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Dropdown, Form, Input, Menu, Message, Modal, Select, Space, Switch, Table, TableColumnProps, Tag,
} from '@arco-design/web-react';
import { IconDown, IconMore } from '@arco-design/web-react/icon';
import { apiFetch } from '../../services/api.ts';
import { checkPasswordAgainstPolicy, getPasswordPolicyConfig, PasswordPolicyConfig, sha256Hex } from '../../services/account.ts';
import { useTenant } from '../../context/TenantContext.tsx';
import { GroupRef, MsCard, TagList, confirmDanger, useGroupName, useRun } from './common.tsx';
import { ImportUsersModal, InviteModal } from './systemUserImport.tsx';

type UserRow = {
  id: number; username: string; name?: string; email?: string; phone?: string; isActive: boolean; isLocked: boolean;
  mustChangePassword: boolean; createdAt: string; groups: GroupRef[]; organizations: { id: number; name: string }[];
};

const usePassword = () => {
  const translate = useTranslate();
  const [password, setPassword] = useState('');
  const [policy, setPolicy] = useState<PasswordPolicyConfig | null>(null);
  useEffect(() => { getPasswordPolicyConfig().then(setPolicy).catch(() => {}); }, []);
  const violation = password && policy ? checkPasswordAgainstPolicy(password, policy) : null;
  return { password, setPassword, valid: !!password && !violation, error: violation ? translate(violation.key, violation.args) : '' };
};

const UserModal = ({ row, groups, onClose, onSaved }: { row: UserRow | null; groups: GroupRef[]; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const groupName = useGroupName();
  const [form, setForm] = useState({ username: row?.username || '', name: row?.name || '', email: row?.email || '', phone: row?.phone || '' });
  const [groupIds, setGroupIds] = useState<number[]>(row ? row.groups.map((g) => g.id) : groups.filter((g) => g.code === 'system_member').map((g) => g.id));
  const pw = usePassword();
  const run = useRun(onSaved);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const ok = !!form.username.trim() && (!!row || pw.valid) && groupIds.length > 0;
  return (
    <Modal visible title={translate(row ? 'platform.users.edit' : 'platform.users.create')} onCancel={onClose} okButtonProps={{ disabled: !ok }} style={{ width: 600 }}
      onOk={async () => {
        const done = await run(async () => {
          const body: any = { ...form, isActive: row ? row.isActive : true, groupIds };
          if (!row) body.password = await sha256Hex(pw.password);
          return row ? apiFetch(`/v1/system/users/${row.id}`, { method: 'PUT', body: JSON.stringify(body) }) : apiFetch('/v1/system/users', { method: 'POST', body: JSON.stringify(body) });
        });
        if (done) onClose();
      }}>
      <Form layout="vertical" autoComplete="off">
        <Form.Item label={translate('platform.users.username')} required>
          <Input autoFocus maxLength={64} value={form.username} onChange={set('username')} name="username" placeholder={translate('platform.users.usernamePlaceholder')} />
        </Form.Item>
        <Form.Item label={translate('platform.users.name')}><Input maxLength={100} value={form.name} onChange={set('name')} /></Form.Item>
        <Form.Item label={translate('platform.users.email')}><Input maxLength={200} value={form.email} onChange={set('email')} /></Form.Item>
        <Form.Item label={translate('platform.users.phone')}><Input maxLength={30} value={form.phone} onChange={set('phone')} /></Form.Item>
        {!row && (
          <Form.Item label={translate('platform.users.initialPassword')} required extra={pw.error || translate('platform.users.initialPasswordHint')} validateStatus={pw.error ? 'error' : undefined}>
            <Input.Password value={pw.password} onChange={pw.setPassword} autoComplete="new-password" />
          </Form.Item>
        )}
        <Form.Item label={translate('platform.users.systemGroups')} required>
          <Select mode="multiple" value={groupIds} onChange={setGroupIds}>
            {groups.map((g) => <Select.Option key={g.id} value={g.id}>{groupName(g)}</Select.Option>)}
          </Select>
        </Form.Item>
      </Form>
    </Modal>
  );
};

const ResetPasswordModal = ({ row, onClose, onSaved }: { row: UserRow; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const pw = usePassword();
  const run = useRun(onSaved);
  return (
    <Modal visible title={translate('platform.users.resetPasswordTitle', { name: row.username })} onCancel={onClose} okButtonProps={{ disabled: !pw.valid }}
      onOk={async () => {
        if (await run(async () => apiFetch(`/v1/system/users/${row.id}/reset-password`, { method: 'POST', body: JSON.stringify({ password: await sha256Hex(pw.password) }) }))) onClose();
      }}>
      <div style={{ color: 'var(--color-text-2)', marginBottom: 12 }}>{translate('platform.users.resetPasswordHint')}</div>
      <Form layout="vertical">
        <Form.Item label={translate('platform.users.newPassword')} required extra={pw.error} validateStatus={pw.error ? 'error' : undefined}>
          <Input.Password autoFocus value={pw.password} onChange={pw.setPassword} autoComplete="new-password" />
        </Form.Item>
      </Form>
    </Modal>
  );
};

type Target = 'group' | 'organization' | 'project';

/** Batch "add to user group / organization / project". */
const BatchAddModal = ({ target, userIds, groups, onClose, onDone }: { target: Target; userIds: number[]; groups: GroupRef[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const groupName = useGroupName();
  const [options, setOptions] = useState<{ id: number; label: string }[]>([]);
  const [targetIds, setTargetIds] = useState<number[]>([]);
  const run = useRun(onDone);
  useEffect(() => {
    if (target === 'group') setOptions(groups.map((g) => ({ id: g.id, label: groupName(g) })));
    else if (target === 'organization') apiFetch<any[]>('/v1/system/organizations').then((r) => setOptions(r.filter((o) => !o.deletedAt).map((o) => ({ id: o.id, label: o.name })))).catch((e) => Message.error(e.message));
    else apiFetch<any[]>('/v1/system/projects').then((r) => setOptions(r.filter((p) => !p.deletedAt).map((p) => ({ id: p.id, label: `${p.organizationName} / ${p.name}` })))).catch((e) => Message.error(e.message));
  }, [target, groups, groupName]);
  return (
    <Modal visible title={translate(`platform.users.batch.${target}`)} onCancel={onClose} okButtonProps={{ disabled: !targetIds.length }}
      onOk={async () => {
        if (await run(() => apiFetch('/v1/system/users/batch-add', { method: 'POST', body: JSON.stringify({ userIds, target, targetIds }) }))) onClose();
      }}>
      <div style={{ marginBottom: 8, color: 'var(--color-text-2)' }}>{translate('platform.users.selectedCount', { count: userIds.length })}</div>
      <Select mode="multiple" showSearch value={targetIds} onChange={setTargetIds} placeholder={translate(`platform.users.batch.${target}Placeholder`)}
        filterOption={(input, option: any) => String(option?.props?.children ?? '').toLowerCase().includes(input.toLowerCase())}>
        {options.map((o) => <Select.Option key={o.id} value={o.id}>{o.label}</Select.Option>)}
      </Select>
    </Modal>
  );
};

export const SystemUserPage = () => {
  const translate = useTranslate();
  const groupName = useGroupName();
  const { can, me } = useTenant();
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [groups, setGroups] = useState<GroupRef[]>([]);
  const [keyword, setKeyword] = useState('');
  const [editing, setEditing] = useState<UserRow | null | 'new'>(null);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [batchTarget, setBatchTarget] = useState<Target | null>(null);
  const [dialog, setDialog] = useState<'invite' | 'import' | null>(null);

  const load = useCallback(async () => {
    try {
      const [u, g] = await Promise.all([apiFetch<UserRow[]>('/v1/system/users'), apiFetch<GroupRef[]>('/v1/system/users/group-options')]);
      setRows(u); setGroups(g); setSelected((s) => s.filter((id) => u.some((x) => x.id === id)));
    } catch (e: any) { setRows([]); Message.error(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);

  const k = keyword.trim().toLowerCase();
  const data = useMemo(() => (rows || []).filter((u) => !k || [u.username, u.name, u.email, u.phone].some((x) => (x || '').toLowerCase().includes(k))), [rows, k]);

  const batch = async (action: 'enable' | 'disable' | 'delete') => {
    const go = () => run(async () => {
      const r = await apiFetch<{ succeeded: number; failures: { userId: number; error: any }[] }>('/v1/system/users/batch', { method: 'POST', body: JSON.stringify({ action, userIds: selected }) });
      if (r.failures.length) Message.warning(translate('platform.users.batchPartial', { ok: r.succeeded, failed: r.failures.length }));
      setSelected([]);
    }, 'common.saved');
    if (action === 'delete') confirmDanger(translate('platform.users.batchDeleteConfirm', { count: selected.length }), translate('platform.users.deleteHint'), translate('common.delete'), go);
    else go();
  };

  const remove = (u: UserRow) => confirmDanger(translate('platform.users.deleteConfirm', { name: u.username }), translate('platform.users.deleteHint'), translate('common.delete'),
    () => run(() => apiFetch(`/v1/system/users/${u.id}`, { method: 'DELETE' }), 'common.deleted'));
  const canDelete = (u: UserRow) => can('system.user:delete') && u.id !== me?.userId;
  // baseline "more": reset password, (unlock), divider, delete
  const moreMenu = (u: UserRow) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'reset') setResetting(u);
      if (key === 'unlock') run(() => apiFetch(`/v1/system/users/${u.id}/unlock`, { method: 'POST' }));
      if (key === 'delete') remove(u);
    }}>
      {can('system.user:update') && <Menu.Item key="reset">{translate('platform.users.resetPassword')}</Menu.Item>}
      {u.isLocked && can('system.user:update') && <Menu.Item key="unlock">{translate('platform.users.unlock')}</Menu.Item>}
      {canDelete(u) && <Menu.Item key="delete" className="ms-menu-danger-item"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
    </Menu>
  );

  const columns: TableColumnProps<UserRow>[] = [
    {
      title: translate('platform.users.username'), dataIndex: 'username', width: 160, ellipsis: true,
      render: (v, u) => <span>{v}{u.isLocked && <Tag size="small" color="orangered" style={{ marginLeft: 6 }}>{translate('platform.users.locked')}</Tag>}</span>,
    },
    { title: translate('platform.users.name'), dataIndex: 'name', width: 140, ellipsis: true, render: (v) => v || '-' },
    { title: translate('platform.users.email'), dataIndex: 'email', width: 180, ellipsis: true, render: (v) => v || '-' },
    { title: translate('platform.users.phone'), dataIndex: 'phone', width: 130, render: (v) => v || '-' },
    { title: translate('platform.users.organizations'), dataIndex: 'organizations', width: 170, render: (_: any, u) => <TagList items={u.organizations.map((o) => o.name)} /> },
    { title: translate('platform.users.systemGroups'), dataIndex: 'groups', width: 170, render: (_: any, u) => <TagList items={u.groups.map(groupName)} /> },
    {
      title: translate('common.status'), dataIndex: 'isActive', width: 90,
      render: (_: any, u) => (
        <Switch size="small" checked={u.isActive} disabled={!can('system.user:update') || u.id === me?.userId}
          onChange={() => run(() => apiFetch(`/v1/system/users/${u.id}/${u.isActive ? 'disable' : 'enable'}`, { method: 'POST' }))} />
      ),
    },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 130, fixed: 'right',
      // baseline: a disabled user only offers "Delete"; an enabled one "Edit" + more
      render: (_: any, u) => (!u.isActive ? (
        canDelete(u) ? <Button type="text" size="small" onClick={() => remove(u)} data-testid="user-delete">{translate('common.delete')}</Button> : null
      ) : (
        <Space size={0}>
          {can('system.user:update') && <Button type="text" size="small" onClick={() => setEditing(u)}>{translate('common.edit')}</Button>}
          {(can('system.user:update') || canDelete(u)) && (
            <Dropdown droplist={moreMenu(u)} trigger="click" position="br"><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>
          )}
        </Space>
      )),
    },
  ];

  const batchMenu = (
    <Menu onClickMenuItem={(key) => setBatchTarget(key as Target)}>
      <Menu.Item key="group">{translate('platform.users.batch.group')}</Menu.Item>
      {can('system.org:add_member') && <Menu.Item key="organization">{translate('platform.users.batch.organization')}</Menu.Item>}
      {can('system.org:add_member') && <Menu.Item key="project">{translate('platform.users.batch.project')}</Menu.Item>}
    </Menu>
  );

  return (
    <MsCard full>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8 }}>
        <Space size={12}>
          {can('system.user:add') && <Button type="primary" onClick={() => setEditing('new')}>{translate('platform.users.create')}</Button>}
          {can('system.user:invite') && <Button type="outline" onClick={() => setDialog('invite')} data-testid="user-invite">{translate('sys.invite.button')}</Button>}
          {can('system.user:import') && <Button type="outline" onClick={() => setDialog('import')} data-testid="user-import">{translate('sys.import.button')}</Button>}
        </Space>
        <Input.Search allowClear style={{ width: 280 }} placeholder={translate('platform.users.searchHint')} value={keyword} onChange={setKeyword} />
      </div>
      <Table<UserRow> rowKey="id" loading={rows === null} columns={columns} data={data} scroll={{ x: 1180 }} border={false}
        rowClassName={(u) => (u.isActive ? '' : 'ms-row-disabled')}
        rowSelection={can('system.user:update') ? { type: 'checkbox', selectedRowKeys: selected, onChange: (keys) => setSelected(keys as number[]), checkboxProps: (u) => ({ disabled: u.id === me?.userId }) } : undefined}
        pagination={{ pageSize: 10, showTotal: true, sizeCanChange: true }} noDataElement={translate('common.empty')} />
      {selected.length > 0 && (
        <div className="ms-batch-bar">
          <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
          <Dropdown droplist={batchMenu} trigger="click"><Button size="small">{translate('platform.users.batch.addTo')} <IconDown /></Button></Dropdown>
          <Button size="small" onClick={() => batch('enable')}>{translate('common.enable')}</Button>
          <Button size="small" onClick={() => batch('disable')}>{translate('common.disable')}</Button>
          {can('system.user:delete') && <Button size="small" status="danger" onClick={() => batch('delete')}>{translate('common.delete')}</Button>}
          <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
        </div>
      )}
      {editing && <UserModal row={editing === 'new' ? null : editing} groups={groups} onClose={() => setEditing(null)} onSaved={load} />}
      {resetting && <ResetPasswordModal row={resetting} onClose={() => setResetting(null)} onSaved={load} />}
      {dialog === 'invite' && <InviteModal groups={groups} onClose={() => setDialog(null)} onDone={load} />}
      {dialog === 'import' && <ImportUsersModal groups={groups} onClose={() => setDialog(null)} onDone={load} />}
      {batchTarget && <BatchAddModal target={batchTarget} userIds={selected} groups={groups} onClose={() => setBatchTarget(null)} onDone={() => { setSelected([]); load(); }} />}
    </MsCard>
  );
};
