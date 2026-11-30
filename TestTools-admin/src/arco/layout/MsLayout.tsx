import React, { useEffect, useMemo, useState } from 'react';
import { LayoutProps, useBasename, useLocaleState, useLocales, useLogout, useTranslate } from 'react-admin';
import { useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Button, Dropdown, Menu, Select, Tooltip } from '@arco-design/web-react';
import {
  IconCheck, IconExport, IconLanguage, IconLeft, IconLock, IconPlus, IconRight, IconSwap,
} from '@arco-design/web-react/icon';
import { useTenantOptional } from '../../context/TenantContext.tsx';
import { PROJECT_SECTIONS } from '../../services/api.ts';
import { matchLocale } from '../../i18n/locales.ts';
import { NavMenu, findActive, firstPageOf, visibleNavigation } from '../../navigation.tsx';
import { NoProject } from '../pages/common.tsx';
import { AlertsButton, HelpButton, TaskCenterButton, ThemeButton } from './NavbarTools.tsx';
import { EnvironmentSelect } from '../pages/api/apiEnv.tsx';
import { brandingUrl, useBranding } from '../../services/branding.ts';
import { localLocaleChoice, savePreferredLocale } from '../../i18n/index.ts';

const MENU_WIDTH = 200;
const COLLAPSED_WIDTH = 72;
const COLLAPSE_KEY = 'ms.menuCollapse';

/**
 * Language after signing in: the language picked in this browser always wins (it survives refreshes, new tabs and signing in
 * again) and is copied to the account; only a browser without its own choice takes the account's language (new device).
 */
const useAccountLocale = () => {
  const tenant = useTenantOptional();
  const [locale, setLocale] = useLocaleState();
  const me = tenant?.me;
  useEffect(() => {
    if (!me) return;
    const local = localLocaleChoice();
    const account = matchLocale(me.locale);
    if (local) {
      if (local !== account) savePreferredLocale(local); // e.g. picked on the login page, before there was an account to save it to
      return;
    }
    if (account && account !== locale) setLocale(account);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
};

/** 令牌过期回登录页；必须改密码时拦到改密码页。 */
const useSessionGuards = (subPath: string, basename: string) => {
  const navigate = useNavigate();
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) { navigate(`${basename}/login`, { replace: true }); return; }
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (payload.exp && payload.exp * 1000 < Date.now()) {
        ['token', 'userId', 'username', 'mustChangePassword'].forEach((k) => localStorage.removeItem(k));
        navigate(`${basename}/login`, { replace: true });
        return;
      }
    } catch { /* not a JWT */ }
    if (localStorage.getItem('mustChangePassword') === 'true' && subPath !== '/change-password') navigate(`${basename}/change-password`, { replace: true });
  }, [subPath, basename, navigate]);
};

export const LanguageButton = () => {
  const translate = useTranslate();
  const locales = useLocales();
  const [locale, setLocale] = useLocaleState();
  return (
    <Dropdown trigger="click" position="br" droplist={
      <Menu onClickMenuItem={(key) => setLocale(key)}>
        {locales.map((l) => (
          <Menu.Item key={l.locale}>
            <span style={{ display: 'inline-block', width: 20 }}>{l.locale === locale && <IconCheck />}</span>{l.name}
          </Menu.Item>
        ))}
      </Menu>
    }>
      <Tooltip content={translate('app.language')} position="br"><Button type="secondary" icon={<IconLanguage />} aria-label={translate('app.language')} /></Tooltip>
    </Dropdown>
  );
};

const Navbar = ({ projectLevel, tabs, activeTab, go, extra }: { projectLevel: boolean; tabs: { code: string; path: string }[]; activeTab?: string; go: (path: string) => void; extra?: React.ReactNode }) => {
  const translate = useTranslate();
  const tenant = useTenantOptional();
  const organization = tenant?.organization;
  const branding = useBranding();
  const platformLogo = brandingUrl(branding.platformLogo);
  return (
    <div className="ms-navbar">
      <div className="ms-navbar-brand" data-testid="navbar-brand">
        {/* System parameter › Page settings › Platform logo / name */}
        {platformLogo ? <img className="ms-navbar-brand-img" src={platformLogo} alt="" /> : <div className="ms-navbar-brand-logo">T</div>}
        <div className="ms-navbar-brand-name">{branding.platformName || translate('app.name')}</div>
      </div>
      <div className="ms-navbar-center">
        {projectLevel && tenant && organization && (
          <Select
            className="ms-project-select" bordered={false} showSearch data-testid="project-switcher"
            value={tenant.project?.id} placeholder={translate('platform.project')}
            filterOption={(input, option: any) => String(option?.props?.children ?? '').toLowerCase().includes(input.toLowerCase())}
            onChange={(id) => tenant.switchProject(id)}
            dropdownRender={(menu) => (
              <div>
                {tenant.can('org.project:add') && (
                  <Button type="text" long icon={<IconPlus />} style={{ textAlign: 'left', marginBottom: 4 }} onClick={() => go('/setting/organization/project?create=1')}>
                    {translate('platform.projects.create')}
                  </Button>
                )}
                {menu}
              </div>
            )}
          >
            {organization.projects.map((p) => <Select.Option key={p.id} value={p.id}>{p.name}</Select.Option>)}
          </Select>
        )}
        {tabs.length > 0 && (
          <Menu mode="horizontal" className="ms-top-menu" selectedKeys={activeTab ? [activeTab] : []} onClickMenuItem={(key) => { const t = tabs.find((x) => x.code === key); if (t) go(t.path); }}>
            {tabs.map((t) => <Menu.Item key={t.code}>{translate(`menu.${t.code}`)}</Menu.Item>)}
          </Menu>
        )}
      </div>
      <ul className="ms-navbar-right">
        {extra && <li>{extra}</li>}
        <li><ThemeButton /></li>
        {tenant?.me && <li><AlertsButton go={go} /></li>}
        {tenant?.me && <li><TaskCenterButton go={go} /></li>}
        <li><HelpButton /></li>
        <li><LanguageButton /></li>
      </ul>
    </div>
  );
};

const UserEntry = ({ collapsed, go }: { collapsed: boolean; go: (path: string) => void }) => {
  const translate = useTranslate();
  const logout = useLogout();
  const tenant = useTenantOptional();
  const me = tenant?.me;
  const name = me?.name || me?.username || localStorage.getItem('username') || '';
  const orgs = me?.organizations || [];
  const droplist = (
    <Menu onClickMenuItem={(key) => {
      if (key === 'password') go('/change-password');
      else if (key === 'logout') logout();
      else if (key.startsWith('org:')) tenant?.switchOrganization(Number(key.slice(4)));
    }}>
      <Menu.Item key="password"><IconLock style={{ marginRight: 8 }} />{translate('personal.changePassword')}</Menu.Item>
      {orgs.length > 1 && (
        <Menu.SubMenu key="switchOrg" title={<span><IconSwap style={{ marginRight: 8 }} />{translate('platform.switchOrganization')}</span>}>
          {orgs.map((o) => (
            <Menu.Item key={`org:${o.id}`}>
              <span style={{ display: 'inline-block', width: 20 }}>{o.id === tenant?.organizationId && <IconCheck />}</span>{o.name}
            </Menu.Item>
          ))}
        </Menu.SubMenu>
      )}
      <Menu.Item key="logout"><IconExport style={{ marginRight: 8 }} />{translate('personal.logout')}</Menu.Item>
    </Menu>
  );
  return (
    <Dropdown droplist={droplist} trigger="click" position="tl">
      <div className="ms-menu-user" data-testid="user-entry">
        <Avatar size={28} style={{ backgroundColor: 'rgb(var(--primary-5))', flexShrink: 0 }}>{name.slice(0, 1).toUpperCase()}</Avatar>
        {!collapsed && <span className="ms-menu-user-name">{name}</span>}
      </div>
    </Dropdown>
  );
};

const SideMenu = ({ nav, activeKeys, collapsed, go }: { nav: NavMenu[]; activeKeys: string[]; collapsed: boolean; go: (path: string) => void }) => {
  const translate = useTranslate();
  const byKey = useMemo(() => {
    const map: Record<string, NavMenu> = {};
    const walk = (m: NavMenu) => { map[m.code] = m; (m.children || []).forEach(walk); };
    nav.forEach(walk);
    return map;
  }, [nav]);
  const open = (key: string) => { const m = byKey[key]; const first = m && firstPageOf(m); if (first) go(first.path); };
  const render = (items: NavMenu[]) => items.map((m) => (m.children && m.children.length
    ? (
      <Menu.SubMenu key={m.code} title={<span>{m.icon}{translate(`menu.${m.code}`)}</span>}>
        {m.children.map((c) => <Menu.Item key={c.code}>{translate(`menu.${c.code}`)}</Menu.Item>)}
      </Menu.SubMenu>
    )
    : <Menu.Item key={m.code}>{m.icon}{translate(`menu.${m.code}`)}</Menu.Item>));
  const bottomOpen = nav.filter((m) => m.bottom).map((m) => m.code);
  return (
    <div className="ms-menu">
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Menu collapse={collapsed} selectedKeys={activeKeys} onClickMenuItem={open}>{render(nav.filter((m) => !m.bottom))}</Menu>
      </div>
      <div>
        <Menu collapse={collapsed} selectedKeys={activeKeys} defaultOpenKeys={bottomOpen} onClickMenuItem={open}>{render(nav.filter((m) => m.bottom))}</Menu>
      </div>
      <div className="ms-menu-bottom"><UserEntry collapsed={collapsed} go={go} /></div>
    </div>
  );
};

/** react-admin layout: the MeterSphere-style shell (top bar + left menu + top tabs). */
const MsLayout = ({ children }: LayoutProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const basename = useBasename();
  const tenant = useTenantOptional();
  useAccountLocale();

  const subPath = location.pathname.startsWith(basename) ? location.pathname.slice(basename.length) || '/' : location.pathname;
  useSessionGuards(subPath, basename);

  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; } });
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* ignore */ } return !c; });

  const nav = useMemo(
    () => (tenant?.me ? visibleNavigation({ can: tenant.can, isModuleEnabled: tenant.isModuleEnabled }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenant?.me, tenant?.project, tenant?.organization],
  );
  const active = findActive(nav, subPath);
  const go = (path: string) => navigate(`${basename}${path}`);
  const width = collapsed ? COLLAPSED_WIDTH : MENU_WIDTH;

  const section = subPath.split('/').filter(Boolean)[0] || '';
  const needsProject = !!PROJECT_SECTIONS[section];
  const noProject = !!tenant && !tenant.loading && !tenant.project;
  // the workbench chooses projects per card / list, so it has no project selector in the top bar (baseline)
  const projectLevel = (active.top ? !!active.top.projectLevel : needsProject) && !active.top?.hideProjectSelect;

  return (
    <div className="ms-layout">
      <Navbar projectLevel={projectLevel} tabs={active.tabs} activeTab={active.page?.code} go={go}
        extra={active.top?.code === 'apiTest' && tenant?.project && tenant.can('project.env:read') ? <EnvironmentSelect key={tenant.project.id} /> : undefined} />
      <div className={`ms-sider${collapsed ? ' ms-sider-collapsed' : ''}`} style={{ width }}>
        <SideMenu nav={nav} activeKeys={[active.second?.code || active.top?.code || ''].filter(Boolean)} collapsed={collapsed} go={go} />
        <div className="ms-collapse-btn" onClick={toggle} role="button" aria-label="collapse">{collapsed ? <IconRight /> : <IconLeft />}</div>
      </div>
      <div className="ms-content" style={{ paddingLeft: width }}>
        <div className="ms-content-scroll">
          <span id="react-admin-title" style={{ display: 'none' }} />
          {needsProject && noProject ? <NoProject /> : children}
        </div>
      </div>
    </div>
  );
};

export default MsLayout;
