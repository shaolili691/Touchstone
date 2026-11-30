import React, { useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Button, DatePicker, Input, Select, Table, TableColumnProps, Tooltip } from '@arco-design/web-react';
import { projectFetch } from '../../../services/api.ts';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard } from '../common.tsx';
import { usePagedList } from '../qa/qaCommon.tsx';

type LogRow = { id: number; operatorName?: string; module: string; type: string; content: string; path: string; createdAt: string };
type Options = { operators: { id: number; name: string }[]; types: string[]; modules: string[] };
type Filters = { operatorId?: number; range: string[]; type?: string; module?: string; keyword: string };

const defaultRange = () => {
  // end at the next whole minute so operations made in the current minute are included
  const end = new Date(Math.ceil((Date.now() + 1) / 60000) * 60000); const start = new Date(end.getTime() - 7 * 24 * 3600 * 1000);
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`;
  return [fmt(start), fmt(end)];
};
const empty = (): Filters => ({ range: defaultRange(), keyword: '' });

/** Project management › Log (baseline logCards, PROJECT mode): filter card on top, log table below. */
export const ProjectLogPage = () => {
  const translate = useTranslate();
  const [options, setOptions] = useState<Options>({ operators: [], types: [], modules: [] });
  const [draft, setDraft] = useState<Filters>(empty);
  const [applied, setApplied] = useState<Filters>(draft);
  useEffect(() => { projectFetch<Options>('/logs/options').then(setOptions).catch(() => {}); }, []);
  const params = useMemo(() => ({
    operatorId: applied.operatorId, type: applied.type, module: applied.module, keyword: applied.keyword || undefined,
    from: applied.range[0] ? new Date(applied.range[0]).toISOString() : undefined, to: applied.range[1] ? new Date(applied.range[1]).toISOString() : undefined,
  }), [applied]);
  const list = usePagedList<LogRow>('/logs', params);
  const set = (k: keyof Filters) => (v: any) => setDraft((d) => ({ ...d, [k]: v }));

  const columns: TableColumnProps<LogRow>[] = [
    { title: translate('pm.log.operator'), dataIndex: 'operatorName', width: 160, ellipsis: true, render: (v) => v || '-' },
    { title: translate('pm.log.target'), dataIndex: 'module', width: 160, render: (v) => translate(`pm.log.modules.${v}`) },
    { title: translate('pm.log.type'), dataIndex: 'type', width: 120, render: (v) => translate(`pm.log.types.${v}`) },
    { title: translate('pm.log.name'), dataIndex: 'content', ellipsis: true, render: (v, r) => <Tooltip content={r.path} mini><span>{v}</span></Tooltip> },
    { title: translate('pm.log.time'), dataIndex: 'createdAt', width: 180, render: (v) => formatDateTime(v) },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <MsCard>
        <div className="ms-log-filter" data-testid="log-filter">
          <Select allowClear showSearch prefix={translate('pm.log.operator')} placeholder={translate('pm.log.operatorPlaceholder')} value={draft.operatorId} onChange={set('operatorId')}
            filterOption={(input, opt: any) => String(opt?.props?.children ?? '').toLowerCase().includes(input.toLowerCase())}>
            {options.operators.map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
          </Select>
          <DatePicker.RangePicker showTime prefix={translate('pm.log.time')} value={draft.range} onChange={(v) => set('range')(v || defaultRange())} allowClear={false} />
          <Select prefix={translate('pm.log.type')} value={draft.type ?? ''} onChange={(v) => set('type')(v || undefined)}>
            <Select.Option value="">{translate('pm.log.all')}</Select.Option>
            {options.types.map((t) => <Select.Option key={t} value={t}>{translate(`pm.log.types.${t}`)}</Select.Option>)}
          </Select>
          <Select prefix={translate('pm.log.target')} value={draft.module ?? ''} onChange={(v) => set('module')(v || undefined)}>
            <Select.Option value="">{translate('pm.log.all')}</Select.Option>
            {options.modules.map((m) => <Select.Option key={m} value={m}>{translate(`pm.log.modules.${m}`)}</Select.Option>)}
          </Select>
          <Input allowClear prefix={translate('pm.log.name')} placeholder={translate('pm.log.namePlaceholder')} value={draft.keyword} onChange={set('keyword')} maxLength={255} />
          <div>
            <Button type="outline" onClick={() => setApplied(draft)} data-testid="log-search">{translate('pm.log.search')}</Button>
            <Button type="secondary" style={{ marginLeft: 8 }} onClick={() => { const e = empty(); setDraft(e); setApplied(e); }}>{translate('pm.log.reset')}</Button>
          </div>
        </div>
      </MsCard>
      <MsCard title={translate('pm.log.title')}>
        <Table<LogRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} border={false} pagination={{ ...list.pagination, showJumper: true }} />
      </MsCard>
    </div>
  );
};
