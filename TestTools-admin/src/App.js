// src/App.js
import * as React from "react";
import { Admin, Resource, fetchUtils, CustomRoutes, I18nContextProvider } from "react-admin";
import { Navigate, Route, RouterProvider, createHashRouter, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import simpleRestProvider from "ra-data-simple-rest";
import authProvider from "./authProvider.js";
import { useEffect, useState } from "react";
import '@arco-design/web-react/dist/css/arco.css';
import './arco/styles/ms-theme.css';
import './arco/styles/ms-overrides.css';
import { ConfigProvider } from '@arco-design/web-react';
import arcoZhCN from '@arco-design/web-react/es/locale/zh-CN';
import arcoEnUS from '@arco-design/web-react/es/locale/en-US';
import MsLayout from './arco/layout/MsLayout.tsx';
import AutoMenuNavigator from './components/AutoMenuNavigator.tsx';

import LoginPage from "./arco/pages/LoginPage.tsx";

import './App.css';
import theme from "./theme.js";

import AuditLogList from "./pages/System/AuditLog/AuditLogList.tsx";
import ChangePasswordPage from "./pages/Auth/ChangePasswordPage.tsx";

import ConnectionList from "./pages/ProtocolTesting/Connection/ConnectionList.tsx";
import ConnectionEdit from "./pages/ProtocolTesting/Connection/ConnectionEdit.tsx";
import ConnectionCreate from "./pages/ProtocolTesting/Connection/ConnectionCreate.tsx";
import TestCaseList from "./pages/ProtocolTesting/TestCase/TestCaseList.tsx";
import TestCaseEdit from "./pages/ProtocolTesting/TestCase/TestCaseEdit.tsx";
import TestCaseCreate from "./pages/ProtocolTesting/TestCase/TestCaseCreate.tsx";
import { CaseManagementPage } from "./arco/pages/qa/cases.tsx";
import { ReviewListPage, ReviewDetailPage, ReviewFormPage, ReviewCasePage } from "./arco/pages/qa/reviews.tsx";
import { PlanListPage, PlanReportListPage, PlanReportDetailPage, PlanReportExportPage } from "./arco/pages/qa/plans.tsx";
import { PlanDetailPage, PlanCustomReportPage } from "./arco/pages/qa/planDetail.tsx";
import { PlanCasePage } from "./arco/pages/qa/planCase.tsx";
import { BugListPage, BugRecyclePage } from "./arco/pages/qa/bugs.tsx";
import { WorkbenchHomePage } from "./arco/pages/workbench/homePage.tsx";
import { WorkbenchWaitPage, WorkbenchFollowedPage, WorkbenchCreatedPage } from "./arco/pages/workbench/lists.tsx";
import { ApiDebugPage } from "./arco/pages/api/debug.tsx";
import { ApiManagementPage } from "./arco/pages/api/management.tsx";
import { ApiScenarioPage } from "./arco/pages/api/scenario.tsx";
import { ApiReportPage } from "./arco/pages/api/report.tsx";
import { SharedReportPage } from "./arco/pages/qa/sharePage.tsx";
import { InviteAcceptPage } from "./arco/pages/invitePage.tsx";
import { ResourcePoolDetailPage, ResourcePoolPage } from "./arco/pages/systemPools.tsx";
import { SystemLogPage } from "./arco/pages/systemLogs.tsx";
import { PluginManagerPage } from "./arco/pages/systemPlugins.tsx";
import { OrganizationTemplatePage, ProjectTemplatePage } from "./arco/pages/qa/templates.tsx";
import { ProjectLogPage } from "./arco/pages/project/logs.tsx";
import { CommonScriptPage } from "./arco/pages/project/scripts.tsx";
import { EnvironmentPage } from "./arco/pages/project/environments.tsx";
import { FileManagementPage } from "./arco/pages/project/files.tsx";
import { MessageManagementPage, MessageTemplateEditPage } from "./arco/pages/project/messages.tsx";
import GlobalParameterList from "./pages/ProtocolTesting/GlobalParameter/GlobalParameterList.tsx";
import GlobalParameterEdit from "./pages/ProtocolTesting/GlobalParameter/GlobalParameterEdit.tsx";
import GlobalParameterCreate from "./pages/ProtocolTesting/GlobalParameter/GlobalParameterCreate.tsx";
import VersionList from "./pages/ProtocolTesting/Version/VersionList.tsx";
import VersionDetail from "./pages/ProtocolTesting/Version/VersionDetail.tsx";
import VersionCreate from "./pages/ProtocolTesting/Version/VersionCreate.tsx";
import ScheduledTaskList from "./pages/ProtocolTesting/ScheduledTask/ScheduledTaskList.tsx";
import ScheduledTaskEdit from "./pages/ProtocolTesting/ScheduledTask/ScheduledTaskEdit.tsx";
import ScheduledTaskCreate from "./pages/ProtocolTesting/ScheduledTask/ScheduledTaskCreate.tsx";
import TestRunReportList from "./pages/ProtocolTesting/TestRunReport/TestRunReportList.tsx";
import TestRunReportShow from "./pages/ProtocolTesting/TestRunReport/TestRunReportShow.tsx";
import { SystemUserPage } from './arco/pages/systemUsers.tsx';
import { SystemUserGroupPage, OrganizationUserGroupPage } from './arco/pages/userGroups.tsx';
import { SystemOrgProjectPage, OrganizationProjectPage } from './arco/pages/orgProject.tsx';
import { OrganizationMemberPage, ProjectPermissionPage, SystemParameterPage } from './arco/pages/settings.tsx';

import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { initI18n, getLocale, getDateLocale, onLocaleChange, translateNow } from './i18n/index.ts';
import { API_URL, PROJECT_RESOURCES, projectPath, tenant, toApiError } from './services/api.ts';
import { TenantProvider, useTenant, fetchMeContext, pickLanding, setScope, useScope } from './context/TenantContext.tsx';
import { loadBranding } from './services/branding.ts';

const fetchJsonWithAuth = (url, options = {}) => {
  if (!options.headers) {
    options.headers = new Headers({ Accept: "application/json" });
  }
  const token = localStorage.getItem("token");
  if (token) {
    options.headers.set("Authorization", `Bearer ${token}`);
  }
  // 后端据此决定本次请求的语言（design.md §8.1.1）
  options.headers.set("Accept-Language", getLocale());
  return fetchUtils.fetchJson(url, options).catch((error) => {
    const status = error.status || (error.response && error.response.status);

    if (status === 401) {
      return Promise.reject({ status, message: 'Unauthorized' });
    }

    // v1 接口的错误带稳定的 code：按当前语言翻译后抛出；这类 403 是"无权限"，不当作"未登录"处理
    if (error.body && typeof error.body === 'object' && error.body.code) {
      return Promise.reject(toApiError(status, error.body));
    }

    if (status === 403) {
      return Promise.reject({ status, message: 'Unauthorized' });
    }

    if (error instanceof TypeError) {
      return Promise.reject({ status: 0, message: 'Network error or server down' });
    }

    return Promise.reject(error);
  });
};
const apiUrl = API_URL;
const baseProvider = simpleRestProvider(`${apiUrl}`, fetchJsonWithAuth); // 后端 API 地址

// 项目级资源（用例、计划、缺陷…）统一走 /v1/projects/{当前项目}/{resource}，当前项目取自地址
const scoped = (resource) => (PROJECT_RESOURCES[resource] ? projectPath(`/${resource}`).slice(1) : resource);
const viaScope = (method) => async (resource, params) => baseProvider[method](scoped(resource), params);

const dataProvider = {
  ...baseProvider,
  getList: viaScope('getList'),
  getOne: viaScope('getOne'),
  getMany: viaScope('getMany'),
  getManyReference: viaScope('getManyReference'),
  create: viaScope('create'),
  update: viaScope('update'),
  updateMany: viaScope('updateMany'),
  delete: viaScope('delete'),

  // 覆盖 deleteMany：后端提供的是 POST {resource}/batchDelete
  deleteMany: async (resource, params) => {
    const ids = Array.isArray(params?.ids) ? params.ids : [];

    await fetchJsonWithAuth(`${apiUrl}/${scoped(resource)}/batchDelete`, {
      method: "POST",
      headers: new Headers({
        Accept: "application/json",
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(ids),
    });

    // React-Admin requires deleteMany responses in the shape: { data: Identifier[] }
    return { data: ids };
  },
}

const queryClientOptions = {
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
};

let i18nProvider = null;

/** 管理端应用。地址只有可读路径（与基线一致），basename 始终为 ""；当前组织 / 项目在 scope 存储里。 */
const AdminApp = ({ basename }) => (
  <Admin
    basename={basename}
    i18nProvider={i18nProvider}
    theme={theme}
    layout={MsLayout}
    authProvider={authProvider}
    dataProvider={dataProvider}
    loginPage={LoginPage}
    queryClientOptions={queryClientOptions}
  >
    <Resource name="auditLog" list={AuditLogList} />
    <Resource name="connections" list={ConnectionList} edit={ConnectionEdit} create={ConnectionCreate} />
    <Resource name="testCases" list={TestCaseList} edit={TestCaseEdit} create={TestCaseCreate} />
    <Resource name="globalParameters" list={GlobalParameterList} edit={GlobalParameterEdit} create={GlobalParameterCreate} />
    <Resource name="versions" list={VersionList} edit={VersionDetail} create={VersionCreate} />
    <Resource name="scheduledTasks" list={ScheduledTaskList} edit={ScheduledTaskEdit} create={ScheduledTaskCreate} />
    <Resource name="testRunReports" list={TestRunReportList} show={TestRunReportShow} />
    <CustomRoutes noLayout>
      <Route path="/test-plan/testPlanReportExport" element={<PlanReportExportPage />} />
    </CustomRoutes>
    <CustomRoutes>
      <Route path="/" element={<AutoMenuNavigator />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      {/* 接口测试（基线 /api-test/*）：调试、接口管理、场景、报告；HTTP / DNS / DHCP 同级 */}
      <Route path="/api-test/debug" element={<ApiDebugPage />} />
      <Route path="/api-test/management" element={<ApiManagementPage />} />
      <Route path="/api-test/scenario" element={<ApiScenarioPage />} />
      <Route path="/api-test/report" element={<ApiReportPage />} />
      <Route path="/requestTester" element={<Navigate to="../api-test/debug" replace />} />
      {/* 系统设置（基线 /setting/system/*、/setting/organization/*） */}
      <Route path="/setting/system/user" element={<SystemUserPage />} />
      <Route path="/setting/system/usergroup" element={<SystemUserGroupPage />} />
      <Route path="/setting/system/organization-and-project" element={<SystemOrgProjectPage />} />
      <Route path="/setting/system/parameter" element={<SystemParameterPage />} />
      <Route path="/setting/system/resourcePool" element={<ResourcePoolPage />} />
      <Route path="/setting/system/resourcePool/detail" element={<ResourcePoolDetailPage />} />
      <Route path="/setting/system/pluginManager" element={<PluginManagerPage />} />
      <Route path="/setting/system/log" element={<SystemLogPage />} />
      <Route path="/setting/organization/member" element={<OrganizationMemberPage />} />
      <Route path="/setting/organization/usergroup" element={<OrganizationUserGroupPage />} />
      <Route path="/setting/organization/project" element={<OrganizationProjectPage />} />
      <Route path="/setting/organization/template" element={<OrganizationTemplatePage />} />
      {/* 工作台、用例、评审、计划、报告、缺陷（基线路由名） */}
      {/* 工作台（基线 /workstation/*）：首页、我的待办、我关注的、我创建的 */}
      <Route path="/workbench" element={<Navigate to="home" replace />} />
      <Route path="/workbench/home" element={<WorkbenchHomePage />} />
      <Route path="/workbench/wait" element={<WorkbenchWaitPage />} />
      <Route path="/workbench/followed" element={<WorkbenchFollowedPage />} />
      <Route path="/workbench/created" element={<WorkbenchCreatedPage />} />
      <Route path="/case-management/featureCase" element={<CaseManagementPage />} />
      <Route path="/case-management/caseManagementReview" element={<ReviewListPage />} />
      <Route path="/case-management/caseManagementReviewDetail/:id" element={<ReviewDetailPage />} />
      <Route path="/case-management/caseManagementReviewCreate" element={<ReviewFormPage />} />
      <Route path="/case-management/caseManagementReviewDetailCaseDetail/:id" element={<ReviewCasePage />} />
      <Route path="/test-plan/testPlanIndex" element={<PlanListPage />} />
      <Route path="/test-plan/testPlanDetail/:id" element={<PlanDetailPage />} />
      <Route path="/test-plan/testPlanReportCustom/:id" element={<PlanCustomReportPage />} />
      <Route path="/test-plan/testPlanCaseDetail/:id" element={<PlanCasePage />} />
      <Route path="/test-plan/testPlanReport" element={<PlanReportListPage />} />
      <Route path="/test-plan/testPlanReportDetail/:id" element={<PlanReportDetailPage />} />
      <Route path="/bug-management/index" element={<BugListPage key="bugs" />} />
      <Route path="/bug-management/recycle" element={<BugRecyclePage key="recycle" />} />
      {/* 项目管理 › 项目与权限 */}
      <Route path="/project-management/permission" element={<ProjectPermissionPage />} />
      <Route path="/project-management/permission/:sub" element={<ProjectPermissionPage />} />
      <Route path="/project-management/projectManagementTemplate" element={<ProjectTemplatePage />} />
      <Route path="/project-management/fileManagement" element={<FileManagementPage />} />
      <Route path="/project-management/messageManagement" element={<MessageManagementPage />} />
      <Route path="/project-management/messageManagementEdit" element={<MessageTemplateEditPage />} />
      <Route path="/project-management/commonScript" element={<CommonScriptPage />} />
      <Route path="/project-management/environmentManagement" element={<EnvironmentPage />} />
      <Route path="/project-management/log" element={<ProjectLogPage />} />
    </CustomRoutes>
  </Admin>
);

const hasValidToken = () => {
  const token = localStorage.getItem('token');
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return !(payload.exp && payload.exp * 1000 < Date.now());
  } catch {
    return true;
  }
};

const FullPage = ({ children }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, justifyContent: 'center', alignItems: 'center', minHeight: '100vh', p: 3, textAlign: 'center' }}>
    {children}
  </Box>
);

/** 链接指向打不开的项目：明确告知并给出回去的入口，不静默跳转（design.md §5.1.3）。 */
const ProjectUnavailable = () => {
  const navigate = useNavigate();
  return (
    <FullPage>
      <Typography variant="h6" fontWeight={800}>{translateNow('platform.unavailableTitle')}</Typography>
      <Typography variant="body2" sx={{ color: '#64748b' }}>{translateNow('platform.unavailableBody')}</Typography>
      <Button variant="contained" onClick={() => { setScope(null); navigate('/', { replace: true }); }}>{translateNow('platform.goToMyProject')}</Button>
    </FullPage>
  );
};

const ScopeGate = ({ children }) => {
  const t = useTenant();
  if (t.loading) return <FullPage><CircularProgress /></FullPage>;
  if (t.projectUnavailable || (t.me && t.organizationId !== 0 && !t.organization)) return <ProjectUnavailable />;
  return children;
};

/** 已选定组织 / 项目时的全部页面（地址里不带组织和项目）。 */
const ScopedApp = ({ organizationId, projectId }) => {
  // 在子组件渲染之前写入，保证第一个数据请求就发往正确的项目
  tenant.organizationId = organizationId;
  tenant.projectId = projectId;
  return (
    <TenantProvider key={`${organizationId}-${projectId}`} organizationId={organizationId} projectId={projectId}>
      <ScopeGate>
        <AdminApp basename="" />
      </ScopeGate>
    </TenantProvider>
  );
};

/**
 * 切换链接 /o/:oid/p/:pid/<路径>（切换器、跨项目跳转、旧书签都用它）：记下组织和项目，再把地址换成可读的 /<路径>。
 */
const ScopeSwitch = () => {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    setScope({ organizationId: Number(params.oid) || 0, projectId: Number(params.pid) || 0 });
    navigate(`/${params['*'] || ''}${location.search}`, { replace: true });
  }, [params, location.search, navigate]);
  return <FullPage><CircularProgress /></FullPage>;
};

/** 已登录但地址里没有项目：进入上次使用的项目（没有记录则进入第一个可访问的项目）。 */
const ContextRedirect = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(null);
    fetchMeContext()
      .then((me) => {
        if (!alive) return;
        const { organizationId, projectId } = pickLanding(me);
        if (location.pathname === '/login') navigate('/', { replace: true });
        setScope({ organizationId, projectId });
      })
      .catch((e) => {
        if (!alive) return;
        if (e.status === 401) {
          localStorage.removeItem('token');
          navigate('/login', { replace: true });
        } else {
          setError(e);
        }
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  if (error) {
    return (
      <FullPage>
        <Typography>{error.message}</Typography>
        <Button variant="outlined" onClick={() => setAttempt((n) => n + 1)}>{translateNow('ra.action.refresh')}</Button>
      </FullPage>
    );
  }
  return <FullPage><CircularProgress /></FullPage>;
};

/** 其余地址：登录页；或按 scope 存储里的组织 / 项目显示页面（没有就先进入上次使用的项目）。 */
const UnscopedApp = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const scope = useScope();
  const onLogin = location.pathname === '/login';
  // 基线风格的链接 ?orgId=…&pId=…：切到该组织 / 项目，并从地址里去掉这两个参数
  const query = new URLSearchParams(location.search);
  const linkOrg = Number(query.get('orgId')) || 0;
  const linkProject = Number(query.get('pId')) || 0;
  const fromLink = !onLogin && (linkOrg > 0 || linkProject > 0);
  useEffect(() => { if (onLogin) setScope(null); }, [onLogin]); // 换账号登录时不沿用上一个人的项目
  useEffect(() => {
    if (!fromLink) return;
    setScope({ organizationId: linkOrg, projectId: linkProject });
    query.delete('orgId'); query.delete('pId');
    const rest = query.toString();
    navigate(`${location.pathname}${rest ? `?${rest}` : ''}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromLink, linkOrg, linkProject]);
  if (onLogin || !scope || fromLink) { tenant.organizationId = null; tenant.projectId = null; }
  if (onLogin) return <AdminApp basename="" />;
  // 未登录时直接去登录页，不先渲染带菜单的布局（否则菜单会在没有令牌的情况下请求权限接口）
  if (!hasValidToken()) return <Navigate to="/login" replace />;
  if (fromLink) return <FullPage><CircularProgress /></FullPage>;
  if (!scope) return <ContextRedirect />;
  return <ScopedApp organizationId={scope.organizationId} projectId={scope.projectId} />;
};

/** 分享链接：免登录只读页面，不进入管理端外壳。 */
const SharedPage = () => <I18nContextProvider value={i18nProvider}><SharedReportPage /></I18nContextProvider>;
/** 邮件邀请的注册页：免登录。 */
const InvitePage = () => <I18nContextProvider value={i18nProvider}><InviteAcceptPage /></I18nContextProvider>;

const router = createHashRouter([
  { path: '/share/plan-report/:token', element: <SharedPage /> },
  { path: '/invite/:token', element: <InvitePage /> },
  { path: '/o/:oid/p/:pid/*', element: <ScopeSwitch /> },
  { path: '*', element: <UnscopedApp /> },
]);

const App = () => {
  const [ready, setReady] = useState(false);
  const [dateLocale, setDateLocale] = useState(undefined);
  const [uiLocale, setUiLocale] = useState(getLocale());

  // 先确定并加载语言，再渲染界面，避免先闪一下别的语言
  // 界面设置（平台名称 / Logo / 登录页图片 / 网站名称和图标），登录前也要用
  useEffect(() => { loadBranding(); }, []);
  useEffect(() => {
    let alive = true;
    initI18n().then((provider) => {
      if (!alive) return;
      i18nProvider = provider;
      setDateLocale(getDateLocale());
      setUiLocale(getLocale());
      setReady(true);
    });
    const off = onLocaleChange((l) => { setDateLocale(getDateLocale()); setUiLocale(l); });
    return () => { alive = false; off(); };
  }, []);

  if (!ready) return <FullPage><CircularProgress /></FullPage>;

  return (
    <ConfigProvider locale={uiLocale === 'zh-CN' ? arcoZhCN : arcoEnUS}>
      <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={dateLocale}>
        <RouterProvider router={router} />
      </LocalizationProvider>
    </ConfigProvider>
  );
};

export default App;
