import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { apiFetch, ApiError, PROJECT_SECTIONS } from '../services/api.ts';
import { findActive, NAVIGATION } from '../navigation.tsx';

/**
 * The signed-in user: who they are, which organizations and projects they can switch between (design.md §5.1.3),
 * and their permission points at each level (design.md §5.1.8).
 */

export interface ProjectOption { id: number; name: string; enabledModules: string[]; permissions: string[] }
export interface OrganizationOption { id: number; name: string; isAdmin: boolean; permissions: string[]; projects: ProjectOption[] }
export interface MeContext {
  userId: number;
  username: string;
  name?: string | null;
  isSystemAdmin: boolean;
  systemPermissions: string[];
  locale?: string | null;
  timeZone?: string | null;
  systemDefaultLocale: string;
  /** System parameter "file size limit" in MB (0 never comes back: the server sends the effective limit). */
  fileSizeLimitMb?: number;
  lastOrganizationId?: number | null;
  lastProjectId?: number | null;
  lastProjects: Record<string, number>;
  organizations: OrganizationOption[];
}

let fileLimitMb = 50;
/** Effective upload limit in bytes (System › System parameter › File size limit). */
export const fileSizeLimitBytes = () => fileLimitMb * 1024 * 1024;
export const fetchMeContext = () => apiFetch<MeContext>('/v1/me/context').then((m) => { if (m.fileSizeLimitMb) fileLimitMb = m.fileSizeLimitMb; return m; });

/** Where to land: last used organization/project if still accessible, otherwise the first accessible one. 0 = none. */
export const pickLanding = (me: MeContext, preferredOrganizationId?: number | null): { organizationId: number; projectId: number } => {
  const ws = me.organizations.find((w) => w.id === (preferredOrganizationId ?? me.lastOrganizationId)) || me.organizations.find((w) => w.projects.length > 0) || me.organizations[0];
  if (!ws) return { organizationId: 0, projectId: 0 };
  const remembered = me.lastProjects?.[String(ws.id)] ?? (ws.id === me.lastOrganizationId ? me.lastProjectId : undefined);
  const project = ws.projects.find((p) => p.id === remembered) || ws.projects[0];
  return { organizationId: ws.id, projectId: project ? project.id : 0 };
};

/**
 * A link that switches to an organization / project and then opens `sub` there. The address bar never keeps this prefix:
 * the "/o/:oid/p/:pid/*" route stores the scope and replaces the address with `sub` (baseline style: readable paths only).
 */
export const scopePath = (organizationId: number, projectId: number, sub = '') => `/o/${organizationId}/p/${projectId}${sub}`;

/*
 * The current organization / project lives here, not in the address. It is kept per browser tab (sessionStorage) so a refresh
 * stays where it was and two tabs can work in different projects; a new tab without it starts at the user's last location.
 */
export type Scope = { organizationId: number; projectId: number };
const SCOPE_KEY = 'tt.scope';
const loadScope = (): Scope | null => {
  try {
    const s = JSON.parse(sessionStorage.getItem(SCOPE_KEY) || 'null');
    return s && Number.isInteger(s.organizationId) && Number.isInteger(s.projectId) ? { organizationId: s.organizationId, projectId: s.projectId } : null;
  } catch { return null; }
};
let currentScope: Scope | null = loadScope();
const scopeListeners = new Set<() => void>();
export const getScope = () => currentScope;
export const setScope = (next: Scope | null) => {
  if (next && currentScope && next.organizationId === currentScope.organizationId && next.projectId === currentScope.projectId) return;
  currentScope = next;
  try { if (next) sessionStorage.setItem(SCOPE_KEY, JSON.stringify(next)); else sessionStorage.removeItem(SCOPE_KEY); } catch { /* private mode */ }
  scopeListeners.forEach((l) => l());
};
export const useScope = () => useSyncExternalStore((l) => { scopeListeners.add(l); return () => { scopeListeners.delete(l); }; }, getScope);

interface TenantState {
  loading: boolean;
  error: ApiError | null;
  me: MeContext | null;
  organizationId: number;
  projectId: number;
  organization: OrganizationOption | null;
  project: ProjectOption | null;
  /** The URL names a project the user cannot open (disabled, deleted, or not a member). */
  projectUnavailable: boolean;
  basename: string;
  reload: () => Promise<void>;
  switchOrganization: (organizationId: number) => void;
  switchProject: (projectId: number) => void;
  isModuleEnabled: (module: string) => boolean;
  /**
   * Does the user hold this permission point here? "system.*" / "personal.*" are checked against the system level,
   * "org.*" against the current organization, everything else against the current project.
   * Used to hide menus and buttons; the server enforces the same rule on every request.
   */
  can: (permission: string) => boolean;
}

const TenantCtx = createContext<TenantState | null>(null);

export const useTenant = (): TenantState => {
  const ctx = useContext(TenantCtx);
  if (!ctx) throw new Error('useTenant must be used inside TenantProvider');
  return ctx;
};

/** Same as useTenant, but returns null outside a project scope (e.g. on the sign-in page). */
export const useTenantOptional = (): TenantState | null => useContext(TenantCtx);

/** Shortcut: const can = usePermission(); can('case:add') */
export const usePermission = () => useTenant().can;

const rememberLocation = (projectId: number, organizationId: number) => {
  apiFetch('/v1/me/preference', { method: 'PUT', body: JSON.stringify(projectId ? { lastProjectId: projectId } : { lastOrganizationId: organizationId }) }).catch(() => {});
};

export const TenantProvider = ({ organizationId, projectId, children }: { organizationId: number; projectId: number; children: React.ReactNode }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [me, setMe] = useState<MeContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  // Paths are readable (no /o/…/p/… prefix); the scope comes from the scope store
  const basename = '';

  const reload = useCallback(async () => {
    if (!localStorage.getItem('token')) { setLoading(false); return; }
    try { setMe(await fetchMeContext()); setError(null); }
    catch (e: any) {
      setError(e);
      // The account was disabled or deleted while signed in: end the session
      if (e?.status === 401) { localStorage.removeItem('token'); navigate('/login', { replace: true }); }
    }
    finally { setLoading(false); }
  }, [navigate]);
  useEffect(() => { reload(); }, [reload]);

  const organization = useMemo(() => me?.organizations.find((w) => w.id === organizationId) || null, [me, organizationId]);
  const project = useMemo(() => organization?.projects.find((p) => p.id === projectId) || null, [organization, projectId]);

  // Remember where the user is, so the next sign-in comes back here
  useEffect(() => { if (project) rememberLocation(project.id, organizationId); }, [project, organizationId]);

  /** First path segment under the scope, e.g. "functionalCases" */
  const currentSection = location.pathname.split('/').filter(Boolean)[0] || '';

  const switchProject = useCallback((targetProjectId: number) => {
    const target = organization?.projects.find((p) => p.id === targetProjectId);
    if (!target) return;
    // Stay in the same module; if the target project has that module turned off, go to its home
    const module = PROJECT_SECTIONS[currentSection];
    const keep = currentSection && (!module || module === 'settings' || target.enabledModules.includes(module));
    // Same menu page (e.g. the case list), without the detail ids of the old project
    const page = keep ? findActive(NAVIGATION, location.pathname).page?.path : undefined;
    navigate(scopePath(organizationId, target.id, page || ''));
  }, [organization, organizationId, currentSection, location.pathname, navigate]);

  const switchOrganization = useCallback((targetOrganizationId: number) => {
    if (!me) return;
    const landing = pickLanding(me, targetOrganizationId);
    if (!landing.projectId) rememberLocation(0, landing.organizationId);
    navigate(scopePath(landing.organizationId, landing.projectId));
  }, [me, navigate]);

  const can = useCallback((permission: string) => {
    if (!me) return false;
    if (permission.startsWith('system.') || permission.startsWith('personal.')) return me.systemPermissions.includes(permission);
    if (permission.startsWith('org.')) return !!organization && organization.permissions.includes(permission);
    return !!project && project.permissions.includes(permission);
  }, [me, organization, project]);

  const value: TenantState = {
    loading, error, me, organizationId, projectId, organization, project, basename, reload, switchOrganization, switchProject, can,
    projectUnavailable: !loading && !!me && projectId !== 0 && !project,
    isModuleEnabled: (module: string) => !project || project.enabledModules.includes(module),
  };
  return <TenantCtx.Provider value={value}>{children}</TenantCtx.Provider>;
};
