import React, { useCallback, useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Breadcrumb, Button, Empty, Input, Message, Modal, Pagination, Radio, Select, Spin, Switch, Table, Tabs, Tooltip,
} from '@arco-design/web-react';
import { IconCheckCircleFill, IconClockCircle, IconCloseCircleFill, IconMinusCircleFill, IconPlus, IconQuestionCircle } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList } from '../common.tsx';
import { EnumTag, RESULT_COLORS, post, qs, useEnumLabel } from './qaCommon.tsx';
import { CaseEditDrawer } from './cases.tsx';
import { BugStatusTag, RichView, useBugStatuses } from './qaExtras.tsx';
import { BugEditDrawer } from './bugs.tsx';

type Row = { caseId: number; num: number; name: string; priority: string; result: string; collectionName?: string; executorName?: string; executedAt?: string; bugCount: number };
type StepRes = { num: number; result: string; actual: string };
type Exec = { id: number; result: string; content?: string; executor: string; createdAt: string; stepResults: { num: number; result: string; actual?: string }[] };

const AUTO_NEXT_KEY = 'ms.plan.autoNext';
const RESULTS = ['SUCCESS', 'BLOCKED', 'ERROR'];
const RESULT_ICONS: Record<string, React.ReactNode> = {
  SUCCESS: <IconCheckCircleFill style={{ color: RESULT_COLORS.SUCCESS }} />,
  BLOCKED: <IconMinusCircleFill style={{ color: RESULT_COLORS.BLOCKED }} />,
  ERROR: <IconCloseCircleFill style={{ color: RESULT_COLORS.ERROR }} />,
  PENDING: <IconClockCircle style={{ color: 'var(--color-text-4)' }} />,
};

/** Execution result with its icon (baseline: ✓ Success, ⊖ Block, ✕ Error). */
export const ExecResult = ({ code }: { code?: string }) => {
  const label = useEnumLabel();
  const c = code || 'PENDING';
  return <span className="ms-exec-result">{RESULT_ICONS[c]}<span>{label('exec', c)}</span></span>;
};

/**
 * Test plan › case execution page (baseline "Test plan / Test plan details / Case detail"): the plan's cases on the left
 * (search, result filter, paging), the case on the right (basic info / detail / defects / execution history) with the result bar at the bottom.
 */
export const PlanCasePage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const label = useEnumLabel();
  const bs = useBugStatuses();
  const { id: idParam } = useParams();
  const planId = Number(idParam);
  const [search, setSearch] = useSearchParams();
  const caseId = Number(search.get('caseId')) || null;
  const [plan, setPlan] = useState<any>(null);
  const [keyword, setKeyword] = useState('');
  const [resultFilter, setResultFilter] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [execs, setExecs] = useState<Exec[] | null>(null);
  const [bugs, setBugs] = useState<any[] | null>(null);
  const [tab, setTab] = useState('detail');
  const [result, setResult] = useState('SUCCESS');
  const [content, setContent] = useState('');
  const [steps, setSteps] = useState<StepRes[]>([]);
  const [fullInput, setFullInput] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [newBug, setNewBug] = useState(false);
  const [autoNext, setAutoNext] = useState(() => { try { return localStorage.getItem(AUTO_NEXT_KEY) !== '0'; } catch { return true; } });
  const [located, setLocated] = useState(false);
  const pageSize = 10;

  const loadPlan = useCallback(() => projectFetch<any>(`/test-plans/${planId}`).then((r) => setPlan(r.plan)).catch((e) => Message.error(e.message)), [planId]);
  useEffect(() => { loadPlan(); }, [loadPlan]);
  const loadList = useCallback(async (locate?: number | null) => {
    setListLoading(true);
    try {
      const r = await projectFetch<{ items: Row[]; total: number; page: number }>(`/test-plans/${planId}/cases${qs({ keyword: keyword || undefined, result: resultFilter, page, pageSize, locateCaseId: locate || undefined })}`);
      setItems(r.items); setTotal(r.total);
      if (r.page && r.page !== page) setPage(r.page);
      return r.items;
    } catch (e: any) { Message.error(e.message); return []; } finally { setListLoading(false); }
  }, [planId, keyword, resultFilter, page]);
  // first load jumps to the page holding the case opened from the plan; afterwards the list follows its own paging
  useEffect(() => {
    loadList(located ? null : caseId).then((rows) => {
      setLocated(true);
      if (!caseId && rows[0]) setSearch({ caseId: String(rows[0].caseId) }, { replace: true });
    });
  }, [loadList]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadCase = useCallback(async () => {
    if (!caseId) return;
    setDetailLoading(true);
    try {
      const d = await projectFetch<any>(`/functional-cases/${caseId}`);
      setDetail(d); setSteps((d.steps || []).map((s: any) => ({ num: s.num, result: 'SUCCESS', actual: '' })));
    } catch (e: any) { Message.error(e.message); setDetail(null); } finally { setDetailLoading(false); }
    projectFetch<Exec[]>(`/test-plans/${planId}/cases/${caseId}/executions`).then(setExecs).catch(() => setExecs([]));
    projectFetch<any[]>(`/test-plans/${planId}/bugs`).then((b) => setBugs(b.filter((x) => x.caseId === caseId))).catch(() => setBugs([]));
  }, [planId, caseId]);
  useEffect(() => { loadCase(); setResult('SUCCESS'); setContent(''); }, [loadCase]);

  const current = items.find((r) => r.caseId === caseId);
  const idx = items.findIndex((r) => r.caseId === caseId);
  const select = (cid: number) => setSearch({ caseId: String(cid) });
  const archived = plan?.status === 'ARCHIVED';
  const canExecute = tenant.can('plan:execute') && !archived;
  const stepMode = detail?.editMode !== 'TEXT';
  const setStep = (i: number, k: keyof StepRes, v: string) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const back = () => navigate(`${tenant.basename}/test-plan/testPlanDetail/${planId}`);

  const goNext = async (rows: Row[]) => {
    const pos = rows.findIndex((r) => r.caseId === caseId);
    if (rows[pos + 1]) { select(rows[pos + 1].caseId); return true; }
    if (page * pageSize < total) {
      const r = await projectFetch<{ items: Row[] }>(`/test-plans/${planId}/cases${qs({ keyword: keyword || undefined, result: resultFilter, page: page + 1, pageSize })}`);
      if (r.items[0]) { setPage(page + 1); select(r.items[0].caseId); return true; }
    }
    return false;
  };
  const submit = async () => {
    if (!caseId) return;
    setBusy(true);
    try {
      await post(`/test-plans/${planId}/cases/${caseId}/execute`, { result, content: content.trim() || null, stepResults: stepMode ? steps : [] });
      Message.success(translate('qa.pc.submitted'));
      setFullInput(false);
      const rows = await loadList();
      loadPlan();
      if (autoNext && await goNext(rows)) return;
      loadCase(); setResult('SUCCESS'); setContent('');
    } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
  };

  const info = (k: string, value: React.ReactNode) => (
    <div className="ms-review-info"><span className="ms-review-info-label">{translate(k)}</span><span>{value}</span></div>
  );

  return (
    <div className="ms-plan-case-page" data-testid="plan-case-page">
      <Breadcrumb className="ms-plan-case-crumbs">
        <Breadcrumb.Item><span className="ms-link" role="link" tabIndex={0} onClick={() => navigate(`${tenant.basename}/test-plan/testPlanIndex`)}>{translate('qa.pc.crumbPlans')}</span></Breadcrumb.Item>
        <Breadcrumb.Item><span className="ms-link" role="link" tabIndex={0} onClick={back}>{translate('qa.pc.crumbPlan')}</span></Breadcrumb.Item>
        <Breadcrumb.Item>{translate('qa.pc.crumbCase')}</Breadcrumb.Item>
      </Breadcrumb>
      <MsCard className="ms-review-case-card" bodyStyle={{ height: '100%', display: 'flex', flexDirection: 'column' }} style={{ flex: 1, minHeight: 0 }}>
        <div className="ms-review-case">
          <div className="ms-review-case-list">
            <Tooltip content={plan ? `[${plan.num}] ${plan.name}` : ''} mini>
              <div className="ms-plan-case-title ms-ellipsis" data-testid="plan-case-plan">{plan ? `[${plan.num}] ${plan.name}` : ''}</div>
            </Tooltip>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <Input.Search allowClear placeholder={translate('qa.pc.searchHint')} onSearch={(v) => { setKeyword(v.trim()); setPage(1); }} onClear={() => { setKeyword(''); setPage(1); }} style={{ flex: 1, minWidth: 0 }} />
              <Select allowClear placeholder={translate('qa.pc.result')} value={resultFilter} style={{ width: 120 }} aria-label="result-filter" triggerProps={{ autoAlignPopupWidth: false }}
                onChange={(v) => { setResultFilter(v); setPage(1); }}>
                {['PENDING', ...RESULTS].map((v) => <Select.Option key={v} value={v}><ExecResult code={v} /></Select.Option>)}
              </Select>
            </div>
            <Spin loading={listLoading} style={{ display: 'block', flex: 1, minHeight: 0, overflow: 'auto' }}>
              {items.map((r) => (
                <div key={r.caseId} className={`ms-review-case-item${r.caseId === caseId ? ' ms-review-case-item-active' : ''}`} onClick={() => select(r.caseId)} data-testid={`plan-case-${r.caseId}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span style={{ color: 'var(--color-text-3)' }}>{r.num}</span><ExecResult code={r.result} /></div>
                  <Tooltip content={r.name} mini><div className="ms-ellipsis">{r.name}</div></Tooltip>
                </div>
              ))}
              {!listLoading && items.length === 0 && <Empty />}
            </Spin>
            {total > pageSize && <Pagination size="mini" simple total={total} current={page} pageSize={pageSize} onChange={setPage} style={{ marginTop: 8, justifyContent: 'center' }} />}
          </div>
          <div className="ms-review-case-main">
            {!caseId || !items.length ? <Empty style={{ marginTop: 80 }} /> : (
              <Spin loading={detailLoading} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <div className="ms-review-case-content">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                    <EnumTag kind="exec" code={current?.result} />
                    <Tooltip content={detail ? `[${detail.num}] ${detail.name}` : ''} mini>
                      <span className="ms-ellipsis" style={{ flex: 1, fontSize: 16, fontWeight: 500 }} data-testid="plan-case-name">
                        {detail && <><span style={{ color: 'rgb(var(--primary-6))' }}>[{detail.num}]</span>{detail.name}</>}
                      </span>
                    </Tooltip>
                    {tenant.can('case:update') && <Button type="outline" onClick={() => setEditing(true)}>{translate('common.edit')}</Button>}
                  </div>
                  <Tabs activeTab={tab} onChange={setTab}>
                    <Tabs.TabPane key="base" title={translate('qa.pc.basicInfo')} />
                    <Tabs.TabPane key="detail" title={translate('qa.pc.detail')} />
                    <Tabs.TabPane key="bugs" title={<span>{translate('qa.pc.bugs')}<span className="ms-tab-count">{bugs?.length ?? 0}</span></span>} />
                    <Tabs.TabPane key="history" title={translate('qa.pc.history')} />
                  </Tabs>
                  {detail && tab === 'base' && (
                    <div data-testid="plan-case-base">
                      {info('qa.case.module', detail.modulePath || translate('qa.module.unplanned'))}
                      {info('qa.case.priority', <EnumTag kind="priority" code={detail.priority} />)}
                      {info('qa.planx.point', current?.collectionName || translate('qa.planx.defaultPoint'))}
                      {info('qa.plan.executor', current?.executorName || '-')}
                      {info('qa.plan.executedAt', current?.executedAt ? formatDateTime(current.executedAt) : '-')}
                      {info('qa.case.reviewStatus', <EnumTag kind="review" code={detail.reviewStatus} />)}
                      {info('common.tags', detail.tags?.length ? <TagList items={detail.tags} /> : '-')}
                      {info('common.createdBy', detail.createdBy)}
                      {info('common.createdAt', formatDateTime(detail.createdAt))}
                    </div>
                  )}
                  {detail && tab === 'detail' && (
                    <div data-testid="plan-case-detail">
                      <div className="ms-section-title">{translate('qa.case.precondition')}</div>
                      <RichView html={detail.precondition} empty={<span style={{ color: 'var(--color-text-4)' }}>-</span>} />
                      {stepMode ? (
                        <>
                          <div className="ms-section-title">{translate('qa.case.modeStep')}</div>
                          <Table size="small" border={false} pagination={false} rowKey="num" data={detail.steps} noDataElement="-"
                            columns={[
                              { title: '#', dataIndex: 'num', width: 50 },
                              { title: translate('qa.case.stepDescription'), dataIndex: 'description', render: (v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v || '-'}</span> },
                              { title: translate('qa.case.expected'), dataIndex: 'expected', render: (v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v || '-'}</span> },
                              ...(canExecute ? [
                                { title: translate('qa.plan.actualResult'), dataIndex: 'actual', width: 220, render: (_: any, s: any, i: number) => <Input.TextArea autoSize value={steps[i]?.actual} onChange={(v) => setStep(i, 'actual', v)} /> },
                                {
                                  title: translate('qa.plan.stepResult'), dataIndex: 'result', width: 130,
                                  render: (_: any, s: any, i: number) => (
                                    <Select size="small" value={steps[i]?.result} onChange={(v) => setStep(i, 'result', v)}>
                                      {[...RESULTS, 'PENDING'].map((c) => <Select.Option key={c} value={c}><ExecResult code={c} /></Select.Option>)}
                                    </Select>
                                  ),
                                },
                              ] : []),
                            ]} />
                        </>
                      ) : (
                        <>
                          <div className="ms-section-title">{translate('qa.pc.textDescription')}</div>
                          <RichView html={detail.textDescription} empty="-" />
                          <div className="ms-section-title">{translate('qa.pc.expectedResult')}</div>
                          <RichView html={detail.textExpected} empty="-" />
                        </>
                      )}
                      <div className="ms-section-title">{translate('qa.case.remark')}</div>
                      <RichView html={detail.remark} empty={<span style={{ color: 'var(--color-text-4)' }}>-</span>} />
                    </div>
                  )}
                  {tab === 'bugs' && (
                    <Table size="small" rowKey="id" loading={bugs === null} data={bugs || []} pagination={false} border={false} noDataElement={translate('common.empty')}
                      columns={[
                        { title: 'ID', dataIndex: 'num', width: 90 },
                        { title: translate('qa.bug.title'), dataIndex: 'title', ellipsis: true },
                        { title: translate('qa.bug.status'), dataIndex: 'status', width: 110, render: (v) => <BugStatusTag code={v} labelOf={bs.labelOf} statuses={bs.statuses} /> },
                        { title: translate('qa.bug.handler'), dataIndex: 'handlerName', width: 120, render: (v) => v || '-' },
                        { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
                      ]} />
                  )}
                  {tab === 'history' && (execs === null ? <Spin /> : execs.length === 0 ? <Empty /> : (
                    <div data-testid="plan-case-history">
                      {execs.map((h) => (
                        <div key={h.id} className="ms-review-history">
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span><span style={{ fontWeight: 500, marginRight: 8 }}>{h.executor}</span><ExecResult code={h.result} /></span>
                            <span style={{ color: 'var(--color-text-4)' }}>{formatDateTime(h.createdAt)}</span>
                          </div>
                          {h.content && <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{h.content}</div>}
                          {h.stepResults.length > 0 && (
                            <div style={{ marginTop: 4, color: 'var(--color-text-3)', fontSize: 12 }}>
                              {h.stepResults.map((s) => `#${s.num} ${label('exec', s.result)}${s.actual ? `: ${s.actual}` : ''}`).join('；')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                {canExecute && (
                  <div className="ms-review-case-footer" data-testid="plan-case-form">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <Radio.Group value={result} onChange={setResult}>
                        {RESULTS.map((c) => <Radio key={c} value={c}><ExecResult code={c} /></Radio>)}
                      </Radio.Group>
                      <span>
                        <Switch size="small" checked={autoNext} onChange={(v) => { setAutoNext(v); try { localStorage.setItem(AUTO_NEXT_KEY, v ? '1' : '0'); } catch { /* ignore */ } }} style={{ marginRight: 6 }} />
                        {translate('qa.rv.autoNext')}
                        <Tooltip content={translate('qa.pc.autoNextTip')}><IconQuestionCircle style={{ marginLeft: 4, color: 'var(--color-text-4)' }} /></Tooltip>
                      </span>
                    </div>
                    <Input.TextArea value={content} onChange={setContent} placeholder={translate('qa.pc.contentPlaceholder')} autoSize={{ minRows: 1, maxRows: 4 }} maxLength={2000}
                      onDoubleClick={() => setFullInput(true)} data-testid="plan-case-content" />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
                      <Button type="primary" loading={busy} onClick={submit} data-testid="plan-case-submit">{translate('qa.pc.submit')}</Button>
                      <Button type="outline" icon={<IconPlus />} onClick={() => setNewBug(true)}>{translate('qa.pc.addBug')}</Button>
                      <span style={{ flex: 1 }} />
                      <Button disabled={idx <= 0} onClick={() => idx > 0 && select(items[idx - 1].caseId)}>{translate('qa.prev')}</Button>
                      <Button disabled={idx < 0 || idx >= items.length - 1} onClick={() => idx >= 0 && idx < items.length - 1 && select(items[idx + 1].caseId)}>{translate('qa.next')}</Button>
                    </div>
                  </div>
                )}
              </Spin>
            )}
          </div>
        </div>
      </MsCard>
      {fullInput && (
        <Modal visible title={translate('qa.plan.actualResult')} style={{ width: 760 }} onCancel={() => setFullInput(false)} okText={translate('qa.pc.submit')} confirmLoading={busy} onOk={submit}>
          <Input.TextArea autoFocus value={content} onChange={setContent} autoSize={{ minRows: 12, maxRows: 24 }} maxLength={2000} showWordLimit />
        </Modal>
      )}
      {editing && caseId && <CaseEditDrawer id={caseId} onClose={() => setEditing(false)} onSaved={() => { loadCase(); loadList(); }} />}
      {newBug && caseId && detail && (
        <BugEditDrawer id={null} planId={planId} initialCaseIds={[caseId]} initialTitle={detail.name} onClose={() => setNewBug(false)} onSaved={() => { loadCase(); loadList(); loadPlan(); }} />
      )}
    </div>
  );
};
