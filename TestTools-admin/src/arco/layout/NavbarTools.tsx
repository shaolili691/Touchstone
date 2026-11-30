import React, { useCallback, useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Badge, Button, Drawer, Dropdown, Empty, Menu, Modal, Space, Spin, Table, Tooltip } from '@arco-design/web-react';
import {
  IconCheck, IconMoonFill, IconNotification, IconQuestionCircle, IconSchedule, IconSunFill, IconDesktop,
} from '@arco-design/web-react/icon';
import { API_URL, apiFetch } from '../../services/api.ts';
import { useTenantOptional } from '../../context/TenantContext.tsx';
import { formatDateTime } from '../../i18n/index.ts';

/* Small icon buttons on the right of the top bar (baseline: theme, message centre, task centre, help, language). */

const THEME_KEY = 'ms.theme';
export type ThemeMode = 'light' | 'dark' | 'system';

const systemDark = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
export const applyTheme = (mode: ThemeMode) => {
  const dark = mode === 'dark' || (mode === 'system' && systemDark());
  if (dark) document.body.setAttribute('arco-theme', 'dark'); else document.body.removeAttribute('arco-theme');
};
export const storedTheme = (): ThemeMode => {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'dark' || v === 'system' ? v : 'light'; } catch { return 'light'; }
};
// apply before the first paint of the shell
if (typeof document !== 'undefined') applyTheme(storedTheme());

const IconButton = ({ title, icon, onClick, badge }: { title: string; icon: React.ReactNode; onClick?: () => void; badge?: number }) => (
  <Tooltip content={title} position="br" mini>
    <Badge count={badge || 0} dot={false} maxCount={99} offset={[-2, 2]}>
      <Button type="secondary" icon={icon} aria-label={title} onClick={onClick} />
    </Badge>
  </Tooltip>
);

export const ThemeButton = () => {
  const translate = useTranslate();
  const [mode, setMode] = useState<ThemeMode>(storedTheme());
  useEffect(() => {
    applyTheme(mode);
    if (mode !== 'system' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme('system');
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [mode]);
  const icons: Record<ThemeMode, React.ReactNode> = { light: <IconSunFill />, dark: <IconMoonFill />, system: <IconDesktop /> };
  return (
    <Dropdown trigger="click" position="br" droplist={(
      <Menu onClickMenuItem={(k) => { setMode(k as ThemeMode); try { localStorage.setItem(THEME_KEY, k); } catch { /* ignore */ } }}>
        {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
          <Menu.Item key={m}><span style={{ display: 'inline-block', width: 20 }}>{m === mode && <IconCheck />}</span>{icons[m]} {translate(`navTools.theme.${m}`)}</Menu.Item>
        ))}
      </Menu>
    )}>
      <span><IconButton title={translate('navTools.theme.title')} icon={icons[mode]} /></span>
    </Dropdown>
  );
};

type Counts = Record<string, number>;
const ALERT_ITEMS: { key: string; module: string }[] = [{ key: 'testPlan', module: 'plan' }, { key: 'caseReview', module: 'case' }, { key: 'bug', module: 'bug' }];

type InSite = { id: number; projectName?: string; operatorName?: string; title: string; content: string; read: boolean; createdAt: string };

/** Message centre (baseline bell): in-site messages sent by Project › Message, and my to-dos in the current project. */
export const AlertsButton = ({ go }: { go: (path: string) => void }) => {
  const translate = useTranslate();
  const tenant = useTenantOptional();
  const pid = tenant?.project?.id;
  const [counts, setCounts] = useState<Counts | null>(null);
  const [inbox, setInbox] = useState<{ unread: number; items: InSite[] } | null>(null);
  const [tab, setTab] = useState<'messages' | 'todo'>('messages');
  const loadInbox = useCallback(() => {
    apiFetch<{ unread: number; items: InSite[] }>('/v1/notifications?pageSize=20').then(setInbox).catch(() => setInbox(null));
  }, []);
  const load = useCallback(() => {
    loadInbox();
    if (!pid) { setCounts(null); return; }
    apiFetch<Counts>('/v1/workstation/counts', { method: 'POST', body: JSON.stringify({ tab: 'wait', projectId: pid }) }).then(setCounts).catch(() => setCounts(null));
  }, [pid, loadInbox]);
  useEffect(() => { load(); const t = setInterval(load, 120000); return () => clearInterval(t); }, [load]);
  const items = ALERT_ITEMS.filter((x) => counts && counts[x.key] !== undefined && tenant?.isModuleEnabled(x.module));
  const todo = items.reduce((s, x) => s + (counts?.[x.key] || 0), 0);
  const unread = inbox?.unread || 0;
  const read = (id: number) => apiFetch(`/v1/notifications/${id}/read`, { method: 'POST' }).then(loadInbox).catch(() => {});
  return (
    <Dropdown trigger="click" position="br" onVisibleChange={(v) => v && load()} droplist={(
      <div className="ms-nav-popup ms-nav-popup-wide" data-testid="message-center">
        <div className="ms-nav-tabs">
          <span className={tab === 'messages' ? 'active' : ''} role="button" tabIndex={0} onClick={() => setTab('messages')}>{translate('navTools.alerts.inSite')}{unread ? ` (${unread})` : ''}</span>
          <span className={tab === 'todo' ? 'active' : ''} role="button" tabIndex={0} onClick={() => setTab('todo')}>{translate('navTools.alerts.title')}{todo ? ` (${todo})` : ''}</span>
        </div>
        {tab === 'messages' ? (
          <>
            {!inbox || inbox.items.length === 0 ? <Empty description={translate('navTools.alerts.noMessages')} /> : (
              <div className="ms-inbox">
                {inbox.items.map((m) => (
                  <div key={m.id} className={`ms-inbox-item${m.read ? '' : ' ms-inbox-unread'}`} role="button" tabIndex={0} onClick={() => !m.read && read(m.id)}>
                    <div className="ms-inbox-title"><span>{m.title}</span><span className="ms-inbox-time">{formatDateTime(m.createdAt)}</span></div>
                    <div className="ms-inbox-content">{m.content}</div>
                    {m.projectName && <div className="ms-inbox-time">{m.projectName}</div>}
                  </div>
                ))}
              </div>
            )}
            {unread > 0 && <Button type="text" long onClick={() => apiFetch('/v1/notifications/read-all', { method: 'POST' }).then(loadInbox)}>{translate('navTools.alerts.readAll')}</Button>}
          </>
        ) : (
          <>
            {!pid || items.length === 0 ? <Empty description={translate('navTools.alerts.empty')} /> : items.map((x) => (
              <div key={x.key} className="ms-nav-popup-row" role="button" tabIndex={0} onClick={() => go('/workbench/wait')}>
                <span>{translate(`navTools.alerts.${x.key}`)}</span>
                <span className={`ms-nav-count${counts?.[x.key] ? ' ms-nav-count-on' : ''}`}>{counts?.[x.key] || 0}</span>
              </div>
            ))}
            <Button type="text" long onClick={() => go('/workbench/wait')}>{translate('navTools.viewAll')}</Button>
          </>
        )}
      </div>
    )}>
      <span><IconButton title={translate('navTools.alerts.center')} icon={<IconNotification />} badge={unread + todo} /></span>
    </Dropdown>
  );
};

/** Task centre: recent executions in the current project (API case and scenario runs). */
export const TaskCenterButton = ({ go }: { go: (path: string) => void }) => {
  const translate = useTranslate();
  const tenant = useTenantOptional();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<any[] | null>(null);
  const pid = tenant?.project?.id;
  const allowed = !!pid && !!tenant?.isModuleEnabled('api') && !!tenant?.can('api.report:read');
  useEffect(() => {
    if (!open) return;
    if (!allowed) { setRows([]); return; }
    setRows(null);
    apiFetch<{ items: any[] }>(`/v1/projects/${pid}/api-reports?pageSize=20`).then((r) => setRows(r.items)).catch(() => setRows([]));
  }, [open, allowed, pid]);
  const color: Record<string, string> = { SUCCESS: 'rgb(var(--success-6))', ERROR: 'rgb(var(--danger-6))' };
  return (
    <>
      <IconButton title={translate('navTools.tasks.title')} icon={<IconSchedule />} onClick={() => setOpen(true)} />
      <Drawer visible={open} width={760} title={translate('navTools.tasks.title')} footer={null} onCancel={() => setOpen(false)} unmountOnExit>
        {!allowed ? <Empty description={translate('navTools.tasks.noAccess')} /> : rows === null ? <Spin style={{ display: 'block', margin: 32 }} /> : (
          <>
            <Table size="small" rowKey="id" data={rows} pagination={false} border={false} noDataElement={<Empty description={translate('navTools.tasks.empty')} />}
              columns={[
                { title: translate('apiTest.report.name'), dataIndex: 'name', ellipsis: true },
                { title: translate('apiTest.report.type'), dataIndex: 'type', width: 100, render: (v) => translate(`apiTest.report.types.${v}`) },
                { title: translate('apiTest.report.status'), dataIndex: 'status', width: 80, render: (v) => <span style={{ color: color[v] }}>{translate(`apiTest.result.${v}`, { _: v })}</span> },
                { title: translate('apiTest.report.trigger'), dataIndex: 'triggerMode', width: 100, render: (v) => translate(`apiTest.trigger.${v}`, { _: v }) },
                { title: translate('apiTest.report.startTime'), dataIndex: 'startTime', width: 170, render: (v) => formatDateTime(v) },
              ]} />
            <div style={{ textAlign: 'right', marginTop: 12 }}>
              <Button type="text" onClick={() => { setOpen(false); go('/api-test/report'); }}>{translate('navTools.viewAll')}</Button>
            </div>
          </>
        )}
      </Drawer>
    </>
  );
};

export const APP_VERSION = '0.3.0-r3a';

/** Help centre: API docs (Swagger), keyboard shortcuts, about. */
export const HelpButton = () => {
  const translate = useTranslate();
  const [dialog, setDialog] = useState<'shortcuts' | 'about' | null>(null);
  const swagger = API_URL.replace(/\/api\/?$/, '') + '/swagger';
  const shortcuts: [string, string][] = [
    ['Enter', 'navTools.help.keys.send'], ['Tab', 'navTools.help.keys.child'], ['Enter ', 'navTools.help.keys.sibling'],
    ['F2 / Double-click', 'navTools.help.keys.edit'], ['Delete', 'navTools.help.keys.delete'], ['Ctrl + Z', 'navTools.help.keys.undo'], ['Ctrl + Wheel', 'navTools.help.keys.zoom'],
  ];
  return (
    <>
      <Dropdown trigger="click" position="br" droplist={(
        <Menu onClickMenuItem={(k) => { if (k === 'docs') window.open(swagger, '_blank', 'noopener'); else setDialog(k as any); }}>
          <Menu.Item key="docs">{translate('navTools.help.apiDocs')}</Menu.Item>
          <Menu.Item key="shortcuts">{translate('navTools.help.shortcuts')}</Menu.Item>
          <Menu.Item key="about">{translate('navTools.help.about')}</Menu.Item>
        </Menu>
      )}>
        <span><IconButton title={translate('navTools.help.title')} icon={<IconQuestionCircle />} /></span>
      </Dropdown>
      <Modal visible={dialog === 'shortcuts'} title={translate('navTools.help.shortcuts')} footer={null} onCancel={() => setDialog(null)}>
        <div style={{ color: 'var(--color-text-3)', marginBottom: 8 }}>{translate('navTools.help.debugKeys')}</div>
        <Space direction="vertical" style={{ width: '100%' }}>
          {shortcuts.map(([k, label], i) => (
            <div key={k + i} style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{translate(label)}</span><code className="ms-kbd">{k.trim()}</code>
            </div>
          ))}
        </Space>
      </Modal>
      <Modal visible={dialog === 'about'} title={translate('navTools.help.about')} footer={null} onCancel={() => setDialog(null)}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{translate('app.name')}</div>
        <div style={{ color: 'var(--color-text-3)', marginTop: 4 }}>{translate('navTools.help.version')}: {APP_VERSION}</div>
        <div style={{ marginTop: 12 }}>{translate('navTools.help.aboutText')}</div>
      </Modal>
    </>
  );
};
