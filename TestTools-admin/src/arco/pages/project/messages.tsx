import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert, Button, Card, Empty, Form, Input, Message, Modal, Radio, Select, Space, Spin, Switch, Table, TableColumnProps, Tabs, Tag, Tooltip,
} from '@arco-design/web-react';
import { IconDelete, IconEdit, IconLeft, IconPlus, IconSend } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, useRun } from '../common.tsx';
import { del, post, put, useMembers } from '../qa/qaCommon.tsx';

type Robot = {
  id: number; name: string; platform: string; webhook?: string; dingType?: string; appKey?: string; hasSecret: boolean; description?: string; enabled: boolean; builtin: boolean;
  createdBy?: string; createdAt: string; updatedBy?: string; updatedAt: string;
};
type RobotCfg = { robotId: number; enabled: boolean; useDefaultTemplate: boolean; title?: string; template?: string };
type EventCfg = { event: string; receivers: string[]; defaultTemplate: string; defaultSubject: string; robots: RobotCfg[] };
type Config = { robots: { id: number; name: string; platform: string }[]; groups: { type: string; tasks: { taskType: string; variables: string[]; events: EventCfg[] }[] }[] };

const PLATFORMS = ['WE_COM', 'DING_TALK', 'LARK', 'LARK_SUITE', 'CUSTOM'];
const ROLES = ['CREATE_USER', 'FOLLOW_PEOPLE', 'HANDLE_USER', 'OPERATOR'];
export const robotName = (r: { name: string; platform: string }, t: (k: string) => string) => (r.platform === 'IN_SITE' || r.platform === 'MAIL' ? t(`pm.msg.platforms.${r.platform}`) : r.name);

const MessageSettings = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const members = useMembers();
  const [cfg, setCfg] = useState<Config | null>(null);
  const load = useCallback(() => projectFetch<Config>('/message-tasks').then(setCfg).catch((e) => Message.error(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  const canEdit = tenant.can('project.message:update');
  type Row = { key: string; group: string; taskType: string; event: EventCfg; span: number; groupSpan: number };
  const rows = useMemo(() => {
    const out: Row[] = [];
    (cfg?.groups || []).forEach((g) => {
      let first = true;
      const groupCount = g.tasks.reduce((s, t) => s + t.events.length, 0);
      g.tasks.forEach((t) => t.events.forEach((e, i) => {
        out.push({ key: `${t.taskType}-${e.event}`, group: g.type, taskType: t.taskType, event: e, span: i === 0 ? t.events.length : 0, groupSpan: first ? groupCount : 0 });
        first = false;
      }));
    });
    return out;
  }, [cfg]);
  if (!cfg) return <Spin style={{ display: 'block', margin: 48 }} />;
  const receiverOptions = [
    ...ROLES.map((r) => ({ label: translate(`pm.msg.roles.${r}`), value: r })),
    ...members.map((m) => ({ label: m.name ? `${m.name} (${m.username})` : m.username, value: String(m.userId) })),
  ];
  const columns: TableColumnProps<Row>[] = [
    { title: translate('pm.msg.feature'), dataIndex: 'group', width: 120, render: (v, r) => ({ children: translate(`pm.msg.groups.${v}`), props: { rowSpan: r.groupSpan } }) as any },
    { title: translate('pm.msg.task'), dataIndex: 'taskType', width: 130, render: (v, r) => ({ children: translate(`pm.msg.tasks.${v}`), props: { rowSpan: r.span } }) as any },
    { title: translate('pm.msg.event'), dataIndex: 'event', width: 150, render: (_: any, r) => translate(`pm.msg.events.${r.event.event}`) },
    {
      title: translate('pm.msg.receivers'), dataIndex: 'receivers', width: 320,
      render: (_: any, r) => (
        <Select size="small" mode="multiple" maxTagCount={3} disabled={!canEdit} value={r.event.receivers} options={receiverOptions} placeholder={translate('pm.msg.receiverPlaceholder')}
          aria-label={`receivers-${r.key}`}
          onChange={(v) => run(() => put('/message-tasks/receivers', { taskType: r.taskType, event: r.event.event, receivers: v }), null)} />
      ),
    },
    ...cfg.robots.map((robot) => ({
      title: robotName(robot, translate), dataIndex: `robot-${robot.id}`, width: 150,
      render: (_: any, r: Row) => {
        const c = r.event.robots.find((x) => x.robotId === robot.id);
        return (
          <Space size={4}>
            <Switch size="small" checked={!!c?.enabled} disabled={!canEdit} aria-label={`enable-${r.key}-${robot.id}`}
              onChange={(on) => run(() => put('/message-tasks/enable', { taskType: r.taskType, event: r.event.event, robotId: robot.id, enabled: on }), null)} />
            {canEdit && (
              <Tooltip content={translate('pm.msg.editTemplate')} mini>
                <Button size="mini" type="text" icon={<IconEdit />} aria-label="edit-template"
                  onClick={() => navigate(`${tenant.basename}/project-management/messageManagementEdit?taskType=${r.taskType}&event=${r.event.event}&robotId=${robot.id}`)} />
              </Tooltip>
            )}
          </Space>
        );
      },
    })),
  ];
  return (
    <div data-testid="message-settings">
      <Table<Row> rowKey="key" columns={columns} data={rows} pagination={false} border={{ wrapper: true, cell: true }} scroll={{ x: 750 + cfg.robots.length * 150 }} />
    </div>
  );
};

const RobotModal = ({ robot, onClose, onSaved }: { robot: Robot | null; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const [form, setForm] = useState({
    name: robot?.name || '', platform: robot?.platform || 'WE_COM', webhook: robot?.webhook || '', dingType: robot?.dingType || 'CUSTOM', appKey: robot?.appKey || '', appSecret: '',
    description: robot?.description || '', enabled: robot?.enabled ?? true,
  });
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const run = useRun(onSaved);
  const builtin = robot?.builtin;
  return (
    <Modal visible title={translate(robot ? 'pm.msg.updateBot' : 'pm.msg.createBot')} style={{ width: 640 }} onCancel={onClose}
      onOk={async () => { if (await run(() => (robot ? put(`/message-robots/${robot.id}`, form) : post('/message-robots', form)))) onClose(); }}>
      <Form layout="vertical">
        {!builtin && (
          <Form.Item label={translate('pm.msg.platform')}>
            <Radio.Group type="button" value={form.platform} onChange={set('platform')}>
              {PLATFORMS.map((p) => <Radio key={p} value={p}>{translate(`pm.msg.platforms.${p}`)}</Radio>)}
            </Radio.Group>
          </Form.Item>
        )}
        {!builtin && <Form.Item label={translate('pm.msg.botName')} required><Input value={form.name} onChange={set('name')} maxLength={255} placeholder={translate('pm.msg.botNamePlaceholder')} /></Form.Item>}
        {!builtin && form.platform === 'DING_TALK' && (
          <Form.Item label={translate('pm.msg.dingType')}>
            <Radio.Group value={form.dingType} onChange={set('dingType')}>
              <Radio value="CUSTOM">{translate('pm.msg.dingCustom')}</Radio>
              <Radio value="ENTERPRISE">{translate('pm.msg.dingEnterprise')}</Radio>
            </Radio.Group>
          </Form.Item>
        )}
        {!builtin && form.platform === 'DING_TALK' && form.dingType === 'ENTERPRISE' && (
          <>
            <Form.Item label="AppKey" required><Input value={form.appKey} onChange={set('appKey')} /></Form.Item>
            <Form.Item label="AppSecret" extra={robot?.hasSecret ? translate('pm.msg.secretKept') : undefined}><Input.Password value={form.appSecret} onChange={set('appSecret')} autoComplete="new-password" /></Form.Item>
          </>
        )}
        {!builtin && (
          <Form.Item label="Webhook" required extra={form.platform === 'CUSTOM' ? translate('pm.msg.customHint') : translate('pm.msg.webhookHint', { type: translate(`pm.msg.platforms.${form.platform}`) })}>
            <Input value={form.webhook} onChange={set('webhook')} placeholder="https://" />
          </Form.Item>
        )}
        <Form.Item label={translate('common.description')}><Input.TextArea value={form.description} onChange={set('description')} maxLength={500} /></Form.Item>
      </Form>
    </Modal>
  );
};

const RobotList = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [robots, setRobots] = useState<Robot[] | null>(null);
  const [editing, setEditing] = useState<Robot | null | 'new'>(null);
  const load = useCallback(() => projectFetch<Robot[]>('/message-robots').then(setRobots).catch(() => setRobots([])), []);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);
  if (!robots) return <Spin style={{ display: 'block', margin: 48 }} />;
  return (
    <div data-testid="robot-list">
      {tenant.can('project.message:add') && <Button type="primary" icon={<IconPlus />} onClick={() => setEditing('new')} style={{ marginBottom: 16 }} data-testid="robot-add">{translate('pm.msg.createBot')}</Button>}
      <div className="ms-robot-grid">
        {robots.map((r) => (
          <Card key={r.id} className="ms-robot-card" size="small"
            title={<Space><Tag color={r.builtin ? 'arcoblue' : 'purple'}>{translate(`pm.msg.platforms.${r.platform}`)}</Tag><span>{robotName(r, translate)}</span></Space>}
            extra={(
              <Switch size="small" checked={r.enabled} disabled={!tenant.can('project.message:update')} aria-label={`robot-enable-${r.id}`}
                onChange={(on) => (on ? run(() => put(`/message-robots/${r.id}/enable`, { enabled: true }), 'pm.msg.enabled')
                  : Modal.confirm({ title: translate('pm.msg.disableTitle', { name: robotName(r, translate) }), content: translate('pm.msg.disableContent'), onOk: () => run(() => put(`/message-robots/${r.id}/enable`, { enabled: false }), 'pm.msg.disabled') }))} />
            )}>
            <div className="ms-robot-desc">{r.description || (r.builtin ? translate(`pm.msg.builtinDesc.${r.platform}`) : r.webhook)}</div>
            <div className="ms-robot-meta">{translate('pm.msg.updatedAt')} {formatDateTime(r.updatedAt)}</div>
            <Space size={0} style={{ marginTop: 8 }}>
              {tenant.can('project.message:update') && <Button type="text" size="small" onClick={() => setEditing(r)}>{translate('common.edit')}</Button>}
              {!r.builtin && tenant.can('project.message:update') && <Button type="text" size="small" icon={<IconSend />} onClick={() => run(() => post(`/message-robots/${r.id}/test`), 'pm.msg.testSent')}>{translate('pm.msg.test')}</Button>}
              {!r.builtin && tenant.can('project.message:delete') && (
                <Button type="text" size="small" status="danger" icon={<IconDelete />} onClick={() => Modal.confirm({
                  title: translate('pm.msg.deleteTitle', { name: r.name }), content: translate('pm.msg.deleteContent'), okButtonProps: { status: 'danger' },
                  onOk: () => run(() => del(`/message-robots/${r.id}`), 'common.deleted'),
                })}>{translate('common.delete')}</Button>
              )}
            </Space>
          </Card>
        ))}
      </div>
      {editing && <RobotModal robot={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
};

/** Project management › Message (baseline messageManagement): message settings + robot list. */
export const MessageManagementPage = () => {
  const translate = useTranslate();
  const [search, setSearch] = useSearchParams();
  const tab = search.get('tab') || 'config';
  return (
    <MsCard full>
      <Tabs activeTab={tab} onChange={(t) => setSearch({ tab: t }, { replace: true })}>
        <Tabs.TabPane key="config" title={translate('pm.msg.config')}><MessageSettings /></Tabs.TabPane>
        <Tabs.TabPane key="robots" title={translate('pm.msg.robots')}><RobotList /></Tabs.TabPane>
      </Tabs>
    </MsCard>
  );
};

/** Update template (baseline messageManagementEdit): variables on the left, title / content on the right, live preview. */
export const MessageTemplateEditPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const taskType = search.get('taskType') || '';
  const ev = search.get('event') || '';
  const robotId = Number(search.get('robotId'));
  const [cfg, setCfg] = useState<Config | null>(null);
  const [form, setForm] = useState<{ useDefaultTemplate: boolean; title: string; template: string } | null>(null);
  const area = useRef<any>(null);
  useEffect(() => { projectFetch<Config>('/message-tasks').then(setCfg).catch((e) => Message.error(e.message)); }, []);
  const task = cfg?.groups.flatMap((g) => g.tasks).find((t) => t.taskType === taskType);
  const event = task?.events.find((e) => e.event === ev);
  const robot = cfg?.robots.find((r) => r.id === robotId);
  useEffect(() => {
    if (!event) return;
    const c = event.robots.find((r) => r.robotId === robotId);
    setForm({ useDefaultTemplate: c?.useDefaultTemplate ?? true, title: c?.title || event.defaultSubject, template: c?.template || event.defaultTemplate });
  }, [event, robotId]);
  const run = useRun(() => navigate(`${tenant.basename}/project-management/messageManagement`));
  if (!cfg || !form) return <MsCard full><Spin style={{ display: 'block', margin: 48 }} /></MsCard>;
  if (!task || !event || !robot) return <MsCard full><Empty /></MsCard>;
  const sample: Record<string, string> = { OPERATOR: tenant.me?.name || tenant.me?.username || 'admin', name: translate('pm.msg.sampleName'), num: '100001', createUser: 'admin', updateTime: formatDateTime(new Date().toISOString()) };
  const preview = (text: string) => text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, k) => sample[k] ?? `[${translate(`pm.msg.vars.${k}`)}]`);
  const insert = (v: string) => {
    if (form.useDefaultTemplate) return;
    const el: HTMLTextAreaElement | undefined = area.current?.dom;
    const s = el?.selectionStart ?? form.template.length; const e = el?.selectionEnd ?? form.template.length;
    setForm({ ...form, template: `${form.template.slice(0, s)}\${${v}}${form.template.slice(e)}` });
  };
  return (
    <MsCard full title={(
      <Space>
        <Button size="mini" shape="circle" icon={<IconLeft />} onClick={() => navigate(-1)} aria-label="back" />
        {translate('pm.msg.editTemplate')}
        <Tag>{translate(`pm.msg.tasks.${taskType}`)} · {translate(`pm.msg.events.${ev}`)}</Tag>
        <Tag color="purple">{robotName(robot, translate)}</Tag>
      </Space>
    )}>
      <div className="ms-msg-edit" data-testid="message-template-edit">
        <div className="ms-msg-vars">
          <div className="ms-section-title">{translate('pm.msg.variables')}</div>
          {task.variables.map((v) => (
            <div key={v} className="ms-msg-var" role="button" tabIndex={0} onClick={() => insert(v)}>
              <span>{translate(`pm.msg.vars.${v}`)}</span><code>{`\${${v}}`}</code>
            </div>
          ))}
        </div>
        <div style={{ flex: 1 }}>
          <Radio.Group value={form.useDefaultTemplate ? 'default' : 'custom'} onChange={(v) => setForm({ ...form, useDefaultTemplate: v === 'default' })} style={{ marginBottom: 12 }}>
            <Radio value="default">{translate('pm.msg.useDefault')}</Radio>
            <Radio value="custom">{translate('pm.msg.useCustom')}</Radio>
          </Radio.Group>
          {robot.platform === 'MAIL' && (
            <Form.Item label={translate('pm.msg.subject')} layout="vertical">
              <Input value={form.useDefaultTemplate ? event.defaultSubject : form.title} disabled={form.useDefaultTemplate} maxLength={64} showWordLimit onChange={(v) => setForm({ ...form, title: v })} />
            </Form.Item>
          )}
          <Form.Item label={translate('pm.msg.content')} layout="vertical" extra={translate('pm.msg.contentHint')}>
            <Input.TextArea ref={area} value={form.useDefaultTemplate ? event.defaultTemplate : form.template} disabled={form.useDefaultTemplate} maxLength={500} showWordLimit
              autoSize={{ minRows: 6 }} onChange={(v) => setForm({ ...form, template: v })} data-testid="template-content" />
          </Form.Item>
          <div className="ms-section-title">{translate('pm.msg.preview')}</div>
          <Alert type="info" content={<div>{robot.platform === 'MAIL' && <b>{preview(form.useDefaultTemplate ? event.defaultSubject : form.title)}<br /></b>}{preview(form.useDefaultTemplate ? event.defaultTemplate : form.template)}</div>} data-testid="template-preview" />
          <div className="ms-page-footer">
            <Button onClick={() => navigate(-1)}>{translate('common.cancel')}</Button>
            <Button type="primary" onClick={() => run(() => put('/message-tasks/template', { taskType, event: ev, robotId, useDefaultTemplate: form.useDefaultTemplate, title: form.title, template: form.template }), 'pm.msg.templateSaved')}>{translate('common.save')}</Button>
          </div>
        </div>
      </div>
    </MsCard>
  );
};
