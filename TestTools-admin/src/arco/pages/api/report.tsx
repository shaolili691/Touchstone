import React, { useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Button, Collapse, Drawer, Empty, Input, Message, Select, Space, Spin, Table, TableColumnProps, Tabs } from '@arco-design/web-react';
import { IconDelete, IconEye, IconRefresh } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, confirmDanger, useRun } from '../common.tsx';
import { Donut, Stat, post, usePagedList } from '../qa/qaCommon.tsx';
import { ProtocolTag, ResponsePanel, ResultTag } from './apiCommon.tsx';

type ReportRow = {
  id: number; name: string; type: string; resourceNum: number; status: string; triggerMode: string; startTime: string; durationMs: number;
  stepTotal: number; stepSuccess: number; stepError: number; stepSkipped: number; assertionTotal: number; assertionPass: number; createdBy?: string; environmentName?: string;
};

const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : '0%');

/** Report detail: summary + every step with its request and response. */
export const ApiReportDrawer = ({ id, onClose }: { id: number; onClose: () => void }) => {
  const translate = useTranslate();
  const [data, setData] = useState<any>(null);
  useEffect(() => { projectFetch(`/api-reports/${id}`).then(setData).catch((e) => { Message.error(e.message); onClose(); }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = data?.report;
  return (
    <Drawer visible width={1100} footer={null} onCancel={onClose} unmountOnExit
      title={r ? <Space>{r.name}<ResultTag code={r.status} /></Space> : translate('apiTest.report.detail')}>
      {!data ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <div>
          <div style={{ display: 'flex', gap: 24, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
            <Donut size={120} parts={[
              { value: r.stepSuccess, color: 'rgb(var(--success-6))' }, { value: r.stepError, color: 'rgb(var(--danger-6))' }, { value: r.stepSkipped, color: 'var(--color-text-input-border)' },
            ]} center={<><div style={{ fontSize: 18, fontWeight: 500 }}>{pct(r.stepSuccess, r.stepTotal)}</div><div style={{ fontSize: 12, color: 'var(--color-text-4)' }}>{translate('apiTest.report.passRate')}</div></>} />
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', flex: 1 }}>
              <Stat label={translate('apiTest.report.type')} value={translate(`apiTest.report.types.${r.type}`)} />
              <Stat label={translate('apiTest.report.steps')} value={r.stepTotal} />
              <Stat label={translate('apiTest.result.SUCCESS')} value={r.stepSuccess} color="rgb(var(--success-6))" />
              <Stat label={translate('apiTest.result.ERROR')} value={r.stepError} color="rgb(var(--danger-6))" />
              <Stat label={translate('apiTest.result.SKIPPED')} value={r.stepSkipped} />
              <Stat label={translate('apiTest.report.assertionRate')} value={`${r.assertionPass}/${r.assertionTotal}`} />
              <Stat label={translate('apiTest.duration')} value={`${r.durationMs} ms`} />
            </div>
          </div>
          <div style={{ color: 'var(--color-text-3)', marginBottom: 12 }}>
            {translate('apiTest.report.trigger')}: {translate(`apiTest.trigger.${r.triggerMode}`, { _: r.triggerMode })} · {translate('apiTest.report.operator')}: {r.createdBy || '-'} · {translate('pm.env.environment')}: {r.environmentName || translate('pm.env.noEnvironment')} · {formatDateTime(r.startTime)}
          </div>
          <div className="ms-section-title">{translate('apiTest.report.stepList')}</div>
          {data.steps.length === 0 ? <Empty /> : (
            <Collapse defaultActiveKey={data.steps.length === 1 ? [String(data.steps[0].id)] : []} bordered={false}>
              {data.steps.map((s: any) => (
                <Collapse.Item key={s.id} name={String(s.id)} header={(
                  <Space>
                    <span style={{ color: 'var(--color-text-4)' }}>#{s.sort}</span>
                    <ResultTag code={s.status} />
                    <ProtocolTag protocol={s.protocol} />
                    <span>{s.name}</span>
                    <span style={{ color: 'var(--color-text-4)' }}>{translate(`apiTest.stepType.${s.stepType}`, { _: s.stepType })} · {s.durationMs} ms</span>
                  </Space>
                )}>
                  {s.status === 'SKIPPED' ? <div style={{ color: 'var(--color-text-4)' }}>{translate('apiTest.report.skipped')}</div> : (
                    <ResponsePanel protocol={s.protocol} result={{
                      protocol: s.protocol, status: s.status, durationMs: s.durationMs, request: s.request, response: s.response,
                      assertions: Array.isArray(s.assertions) ? s.assertions : [], extracted: s.extracted || {}, error: s.error, logs: Array.isArray(s.logs) ? s.logs : [],
                    }} />
                  )}
                </Collapse.Item>
              ))}
            </Collapse>
          )}
        </div>
      )}
    </Drawer>
  );
};

export const ApiReportPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [type, setType] = useState<string>('');
  const [status, setStatus] = useState<string | undefined>();
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const list = usePagedList<ReportRow>('/api-reports', { type: type || undefined, status, keyword });
  const run = useRun(() => { list.reload(); setSelected([]); });
  const canDelete = tenant.can('api.report:delete');
  const columns: TableColumnProps<ReportRow>[] = [
    { title: translate('apiTest.report.name'), dataIndex: 'name', ellipsis: true, render: (v, r) => <Button type="text" size="mini" style={{ padding: 0 }} onClick={() => setOpen(r.id)}>{v}</Button> },
    { title: translate('apiTest.report.type'), dataIndex: 'type', width: 110, render: (v) => translate(`apiTest.report.types.${v}`) },
    { title: translate('apiTest.report.status'), dataIndex: 'status', width: 100, render: (v) => <ResultTag code={v} /> },
    { title: translate('apiTest.report.trigger'), dataIndex: 'triggerMode', width: 110, render: (v) => translate(`apiTest.trigger.${v}`, { _: v }) },
    { title: translate('apiTest.report.steps'), width: 150, render: (_v, r) => <span><span style={{ color: 'rgb(var(--success-6))' }}>{r.stepSuccess}</span> / <span style={{ color: 'rgb(var(--danger-6))' }}>{r.stepError}</span> / {r.stepTotal}</span> },
    { title: translate('apiTest.report.assertionRate'), width: 120, render: (_v, r) => pct(r.assertionPass, r.assertionTotal) },
    { title: translate('apiTest.duration'), dataIndex: 'durationMs', width: 110, render: (v) => `${v} ms` },
    { title: translate('apiTest.report.operator'), dataIndex: 'createdBy', width: 120 },
    { title: translate('apiTest.report.startTime'), dataIndex: 'startTime', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), width: 110, fixed: 'right', render: (_v, r) => (
        <Space size={4}>
          <Button size="mini" type="text" icon={<IconEye />} aria-label="view" onClick={() => setOpen(r.id)} />
          {canDelete && <Button size="mini" type="text" status="danger" icon={<IconDelete />} aria-label="delete"
            onClick={() => confirmDanger(translate('apiTest.report.deleteConfirm', { name: r.name }), '', translate('common.delete'), () => run(() => post('/api-reports/batch-delete', { ids: [r.id] }), 'common.deleted'))} />}
        </Space>
      ),
    },
  ];
  return (
    <MsCard full>
      <Tabs activeTab={type} onChange={setType} type="rounded" style={{ marginBottom: 12 }}>
        <Tabs.TabPane key="" title={translate('apiTest.report.all')} />
        <Tabs.TabPane key="API_CASE" title={translate('apiTest.report.types.API_CASE')} />
        <Tabs.TabPane key="SCENARIO" title={translate('apiTest.report.types.SCENARIO')} />
      </Tabs>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {canDelete && selected.length > 0 && (
          <Button status="danger" onClick={() => confirmDanger(translate('apiTest.report.batchDeleteConfirm', { count: selected.length }), '', translate('common.delete'),
            () => run(() => post('/api-reports/batch-delete', { ids: selected }), 'common.deleted'))}>{translate('qa.batchDelete')}</Button>
        )}
        <div style={{ flex: 1 }} />
        <Select allowClear value={status} onChange={setStatus} placeholder={translate('apiTest.report.status')} style={{ width: 130 }}>
          {['SUCCESS', 'ERROR'].map((s) => <Select.Option key={s} value={s}>{translate(`apiTest.result.${s}`)}</Select.Option>)}
        </Select>
        <Input.Search allowClear placeholder={translate('apiTest.report.search')} value={keyword} onChange={setKeyword} style={{ width: 240 }} />
        <Button icon={<IconRefresh />} onClick={list.reload} aria-label="refresh" />
      </div>
      <Table<ReportRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} border={false} scroll={{ x: 1200 }}
        rowSelection={canDelete ? { type: 'checkbox', selectedRowKeys: selected, onChange: (k) => setSelected(k as number[]) } : undefined} />
      {open && <ApiReportDrawer id={open} onClose={() => setOpen(null)} />}
    </MsCard>
  );
};
