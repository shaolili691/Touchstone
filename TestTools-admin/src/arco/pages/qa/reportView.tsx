import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Space, Table, Tag, Tooltip } from '@arco-design/web-react';
import { IconBug, IconCheckCircle, IconDashboard } from '@arco-design/web-react/icon';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard } from '../common.tsx';
import { Donut, EnumSelect, EnumTag } from './qaCommon.tsx';
import { RichEditor, RichView, toEditorHtml } from './qaExtras.tsx';

/*
 * Test plan report body (baseline report detail): header (name, execution time, actions), analysis cards (report /
 * execution / functional / API / scenario), report summary (rich text), bug details, case details, API and scenario details.
 * Shared by the report detail page, the public share page and the custom report preview.
 */

/** Report sections: their order / visibility and custom text blocks come from a custom report's layout. */
export type ReportSection = { key: 'summary' | 'functional' | 'api' | 'scenario' | 'custom'; show: boolean; title?: string; content?: string; id?: string };
export const defaultSections = (): ReportSection[] => [
  { key: 'summary', show: true }, { key: 'functional', show: true }, { key: 'api', show: true }, { key: 'scenario', show: true },
];
export const sectionsOf = (layoutJson?: string | null): ReportSection[] => {
  if (!layoutJson) return defaultSections();
  try { const v = JSON.parse(layoutJson); if (Array.isArray(v)) return v.filter((x) => x && typeof x.key === 'string'); } catch { /* fall back */ }
  return defaultSections();
};

export type ReportBug = { id: number; num: number; title: string; status: string; statusName?: string | null; severity?: string; handler?: string | null; caseCount: number };
export type ReportData = {
  report: any; plan?: { id: number; num: number; name: string; type?: string } | null; cases: any[]; apiCases?: any[]; apiScenarios?: any[];
  startTime?: string | null; endTime?: string | null; bugs?: ReportBug[];
};
type T = (k: string, o?: any) => string;

/** Execution time in the header (baseline format, see formatDateTime). */
export const reportTime = (v?: string | null) => formatDateTime(v);
const pct = (n: number, total: number) => `${total ? ((100 * n) / total).toFixed(2) : '0.00'}%`;

/** Status colors of the report charts (baseline: pending grey, success green, fake error yellow, block purple, error red). */
const C = {
  PENDING: 'var(--color-fill-3)', SUCCESS: 'rgb(var(--success-6))', FAKE_ERROR: 'rgb(var(--warning-5))', BLOCKED: 'rgb(var(--purple-5))', ERROR: 'rgb(var(--danger-6))',
};
type Row = { key: keyof typeof C; label: string; value: number };

const AnalysisCard = ({ title, children, className, testId }: { title: string; children: React.ReactNode; className?: string; testId?: string }) => (
  <div className={`ms-rp-card ${className || ''}`} data-testid={testId}>
    <div className="ms-rp-card-title">{title}</div>
    {children}
  </div>
);

const ReportAnalysis = ({ r, translate }: { r: any; translate: T }) => {
  const items = [
    { icon: <IconDashboard />, label: translate('qa.rd.threshold'), value: Number(r.passThreshold || 0).toFixed(2), unit: '%', danger: false },
    { icon: <IconCheckCircle />, label: translate('qa.plan.passRate'), value: Number(r.passRate || 0).toFixed(2), unit: '%', danger: false },
    { icon: <IconCheckCircle />, label: translate('qa.rd.completion'), value: Number(r.executeRate || 0).toFixed(2), unit: '%', danger: false },
    { icon: <IconBug />, label: translate('qa.rd.totalDefects'), value: String(r.bugCount || 0), unit: translate('qa.rd.number'), danger: true },
  ];
  return (
    <AnalysisCard title={translate('qa.rd.reportAnalysis')} className="ms-rp-card-report" testId="rp-report-analysis">
      <div className="ms-rp-metrics">
        {items.map((m) => (
          <div key={m.label} className="ms-rp-metric">
            <span className={`ms-rp-metric-icon ${m.danger ? 'is-danger' : ''}`}>{m.icon}</span>
            <span className="ms-rp-metric-label">{m.label}</span>
            <span className="ms-rp-metric-value">{m.value}<span className="ms-rp-unit">({m.unit})</span></span>
          </div>
        ))}
      </div>
    </AnalysisCard>
  );
};

const ExecutionAnalysis = ({ rows, translate }: { rows: Row[]; translate: T }) => {
  const total = rows.reduce((s, x) => s + x.value, 0);
  return (
    <AnalysisCard title={translate('qa.rd.executionAnalysis')} className="ms-rp-card-exec" testId="rp-exec-analysis">
      <div className="ms-rp-exec">
        <Donut size={150} parts={rows.map((x) => ({ value: x.value, color: C[x.key] }))}
          center={<><div className="ms-rp-donut-label">{translate('qa.rd.total')}</div><div className="ms-rp-donut-value">{total}</div></>} />
        <div className="ms-rp-legend">
          {rows.map((x) => (
            <React.Fragment key={x.key}>
              <span className="ms-rp-legend-name"><i style={{ background: C[x.key] }} />{x.label}</span>
              <span className="ms-rp-legend-count">{x.value}</span>
              <span className="ms-rp-legend-pct">{pct(x.value, total)}</span>
            </React.Fragment>
          ))}
        </div>
      </div>
    </AnalysisCard>
  );
};

const CaseAnalysis = ({ title, rows, passRate, translate, testId }: { title: string; rows: Row[]; passRate: number; translate: T; testId: string }) => {
  const total = rows.reduce((s, x) => s + x.value, 0);
  return (
    <AnalysisCard title={title} className="ms-rp-card-case" testId={testId}>
      <div className="ms-rp-case">
        <div className="ms-rp-bars">
          {rows.map((x) => (
            <div key={x.key} className="ms-rp-bar">
              <div className="ms-rp-bar-head">
                <span><span className="ms-rp-bar-name">{x.label}</span><span className="ms-rp-bar-count">{x.value}</span></span>
                <span>{pct(x.value, total)}</span>
              </div>
              <div className="ms-rp-bar-track"><div style={{ width: total ? `${(100 * x.value) / total}%` : 0, background: C[x.key] }} /></div>
            </div>
          ))}
        </div>
        <Donut size={130} parts={[{ value: rows.find((x) => x.key === 'SUCCESS')?.value || 0, color: C.SUCCESS }, { value: total - (rows.find((x) => x.key === 'SUCCESS')?.value || 0), color: C.ERROR }]}
          center={<><div className="ms-rp-donut-label">{translate('qa.plan.passRate')}</div><div className="ms-rp-donut-value is-small">{passRate.toFixed(2)}%</div></>} />
      </div>
    </AnalysisCard>
  );
};

/** "One click report summary": a factual paragraph from the report's numbers. */
const oneClickSummary = (r: any, bugs: number, translate: T) => {
  const all = (r.total || 0) + (r.apiTotal || 0) + (r.scenarioTotal || 0);
  const text = translate('qa.rd.autoSummary', {
    name: r.name, total: all, functional: r.total || 0, api: r.apiTotal || 0, scenario: r.scenarioTotal || 0,
    passRate: Number(r.passRate || 0).toFixed(2), threshold: Number(r.passThreshold || 0).toFixed(2), completion: Number(r.executeRate || 0).toFixed(2), bugs,
    result: translate(r.passRate >= r.passThreshold ? 'qa.rd.resultPass' : 'qa.rd.resultFail'),
  });
  return toEditorHtml(text);
};

const ReportSummary = ({ data, translate, onSave }: { data: ReportData; translate: T; onSave?: (html: string) => Promise<void> }) => {
  const saved = data.report.summary || '';
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(saved); }, [saved]);
  const empty = (h: string) => !h.replace(/<[^>]*>/g, '').trim() && !/<img/i.test(h);
  const changed = (empty(value) ? '' : value) !== (empty(saved) ? '' : saved);
  return (
    <MsCard title={translate('qa.rd.reportSummary')} testId="rp-summary">
      {onSave ? (
        <>
          <RichEditor value={value} onChange={setValue} height={200} placeholder={translate('qa.rd.summaryPlaceholder')} />
          <div className="ms-rp-summary-actions">
            <Button type="text" onClick={() => setValue(oneClickSummary(data.report, data.bugs?.length ?? data.report.bugCount ?? 0, translate))} data-testid="rp-summary-auto">
              {translate('qa.rd.oneClickSummary')}
            </Button>
            <Space>
              <Button type="secondary" disabled={!changed || busy} onClick={() => setValue(saved)}>{translate('ra.action.cancel')}</Button>
              <Button type="primary" disabled={!changed} loading={busy} data-testid="rp-summary-save"
                onClick={async () => { setBusy(true); try { await onSave(empty(value) ? '' : value); } finally { setBusy(false); } }}>
                {translate('ra.action.save')}
              </Button>
            </Space>
          </div>
        </>
      ) : <RichView html={saved} empty={<span style={{ color: 'var(--color-text-4)' }}>-</span>} />}
    </MsCard>
  );
};

const BugDetails = ({ bugs, translate, plain }: { bugs: ReportBug[]; translate: T; plain?: boolean }) => (
  <MsCard title={translate('qa.rd.bugDetails')} testId="rp-bugs">
    <Table size="small" rowKey="id" data={bugs} border={false} pagination={!plain && bugs.length > 10 ? { pageSize: 10, showTotal: true } : false} noDataElement={translate('common.empty')}
      columns={[
        { title: 'ID', dataIndex: 'num', width: 110 },
        { title: translate('qa.rd.bugName'), dataIndex: 'title', ellipsis: true },
        { title: translate('qa.rd.bugStatus'), dataIndex: 'status', width: 130, render: (v: string, b: ReportBug) => (b.statusName ? <Tag size="small" color="purple">{b.statusName}</Tag> : <EnumTag kind="bug" code={v} />) },
        { title: translate('qa.rd.bugSeverity'), dataIndex: 'severity', width: 110, render: (v: string) => <EnumTag kind="severity" code={v} /> },
        { title: translate('qa.rd.bugHandler'), dataIndex: 'handler', width: 140, render: (v: string) => v || '-' },
        { title: translate('qa.rd.caseCount'), dataIndex: 'caseCount', width: 110 },
      ]} />
  </MsCard>
);

/** Case / API / scenario details: search by ID / name / module and filter by result (baseline detail tables). */
const DetailTable = ({ title, rows, columns, translate, testId, results, plain }: { title: string; rows: any[]; columns: any[]; translate: T; testId: string; results?: string[]; plain?: boolean }) => {
  const [result, setResult] = useState<string | undefined>();
  const [keyword, setKeyword] = useState('');
  const shown = useMemo(() => {
    const k = keyword.trim().toLowerCase();
    return rows.filter((c) => (!result || c.result === result)
      && (!k || [c.caseNum ?? c.num, c.name, c.moduleName].some((v) => v != null && String(v).toLowerCase().includes(k))));
  }, [rows, result, keyword]);
  return (
    <MsCard title={title} testId={testId}
      extra={plain ? undefined : (
        <Space>
          <EnumSelect kind="exec" options={results} placeholder={translate('qa.plan.result')} value={result} onChange={setResult} style={{ width: 130 }} />
          <Input.Search allowClear style={{ width: 240 }} placeholder={translate('qa.rd.detailSearch')} onChange={setKeyword} />
        </Space>
      )}>
      <Table size="small" rowKey={(c: any, i?: number) => `${c.planName || ''}-${c.collectionName || ''}-${c.caseId ?? c.resourceId}-${i}`} data={shown} border={false}
        pagination={plain ? false : { pageSize: 10, showTotal: true, sizeCanChange: true }} noDataElement={translate('common.empty')} columns={columns} />
    </MsCard>
  );
};

export const ReportView = ({ data, translate, actions, onSaveSummary, exportMode }: {
  data: ReportData; translate: T; actions?: React.ReactNode; onSaveSummary?: (html: string) => Promise<void>;
  /** PDF export: every row, no filters / pagination / editing. */
  exportMode?: boolean;
}) => {
  const r = data.report;
  const apiCases = data.apiCases || []; const apiScenarios = data.apiScenarios || [];
  const bugs = data.bugs || [];
  const sections = sectionsOf(r.layoutJson);
  const shown = (key: ReportSection['key']) => sections.some((s) => s.key === key && s.show);

  const autoRows = (total: number, ok: number, err: number): Row[] => [
    { key: 'PENDING', label: translate('qa.enum.exec.PENDING'), value: Math.max(0, total - ok - err) },
    { key: 'SUCCESS', label: translate('qa.enum.exec.SUCCESS'), value: ok },
    { key: 'FAKE_ERROR', label: translate('qa.rd.fakeError'), value: 0 },
    { key: 'ERROR', label: translate('qa.enum.exec.ERROR'), value: err },
  ];
  const functionalRows: Row[] = [
    { key: 'PENDING', label: translate('qa.enum.exec.PENDING'), value: r.pending || 0 },
    { key: 'SUCCESS', label: translate('qa.enum.exec.SUCCESS'), value: r.success || 0 },
    { key: 'BLOCKED', label: translate('qa.enum.exec.BLOCKED'), value: r.blocked || 0 },
    { key: 'ERROR', label: translate('qa.enum.exec.ERROR'), value: r.error || 0 },
  ];
  const apiRows = autoRows(r.apiTotal || 0, r.apiSuccess || 0, r.apiError || 0);
  const scenarioRows = autoRows(r.scenarioTotal || 0, r.scenarioSuccess || 0, r.scenarioError || 0);
  const sum = (k: Row['key']) => [functionalRows, apiRows, scenarioRows].reduce((s, rows) => s + (rows.find((x) => x.key === k)?.value || 0), 0);
  const execRows: Row[] = (['PENDING', 'SUCCESS', 'FAKE_ERROR', 'BLOCKED', 'ERROR'] as Row['key'][]).map((k) => ({
    key: k, label: k === 'FAKE_ERROR' ? translate('qa.rd.fakeError') : translate(`qa.enum.exec.${k}`), value: sum(k),
  }));
  const rate = (ok: number, total: number) => (total ? (100 * ok) / total : 0);

  const caseColumns = [
    { title: 'ID', dataIndex: 'caseNum', width: 100 },
    { title: translate('qa.case.name'), dataIndex: 'name', ellipsis: true },
    ...(r.isGroup ? [{ title: translate('qa.plan.name'), dataIndex: 'planName', width: 160, ellipsis: true }] : []),
    { title: translate('qa.planx.point'), dataIndex: 'collectionName', width: 130, ellipsis: true, render: (v: string) => v || translate('qa.planx.defaultPoint') },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v: string) => <EnumTag kind="priority" code={v} /> },
    { title: translate('qa.case.module'), dataIndex: 'moduleName', width: 140, ellipsis: true, render: (v: string) => v || translate('qa.module.unplanned') },
    { title: translate('qa.plan.result'), dataIndex: 'result', width: 100, render: (v: string) => <EnumTag kind="exec" code={v} /> },
    { title: translate('qa.plan.executor'), dataIndex: 'executor', width: 120, render: (v: string) => v || '-' },
    { title: translate('qa.rd.bugCount'), dataIndex: 'bugCount', width: 90 },
  ];
  const autoColumns = [
    { title: 'ID', dataIndex: 'num', width: 100 },
    { title: translate('qa.case.name'), dataIndex: 'name', ellipsis: true },
    ...(r.isGroup ? [{ title: translate('qa.plan.name'), dataIndex: 'planName', width: 160, ellipsis: true }] : []),
    { title: translate('qa.planx.point'), dataIndex: 'collectionName', width: 140, ellipsis: true, render: (v: string) => v || translate('qa.planx.defaultPoint') },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v: string) => <EnumTag kind="priority" code={v} /> },
    { title: translate('qa.plan.result'), dataIndex: 'result', width: 100, render: (v: string) => <EnumTag kind="exec" code={v} /> },
    { title: translate('qa.plan.executor'), dataIndex: 'executor', width: 120, render: (v: string) => v || '-' },
    { title: translate('qa.plan.executedAt'), dataIndex: 'executedAt', width: 170, render: (v: string) => (v ? formatDateTime(v) : '-') },
  ];

  const render = (sec: ReportSection, i: number) => {
    if (!sec.show || sec.key === 'summary') return null;
    if (sec.key === 'functional') return data.cases.length > 0 || r.layoutJson
      ? <DetailTable key="functional" title={translate('qa.rd.caseDetails')} rows={data.cases} columns={caseColumns} translate={translate} testId="rp-cases" plain={exportMode} /> : null;
    if (sec.key === 'api') return apiCases.length > 0
      ? <DetailTable key="api" title={translate('qa.rd.apiDetails')} rows={apiCases} columns={autoColumns} translate={translate} testId="rp-api" results={['SUCCESS', 'ERROR', 'PENDING']} plain={exportMode} /> : null;
    if (sec.key === 'scenario') return apiScenarios.length > 0
      ? <DetailTable key="scenario" title={translate('qa.rd.scenarioDetails')} rows={apiScenarios} columns={autoColumns} translate={translate} testId="rp-scenario" results={['SUCCESS', 'ERROR', 'PENDING']} plain={exportMode} /> : null;
    return (
      <MsCard key={sec.id || `custom-${i}`} title={sec.title || translate('qa.planx.customBlock')}>
        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }} data-testid="report-custom-block">{sec.content || '-'}</div>
      </MsCard>
    );
  };

  return (
    <div className={`ms-report${exportMode ? ' ms-report-export' : ''}`} data-testid="plan-report">
      <div className="ms-rp-head">
        <div className="ms-rp-name">
          {r.isGroup && <Tag size="small" color="purple">{translate('qa.plan.groupTag')}</Tag>}
          <Tooltip content={r.name}><span>{r.name}</span></Tooltip>
        </div>
        <div className="ms-rp-head-right">
          <span className="ms-rp-time" data-testid="rp-time">
            <span className="ms-rp-muted">{translate('qa.rd.executionTime')}</span> {reportTime(data.startTime)}
            <span className="ms-rp-muted"> {translate('qa.rd.to')} </span>{reportTime(data.endTime)}
          </span>
          {actions}
        </div>
      </div>
      {(shown('summary') || !sections.some((s) => s.key === 'summary')) && (
        <div className="ms-rp-analysis">
          <ReportAnalysis r={r} translate={translate} />
          <ExecutionAnalysis rows={execRows} translate={translate} />
          {(r.total || 0) > 0 && <CaseAnalysis title={translate('qa.rd.functionalAnalysis')} rows={functionalRows} passRate={rate(r.success || 0, r.total || 0)} translate={translate} testId="rp-functional-analysis" />}
          {(r.apiTotal || 0) > 0 && <CaseAnalysis title={translate('qa.rd.apiAnalysis')} rows={apiRows} passRate={rate(r.apiSuccess || 0, r.apiTotal || 0)} translate={translate} testId="rp-api-analysis" />}
          {(r.scenarioTotal || 0) > 0 && <CaseAnalysis title={translate('qa.rd.scenarioAnalysis')} rows={scenarioRows} passRate={rate(r.scenarioSuccess || 0, r.scenarioTotal || 0)} translate={translate} testId="rp-scenario-analysis" />}
        </div>
      )}
      <ReportSummary data={data} translate={translate} onSave={exportMode ? undefined : onSaveSummary} />
      <BugDetails bugs={bugs} translate={translate} plain={exportMode} />
      {sections.map((sec, i) => render(sec, i))}
    </div>
  );
};
