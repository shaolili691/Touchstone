// 接口测试的自定义端点（非标准 react-admin CRUD 的动作，如 /test、/run、/send）统一走这里。
// 接口测试的数据属于项目（design.md §5.4）：传入的是项目内的相对路径，例如 `/connections/3/test`，
// 实际请求 /api/v1/projects/{当前项目}/connections/3/test。
import { projectFetch } from './api.ts';

export const apiGet = <T = any>(path: string): Promise<T> => projectFetch<T>(path);

export const apiPost = <T = any>(path: string, body?: any): Promise<T> =>
  projectFetch<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined });

export const apiPut = <T = any>(path: string, body?: any): Promise<T> =>
  projectFetch<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined });

export const apiDelete = <T = any>(path: string): Promise<T> => projectFetch<T>(path, { method: 'DELETE' });
