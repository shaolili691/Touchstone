import React from 'react';
import {
  IconBug, IconCalendar, IconCode, IconFile, IconHome, IconSettings, IconTool,
} from '@arco-design/web-react/icon';

/**
 * The navigation table (design.md §9.1), laid out like the MeterSphere 3.x menu:
 *   - first level: the left menu (icon + label); `bottom` items sit at the bottom of the menu
 *   - `children`: second level shown inside the left menu (only "Settings" has them: System / Organization)
 *   - `tabs`: the pages of a menu, shown as tabs in the top bar (MeterSphere `isTopMenu`)
 * A page is shown when the user holds one of its `permission` points and, for project features, when the current
 * project has `module` switched on. A menu is shown when any of its pages is. Labels come from menu.<code>.
 */
export interface NavPage {
  code: string;
  /** Path under the current /o/{organization}/p/{project} scope */
  path: string;
  /** Any one of these is enough */
  permission?: string | string[];
  module?: 'case' | 'plan' | 'bug' | 'api' | 'workbench';
  /** Other paths that belong to this page (detail pages, sub routes) */
  also?: string[];
}

export interface NavMenu {
  code: string;
  icon?: React.ReactElement;
  /** The menu belongs to the current project (the top bar shows the project selector) */
  projectLevel?: boolean;
  /** Pages pick their own projects (workbench): no project selector in the top bar. */
  hideProjectSelect?: boolean;
  bottom?: boolean;
  tabs?: NavPage[];
  children?: NavMenu[];
}

/** Left menu order (user request 2026-11-22): Workbench, Project, Test plan, Functional, API Test, Bug; Settings at the bottom. */
export const NAVIGATION: NavMenu[] = [
  {
    code: 'workbench', icon: <IconHome />, projectLevel: true, hideProjectSelect: true, tabs: [
      { code: 'workbenchHome', path: '/workbench/home', permission: 'project.info:read', module: 'workbench' },
      { code: 'workbenchWait', path: '/workbench/wait', permission: 'project.info:read', module: 'workbench' },
      { code: 'workbenchFollowed', path: '/workbench/followed', permission: 'project.info:read', module: 'workbench' },
      { code: 'workbenchCreated', path: '/workbench/created', permission: 'project.info:read', module: 'workbench' },
    ],
  },
  {
    code: 'projectManagement', icon: <IconTool />, projectLevel: true, tabs: [
      // baseline project-management top menus (isTopMenu), in the same order
      { code: 'projectPermission', path: '/project-management/permission', permission: ['project.info:read', 'project.member:read', 'project.group:read', 'project.application:read'] },
      { code: 'projectTemplate', path: '/project-management/projectManagementTemplate', permission: 'project.template:read' },
      { code: 'projectFile', path: '/project-management/fileManagement', permission: 'project.file:read' },
      { code: 'projectMessage', path: '/project-management/messageManagement', permission: 'project.message:read', also: ['/project-management/messageManagementEdit'] },
      { code: 'projectScript', path: '/project-management/commonScript', permission: 'project.script:read' },
      { code: 'projectEnvironment', path: '/project-management/environmentManagement', permission: 'project.env:read' },
      { code: 'projectLog', path: '/project-management/log', permission: 'project.log:read' },
    ],
  },
  {
    code: 'testPlan', icon: <IconCalendar />, projectLevel: true, tabs: [
      { code: 'testPlans', path: '/test-plan/testPlanIndex', permission: 'plan:read', module: 'plan', also: ['/test-plan/testPlanDetail', '/test-plan/testPlanReportCustom', '/test-plan/testPlanCaseDetail'] },
      { code: 'testPlanReports', path: '/test-plan/testPlanReport', permission: 'plan.report:read', module: 'plan', also: ['/test-plan/testPlanReportDetail'] },
    ],
  },
  {
    code: 'caseManagement', icon: <IconFile />, projectLevel: true, tabs: [
      { code: 'functionalCases', path: '/case-management/featureCase', permission: 'case:read', module: 'case' },
      { code: 'caseReview', path: '/case-management/caseManagementReview', permission: 'case.review:read', module: 'case', also: ['/case-management/caseManagementReviewDetail', '/case-management/caseManagementReviewCreate', '/case-management/caseManagementReviewDetailCaseDetail'] },
    ],
  },
  {
    code: 'apiTest', icon: <IconCode />, projectLevel: true, tabs: [
      { code: 'apiDebug', path: '/api-test/debug', permission: 'api.debug:read', module: 'api' },
      { code: 'apiManagement', path: '/api-test/management', permission: ['api.definition:read', 'api.case:read'], module: 'api' },
      { code: 'apiScenario', path: '/api-test/scenario', permission: 'api.scenario:read', module: 'api' },
      { code: 'apiReport', path: '/api-test/report', permission: 'api.report:read', module: 'api', also: ['/api-test/report-detail'] },
    ],
  },
  {
    code: 'bugManagement', icon: <IconBug />, projectLevel: true, tabs: [
      { code: 'bugs', path: '/bug-management/index', permission: 'bug:read', module: 'bug' },
      { code: 'bugRecycle', path: '/bug-management/recycle', permission: 'bug:read', module: 'bug' },
    ],
  },
  {
    code: 'setting', icon: <IconSettings />, bottom: true, children: [
      {
        code: 'settingSystem', tabs: [
          { code: 'systemUsers', path: '/setting/system/user', permission: 'system.user:read' },
          { code: 'systemGroups', path: '/setting/system/usergroup', permission: 'system.group:read' },
          { code: 'systemOrganizations', path: '/setting/system/organization-and-project', permission: 'system.org:read' },
          { code: 'systemParameters', path: '/setting/system/parameter', permission: 'system.parameter:read' },
          { code: 'systemPools', path: '/setting/system/resourcePool', permission: 'system.pool:read', also: ['/setting/system/resourcePool/detail'] },
          { code: 'systemPlugins', path: '/setting/system/pluginManager', permission: 'system.plugin:read' },
          { code: 'systemLogs', path: '/setting/system/log', permission: 'system.log:read', also: ['/auditLog'] },
        ],
      },
      {
        code: 'settingOrganization', tabs: [
          { code: 'organizationMembers', path: '/setting/organization/member', permission: 'org.member:read' },
          { code: 'organizationGroups', path: '/setting/organization/usergroup', permission: 'org.group:read' },
          { code: 'organizationProjects', path: '/setting/organization/project', permission: 'org.project:read' },
          { code: 'organizationTemplates', path: '/setting/organization/template', permission: 'org.template:read' },
        ],
      },
    ],
  },
];

export type Checks = { can: (permission: string) => boolean; isModuleEnabled: (module: string) => boolean };

const pageVisible = (p: NavPage, { can, isModuleEnabled }: Checks) =>
  (!p.permission || (Array.isArray(p.permission) ? p.permission.some(can) : can(p.permission))) && (!p.module || isModuleEnabled(p.module));

/** The navigation as this user sees it here: pages filtered by permission points and module switches; empty menus dropped. */
export const visibleNavigation = (checks: Checks): NavMenu[] => {
  const filter = (menus: NavMenu[]): NavMenu[] => menus
    .map((m) => ({ ...m, tabs: m.tabs?.filter((p) => pageVisible(p, checks)), children: m.children ? filter(m.children) : undefined }))
    .filter((m) => (m.tabs && m.tabs.length > 0) || (m.children && m.children.length > 0));
  return filter(NAVIGATION);
};

/** First page of a menu (descending into its children). */
export const firstPageOf = (menu: NavMenu): NavPage | undefined => menu.tabs?.[0] || (menu.children ? menu.children.map(firstPageOf).find(Boolean) : undefined);

/** The page to open on the home of a project: the first page of the first menu the user can see. */
export const firstVisiblePath = (checks: Checks): string | null => {
  const nav = visibleNavigation(checks);
  const menu = nav.find((m) => !m.bottom) || nav[0];
  return (menu && firstPageOf(menu)?.path) || null;
};

export interface ActiveNav { top?: NavMenu; second?: NavMenu; page?: NavPage; tabs: NavPage[] }

/** Which menu / tab the current path belongs to (longest matching path wins). */
export const findActive = (nav: NavMenu[], subPath: string): ActiveNav => {
  let best: ActiveNav = { tabs: [] };
  let bestLen = -1;
  const matches = (p: NavPage) => [p.path, ...(p.also || [])].map((x) => (subPath === x || subPath.startsWith(`${x}/`) ? x.length : -1)).reduce((a, b) => Math.max(a, b), -1);
  nav.forEach((top) => {
    const visit = (menu: NavMenu, second?: NavMenu) => {
      (menu.tabs || []).forEach((p) => {
        const len = matches(p);
        if (len > bestLen) { bestLen = len; best = { top, second, page: p, tabs: menu.tabs || [] }; }
      });
      (menu.children || []).forEach((c) => visit(c, c));
    };
    visit(top);
  });
  return best;
};
