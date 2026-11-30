import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import {
  Button, Checkbox, DatePicker, Drawer, Empty, Input, Message, Radio, Select, Space, Spin, Table, Tooltip,
} from '@arco-design/web-react';
import { IconArrowDown, IconArrowUp, IconDelete, IconInfoCircle, IconRefresh, IconSettings } from '@arco-design/web-react/icon';
import { apiFetch } from '../../../services/api.ts';
import { useTenant, scopePath } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard } from '../common.tsx';
import { EnumTag } from '../qa/qaCommon.tsx';
import { MethodTag } from '../api/apiCommon.tsx';
import { CHART_COLORS, EChart, barOption, pieOption } from './EChart.tsx';
import { AllSelect, ModuleTiles, PLAN_COLORS, PlanCascader, PlanThresholdCard, colorScheme, overviewBarOption } from './overviewCards.tsx';

/* Baseline workbench home (views/workbench/homePage): a time filter, a card-settings drawer and a two-column grid of cards. */

export type CardKey = 'PROJECT_VIEW' | 'PROJECT_PLAN_VIEW' | 'PROJECT_MEMBER_VIEW' | 'CREATE_BY_ME' | 'CASE_COUNT' | 'ASSOCIATE_CASE_COUNT' | 'REVIEW_CASE_COUNT'
  | 'REVIEWING_BY_ME' | 'API_COUNT' | 'API_CASE_COUNT' | 'SCENARIO_COUNT' | 'API_CHANGE' | 'TEST_PLAN_COUNT' | 'PLAN_LEGACY_BUG' | 'BUG_COUNT'
  | 'CREATE_BUG_BY_ME' | 'HANDLE_BUG_BY_ME' | 'BUG_HANDLE_USER';

type Card = { key: CardKey; fullScreen: boolean; projectIds?: number[]; selectAll?: boolean; handleUsers?: number[]; planId?: number };

const GROUPS: { key: string; module?: string; cards: CardKey[] }[] = [
  { key: 'overview', cards: ['PROJECT_VIEW', 'PROJECT_PLAN_VIEW', 'PROJECT_MEMBER_VIEW', 'CREATE_BY_ME'] },
  { key: 'caseManagement', module: 'case', cards: ['CASE_COUNT', 'ASSOCIATE_CASE_COUNT', 'REVIEW_CASE_COUNT', 'REVIEWING_BY_ME'] },
  { key: 'apiTest', module: 'api', cards: ['API_COUNT', 'API_CASE_COUNT', 'SCENARIO_COUNT', 'API_CHANGE'] },
  { key: 'testPlan', module: 'plan', cards: ['TEST_PLAN_COUNT', 'PLAN_LEGACY_BUG'] },
  { key: 'bugManagement', module: 'bug', cards: ['BUG_COUNT', 'CREATE_BUG_BY_ME', 'HANDLE_BUG_BY_ME', 'BUG_HANDLE_USER'] },
];
const ALL_CARDS = GROUPS.flatMap((g) => g.cards);
/** These charts need the whole row (baseline isFullScreenType). */
const FULL_ONLY: CardKey[] = ['PROJECT_VIEW', 'PROJECT_PLAN_VIEW', 'PROJECT_MEMBER_VIEW', 'CREATE_BY_ME'];
const MULTI_PROJECT: CardKey[] = ['PROJECT_VIEW', 'CREATE_BY_ME'];
const DEFAULT_CARDS: Card[] = ALL_CARDS.map((key) => ({ key, fullScreen: FULL_ONLY.includes(key) }));


export type TimeForm = { dayNumber: number; startTime?: number; endTime?: number };

const cardFetch = (body: any) => apiFetch<any>('/v1/workstation/card', { method: 'POST', body: JSON.stringify(body) });

/** Rate donut: rate in the middle, the two parts in the legend. */
const RateChart = ({ title, rate, parts, tip }: { title: string; rate: number; parts: { name: string; value: number; color: string }[]; tip?: string }) => {
  const option = useMemo(() => ({
    tooltip: { trigger: 'item', formatter: '{b}: {c}' },
    title: { text: `${rate}%`, subtext: title, left: 'center', top: '34%', textStyle: { fontSize: 16, fontWeight: 500 }, subtextStyle: { color: '#959598', fontSize: 12 } },
    series: [{ type: 'pie', radius: ['64%', '82%'], label: { show: false }, data: parts.map((p) => ({ name: p.name, value: p.value, itemStyle: { color: p.color } })) }],
  }), [rate, title, parts]);
  return (
    <div style={{ flex: 1, minWidth: 150, textAlign: 'center' }}>
      <EChart option={option} height={160} />
      <div style={{ display: 'flex', justifyContent: 'center', gap: 12, fontSize: 12, color: 'var(--color-text-3)' }}>
        {parts.map((p) => <span key={p.name}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: p.color, marginRight: 4 }} />{p.name} {p.value}</span>)}
        {tip && <Tooltip content={tip}><IconInfoCircle /></Tooltip>}
      </div>
    </div>
  );
};

const Tiles = ({ items }: { items: { label: string; value: React.ReactNode; color?: string; onClick?: () => void; icon?: React.ReactNode }[] }) => (
  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
    {items.map((x) => (
      <div key={x.label} className="ms-wb-tile" onClick={x.onClick} style={{ cursor: x.onClick ? 'pointer' : 'default' }}>
        {x.icon && <span className="ms-wb-tile-icon" style={{ color: x.color, background: 'var(--color-text-n9)' }}>{x.icon}</span>}
        <div>
          <div style={{ color: 'var(--color-text-3)', fontSize: 12 }}>{x.label}</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: x.color || 'var(--color-text-1)' }}>{x.value}</div>
        </div>
      </div>
    ))}
  </div>
);

const GREEN = '#00C261';
const GRAY = '#D4D4D8';
const RED = '#ED0303';
const BLUE = '#3370FF';

/* ================= one card ================= */

const WorkCard = ({ card, time, refreshKey, onChange }: { card: Card; time: TimeForm; refreshKey: number; onChange: (c: Card) => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const projects = useMemo(() => tenant.organization?.projects || [], [tenant.organization]);
  const multi = MULTI_PROJECT.includes(card.key);
  const projectIds = useMemo(() => {
    const valid = (card.projectIds || []).filter((id) => projects.some((p) => p.id === id));
    if (multi) return card.selectAll || valid.length === 0 ? projects.map((p) => p.id) : valid;
    return valid.length ? [valid[0]] : (tenant.projectId ? [tenant.projectId] : projects.slice(0, 1).map((p) => p.id));
  }, [card.projectIds, card.selectAll, multi, projects, tenant.projectId]);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const body = JSON.stringify({ key: card.key, projectIds, ...time, handleUsers: card.handleUsers, planId: card.planId });
  useEffect(() => {
    let alive = true;
    setLoading(true);
    cardFetch(JSON.parse(body)).then((r) => { if (alive) setData(r); }).catch((e) => { if (alive) { setData(null); Message.error(e.message); } }).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [body, refreshKey]);

  const go = (path: string, pid?: number) => navigate(scopePath(tenant.organizationId, pid || projectIds[0] || tenant.projectId, path));
  const d = data?.data;
  const label = (k: string) => translate(`wb.items.${k}`);

  const projectSelect = projects.length > 0 && card.key !== 'PROJECT_PLAN_VIEW' && (
    multi ? (
      <Space size={12}>
        <span className="ms-wb-selected">{translate('wb.selected')} <span>{projectIds.length}</span></span>
        <AllSelect options={projects} value={projectIds} prefix={translate("wb.project")} width={230} atLeastOne testId="wb-project-select"
          onChange={(v, all) => onChange({ ...card, projectIds: v, selectAll: all })} />
      </Space>
    ) : (
      <Select size="small" style={{ width: 200 }} value={projectIds[0]} prefix={translate('wb.project')} onChange={(v: number) => onChange({ ...card, projectIds: [v], handleUsers: undefined, planId: undefined })}>
        {projects.map((p) => <Select.Option key={p.id} value={p.id}>{p.name}</Select.Option>)}
      </Select>
    )
  );

  let content: React.ReactNode = null;
  let extra: React.ReactNode = null;
  if (data?.noProject) content = <Empty description={translate('wb.noProject')} />;
  else if (d?.noPermission) content = <Empty description={translate('wb.noPermission')} />;
  else if (d) {
    switch (card.key) {
      case 'PROJECT_VIEW':
      case 'CREATE_BY_ME':
      case 'PROJECT_MEMBER_VIEW': {
        const member = card.key === 'PROJECT_MEMBER_VIEW';
        const categories: string[] = member ? d.members.map((m: any) => m.name) : d.projects.map((p: any) => p.name);
        const items = d.items.filter((x: any) => x.permitted);
        if (member) {
          const allMembers: { id: number; name: string }[] = d.allMembers || [];
          const chosen = (card.handleUsers || []).filter((id) => allMembers.some((m) => m.id === id));
          extra = (
            <AllSelect options={allMembers} value={chosen.length === 0 ? allMembers.map((m) => m.id) : chosen}
              prefix={translate('wb.staff')} width={220} testId="wb-member-select"
              onChange={(v, all) => onChange({ ...card, handleUsers: all ? [] : v, selectAll: all })} />
          );
        }
        const series = items.map((x: any) => ({ name: label(x.key), data: x.values }));
        content = (
          <>
            {/* the staff overview has no module tiles (baseline overviewMember) */}
            {!member && (
              <div style={{ margin: '16px 0' }}>
                <ModuleTiles emptyText={translate('wb.noPermission')} items={items.map((x: any) => ({ key: x.key, label: label(x.key), count: x.total }))} />
              </div>
            )}
            <div style={{ marginTop: member ? 16 : 0 }} data-testid="wb-overview-chart">
              <EChart height={member ? 300 : 280} option={overviewBarOption({
                categories, series, colors: colorScheme(series.length),
                emptyText: items.length === 0 ? translate('wb.noPermission') : categories.length === 0 ? translate('wb.noData') : undefined,
              })} />
            </div>
          </>
        );
        break;
      }
      case 'PROJECT_PLAN_VIEW': {
        if (!d.planId) { content = <div className="ms-wb-nodata" style={{ marginTop: 16 }}>{translate('wb.noPlan')}</div>; break; }
        const rows = d.executors || [];
        const tiles = ['FUNCTIONAL', 'API_CASE', 'API_SCENARIO', 'BUG_COUNT'].map((k) => ({ key: k, label: label(k), count: d.counts?.[k] ?? 0 }));
        content = (
          <>
            <div className="ms-wb-plan-head">
              <PlanThresholdCard d={d} />
              <div style={{ flex: 1, minWidth: 0 }}><ModuleTiles emptyText={translate('wb.noPermission')} items={tiles} /></div>
            </div>
            <div data-testid="wb-plan-chart">
              <EChart height={280} option={overviewBarOption({
                categories: rows.map((r: any) => r.name || translate('wb.unassigned')),
                series: [
                  { name: translate('wb.assigned'), data: rows.map((r: any) => r.assigned) },
                  { name: translate('wb.completed'), data: rows.map((r: any) => r.completed) },
                  { name: translate('wb.submittedBugs'), data: rows.map((r: any) => r.bugs) },
                  { name: translate('wb.closedBugs'), data: rows.map((r: any) => r.closedBugs) },
                ],
                colors: PLAN_COLORS,
                emptyText: rows.length === 0 ? translate('wb.noData') : undefined,
                extraTip: (i) => `${translate('wb.passRate')}&nbsp;&nbsp;<b>${rows[i]?.assigned ? ((100 * rows[i].completed) / rows[i].assigned).toFixed(2) : '0.00'}%</b>`,
              })} />
            </div>
          </>
        );
        break;
      }
      case 'CASE_COUNT':
        content = (
          <>
            <Tiles items={[
              { label: translate('wb.caseTotal'), value: d.total, onClick: () => go('/case-management/featureCase') },
              ...['P0', 'P1', 'P2', 'P3'].map((p) => ({ label: p, value: d.priority[p] ?? 0 })),
            ]} />
            <div style={{ display: 'flex', gap: 8 }}>
              <RateChart title={translate('wb.reviewRate')} rate={d.review.rate} tip={translate('wb.tips.reviewRate')}
                parts={[{ name: translate('wb.reviewed'), value: d.review.reviewed, color: GREEN }, { name: translate('wb.unReviewed'), value: d.review.unReviewed, color: GRAY }]} />
              <RateChart title={translate('wb.passRate')} rate={d.pass.rate} tip={translate('wb.tips.reviewPassRate')}
                parts={[{ name: translate('wb.passed'), value: d.pass.pass, color: GREEN }, { name: translate('wb.notPassed'), value: d.pass.unPass, color: RED }]} />
            </div>
          </>
        );
        break;
      case 'ASSOCIATE_CASE_COUNT':
        content = (
          <>
            <Tiles items={[{ label: translate('wb.caseTotal'), value: d.total }, { label: translate('wb.inPlan'), value: d.plan }, { label: translate('wb.withBug'), value: d.bug }]} />
            <RateChart title={translate('wb.coverRate')} rate={d.cover.rate} tip={translate('wb.tips.associateCover')}
              parts={[{ name: translate('wb.covered'), value: d.cover.covered, color: GREEN }, { name: translate('wb.notCovered'), value: d.cover.uncovered, color: GRAY }]} />
          </>
        );
        break;
      case 'REVIEW_CASE_COUNT':
        content = (
          <>
            <Tiles items={[
              { label: translate('wb.reviewTotal'), value: d.total, onClick: () => go('/case-management/caseManagementReview') },
              ...['PREPARED', 'UNDERWAY', 'COMPLETED', 'ARCHIVED'].map((s) => ({ label: translate(`qa.enum.plan.${s}`), value: d.status[s] ?? 0 })),
            ]} />
            <RateChart title={translate('wb.coverRate')} rate={d.cover.rate} tip={translate('wb.tips.reviewCover')}
              parts={[{ name: translate('wb.covered'), value: d.cover.covered, color: GREEN }, { name: translate('wb.notCovered'), value: d.cover.uncovered, color: GRAY }]} />
          </>
        );
        break;
      case 'REVIEWING_BY_ME':
        content = (
          <Table size="small" rowKey="id" data={d.items} pagination={{ pageSize: 5 }} border={false} noDataElement={<Empty />}
            onRow={(r: any) => ({ onClick: () => go(`/case-management/caseManagementReviewDetail/${r.id}`), style: { cursor: 'pointer' } })}
            columns={[
              { title: 'ID', dataIndex: 'num', width: 90 },
              { title: translate('qa.review.name'), dataIndex: 'name', ellipsis: true },
              { title: translate('qa.review.status'), dataIndex: 'status', width: 100, render: (v) => <EnumTag kind="plan" code={v} /> },
              { title: translate('wb.passRate'), dataIndex: 'passRate', width: 90, render: (v) => `${v}%` },
              { title: translate('wb.pending'), dataIndex: 'pending', width: 80 },
            ]} />
        );
        break;
      case 'API_COUNT':
        content = (
          <>
            <Tiles items={[
              { label: translate('wb.apiTotal'), value: d.total, onClick: () => go('/api-test/management') },
              ...['HTTP', 'DNS', 'DHCP'].map((p) => ({ label: p, value: d.protocol[p] ?? 0 })),
              ...['PROCESSING', 'DEBUGGING', 'DONE', 'DEPRECATED'].map((s) => ({ label: translate(`apiTest.status.${s}`), value: d.status[s] ?? 0 })),
            ]} />
            <div style={{ display: 'flex', gap: 8 }}>
              <RateChart title={translate('wb.coverRate')} rate={d.cover.rate} tip={translate('wb.tips.apiCover')}
                parts={[{ name: translate('wb.covered'), value: d.cover.covered, color: GREEN }, { name: translate('wb.notCovered'), value: d.cover.uncovered, color: GRAY }]} />
              <RateChart title={translate('wb.completeRate')} rate={d.complete.rate} tip={translate('wb.tips.apiComplete')}
                parts={[{ name: translate('apiTest.status.DONE'), value: d.complete.done, color: GREEN }, { name: translate('wb.unfinished'), value: d.complete.notDone, color: GRAY }]} />
            </div>
          </>
        );
        break;
      case 'API_CASE_COUNT':
      case 'SCENARIO_COUNT': {
        const scenario = card.key === 'SCENARIO_COUNT';
        content = (
          <>
            <Tiles items={[
              { label: translate(scenario ? 'wb.scenarioTotal' : 'wb.apiCaseTotal'), value: d.total, onClick: () => go(scenario ? '/api-test/scenario' : '/api-test/management') },
              ...['P0', 'P1', 'P2', 'P3'].map((p) => ({ label: p, value: d.priority[p] ?? 0 })),
            ]} />
            <div style={{ display: 'flex', gap: 8 }}>
              <RateChart title={translate('wb.coverRate')} rate={d.cover.rate} tip={translate(scenario ? 'wb.tips.scenarioCover' : 'wb.tips.apiCaseCover')}
                parts={[{ name: translate('wb.covered'), value: d.cover.covered, color: GREEN }, { name: translate('wb.notCovered'), value: d.cover.uncovered, color: GRAY }]} />
              <RateChart title={translate('wb.executeRate')} rate={d.execute.rate} tip={translate(scenario ? 'wb.tips.scenarioExecute' : 'wb.tips.apiCaseExecute')}
                parts={[{ name: translate('wb.executed'), value: d.execute.executed, color: BLUE }, { name: translate('wb.notExecuted'), value: d.execute.unExecuted, color: GRAY }]} />
              <RateChart title={translate('wb.passRate')} rate={d.pass.rate} tip={translate(scenario ? 'wb.tips.scenarioPass' : 'wb.tips.apiCasePass')}
                parts={[{ name: translate('wb.passed'), value: d.pass.pass, color: GREEN }, { name: translate('wb.notPassed'), value: d.pass.unPass, color: RED }]} />
            </div>
          </>
        );
        break;
      }
      case 'API_CHANGE':
        content = (
          <Table size="small" rowKey="id" data={d.items} pagination={{ pageSize: 5 }} border={false} noDataElement={<Empty />}
            onRow={() => ({ onClick: () => go('/api-test/management'), style: { cursor: 'pointer' } })}
            columns={[
              { title: 'ID', dataIndex: 'num', width: 90 },
              { title: translate('apiTest.api.name'), dataIndex: 'name', ellipsis: true, render: (v, r: any) => <Space><MethodTag protocol={r.protocol} method={r.method} />{v}</Space> },
              { title: translate('wb.associatedCases'), dataIndex: 'caseCount', width: 90 },
              { title: translate('wb.inScenario'), dataIndex: 'inScenario', width: 90, render: (v) => (v ? translate('ra.boolean.true') : translate('ra.boolean.false')) },
              { title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 170, render: (v) => formatDateTime(v) },
            ]} />
        );
        break;
      case 'TEST_PLAN_COUNT':
        content = (
          <>
            <Tiles items={[
              { label: translate('wb.planTotal'), value: d.total, onClick: () => go('/test-plan/testPlanIndex') },
              { label: translate('wb.groupTotal'), value: d.groups },
              ...['PREPARED', 'UNDERWAY', 'COMPLETED', 'ARCHIVED'].map((s) => ({ label: translate(`qa.enum.plan.${s}`), value: d.status[s] ?? 0 })),
            ]} />
            <div style={{ display: 'flex', gap: 8 }}>
              <RateChart title={translate('wb.executeRate')} rate={d.execute.rate}
                parts={[{ name: translate('wb.executed'), value: d.execute.executed, color: BLUE }, { name: translate('wb.notExecuted'), value: d.execute.unExecuted, color: GRAY }]} />
              <RateChart title={translate('wb.passRate')} rate={d.pass.rate}
                parts={[{ name: translate('wb.passed'), value: d.pass.pass, color: GREEN }, { name: translate('wb.notPassed'), value: d.pass.unPass, color: GRAY }]} />
              <RateChart title={translate('wb.completeRate')} rate={d.complete.rate}
                parts={[{ name: translate('qa.enum.plan.COMPLETED'), value: d.complete.completed, color: GREEN }, { name: translate('qa.enum.plan.UNDERWAY'), value: d.complete.underway, color: BLUE }, { name: translate('qa.enum.plan.PREPARED'), value: d.complete.prepared, color: GRAY }]} />
            </div>
          </>
        );
        break;
      case 'PLAN_LEGACY_BUG':
      case 'BUG_COUNT':
      case 'CREATE_BUG_BY_ME':
      case 'HANDLE_BUG_BY_ME': {
        const statuses = (d.statuses || []).filter((s: any) => card.key !== 'HANDLE_BUG_BY_ME' || !s.isEnd);
        content = (
          <>
            <Tiles items={[
              { label: translate(card.key === 'PLAN_LEGACY_BUG' ? 'wb.planBugTotal' : 'wb.bugTotal'), value: d.total, onClick: () => go('/bug-management/index') },
              { label: translate('wb.legacyBugs'), value: d.legacy.legacy, color: 'rgb(var(--danger-6))' },
            ]} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <EChart height={180} option={pieOption(translate('wb.bugTotal'), d.total, statuses.map((s: any, i: number) => ({ name: s.name || translate(`qa.enum.bug.${s.code}`, { _: s.code }), value: s.count, color: CHART_COLORS[i % CHART_COLORS.length] })))} />
              </div>
              {card.key !== 'HANDLE_BUG_BY_ME' && (
                <RateChart title={translate('wb.legacyRate')} rate={d.legacy.rate} tip={translate('wb.tips.legacyRate')}
                  parts={[{ name: translate('wb.legacyBugs'), value: d.legacy.legacy, color: RED }, { name: translate('wb.doneBugs'), value: d.legacy.done, color: GREEN }]} />
              )}
            </div>
          </>
        );
        break;
      }
      case 'BUG_HANDLE_USER': {
        extra = (
          <Select mode="multiple" size="small" allowClear maxTagCount={1} style={{ width: 220 }} placeholder={translate('wb.allHandlers')} prefix={translate('wb.handler')}
            value={card.handleUsers || []} onChange={(v: number[]) => onChange({ ...card, handleUsers: v })}>
            {(d.allMembers || []).map((m: any) => <Select.Option key={m.id} value={m.id}>{m.name}</Select.Option>)}
          </Select>
        );
        content = d.members.length === 0 ? <Empty /> : (
          <EChart height={260} option={barOption(d.members.map((m: any) => m.name), d.statuses.map((s: any, i: number) => ({
            name: s.name || translate(`qa.enum.bug.${s.code}`, { _: s.code }), data: s.values, color: CHART_COLORS[i % CHART_COLORS.length],
          })), true)} />
        );
        break;
      }
      default: content = null;
    }
  }

  return (
    <div className={`ms-wb-card${card.fullScreen ? ' ms-wb-card-full' : ''}`}>
      <div className="ms-wb-card-header">
        {/* baseline: just the title (no info icon); the description shows when hovering it */}
        <Tooltip content={translate(`wb.cardDesc.${card.key}`)} position="tl">
          <span className="ms-wb-card-title">{translate(`wb.cards.${card.key}`)}</span>
        </Tooltip>
        {/* baseline staff overview: project picker first, then the staff picker */}
        <Space>
          {card.key === 'PROJECT_PLAN_VIEW'
            // the test plan overview is filtered by plan (project › plan group › plan), never by a project picker; always shown
            ? <PlanCascader projects={projects} projectId={projectIds[0]} groupId={d?.groupId} planId={d?.planId ?? card.planId}
                onChange={(pid, planId) => onChange({ ...card, projectIds: [pid], planId })} />
            : card.key === 'PROJECT_MEMBER_VIEW' ? <>{projectSelect}{extra}</> : <>{extra}{projectSelect}</>}
        </Space>
      </div>
      {loading && !data ? <Spin style={{ display: 'block', margin: 32 }} /> : content}
    </div>
  );
};

/* ================= card settings ================= */

const CardSettingDrawer = ({ cards, onClose, onSave }: { cards: Card[]; onClose: () => void; onSave: (c: Card[]) => void }) => {
  const translate = useTranslate();
  const [list, setList] = useState<Card[]>(cards);
  const [keyword, setKeyword] = useState('');
  const has = (k: CardKey) => list.some((c) => c.key === k);
  const toggle = (k: CardKey, on: boolean) => setList((l) => (on ? [...l, { key: k, fullScreen: FULL_ONLY.includes(k) }] : l.filter((c) => c.key !== k)));
  const move = (i: number, d: number) => setList((l) => { const n = [...l]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); return n; });
  return (
    <Drawer visible width={880} title={translate('wb.cardSetting')} onCancel={onClose} onOk={() => onSave(list)} okText={translate('common.save')}>
      <div style={{ display: 'flex', gap: 16, height: '100%' }}>
        <div style={{ width: 320, borderRight: '1px solid var(--color-text-n8)', paddingRight: 16, overflow: 'auto' }}>
          <Input.Search allowClear placeholder={translate('wb.searchCard')} value={keyword} onChange={setKeyword} style={{ marginBottom: 12 }} />
          {GROUPS.map((g) => {
            const items = g.cards.filter((c) => !keyword || translate(`wb.cards.${c}`).toLowerCase().includes(keyword.toLowerCase()));
            if (!items.length) return null;
            return (
              <div key={g.key} style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 500, marginBottom: 6 }}>{translate(g.key === 'overview' ? 'wb.overview' : `menu.${g.key}`)}</div>
                {items.map((c) => (
                  <div key={c} className="ms-wb-setting-item">
                    <Checkbox checked={has(c)} onChange={(v) => toggle(c, v)}>{translate(`wb.cards.${c}`)}</Checkbox>
                    <div style={{ color: 'var(--color-text-4)', fontSize: 12, paddingLeft: 24 }}>{translate(`wb.cardDesc.${c}`)}</div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <div style={{ flex: 1, overflow: 'auto' }}>
          <div style={{ fontWeight: 500, marginBottom: 8 }}>{translate('wb.selectedCards', { count: list.length })}</div>
          {list.length === 0 && <Empty description={translate('wb.noCardSelected')} />}
          {list.map((c, i) => (
            <div key={c.key} className="ms-wb-setting-row">
              <span style={{ flex: 1 }}>{translate(`wb.cards.${c.key}`)}</span>
              <Radio.Group size="mini" type="button" value={c.fullScreen ? 'full' : 'half'} disabled={FULL_ONLY.includes(c.key)}
                onChange={(v) => setList((l) => l.map((x) => (x.key === c.key ? { ...x, fullScreen: v === 'full' } : x)))}>
                <Radio value="half">{translate('wb.halfScreen')}</Radio>
                <Radio value="full">{translate('wb.fullScreen')}</Radio>
              </Radio.Group>
              <Button size="mini" type="text" icon={<IconArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} aria-label="up" />
              <Button size="mini" type="text" icon={<IconArrowDown />} disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="down" />
              <Button size="mini" type="text" status="danger" icon={<IconDelete />} onClick={() => toggle(c.key, false)} aria-label="remove" />
            </div>
          ))}
        </div>
      </div>
    </Drawer>
  );
};

/* ================= page ================= */

export const WorkbenchHomePage = () => {
  const translate = useTranslate();
  const [cards, setCards] = useState<Card[] | null>(null);
  const [time, setTime] = useState<TimeForm>({ dayNumber: 3 });
  const [range, setRange] = useState<any[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [setting, setSetting] = useState(false);
  const saveTimer = useRef<any>(null);

  useEffect(() => {
    apiFetch<{ cards: Card[] | null }>('/v1/workstation/layout')
      .then((r) => setCards(Array.isArray(r.cards) ? r.cards.filter((c) => ALL_CARDS.includes(c.key)) : DEFAULT_CARDS))
      .catch(() => setCards(DEFAULT_CARDS));
  }, []);

  const persist = useCallback((next: Card[], immediate = false) => {
    setCards(next);
    clearTimeout(saveTimer.current);
    const doSave = () => apiFetch('/v1/workstation/layout', { method: 'PUT', body: JSON.stringify(next) }).catch((e) => Message.error(e.message));
    if (immediate) doSave(); else saveTimer.current = setTimeout(doSave, 600);
  }, []);

  return (
    <div>
      <MsCard bodyStyle={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Radio.Group type="button" value={time.dayNumber} onChange={(v) => { if (v) setTime({ dayNumber: v }); else setTime({ dayNumber: 0, startTime: range[0], endTime: range[1] }); }}>
          <Radio value={3}>{translate('wb.days3')}</Radio>
          <Radio value={7}>{translate('wb.days7')}</Radio>
          <Radio value={0}>{translate('wb.customize')}</Radio>
        </Radio.Group>
        {time.dayNumber === 0 && (
          <DatePicker.RangePicker showTime style={{ width: 380 }} onChange={(_s, d) => {
            const v = d ? [d[0]?.valueOf(), d[1]?.valueOf()] : [];
            setRange(v); setTime({ dayNumber: 0, startTime: v[0], endTime: v[1] });
          }} />
        )}
        <div style={{ flex: 1 }} />
        <Tooltip content={translate('ra.action.refresh')} mini><Button icon={<IconRefresh />} aria-label={translate('ra.action.refresh')} onClick={() => setRefreshKey((k) => k + 1)} /></Tooltip>
        <Button icon={<IconSettings />} onClick={() => setSetting(true)}>{translate('wb.cardSetting')}</Button>
      </MsCard>
      {cards === null ? <Spin style={{ display: 'block', margin: 48 }} /> : cards.length === 0 ? (
        <MsCard full><Empty description={<span>{translate('wb.emptyConfig')} <Button type="text" onClick={() => setSetting(true)}>{translate('wb.configure')}</Button></span>} style={{ paddingTop: 80 }} /></MsCard>
      ) : (
        <div className="ms-wb-grid">
          {cards.map((c) => (
            <WorkCard key={c.key} card={c} time={time} refreshKey={refreshKey} onChange={(next) => persist(cards.map((x) => (x.key === next.key ? next : x)))} />
          ))}
        </div>
      )}
      {setting && cards && <CardSettingDrawer cards={cards} onClose={() => setSetting(false)} onSave={(next) => { persist(next, true); setSetting(false); }} />}
    </div>
  );
};
