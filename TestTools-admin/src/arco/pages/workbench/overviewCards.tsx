import React, { useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Cascader, Checkbox, Select, Tooltip } from '@arco-design/web-react';
import { IconApps, IconBug, IconCalendar, IconCode, IconCommon, IconFile, IconStorage } from '@arco-design/web-react/icon';
import { apiFetch } from '../../../services/api.ts';
import { Donut, EnumTag } from '../qa/qaCommon.tsx';

/*
 * Workbench overview cards (baseline homePage overview / overviewMember / testPlanOverview): module tiles, the shared
 * grouped bar chart, the "select all" pickers and the test plan cascader.
 */

/** Baseline palette by number of series (getColorScheme). */
const PALETTES: Record<number, string[]> = {
  2: ['#783887', '#FFC14E'],
  4: ['#783887', '#FFC14E', '#2DFCEF', '#3370FF'],
  7: ['#811FA3', '#00C261', '#FF9964', '#50CEFB', '#EE50A3', '#3370FF', '#D34400'],
  8: ['#783887', '#FFC14E', '#2DFCEF', '#3370FF', '#811FA3', '#00D1FF', '#FFA53D', '#00C261'],
  12: ['#AA4FBF', '#FFA1FF', '#EE50A3', '#FF9964', '#FFCA59', '#F9F871', '#C3DD40', '#62D256', '#14E1C6', '#50CEFB', '#3370FF', '#2B5FD9'],
};
export const colorScheme = (n: number) => PALETTES[n <= 2 ? 2 : n <= 4 ? 4 : n <= 7 ? 7 : n <= 8 ? 8 : 12];
export const PLAN_COLORS = ['#3370FF', '#00C261', '#FFA200', '#811FA3'];

/** Thousands separators (baseline addCommasToNumber). */
export const withCommas = (n?: number | null) => (n ?? 0).toLocaleString('en-US');

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/**
 * Grouped bar chart of the overview cards (baseline getCommonBarOptions + getSeriesData): legend on top, one series per
 * module, 12px bars, zero values not drawn, a slider when there are 7+ columns, and a centered text when there is nothing.
 */
export const overviewBarOption = ({ categories, series, colors, emptyText, extraTip }: {
  categories: string[]; series: { name: string; data: number[] }[]; colors: string[]; emptyText?: string;
  /** Extra line in the tooltip for a column (e.g. the test plan pass rate). */
  extraTip?: (index: number) => string | null;
}) => {
  const hasRoom = categories.length >= 7;
  return {
    color: colors,
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true, backgroundColor: 'transparent', borderWidth: 0, padding: 0, extraCssText: 'box-shadow:none;',
      formatter: (params: any[]) => {
        if (!params?.length) return '';
        const i = params[0].dataIndex;
        const rows = params.map((p) => `<div class="ms-wb-tip-row"><span class="ms-wb-tip-name"><i style="background:${p.color}"></i>${esc(p.seriesName)}</span><b>${withCommas(series[p.seriesIndex]?.data[i] ?? 0)}</b></div>`).join('');
        const extra = extraTip?.(i);
        return `<div class="ms-wb-tip"><div class="ms-wb-tip-title">${esc(params[0].name)}</div>${rows}${extra ? `<div class="ms-wb-tip-row"><span class="ms-wb-tip-name">${extra}</span></div>` : ''}</div>`;
      },
    },
    legend: {
      show: true, type: 'scroll', top: 0, left: 'center', width: '60%', itemGap: 20, itemWidth: 8, itemHeight: 8, icon: 'roundRect',
      textStyle: { color: '#646466', width: 150, overflow: 'truncate', ellipsis: '...' },
    },
    grid: { top: 36, left: 0, right: 0, bottom: hasRoom ? 44 : 5, containLabel: true },
    xAxis: {
      type: 'category', data: categories,
      axisLabel: { color: '#646466', interval: 0, width: 100, overflow: 'truncate', showMinLabel: true, showMaxLabel: true },
      axisTick: { show: false }, axisLine: { lineStyle: { color: '#EDEDF1' } },
    },
    yAxis: { type: 'value', minInterval: 1, splitLine: { show: true, lineStyle: { color: '#EDEDF1', type: 'dashed', width: 1 } }, axisLabel: { color: '#959598' } },
    graphic: emptyText ? [{
      type: 'text', left: 'center', top: 'middle',
      style: { text: emptyText, fontSize: 14, fill: '#959598', backgroundColor: '#F4F4F7', padding: [6, 16, 6, 16], borderRadius: 4 },
    }] : [],
    dataZoom: hasRoom ? [{
      type: 'slider', height: 24, bottom: 10, startValue: 0, endValue: 11, minSpan: 1, showDetail: false, filterMode: 'none', brushSelect: false,
      handleSize: 30, moveHandleSize: 0, backgroundColor: 'rgba(241, 241, 241, 0.6)', borderColor: 'transparent',
      handleStyle: { color: '#fff', borderColor: 'rgba(24, 24, 24, 0.15)', borderWidth: 1 },
      dataBackground: { lineStyle: { width: 0 } }, selectedDataBackground: { lineStyle: { width: 0 } },
    }] : [],
    series: series.map((s) => ({
      name: s.name, type: 'bar', barWidth: 12, legendHoverLink: true, itemStyle: { borderRadius: [2, 2, 0, 0] },
      data: s.data.map((v) => (v === 0 ? null : v)), barMinHeight: 5,
    })),
  };
};

/** Module tiles above the overview charts (baseline headerCard). */
export const MODULE_TILES: Record<string, { icon: React.ReactNode; color: string }> = {
  FUNCTIONAL: { icon: <IconFile />, color: 'rgb(var(--primary-5))' },
  CASE_REVIEW: { icon: <IconCommon />, color: 'rgb(var(--success-6))' },
  API: { icon: <IconCode />, color: 'rgb(var(--link-6))' },
  API_CASE: { icon: <IconStorage />, color: 'rgb(var(--link-6))' },
  API_SCENARIO: { icon: <IconApps />, color: 'rgb(var(--link-6))' },
  TEST_PLAN: { icon: <IconCalendar />, color: 'rgb(var(--link-6))' },
  BUG_COUNT: { icon: <IconBug />, color: 'rgb(var(--danger-6))' },
};

export const ModuleTiles = ({ items, emptyText }: { items: { key: string; label: string; count: number }[]; emptyText: string }) => (
  items.length === 0 ? <div className="ms-wb-nodata">{emptyText}</div> : (
    <div className="ms-wb-mtiles" data-testid="wb-module-tiles">
      {items.map((x) => (
        <div key={x.key} className="ms-wb-mtile">
          <div className="ms-wb-mtile-title">
            <span className="ms-wb-mtile-icon" style={{ background: MODULE_TILES[x.key]?.color }}>{MODULE_TILES[x.key]?.icon}</span>
            <span>{x.label}</span>
          </div>
          <div className="ms-wb-mtile-number">{withCommas(x.count)}</div>
        </div>
      ))}
    </div>
  )
);

/**
 * Multi select with "select all" on top (baseline MsSelect has-all-select). `atLeastOne` keeps the last item selected.
 * Changes apply when the dropdown closes, like the baseline.
 */
export const AllSelect = ({ options, value, onChange, prefix, width, atLeastOne, testId }: {
  options: { id: number; name: string }[]; value: number[]; onChange: (ids: number[], all: boolean) => void; prefix: string; width: number;
  atLeastOne?: boolean; testId?: string;
}) => {
  const translate = useTranslate();
  const [draft, setDraft] = useState<number[]>(value);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) setDraft(value); }, [value, open]);
  const all = options.length > 0 && options.every((o) => draft.includes(o.id));
  const set = (ids: number[]) => { if (atLeastOne && ids.length === 0) return; setDraft(ids); };
  return (
    <Select mode="multiple" size="small" showSearch allowClear={!atLeastOne} maxTagCount={all ? undefined : 1} style={{ width }} prefix={prefix} value={draft}
      // everything selected: one "All" label instead of the tags (baseline MsSelect)
      renderTag={all ? (_props: any, index: number) => (index === 0 ? <span className="ms-select-all-text" data-testid={testId ? `${testId}-all` : undefined}>{translate('wb.all')}</span> : null) : undefined}
      data-testid={testId}
      onVisibleChange={(v) => {
        setOpen(v);
        if (!v && (draft.length !== value.length || draft.some((x) => !value.includes(x)))) onChange(draft, options.length > 0 && options.every((o) => draft.includes(o.id)));
      }}
      onChange={(v: number[]) => { set(v); if (!open) onChange(v, options.every((o) => v.includes(o.id))); }}
      filterOption={(input, opt: any) => String(opt?.props?.children ?? '').toLowerCase().includes(input.toLowerCase())}
      dropdownRender={(menu) => (
        <div>
          <div className="ms-wb-select-all">
            <Checkbox checked={all} indeterminate={!all && draft.length > 0} onChange={(c) => set(c ? options.map((o) => o.id) : (atLeastOne ? draft.slice(0, 1) : []))}>
              {translate('wb.selectAll')}
            </Checkbox>
          </div>
          {menu}
        </div>
      )}>
      {options.map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
    </Select>
  );
};

type PlanOption = { value: number; label: string; isGroup?: boolean; children?: PlanOption[] };
type CascaderNode = { value: string; label: string; isLeaf?: boolean; children?: CascaderNode[] };
const toNodes = (opts: PlanOption[]): CascaderNode[] => opts.map((o) => (o.isGroup
  ? { value: `g${o.value}`, label: o.label, children: (o.children || []).map((c) => ({ value: `t${c.value}`, label: c.label, isLeaf: true })) }
  : { value: `t${o.value}`, label: o.label, isLeaf: true }));

/** Plan cascader: project › (plan group ›) plan, loaded per project (baseline testPlanOverview MsCascader). */
export const PlanCascader = ({ projects, projectId, groupId, planId, onChange }: {
  projects: { id: number; name: string }[]; projectId: number; groupId?: number | null; planId?: number | null;
  onChange: (projectId: number, planId: number) => void;
}) => {
  const translate = useTranslate();
  const [loaded, setLoaded] = useState<Record<number, CascaderNode[]>>({});
  const load = (pid: number) => apiFetch<PlanOption[]>(`/v1/workstation/plan-options?projectId=${pid}`).then((r) => {
    const nodes = toNodes(r);
    setLoaded((m) => ({ ...m, [pid]: nodes }));
    return nodes;
  });
  useEffect(() => {
    if (projectId && !loaded[projectId]) load(projectId).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  const options = useMemo(() => projects.map((p) => ({
    value: `p${p.id}`, label: p.name, isLeaf: false, children: loaded[p.id] && loaded[p.id].length ? loaded[p.id] : undefined,
  })), [projects, loaded]);
  const value = planId ? [`p${projectId}`, ...(groupId ? [`g${groupId}`] : []), `t${planId}`] : undefined;
  return (
    <Cascader className="ms-wb-plan-cascader" size="small" style={{ width: 240 }} showSearch allowClear={false} prefix={translate('wb.plan')} placeholder={translate('wb.selectPlan')}
      options={options} value={value} data-testid="wb-plan-cascader"
      loadMore={(path: any[]) => load(Number(String(path[path.length - 1]).slice(1))).then((n) => n as any)}
      renderFormat={(labels: string[]) => (
        <Tooltip content={labels.join('/')}><span className="ms-wb-plan-path">{labels.join('/')}</span></Tooltip>
      )}
      onChange={(v: any) => {
        const path = (v || []) as string[];
        const last = path[path.length - 1];
        if (!last || !last.startsWith('t')) return;
        onChange(Number(path[0].slice(1)), Number(last.slice(1)));
      }} />
  );
};

/** Plan card above the plan chart: name + status, pass rate against the threshold, execute rate ring (baseline threshold-card). */
export const PlanThresholdCard = ({ d }: { d: any }) => {
  const translate = useTranslate();
  const passRate = Number(d.passRate || 0); const threshold = Number(d.passThreshold || 0);
  const color = d.status === 'UNDERWAY' ? 'rgb(var(--link-6))' : d.status === 'COMPLETED'
    ? (passRate < threshold ? 'rgb(var(--danger-6))' : 'rgb(var(--success-6))') : 'var(--color-text-n8)';
  return (
    <div className="ms-wb-threshold" data-testid="wb-plan-threshold">
      <div className="ms-wb-threshold-main">
        <div className="ms-wb-threshold-name">
          <Tooltip content={d.planName}><span className="ms-wb-ellipsis">{d.planName ?? '-'}</span></Tooltip>
          {d.status && <EnumTag kind="plan" code={d.status} />}
        </div>
        <div className="ms-wb-threshold-row">
          <Tooltip content={`${translate('wb.passRate')} ${passRate}%`}>
            <div className="ms-wb-progress">
              <div className="ms-wb-progress-bar" style={{ width: `${Math.min(100, passRate)}%`, background: color }} />
              <div className="ms-wb-progress-threshold" style={{ left: `${threshold >= 100 ? 99 : threshold}%` }} />
            </div>
          </Tooltip>
          <span className="ms-wb-threshold-text">{translate('wb.threshold')} {threshold}%</span>
        </div>
      </div>
      <Donut size={76} thickness={6} parts={[{ value: d.executeCount || 0, color: '#00C261' }, { value: Math.max(0, (d.totalCount || 0) - (d.executeCount || 0)), color: 'var(--color-fill-3)' }]}
        center={<><div className="ms-wb-ring-label">{translate('wb.executeRate')}</div><div className="ms-wb-ring-value">{d.executeRate ?? 0}%</div></>} />
    </div>
  );
};
