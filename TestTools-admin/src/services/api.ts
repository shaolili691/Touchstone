import { getLocale, translateNow } from '../i18n/index.ts';

/**
 * The single HTTP client for the v1 API (design.md §8): adds the token and the current language,
 * and turns error responses `{ code, message, details }` into an ApiError whose message is already
 * translated (error.<code>), falling back to the server's English message.
 */
export const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5180/api';

export class ApiError extends Error {
  status: number;
  code?: string;
  body?: any;
  constructor(status: number, message: string, code?: string, body?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** The project the current page belongs to; set from the URL (/o/:organizationId/p/:projectId) before anything renders. */
export const tenant: { organizationId: number | null; projectId: number | null } = { organizationId: null, projectId: null };

/** react-admin resources whose data belongs to a project. The data provider sends them to /v1/projects/{id}/... */
export const PROJECT_RESOURCES: Record<string, string> = {
  connections: 'api',
  globalParameters: 'api',
  testCases: 'api',
  versions: 'api',
  scheduledTasks: 'api',
  testRunReports: 'api',
};

/**
 * First URL segment of every page that needs a current project -> the project module it belongs to
 * ("settings" = project settings, which have no module switch).
 */
export const PROJECT_SECTIONS: Record<string, string> = {
  ...PROJECT_RESOURCES, requestTester: 'api', 'api-test': 'api', 'project-management': 'settings', workbench: 'workbench',
  'case-management': 'case', 'test-plan': 'plan', 'bug-management': 'bug',
};

export const projectPath = (path: string): string => {
  if (!tenant.projectId) throw new ApiError(400, translateNow('error.project.required', 'Please choose a project first.'), 'project.required');
  return `/v1/projects/${tenant.projectId}${path.startsWith('/') ? path : `/${path}`}`;
};

export const authHeaders = (): Record<string, string> => {
  const token = localStorage.getItem('token');
  return { 'Accept-Language': getLocale(), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
};

export const toApiError = (status: number, body: any): ApiError => {
  const code = body && typeof body === 'object' ? body.code : undefined;
  const serverMessage = body && typeof body === 'object' ? body.message : undefined;
  const message = code ? translateNow(`error.${code}`, serverMessage) : (serverMessage || translateNow('common.requestFailed', 'Request failed'));
  return new ApiError(status, message, code, body);
};

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders(), ...(init.headers || {}) },
    });
  } catch {
    throw new ApiError(0, translateNow('ra.notification.http_error', 'Server communication error'));
  }
  const text = await response.text();
  let body: any = null;
  if (text) { try { body = JSON.parse(text); } catch { body = text; } }
  if (!response.ok) throw toApiError(response.status, body);
  return body as T;
}

/** Shortcut for project-level endpoints: projectFetch('/testPlans/3/cases') */
export const projectFetch = <T = any>(path: string, init: RequestInit = {}) => apiFetch<T>(projectPath(path), init);
