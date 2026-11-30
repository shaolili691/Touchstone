import React, { useCallback, useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Checkbox, Descriptions, Form, Input, InputNumber, Menu, Message, Modal, Radio, Select, Space, Switch, Table, Tabs, Tag, Tooltip } from '@arco-design/web-react';
import { IconCheckCircleFill, IconEdit, IconMinusCircleFill, IconQuestionCircle } from '@arco-design/web-react/icon';
import { apiFetch } from '../../services/api.ts';
import { useTenant } from '../../context/TenantContext.tsx';
import { formatDateTime, locales } from '../../i18n/index.ts';
import { Loading, MsCard, StateTag, useRun } from './common.tsx';
import { MembersTable } from './members.tsx';
import { ProjectUserGroupsPanel } from './userGroups.tsx';
import { MODULES } from './orgProject.tsx';
import { PageSettingsTab } from './systemPageSettings.tsx';

/* ---------------- 组织设置 › 成员 ---------------- */

export const OrganizationMemberPage = () => {
  const tenant = useTenant();
  return <MsCard full>{tenant.organizationId ? <MembersTable key={tenant.organizationId} kind="organizations" id={tenant.organizationId} onChanged={tenant.reload} /> : null}</MsCard>;
};

/* ---------------- 项目管理 › 项目与权限 ---------------- */

const ProjectBasicInfo = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [project, setProject] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', enabledModules: MODULES });
  const editable = tenant.can('project.info:update');

  const load = useCallback(async () => {
    if (!tenant.projectId) return;
    try {
      const { project: p } = await apiFetch<any>(`/v1/projects/${tenant.projectId}`);
      setProject(p); setForm({ name: p.name, description: p.description || '', enabledModules: p.enabledModules });
    } catch (e: any) { Message.error(e.message); }
  }, [tenant.projectId]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(() => { load(); tenant.reload(); });

  if (!project) return <Loading />;
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <span style={{ fontSize: 16, fontWeight: 500 }}>{translate('platform.projectInfo.basicInfo')}</span>
        {editable && <Button type="outline" icon={<IconEdit />} onClick={() => setEditing(true)}>{translate('common.edit')}</Button>}
      </div>
      <div style={{ padding: 16, borderRadius: 'var(--border-radius-medium)', background: 'var(--color-text-n9)', marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 500 }}>{project.name}<StateTag row={project} /></div>
        <div style={{ color: 'var(--color-text-3)', marginTop: 4 }}>{project.description || translate('platform.projectInfo.noDescription')}</div>
      </div>
      <Descriptions column={1} labelStyle={{ width: 140, color: 'var(--color-text-3)' }} data={[
        { label: translate('platform.projects.organization'), value: project.organizationName },
        { label: translate('platform.projects.modules'), value: <Space wrap>{project.enabledModules.map((m: string) => <Tag key={m} className="ms-tag-gray">{translate(`enum.module.${m}`)}</Tag>)}</Space> },
        { label: translate('platform.projects.admins'), value: project.admins.map((a: any) => a.username).join(', ') || '-' },
        { label: translate('platform.projects.memberCount'), value: project.memberCount },
        { label: translate('common.createdBy'), value: project.createdBy || '-' },
        { label: translate('common.createdAt'), value: formatDateTime(project.createdAt) },
      ]} />
      {editing && (
        <Modal visible title={translate('platform.projects.edit')} onCancel={() => setEditing(false)} okButtonProps={{ disabled: !form.name.trim() }}
          onOk={async () => {
            if (await run(() => apiFetch(`/v1/projects/${tenant.projectId}`, { method: 'PUT', body: JSON.stringify({ ...form, enabled: project.enabled }) }))) setEditing(false);
          }}>
          <Form layout="vertical">
            <Form.Item label={translate('platform.projects.name')} required><Input maxLength={100} value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} /></Form.Item>
            <Form.Item label={translate('common.description')}><Input.TextArea value={form.description} autoSize={{ minRows: 2 }} onChange={(v) => setForm((f) => ({ ...f, description: v }))} /></Form.Item>
            <Form.Item label={translate('platform.projects.modules')} extra={translate('platform.projectInfo.modulesHint')}>
              <Checkbox.Group value={form.enabledModules} onChange={(v) => setForm((f) => ({ ...f, enabledModules: v }))} options={MODULES.map((m) => ({ label: translate(`enum.module.${m}`), value: m }))} />
            </Form.Item>
          </Form>
        </Modal>
      )}
    </div>
  );
};

/* ---------------- 项目管理 › 应用设置（基线"菜单管理"）---------------- */

type MenuRow = { key: string; kind: 'module' | 'setting'; module: string; setting?: string; children?: MenuRow[] };

/** Module switches and the per-module settings that the backend actually applies. */
const MENU_ROWS: { module: string; settings: string[] }[] = [
  { module: 'workbench', settings: [] },
  { module: 'plan', settings: ['TEST_PLAN_CLEAN_REPORT', 'TEST_PLAN_SHARE_REPORT'] },
  { module: 'case', settings: ['CASE_RE_REVIEW'] },
  { module: 'api', settings: ['API_URL_REPEATABLE', 'API_SYNC_CASE', 'API_CLEAN_REPORT'] },
  { module: 'bug', settings: [] },
];
const SWITCH_SETTINGS = ['CASE_RE_REVIEW', 'API_URL_REPEATABLE', 'API_SYNC_CASE'];

const DurationInput = ({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (v: string) => void }) => {
  const translate = useTranslate();
  const m = /^(\d+)([HDMY])$/i.exec(value || '');
  const [num, setNum] = useState<number>(m ? Number(m[1]) : 3);
  const [unit, setUnit] = useState<string>(m ? m[2].toUpperCase() : 'M');
  useEffect(() => { const x = /^(\d+)([HDMY])$/i.exec(value || ''); if (x) { setNum(Number(x[1])); setUnit(x[2].toUpperCase()); } }, [value]);
  return (
    <Space size={4}>
      <InputNumber disabled={disabled} min={1} max={9999} style={{ width: 100 }} value={num} onChange={(v) => setNum(v || 1)} onBlur={() => onChange(`${num}${unit}`)} />
      <Select disabled={disabled} style={{ width: 90 }} value={unit} onChange={(u) => { setUnit(u); onChange(`${num}${u}`); }}>
        {['H', 'D', 'M', 'Y'].map((u) => <Select.Option key={u} value={u}>{translate(`platform.menuSetting.unit.${u}`)}</Select.Option>)}
      </Select>
    </Space>
  );
};

const MenuManagement = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [data, setData] = useState<{ modules: { key: string; enabled: boolean }[]; settings: Record<string, string> } | null>(null);
  const editable = tenant.can('project.application:update');
  const load = useCallback(async () => {
    try { setData(await apiFetch(`/v1/projects/${tenant.projectId}/application-settings`)); } catch (e: any) { Message.error(e.message); }
  }, [tenant.projectId]);
  useEffect(() => { load(); }, [load]);
  const save = async (body: any, reloadNav = false) => {
    try {
      setData(await apiFetch(`/v1/projects/${tenant.projectId}/application-settings`, { method: 'PUT', body: JSON.stringify(body) }));
      Message.success(translate('common.saved'));
      if (reloadNav) tenant.reload();
    } catch (e: any) { Message.error(e.message); }
  };
  if (!data) return <Loading />;
  const enabled = (m: string) => !!data.modules.find((x) => x.key === m)?.enabled;
  const rows: MenuRow[] = MENU_ROWS.map((r) => ({
    key: r.module, kind: 'module', module: r.module,
    children: r.settings.length ? r.settings.map((s) => ({ key: s, kind: 'setting', module: r.module, setting: s })) : undefined,
  }));
  return (
    <div>
      <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 8 }}>{translate('platform.menuSetting.title')}</div>
      <div style={{ color: 'var(--color-text-3)', marginBottom: 16 }}>{translate('platform.menuSetting.tip')}</div>
      <Table rowKey="key" data={rows} pagination={false} border={false} defaultExpandAllRows
        columns={[
          {
            title: translate('platform.menuSetting.name'), dataIndex: 'key', width: 260,
            render: (_v, r: MenuRow) => (r.kind === 'module' ? <b>{translate(`enum.module.${r.module}`)}</b> : translate(`platform.menuSetting.items.${r.setting}.label`)),
          },
          {
            title: translate('platform.menuSetting.description'), dataIndex: 'description',
            render: (_v, r: MenuRow) => {
              if (r.kind === 'module') return <span style={{ color: 'var(--color-text-3)' }}>{translate(`platform.menuSetting.modules.${r.module}`)}</span>;
              if (SWITCH_SETTINGS.includes(r.setting!)) return <span style={{ color: 'var(--color-text-3)' }}>{translate(`platform.menuSetting.items.${r.setting}.help`)}</span>;
              return (
                <Space>
                  <DurationInput disabled={!editable || !enabled(r.module)} value={data.settings[r.setting!]} onChange={(v) => { if (v !== data.settings[r.setting!]) save({ settings: { [r.setting!]: v } }); }} />
                  <span style={{ color: 'var(--color-text-4)' }}>{translate(`platform.menuSetting.items.${r.setting}.help`)}</span>
                </Space>
              );
            },
          },
          {
            title: translate('platform.menuSetting.status'), dataIndex: 'status', width: 120,
            render: (_v, r: MenuRow) => {
              if (r.kind === 'module') return <Switch size="small" disabled={!editable} checked={enabled(r.module)} onChange={(on) => save({ modules: { [r.module]: on } }, true)} />;
              if (SWITCH_SETTINGS.includes(r.setting!)) {
                return <Switch size="small" disabled={!editable || !enabled(r.module)} checked={data.settings[r.setting!] === 'true'} onChange={(on) => save({ settings: { [r.setting!]: String(on) } })} />;
              }
              return null;
            },
          },
        ]} />
    </div>
  );
};

const PERMISSION_SECTIONS = [
  { key: 'basicInfo', permission: 'project.info:read', group: 'project' },
  { key: 'menuManagement', permission: 'project.application:read', group: 'project' },
  { key: 'member', permission: 'project.member:read', group: 'memberPermission' },
  { key: 'userGroup', permission: 'project.group:read', group: 'memberPermission' },
];
const SECTION_GROUPS = ['project', 'memberPermission'];

export const ProjectPermissionPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { sub } = useParams();
  const sections = PERMISSION_SECTIONS.filter((s) => tenant.can(s.permission));
  const current = sections.find((s) => s.key === sub) || sections[0];
  if (!current) return null;
  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        <div className="ms-split-left" style={{ width: 200, padding: '16px 8px' }}>
          <div style={{ padding: '0 8px 8px', fontWeight: 500 }}>{translate('menu.projectPermission')}</div>
          <Menu selectedKeys={[current.key]} onClickMenuItem={(key) => navigate(`${tenant.basename}/project-management/permission/${key}`)} style={{ width: '100%' }}>
            {SECTION_GROUPS.filter((g) => sections.some((s) => s.group === g)).map((g) => (
              <Menu.ItemGroup key={g} title={translate(`platform.projectInfo.menuGroups.${g}`)}>
                {sections.filter((s) => s.group === g).map((s) => <Menu.Item key={s.key}>{translate(`platform.projectInfo.sections.${s.key}`)}</Menu.Item>)}
              </Menu.ItemGroup>
            ))}
          </Menu>
        </div>
        <div className="ms-split-right">
          {current.key === 'basicInfo' && <ProjectBasicInfo key={tenant.projectId} />}
          {current.key === 'menuManagement' && <MenuManagement key={tenant.projectId} />}
          {current.key === 'member' && <MembersTable key={tenant.projectId} kind="projects" id={tenant.projectId} onChanged={tenant.reload} />}
          {current.key === 'userGroup' && <ProjectUserGroupsPanel key={tenant.projectId} />}
        </div>
      </div>
    </MsCard>
  );
};

/* ---------------- 系统设置 › 系统参数（基线：参数配置卡片 + 基础设置 / 数据清理页签） ---------------- */

type Parameter = { id: number; name: string; value: string; description?: string };
type ParamDef = { name: string; key: string; kind: 'locale' | 'choice' | 'number'; choices?: { value: string; label: string }[] };

/** Password policy (our addition to the baseline's basic settings). */
const PASSWORD_PARAMS: ParamDef[] = [
  { name: 'Password Complexity', key: 'passwordComplexity', kind: 'choice', choices: [{ value: 'weak', label: 'platform.parameters.weak' }, { value: 'strong', label: 'platform.parameters.strong' }] },
  { name: 'Password Length', key: 'passwordLength', kind: 'number' },
  { name: 'Password Cycle', key: 'passwordCycle', kind: 'number' },
  { name: 'Password Verify', key: 'passwordVerify', kind: 'choice', choices: [{ value: 'yes', label: 'ra.boolean.true' }, { value: 'no', label: 'ra.boolean.false' }] },
  { name: 'Password Retry', key: 'passwordRetry', kind: 'number' },
];

/** Section title with the baseline's purple bar. */
const BarTitle = ({ children }: { children: React.ReactNode }) => <span className="ms-bar-title">{children}</span>;

/** Label / value pairs in the baseline's description layout. */
const Pairs = ({ items, column = 2 }: { items: { label: string; value: React.ReactNode }[]; column?: number }) => (
  <div className="ms-desc" style={{ gridTemplateColumns: `repeat(${column}, minmax(0, 1fr))` }}>
    {items.map((it) => (
      <div key={it.label} className="ms-desc-item">
        <span className="ms-desc-label" title={it.label}>{it.label}</span>
        <span className="ms-desc-value">{it.value === '' || it.value == null ? '-' : it.value}</span>
      </div>
    ))}
  </div>
);

const OnOff = ({ on }: { on: boolean }) => {
  const translate = useTranslate();
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {on ? <IconCheckCircleFill style={{ color: 'rgb(var(--success-6))' }} /> : <IconMinusCircleFill style={{ color: 'var(--color-text-4)' }} />}
      {translate(on ? 'sys.param.open' : 'sys.param.close')}
    </span>
  );
};

const useParams2 = () => {
  const [rows, setRows] = useState<Parameter[] | null>(null);
  const load = useCallback(async () => {
    try { setRows(await apiFetch<Parameter[]>('/systemConf')); } catch (e: any) { setRows([]); Message.error(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const byName = (name: string) => rows?.find((r) => r.name === name);
  /** Saves several parameters (only changed ones). */
  const save = async (values: Record<string, string>) => {
    for (const [name, value] of Object.entries(values)) {
      const p = byName(name);
      if (p && p.value !== value) await apiFetch(`/systemConf/${p.id}`, { method: 'PUT', body: JSON.stringify({ ...p, value }) });
    }
  };
  return { rows, load, byName, save };
};

const BaseInfoCard = ({ params, editable }: { params: ReturnType<typeof useParams2>; editable: boolean }) => {
  const translate = useTranslate();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ url: '', locale: '' });
  const run = useRun(params.load);
  const url = params.byName('base.url')?.value || '';
  const locale = params.byName('default_locale')?.value || '';
  const urlError = draft.url.trim() && !/^https?:\/\/\S+$/.test(draft.url.trim()) ? translate('sys.param.siteUrlInvalid') : '';
  return (
    <MsCard title={<BarTitle>{translate('sys.param.baseInfo')}</BarTitle>}
      extra={editable && <Button type="outline" size="small" data-testid="base-update" onClick={() => { setDraft({ url, locale }); setEditing(true); }}>{translate('sys.param.update')}</Button>}>
      <Pairs column={1} items={[
        { label: translate('sys.param.siteUrl'), value: url },
        { label: translate('platform.parameters.items.defaultLocale.label'), value: locales.find((l) => l.code === locale)?.name || locale },
      ]} />
      {editing && (
        <Modal visible title={translate('sys.param.baseInfoUpdate')} onCancel={() => setEditing(false)} okButtonProps={{ disabled: !!urlError }}
          onOk={async () => { if (await run(() => params.save({ 'base.url': draft.url.trim(), default_locale: draft.locale }))) setEditing(false); }}>
          <Form layout="vertical">
            <Form.Item label={translate('sys.param.siteUrl')} extra={urlError || translate('sys.param.siteUrlTip', { url: window.location.origin })} validateStatus={urlError ? 'error' : undefined}>
              <Input autoFocus value={draft.url} placeholder={translate('sys.param.siteUrlPlaceholder')} onChange={(v) => setDraft((d) => ({ ...d, url: v }))} data-testid="site-url" />
            </Form.Item>
            <Form.Item label={translate('platform.parameters.items.defaultLocale.label')} extra={translate('platform.parameters.items.defaultLocale.help')}>
              <Select value={draft.locale} onChange={(v) => setDraft((d) => ({ ...d, locale: v }))}>
                {locales.map((l) => <Select.Option key={l.code} value={l.code}>{l.name}</Select.Option>)}
              </Select>
            </Form.Item>
          </Form>
        </Modal>
      )}
    </MsCard>
  );
};

type MailSettings = { host?: string; port?: number; account?: string; from?: string; ssl?: boolean; tls?: boolean; recipient?: string; hasPassword?: boolean };

/** 邮件设置（SMTP）：邀请、消息通知的邮件都用它发。密码只写。 */
const MailSettingsCard = ({ editable }: { editable: boolean }) => {
  const translate = useTranslate();
  const [data, setData] = useState<MailSettings | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ host: '', port: 25, account: '', password: '', from: '', ssl: false, tls: false, recipient: '' });
  const [testing, setTesting] = useState(false);
  const load = useCallback(() => apiFetch<MailSettings>('/v1/system/mail').then(setData).catch(() => setData({})), []);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const test = async (body: any) => {
    setTesting(true);
    try { await apiFetch('/v1/system/mail/test', { method: 'POST', body: JSON.stringify(body) }); Message.success(translate('pm.mail.testSent')); } catch (e: any) { Message.error(e.message); } finally { setTesting(false); }
  };
  const configured = !!data?.host;
  return (
    <MsCard title={<BarTitle>{translate('sys.param.mail')}</BarTitle>} extra={editable && (
      <Button type="outline" size="small" data-testid="mail-edit" onClick={() => {
        setForm({ host: data?.host || '', port: data?.port || 25, account: data?.account || '', password: '', from: data?.from || '', ssl: !!data?.ssl, tls: !!data?.tls, recipient: data?.recipient || '' });
        setEditing(true);
      }}>{translate('sys.param.update')}</Button>
    )}>
      <Pairs items={[
        { label: translate('pm.mail.host'), value: data?.host }, { label: translate('pm.mail.port'), value: configured ? data?.port : '' },
        { label: translate('pm.mail.account'), value: data?.account }, { label: translate('pm.mail.password'), value: data?.hasPassword ? '******' : '' },
        { label: translate('sys.param.from'), value: data?.from }, { label: translate('sys.param.recipient'), value: data?.recipient },
        { label: 'SSL', value: <OnOff on={!!data?.ssl} /> }, { label: 'TLS', value: <OnOff on={!!data?.tls} /> },
      ]} />
      {configured && editable && (
        <Button type="outline" size="mini" className="ms-btn-outline-secondary" style={{ marginTop: 16 }} loading={testing} disabled={!data?.recipient}
          onClick={() => test({ ...data, password: '' })}>{translate('sys.param.testConnection')}</Button>
      )}
      {editing && (
        <Modal visible title={translate('sys.param.mailUpdate')} style={{ width: 640 }} onCancel={() => setEditing(false)}
          footer={(
            <Space>
              <Button loading={testing} disabled={!form.host.trim() || !form.recipient.trim()} onClick={() => test(form)}>{translate('sys.param.testConnection')}</Button>
              <Button onClick={() => setEditing(false)}>{translate('common.cancel')}</Button>
              <Button type="primary" disabled={!form.host.trim() || !form.port} onClick={async () => { if (await run(() => apiFetch('/v1/system/mail', { method: 'PUT', body: JSON.stringify(form) }))) setEditing(false); }}>{translate('common.save')}</Button>
            </Space>
          )}>
          <Form layout="vertical">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
              <Form.Item label={translate('pm.mail.host')} required><Input value={form.host} onChange={set('host')} placeholder="smtp.example.com" /></Form.Item>
              <Form.Item label={translate('pm.mail.port')} required><InputNumber min={1} max={65535} value={form.port} onChange={set('port')} /></Form.Item>
            </div>
            <Space size={32} style={{ marginBottom: 16 }}>
              <Tooltip content={translate('sys.param.sslTip')}><Checkbox checked={form.ssl} onChange={set('ssl')}>SSL</Checkbox></Tooltip>
              <Tooltip content={translate('sys.param.tlsTip')}><Checkbox checked={form.tls} onChange={set('tls')}>TLS</Checkbox></Tooltip>
            </Space>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
              <Form.Item label={translate('pm.mail.account')}><Input value={form.account} onChange={set('account')} /></Form.Item>
              <Form.Item label={translate('pm.mail.password')} extra={data?.hasPassword ? translate('pm.mail.passwordKept') : undefined}><Input.Password value={form.password} onChange={set('password')} autoComplete="new-password" /></Form.Item>
            </div>
            <Form.Item label={translate('sys.param.from')} extra={translate('sys.param.fromTip')}><Input value={form.from} onChange={set('from')} placeholder="noreply@example.com" /></Form.Item>
            <Form.Item label={translate('sys.param.recipient')} extra={translate('pm.mail.recipientHint')}><Input value={form.recipient} onChange={set('recipient')} placeholder="me@example.com" /></Form.Item>
          </Form>
        </Modal>
      )}
    </MsCard>
  );
};

const FileLimitCard = ({ params, editable }: { params: ReturnType<typeof useParams2>; editable: boolean }) => {
  const translate = useTranslate();
  const saved = Number(params.byName('upload.max_mb')?.value ?? 50);
  const [value, setValue] = useState<number>(saved);
  useEffect(() => setValue(saved), [saved]);
  const run = useRun(params.load);
  const commit = (v: number) => { if (v !== saved) run(() => params.save({ 'upload.max_mb': String(v) }), 'common.saved'); };
  return (
    <MsCard title={<BarTitle>{translate('sys.param.fileLimit')}<span style={{ color: 'var(--color-text-4)', fontWeight: 400 }}>(M)</span></BarTitle>}>
      <InputNumber mode="button" min={0} max={1024} precision={0} style={{ width: 160 }} disabled={!editable} value={value} data-testid="file-limit"
        onChange={(v) => setValue(v ?? 0)} onBlur={() => commit(value)} />
      <div style={{ color: 'var(--color-text-4)', marginTop: 8 }}>{translate('sys.param.fileLimitTip')}</div>
    </MsCard>
  );
};

const PasswordPolicyCard = ({ params, editable }: { params: ReturnType<typeof useParams2>; editable: boolean }) => {
  const translate = useTranslate();
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const run = useRun(params.load);
  const display = (d: ParamDef, value?: string) => {
    if (value == null) return '';
    if (d.kind === 'choice') return translate(d.choices!.find((c) => c.value === value)?.label || value);
    return value;
  };
  const defs = PASSWORD_PARAMS.filter((d) => params.byName(d.name));
  return (
    <MsCard title={<BarTitle>{translate('platform.parameters.groups.password')}</BarTitle>}
      extra={editable && <Button type="outline" size="small" onClick={() => setDraft(Object.fromEntries(defs.map((d) => [d.name, params.byName(d.name)?.value ?? ''])))}>{translate('sys.param.update')}</Button>}>
      <Pairs items={defs.map((d) => ({ label: translate(`platform.parameters.items.${d.key}.label`), value: display(d, params.byName(d.name)?.value) }))} />
      {draft && (
        <Modal visible title={translate('platform.parameters.groups.password')} onCancel={() => setDraft(null)} style={{ width: 600 }}
          onOk={async () => { if (await run(() => params.save(draft))) setDraft(null); }}>
          <Form layout="vertical">
            {defs.map((d) => (
              <Form.Item key={d.name} label={translate(`platform.parameters.items.${d.key}.label`)} extra={translate(`platform.parameters.items.${d.key}.help`)}>
                {d.kind === 'choice' ? (
                  <Select value={draft[d.name]} onChange={(v) => setDraft((x) => ({ ...x!, [d.name]: v }))}>
                    {d.choices!.map((c) => <Select.Option key={c.value} value={c.value}>{translate(c.label)}</Select.Option>)}
                  </Select>
                ) : (
                  <InputNumber min={0} max={10000} value={Number(draft[d.name]) || 0} onChange={(v) => setDraft((x) => ({ ...x!, [d.name]: String(v ?? 0) }))} />
                )}
              </Form.Item>
            ))}
          </Form>
        </Modal>
      )}
    </MsCard>
  );
};

/** 数据清理（基线 memoryCleanup）：日志保留时间、变更历史保留数量；修改即保存，每天 00:00 执行。 */
const CleanupCard = ({ params, editable }: { params: ReturnType<typeof useParams2>; editable: boolean }) => {
  const translate = useTranslate();
  const [kind, setKind] = useState<'log' | 'history'>('log');
  const keep = params.byName('cleanup.log_keep')?.value || '6M';
  const m = /^(\d+)([DMY])$/.exec(keep);
  const [num, setNum] = useState<number>(m ? Number(m[1]) : 6);
  const [unit, setUnit] = useState<string>(m ? m[2] : 'M');
  const savedCount = Number(params.byName('cleanup.history_count')?.value ?? 10);
  const [count, setCount] = useState<number>(savedCount);
  useEffect(() => { const x = /^(\d+)([DMY])$/.exec(keep); if (x) { setNum(Number(x[1])); setUnit(x[2]); } }, [keep]);
  useEffect(() => setCount(savedCount), [savedCount]);
  const run = useRun(params.load);
  const saveKeep = (n: number, u: string) => { const v = `${Math.max(1, n || 1)}${u}`; if (v !== keep) run(() => params.save({ 'cleanup.log_keep': v }), 'sys.param.cleanupSaved'); };
  return (
    <MsCard title={translate('sys.param.cleanup')}>
      <Radio.Group type="button" value={kind} onChange={setKind} data-testid="cleanup-kind">
        <Radio value="log">{translate('sys.param.cleanupLog')}</Radio>
        <Radio value="history">{translate('sys.param.cleanupHistory')}</Radio>
      </Radio.Group>
      {kind === 'log' ? (
        <div style={{ marginTop: 16 }}>
          <div className="ms-field-label">{translate('sys.param.keepTime')}
            <Tooltip content={translate('sys.param.keepTimeTip')}><IconQuestionCircle style={{ marginLeft: 4, color: 'var(--color-text-4)' }} /></Tooltip>
          </div>
          <Space size={0}>
            <InputNumber min={1} max={9999} precision={0} style={{ width: 130 }} disabled={!editable} value={num} onChange={(v) => setNum(v ?? 1)} onBlur={() => saveKeep(num, unit)} data-testid="keep-number" />
            <Select style={{ width: 80 }} disabled={!editable} value={unit} onChange={(u) => { setUnit(u); saveKeep(num, u); }} data-testid="keep-unit">
              {['D', 'M', 'Y'].map((u) => <Select.Option key={u} value={u}>{translate(`sys.param.unit.${u}`)}</Select.Option>)}
            </Select>
          </Space>
        </div>
      ) : (
        <div style={{ marginTop: 16 }}>
          <div className="ms-field-label">{translate('sys.param.saveCount')}
            <Tooltip content={<><div>{translate('sys.param.saveCountTip')}</div><div>{translate('sys.param.numberTip')}</div></>}><IconQuestionCircle style={{ marginLeft: 4, color: 'var(--color-text-4)' }} /></Tooltip>
          </div>
          <InputNumber min={0} max={100000} precision={0} style={{ width: 130 }} disabled={!editable} value={count} onChange={(v) => setCount(v ?? 0)}
            onBlur={() => { if (count !== savedCount) run(() => params.save({ 'cleanup.history_count': String(count) }), 'sys.param.cleanupSaved'); }} data-testid="history-count" />
        </div>
      )}
    </MsCard>
  );
};

export const SystemParameterPage = () => {
  const translate = useTranslate();
  const { can } = useTenant();
  const [tab, setTab] = useState('base');
  const params = useParams2();
  const editable = can('system.parameter:update');
  return (
    <>
      <MsCard className="ms-param-head" bodyStyle={{ padding: 0 }}>
        <div className="ms-param-head-title">{translate('sys.param.title')}</div>
        <Tabs activeTab={tab} onChange={setTab} className="ms-param-tabs">
          <Tabs.TabPane key="base" title={translate('sys.param.tabBase')} />
          <Tabs.TabPane key="cleanup" title={translate('sys.param.tabCleanup')} />
          <Tabs.TabPane key="page" title={translate('sys.param.tabPage')} />
        </Tabs>
      </MsCard>
      {params.rows === null ? <MsCard><Loading /></MsCard> : tab === 'base' ? (
        <>
          <BaseInfoCard params={params} editable={editable} />
          <MailSettingsCard editable={editable} />
          <FileLimitCard params={params} editable={editable} />
          <PasswordPolicyCard params={params} editable={editable} />
        </>
      ) : tab === 'page' ? <PageSettingsTab editable={editable} /> : <CleanupCard params={params} editable={editable} />}
    </>
  );
};
