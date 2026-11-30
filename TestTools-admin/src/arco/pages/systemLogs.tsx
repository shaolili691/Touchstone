import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { Button, DatePicker, Input, Link, Message, Select, Table, TableColumnProps, Tooltip, TreeSelect } from '@arco-design/web-react';
import { apiFetch } from '../../services/api.ts';
import { scopePath, useTenant } from '../../context/TenantContext.tsx';
import { formatDateTime } from '../../i18n/index.ts';
import { MsCard } from './common.tsx';

/*
 * System › Log (baseline logCards, SYSTEM mode): filter card (operator, time, operating range, type, object, name) and the
 * operation log table. Ranges: System (everything) or organizations / projects. Names of project items link to the module page.
 */

type LogRow = {
  id: number; operatorName?: string; organizationId?: number; organizationName?: string; projectId?: number; projectName?: string;
  module: string; type: string; content: string; path: string; createdAt: string;
};
type Options = {
  operators: { id: number; name: string; username: string; email?: string }[];
  organizations: { id: number; name: string; projects: { id: number; name: string }[] }[];
  types: string[];
  modules: { system: string[]; organization: string[]; project: string[] };
};
type Filters = { operatorId?: number; range: string[]; ranges: string[]; type?: string; modules: string[]; keyword: string };

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
/** Last month up to now (baseline default), ending at the next whole minute so operations made right now are included. */
const defaultRange = () => {
  const end = new Date(Math.ceil((Date.now() + 1) / 60000) * 60000);
  const start = new Date(end); start.setMonth(start.getMonth() - 1);
  return [fmt(start), fmt(end)];
};
const empty = (): Filters => ({ range: defaultRange(), ranges: ['system'], modules: [], keyword: '' });

/** Project log modules → the page they live on (for the name link). */
const PROJECT_PAGES: Record<string, string> = {
  functionalCase: '/case-management/featureCase', caseReview: '/case-management/caseManagementReview', testPlan: '/test-plan/testPlanIndex',
  bug: '/bug-management/index', apiDebug: '/api-test/debug', apiDefinition: '/api-test/management', apiScenario: '/api-test/scenario',
  apiReport: '/api-test/report', projectInfo: '/project-management/permission', projectTemplate: '/project-management/projectManagementTemplate',
  projectFile: '/project-management/fileManagement', projectMessage: '/project-management/messageManagement',
  projectScript: '/project-management/commonScript', projectEnvironment: '/project-management/environmentManagement',
};
const SYSTEM_PAGES: Record<string, string> = {
  systemUser: '/setting/system/user', systemGroup: '/setting/system/usergroup', systemOrgProject: '/setting/system/organization-and-project',
  systemParameter: '/setting/system/parameter', systemPool: '/setting/system/resourcePool', systemPlugin: '/setting/system/pluginManager',
};

export const SystemLogPage = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const tenant = useTenant();
  const [options, setOptions] = useState<Options>({ operators: [], organizations: [], types: [], modules: { system: [], organization: [], project: [] } });
  const [draft, setDraft] = useState<Filters>(empty);
  const [applied, setApplied] = useState<Filters>(draft);
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => { apiFetch<Options>('/v1/system/logs/options').then(setOptions).catch((e) => Message.error(e.message)); }, []);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    const put = (k: string, v: any) => { if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); };
    put('operatorId', applied.operatorId); put('type', applied.type); put('keyword', applied.keyword.trim());
    put('ranges', applied.ranges.join(',')); put('modules', applied.modules.join(','));
    if (applied.range[0]) put('from', new Date(applied.range[0]).toISOString());
    if (applied.range[1]) put('to', new Date(applied.range[1]).toISOString());
    put('sort', sort);
    return p.toString();
  }, [applied, sort]);
  useEffect(() => { setPage(1); }, [query]);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await apiFetch<{ items: LogRow[]; total: number }>(`/v1/system/logs?${query}&page=${page}&pageSize=${pageSize}`);
      setData(r.items); setTotal(r.total);
    } catch (e: any) { Message.error(e.message); setData([]); setTotal(0); } finally { setLoading(false); }
  }, [query, page, pageSize]);
  useEffect(() => { load(); }, [load]);

  const set = (k: keyof Filters) => (v: any) => setDraft((d) => ({ ...d, [k]: v }));
  const moduleLabel = (m: string) => (options.modules.project.includes(m) || m === 'other' ? translate(`pm.log.modules.${m}`) : translate(`sys.log.modules.${m}`));
  const typeLabel = (t: string) => (t === 'LOGIN' || t === 'LOGOUT' ? translate(`sys.log.types.${t}`) : translate(`pm.log.types.${t}`));

  const rangeTree = useMemo(() => [
    { key: 'system', title: translate('sys.log.system') },
    ...options.organizations.map((o) => ({
      key: `org:${o.id}`, title: o.name,
      children: o.projects.map((p) => ({ key: `project:${p.id}`, title: p.name })),
    })),
  ], [options.organizations, translate]);
  const moduleTree = useMemo(() => [
    { key: 'g:system', title: translate('sys.log.system'), selectable: false, children: options.modules.system.map((m) => ({ key: m, title: moduleLabel(m) })) },
    { key: 'g:org', title: translate('sys.log.organization'), selectable: false, children: options.modules.organization.map((m) => ({ key: m, title: moduleLabel(m) })) },
    { key: 'g:project', title: translate('sys.log.project'), selectable: false, children: options.modules.project.map((m) => ({ key: m, title: moduleLabel(m) })) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [options.modules, translate]);

  const rangeText = (r: LogRow) => (r.projectId ? `${r.organizationName ?? '-'}/${r.projectName ?? '-'}` : r.organizationId ? (r.organizationName ?? '-') : translate('sys.log.system'));
  const objectText = (r: LogRow) => {
    if (r.module === 'login') return translate('sys.log.system');
    if (r.projectId) return moduleLabel(r.module);
    return `${translate(r.organizationId ? 'sys.log.organization' : 'sys.log.system')}/${moduleLabel(r.module)}`;
  };
  const linkOf = (r: LogRow): string | null => {
    if (r.type === 'DELETE' || r.type === 'LOGIN' || r.type === 'LOGOUT') return null;
    if (r.projectId && r.organizationId && PROJECT_PAGES[r.module]) return scopePath(r.organizationId, r.projectId, PROJECT_PAGES[r.module]);
    if (!r.organizationId && SYSTEM_PAGES[r.module]) return scopePath(tenant.organizationId, tenant.projectId, SYSTEM_PAGES[r.module]);
    return null;
  };

  const columns: TableColumnProps<LogRow>[] = [
    { title: translate('sys.log.operator'), dataIndex: 'operatorName', width: 150, ellipsis: true, render: (v) => v || '-' },
    { title: translate('sys.log.range'), key: 'range', width: 180, ellipsis: true, render: (_v, r) => rangeText(r) },
    { title: translate('sys.log.object'), key: 'object', width: 200, ellipsis: true, render: (_v, r) => objectText(r) },
    { title: translate('sys.log.type'), dataIndex: 'type', width: 120, render: (v) => typeLabel(v) },
    {
      title: translate('sys.log.name'), dataIndex: 'content', ellipsis: true,
      render: (v, r) => {
        const text = r.type === 'LOGIN' ? translate('sys.log.loginOk', { name: v }) : r.type === 'LOGOUT' ? translate('sys.log.logoutOk', { name: v }) : v;
        const to = linkOf(r);
        return (
          <Tooltip content={r.path} mini position="tl">
            {to ? <Link onClick={() => navigate(to)} data-testid="log-name-link">{text}</Link> : <span>{text}</span>}
          </Tooltip>
        );
      },
    },
    {
      title: translate('sys.log.time'), dataIndex: 'createdAt', width: 200, fixed: 'right', sorter: true, sortDirections: ['descend', 'ascend'],
      sortOrder: sort === 'asc' ? 'ascend' : 'descend', render: (v) => formatDateTime(v),
    },
  ];

  return (
    <div className="ms-syslog" data-testid="system-log">
      <MsCard>
        <div className="ms-syslog-filter" data-testid="log-filter">
          <Select allowClear showSearch prefix={translate('sys.log.operator')} placeholder={translate('sys.log.operatorPlaceholder')} value={draft.operatorId} onChange={set('operatorId')}
            filterOption={(input, opt: any) => String(opt?.props?.extra ?? '').toLowerCase().includes(input.trim().toLowerCase())} data-testid="log-operator">
            {options.operators.map((o) => (
              <Select.Option key={o.id} value={o.id} extra={`${o.name} ${o.username} ${o.email ?? ''}`}>{o.name}</Select.Option>
            ))}
          </Select>
          <DatePicker.RangePicker showTime prefix={translate('sys.log.time')} value={draft.range} separator={translate('sys.log.to')}
            onChange={(v) => set('range')(v || defaultRange())} allowClear={false} />
          <TreeSelect multiple allowClear treeData={rangeTree} value={draft.ranges} prefix={translate('sys.log.range')} placeholder={translate('sys.log.selectPlaceholder')}
            onChange={(v: string[]) => {
              // "System" means everything: choosing it clears the others, choosing anything else drops "System"
              const added = v.filter((x) => !draft.ranges.includes(x));
              set('ranges')(added.includes('system') ? ['system'] : v.filter((x) => x !== 'system'));
            }} maxTagCount={3} data-testid="log-range" />
          <Select prefix={translate('sys.log.type')} value={draft.type ?? ''} onChange={(v) => set('type')(v || undefined)} data-testid="log-type">
            <Select.Option value="">{translate('pm.log.all')}</Select.Option>
            {options.types.map((t) => <Select.Option key={t} value={t}>{typeLabel(t)}</Select.Option>)}
          </Select>
          <TreeSelect multiple allowClear treeData={moduleTree} value={draft.modules} prefix={translate('sys.log.object')} placeholder={translate('sys.log.selectPlaceholder')}
            onChange={(v: string[]) => set('modules')(v)} maxTagCount={3} data-testid="log-object" />
          <Input allowClear prefix={translate('sys.log.name')} placeholder={translate('sys.log.namePlaceholder')} value={draft.keyword} onChange={set('keyword')} maxLength={255}
            onPressEnter={() => setApplied(draft)} />
          <div className="ms-syslog-actions">
            <Button type="outline" onClick={() => setApplied({ ...draft })} data-testid="log-search">{translate('sys.log.search')}</Button>
            <Button type="secondary" onClick={() => { const e = empty(); setDraft(e); setApplied(e); }} data-testid="log-reset">{translate('sys.log.reset')}</Button>
          </div>
        </div>
      </MsCard>
      <MsCard>
        <div className="ms-syslog-title">{translate('sys.log.title')}</div>
        <Table<LogRow> rowKey="id" loading={loading} columns={columns} data={data} border={false} scroll={{ x: 1100 }}
          onChange={(_p, sorter: any) => { if (sorter && 'direction' in sorter) setSort(sorter.direction === 'ascend' ? 'asc' : 'desc'); }}
          pagination={{
            current: page, pageSize, total, showTotal: true, sizeCanChange: true, showJumper: true, sizeOptions: [10, 20, 50, 100],
            onChange: (p, s) => { setPage(p); setPageSize(s); },
          }} />
      </MsCard>
    </div>
  );
};
