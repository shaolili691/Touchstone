import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Checkbox, DatePicker, Divider, Drawer, Dropdown, Empty, Form, Input, Menu, Message, Modal, Popover, Radio, Select, Space, Spin, Switch, Table,
  TableColumnProps, Tabs, Tooltip, TreeSelect,
} from '@arco-design/web-react';
import {
  IconArrowDown, IconArrowUp, IconDelete, IconDoubleLeft, IconDoubleRight, IconDown, IconDragDotVertical, IconFilter, IconList, IconMindMapping, IconMore,
  IconPlus, IconRefresh, IconSettings,
} from '@arco-design/web-react/icon';
import { useLocaleState } from 'react-admin';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList, confirmDanger, useRun } from '../common.tsx';
import {
  CommentsPanel, ENUMS, EnumSelect, EnumTag, HistoryPanel, InfoRow, MemberOption, ModuleKey, ModuleTree, TagsInput, del, post, put, qs, usePagedList,
} from './qaCommon.tsx';
import { BugEditDrawer } from './bugs.tsx';
import {
  AttachmentsPanel, BugStatusTag, FieldInput, FieldView, useBugStatuses, TemplateFieldsForm, fieldText, missingRequired, templateDefaults, useTemplates,
} from './qaExtras.tsx';
import { CaseImportModal, CaseMinderView, exportCases, useModulePaths } from './caseMinder.tsx';
import { useMembers } from './qaCommon.tsx';
import { FollowButton } from '../workbench/follow.tsx';

type CaseRow = {
  id: number; num: number; name: string; moduleId?: number; modulePath?: string; priority: string; reviewStatus: string; execResult: string;
  tags: string[]; bugCount: number; createdBy: string; createdAt: string; updatedBy?: string; updatedAt: string; deletedAt?: string; deletedBy?: string;
  fields?: Record<string, any>;
};
type Step = { description?: string; expected?: string };
type CaseDetail = {
  id: number; num: number; name: string; moduleId?: number; modulePath?: string; priority: string; editMode: 'STEP' | 'TEXT'; precondition?: string;
  steps: (Step & { num: number })[]; textDescription?: string; textExpected?: string; remark?: string; tags: string[]; reviewStatus: string; execResult: string;
  deleted: boolean; createdBy: string; createdAt: string; updatedBy?: string; updatedAt: string; counts: { bugs: number; reviews: number; plans: number; comments: number };
  templateId?: number; fields: Record<string, any>; attachments: number;
};

/** Module tree as TreeSelect data (for "module" fields and "move to"). */
export const useModuleOptions = (api: string) => {
  const [data, setData] = useState<any[]>([]);
  useEffect(() => {
    projectFetch<{ nodes: { id: number; name: string; parentId: number | null; pos: number }[] }>(`${api}/tree`).then(({ nodes }) => {
      const build = (pid: number | null): any[] => nodes.filter((n) => n.parentId === pid).sort((a, b) => a.pos - b.pos).map((n) => ({ key: n.id, title: n.name, children: build(n.id) }));
      setData(build(null));
    }).catch(() => setData([]));
  }, [api]);
  return data;
};

/* ================= create / edit ================= */

/** `copyFrom`: create a new case pre-filled from that case (baseline "Copy" opens the create form with copy_ name). */
export const CaseEditDrawer = ({ id, copyFrom, defaultModuleId, onClose, onSaved }: { id: number | null; copyFrom?: number; defaultModuleId?: number; onClose: () => void; onSaved: (id: number) => void }) => {
  const translate = useTranslate();
  const moduleOptions = useModuleOptions('/case-modules');
  const source = id || copyFrom;
  const [loading, setLoading] = useState(!!source);
  const [form, setForm] = useState({
    name: '', moduleId: defaultModuleId as number | undefined, priority: 'P2', editMode: 'STEP' as 'STEP' | 'TEXT', precondition: '',
    textDescription: '', textExpected: '', remark: '', tags: [] as string[],
  });
  const [steps, setSteps] = useState<Step[]>([{ description: '', expected: '' }]);
  const templates = useTemplates('case');
  const members = useMembers();
  const [templateId, setTemplateId] = useState<number | undefined>();
  const [fields, setFields] = useState<Record<string, any>>({});
  // new cases start with the default template's default values
  useEffect(() => { if (!id && templates.length && templateId === undefined) { const t = templates.find((x) => x.isDefault); setTemplateId(t?.id); setFields(templateDefaults(t)); } }, [id, templates, templateId]);
  const run = useRun();
  useEffect(() => {
    if (!source) return;
    projectFetch<CaseDetail>(`/functional-cases/${source}`).then((c) => {
      setForm({ name: id ? c.name : `copy_${c.name}`.slice(0, 255), moduleId: c.moduleId ?? undefined, priority: c.priority, editMode: c.editMode, precondition: c.precondition || '', textDescription: c.textDescription || '', textExpected: c.textExpected || '', remark: c.remark || '', tags: c.tags });
      setSteps(c.steps.length ? c.steps.map((s) => ({ description: s.description, expected: s.expected })) : [{ description: '', expected: '' }]);
      setTemplateId(c.templateId ?? undefined); setFields(c.fields || {});
    }).catch((e) => Message.error(e.message)).finally(() => setLoading(false));
  }, [id, source]);
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const setStep = (i: number, k: keyof Step, v: string) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const moveStep = (i: number, d: number) => setSteps((s) => { const a = [...s]; const t = a[i]; a[i] = a[i + d]; a[i + d] = t; return a; });

  const save = async (andNew: boolean) => {
    const missing = missingRequired(templates, templateId, fields);
    if (missing) { Message.warning(translate('qa.template.fieldRequired', { name: missing.name })); return; }
    let created: any;
    const body = { ...form, moduleId: form.moduleId ?? null, steps, templateId, fields };
    const ok = await run(async () => { created = id ? await put(`/functional-cases/${id}`, body) : await post('/functional-cases', body); });
    if (!ok) return;
    onSaved(id || created?.id);
    if (andNew && !id) {
      setForm((f) => ({ ...f, name: '', precondition: '', textDescription: '', textExpected: '', remark: '' }));
      setSteps([{ description: '', expected: '' }]);
    } else onClose();
  };

  return (
    <Drawer visible width={960} title={translate(id ? 'qa.case.edit' : copyFrom ? 'qa.case.copyTitle' : 'qa.case.create')} onCancel={onClose} unmountOnExit
      footer={(
        <Space>
          <Button onClick={onClose}>{translate('common.cancel')}</Button>
          {!id && <Button type="secondary" disabled={!form.name.trim()} onClick={() => save(true)}>{translate('qa.saveAndNew')}</Button>}
          <Button type="primary" disabled={!form.name.trim()} onClick={() => save(false)}>{translate('common.save')}</Button>
        </Space>
      )}>
      {loading ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <div style={{ display: 'flex', gap: 24 }}>
          <Form layout="vertical" style={{ flex: 1, minWidth: 0 }}>
            <Form.Item label={translate('qa.case.name')} required>
              <Input value={form.name} onChange={set('name')} maxLength={255} showWordLimit placeholder={translate('qa.case.namePlaceholder')} />
            </Form.Item>
            <Form.Item label={translate('qa.case.precondition')}>
              <Input.TextArea value={form.precondition} onChange={set('precondition')} autoSize={{ minRows: 2, maxRows: 6 }} />
            </Form.Item>
            <Form.Item label={(
              <span>{translate('qa.case.stepDescription')}
                <Radio.Group type="button" size="mini" value={form.editMode} onChange={set('editMode')} style={{ marginLeft: 12 }}>
                  <Radio value="STEP">{translate('qa.case.modeStep')}</Radio>
                  <Radio value="TEXT">{translate('qa.case.modeText')}</Radio>
                </Radio.Group>
              </span>
            )}>
              {form.editMode === 'STEP' ? (
                <div data-testid="case-steps">
                  <Table size="small" pagination={false} border={{ wrapper: true, cell: true }} rowKey={(r: any) => r.__i} data={steps.map((s, i) => ({ ...s, __i: i }))}
                    columns={[
                      { title: '#', dataIndex: '__i', width: 48, render: (v: number) => v + 1 },
                      { title: translate('qa.case.step'), dataIndex: 'description', render: (_: any, r: any) => <Input.TextArea autoSize value={r.description} onChange={(v) => setStep(r.__i, 'description', v)} /> },
                      { title: translate('qa.case.expected'), dataIndex: 'expected', render: (_: any, r: any) => <Input.TextArea autoSize value={r.expected} onChange={(v) => setStep(r.__i, 'expected', v)} /> },
                      {
                        title: '', dataIndex: 'op', width: 96, render: (_: any, r: any) => (
                          <Space size={0}>
                            <Button size="mini" type="text" icon={<IconArrowUp />} disabled={r.__i === 0} onClick={() => moveStep(r.__i, -1)} />
                            <Button size="mini" type="text" icon={<IconArrowDown />} disabled={r.__i === steps.length - 1} onClick={() => moveStep(r.__i, 1)} />
                            <Button size="mini" type="text" status="danger" icon={<IconDelete />} disabled={steps.length === 1} onClick={() => setSteps((s) => s.filter((_, j) => j !== r.__i))} />
                          </Space>
                        ),
                      },
                    ]} />
                  <Button type="text" icon={<IconPlus />} onClick={() => setSteps((s) => [...s, { description: '', expected: '' }])}>{translate('qa.case.addStep')}</Button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 12 }}>
                  <Input.TextArea value={form.textDescription} onChange={set('textDescription')} autoSize={{ minRows: 4 }} placeholder={translate('qa.case.step')} />
                  <Input.TextArea value={form.textExpected} onChange={set('textExpected')} autoSize={{ minRows: 4 }} placeholder={translate('qa.case.expected')} />
                </div>
              )}
            </Form.Item>
            <Form.Item label={translate('qa.case.remark')}>
              <Input.TextArea value={form.remark} onChange={set('remark')} autoSize={{ minRows: 2, maxRows: 6 }} />
            </Form.Item>
          </Form>
          <Form layout="vertical" style={{ width: 260, flexShrink: 0, borderLeft: '1px solid var(--color-text-n8)', paddingLeft: 24 }}>
            <Form.Item label={translate('qa.case.module')}>
              <TreeSelect allowClear treeData={moduleOptions} value={form.moduleId} onChange={set('moduleId')} placeholder={translate('qa.module.unplanned')} />
            </Form.Item>
            <Form.Item label={translate('qa.case.priority')} required><EnumSelect kind="priority" allowClear={false} value={form.priority} onChange={set('priority')} /></Form.Item>
            <Form.Item label={translate('common.tags')}><TagsInput value={form.tags} onChange={set('tags')} /></Form.Item>
            <TemplateFieldsForm templates={templates} templateId={templateId} members={members} values={fields} onChange={setFields}
              onTemplate={(tid) => { setTemplateId(tid); if (!id) setFields(templateDefaults(templates.find((t) => t.id === tid))); }} />
          </Form>
        </div>
      )}
    </Drawer>
  );
};

/* ================= detail ================= */

export const CaseDetailDrawer = ({ id, onClose, onChanged, onEdit }: { id: number; onClose: () => void; onChanged: () => void; onEdit: (id: number) => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [c, setC] = useState<CaseDetail | null>(null);
  const [tab, setTab] = useState('detail');
  const [bugs, setBugs] = useState<any[] | null>(null);
  const [reviews, setReviews] = useState<{ items: any[]; history: any[] } | null>(null);
  const [execs, setExecs] = useState<any[] | null>(null);
  const [newBug, setNewBug] = useState(false);
  const templates = useTemplates('case');
  const members = useMembers();
  const bs = useBugStatuses();
  const load = useCallback(() => projectFetch<CaseDetail>(`/functional-cases/${id}`).then(setC).catch((e) => Message.error(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (tab === 'bugs') projectFetch<any[]>(`/functional-cases/${id}/bugs`).then(setBugs).catch(() => setBugs([]));
    if (tab === 'reviews') projectFetch<any>(`/functional-cases/${id}/reviews`).then(setReviews).catch(() => setReviews({ items: [], history: [] }));
    if (tab === 'executions') projectFetch<any[]>(`/functional-cases/${id}/executions`).then(setExecs).catch(() => setExecs([]));
  }, [tab, id]);
  const refresh = () => { load(); onChanged(); };

  return (
    <Drawer visible width={1000} footer={null} onCancel={onClose} unmountOnExit
      title={c ? <span><span style={{ color: 'rgb(var(--primary-5))', marginRight: 8 }}>[{c.num}]</span>{c.name}</span> : ''}>
      {!c ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <>
          <Space style={{ marginBottom: 8 }}>
            {!c.deleted && tenant.can('case:update') && <Button type="outline" onClick={() => onEdit(c.id)}>{translate('common.edit')}</Button>}
            {!c.deleted && tenant.can('bug:add') && tenant.isModuleEnabled('bug') && <Button onClick={() => setNewBug(true)}>{translate('qa.bug.create')}</Button>}
            {!c.deleted && <FollowButton type="case" id={c.id} size="default" />}
          </Space>
          <Tabs activeTab={tab} onChange={setTab}>
            <Tabs.TabPane key="detail" title={translate('qa.case.tabDetail')}>
              <div style={{ display: 'flex', gap: 24 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ms-section-title">{translate('qa.case.precondition')}</div>
                  <div style={{ whiteSpace: 'pre-wrap', marginBottom: 16 }}>{c.precondition || '-'}</div>
                  <div className="ms-section-title">{translate('qa.case.stepDescription')}</div>
                  {c.editMode === 'STEP' ? (
                    <Table size="small" pagination={false} border={{ wrapper: true, cell: true }} rowKey="num" data={c.steps} noDataElement={translate('common.empty')}
                      columns={[
                        { title: '#', dataIndex: 'num', width: 48 },
                        { title: translate('qa.case.step'), dataIndex: 'description', render: (v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v}</span> },
                        { title: translate('qa.case.expected'), dataIndex: 'expected', render: (v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v}</span> },
                      ]} />
                  ) : (
                    <div style={{ display: 'flex', gap: 12 }}>
                      <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{c.textDescription || '-'}</div>
                      <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{c.textExpected || '-'}</div>
                    </div>
                  )}
                  <div className="ms-section-title" style={{ marginTop: 16 }}>{translate('qa.case.remark')}</div>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{c.remark || '-'}</div>
                </div>
                <div style={{ width: 260, flexShrink: 0, borderLeft: '1px solid var(--color-text-n8)', paddingLeft: 24 }}>
                  <InfoRow label={translate('qa.case.module')}>{c.modulePath || translate('qa.module.unplanned')}</InfoRow>
                  <InfoRow label={translate('qa.case.priority')}><EnumTag kind="priority" code={c.priority} /></InfoRow>
                  <InfoRow label={translate('qa.case.reviewStatus')}><EnumTag kind="review" code={c.reviewStatus} /></InfoRow>
                  <InfoRow label={translate('qa.case.execResult')}><EnumTag kind="exec" code={c.execResult} /></InfoRow>
                  <InfoRow label={translate('common.tags')}><TagList items={c.tags} max={5} /></InfoRow>
                  {(templates.find((t) => t.id === c.templateId) || templates.find((t) => t.isDefault))?.fields.map((f) => (
                    <InfoRow key={f.id} label={f.name}>{fieldText(f, c.fields?.[String(f.id)], members)}</InfoRow>
                  ))}
                  <InfoRow label={translate('common.createdBy')}>{c.createdBy}</InfoRow>
                  <InfoRow label={translate('common.createdAt')}>{formatDateTime(c.createdAt)}</InfoRow>
                  <InfoRow label={translate('qa.updatedBy')}>{c.updatedBy || '-'}</InfoRow>
                  <InfoRow label={translate('common.updatedAt')}>{formatDateTime(c.updatedAt)}</InfoRow>
                </div>
              </div>
            </Tabs.TabPane>
            <Tabs.TabPane key="bugs" title={`${translate('qa.case.tabBugs')} ${c.counts.bugs}`}>
              <Table size="small" rowKey="id" loading={bugs === null} data={bugs || []} pagination={false} border={false}
                columns={[
                  { title: 'ID', dataIndex: 'num', width: 90 },
                  { title: translate('qa.bug.title'), dataIndex: 'title', ellipsis: true },
                  { title: translate('qa.bug.status'), dataIndex: 'status', width: 100, render: (v) => <BugStatusTag code={v} labelOf={bs.labelOf} statuses={bs.statuses} /> },
                  { title: translate('qa.bug.severity'), dataIndex: 'severity', width: 100, render: (v) => <EnumTag kind="severity" code={v} /> },
                  { title: translate('qa.bug.handler'), dataIndex: 'handlerName', width: 120, render: (v) => v || '-' },
                  { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
                ]} />
            </Tabs.TabPane>
            <Tabs.TabPane key="reviews" title={`${translate('qa.case.tabReviews')} ${c.counts.reviews}`}>
              <Table size="small" rowKey="reviewId" loading={reviews === null} data={reviews?.items || []} pagination={false} border={false}
                columns={[
                  { title: 'ID', dataIndex: 'num', width: 90 },
                  { title: translate('qa.review.name'), dataIndex: 'name', ellipsis: true },
                  { title: translate('qa.review.status'), dataIndex: 'reviewStatus', width: 110, render: (v) => <EnumTag kind="plan" code={v} /> },
                  { title: translate('qa.review.result'), dataIndex: 'status', width: 110, render: (v) => <EnumTag kind="review" code={v} /> },
                ]} />
              <div className="ms-section-title" style={{ marginTop: 16 }}>{translate('qa.review.history')}</div>
              {(reviews?.history || []).length === 0 ? <Empty /> : reviews!.history.map((h, i) => (
                <div key={i} style={{ padding: '8px 0', borderBottom: '1px solid var(--color-text-n8)' }}>
                  <EnumTag kind="review" code={h.status} /> <span style={{ color: 'var(--color-text-4)', marginLeft: 8 }}>{h.username} · {formatDateTime(h.createdAt)}</span>
                  {h.content && <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{h.content}</div>}
                </div>
              ))}
            </Tabs.TabPane>
            <Tabs.TabPane key="executions" title={`${translate('qa.case.tabExecutions')} ${c.counts.plans}`}>
              <Table size="small" rowKey="id" loading={execs === null} data={execs || []} pagination={{ pageSize: 10 }} border={false}
                columns={[
                  { title: translate('qa.plan.name'), dataIndex: 'planName', ellipsis: true, render: (v, r: any) => `[${r.planNum}] ${v}` },
                  { title: translate('qa.plan.result'), dataIndex: 'result', width: 100, render: (v) => <EnumTag kind="exec" code={v} /> },
                  { title: translate('qa.plan.actualResult'), dataIndex: 'content', ellipsis: true, render: (v) => v || '-' },
                  { title: translate('qa.plan.executor'), dataIndex: 'executor', width: 120 },
                  { title: translate('qa.plan.executedAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
                ]} />
            </Tabs.TabPane>
            <Tabs.TabPane key="attachments" title={`${translate('qa.attachment.title')} ${c.attachments}`}>
              <AttachmentsPanel resourceType="case" resourceId={id} canEdit={!c.deleted && tenant.can('case:update')} onChanged={load} />
            </Tabs.TabPane>
            <Tabs.TabPane key="comments" title={`${translate('qa.comment.title')} ${c.counts.comments}`}>
              <CommentsPanel base={`/functional-cases/${id}`} canComment={tenant.can('case:comment')} onChanged={load} />
            </Tabs.TabPane>
            <Tabs.TabPane key="history" title={translate('qa.history.title')}>
              <HistoryPanel path={`/functional-cases/${id}/history`} />
            </Tabs.TabPane>
          </Tabs>
          {newBug && <BugEditDrawer id={null} initialCaseIds={[c.id]} initialTitle={c.name} onClose={() => setNewBug(false)} onSaved={() => { refresh(); setTab('bugs'); setBugs(null); }} />}
        </>
      )}
    </Drawer>
  );
};

/* ================= page ================= */

type SortState = { field?: string; order?: 'asc' | 'desc' };
type ColFilters = Record<'priority' | 'reviewStatus' | 'execResult' | 'createdBy' | 'updatedBy', string[]>;
type AdvFilters = {
  num?: string; name?: string; moduleIds?: number[]; priority?: string[]; reviewStatus?: string[]; execResult?: string[]; tags?: string;
  createdBy?: string[]; created?: string[]; updatedBy?: string[]; updated?: string[];
};
const NO_COL_FILTERS: ColFilters = { priority: [], reviewStatus: [], execResult: [], createdBy: [], updatedBy: [] };
const COLS_KEY = 'ms.caseColumns';
/** Columns that can be hidden in "column settings", with their default visibility. */
const OPTIONAL_COLS: [string, boolean][] = [
  ['priority', true], ['reviewStatus', true], ['execResult', true], ['module', true], ['tags', true],
  ['updatedBy', true], ['updatedAt', true], ['createdBy', true], ['createdAt', true], ['bugCount', false],
];
const readCols = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(COLS_KEY) || '{}') || {}; } catch { return {}; } };
const advCount = (a: AdvFilters) => Object.values(a).filter((v) => (Array.isArray(v) ? v.some((x) => x !== '' && x != null) : !!v)).length;
const dayStart = (d?: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d?: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : undefined);
const csv = (v?: (string | number)[]) => (v && v.length ? v.join(',') : undefined);

/** Advanced filter (baseline "Filter"): all conditions must match. */
const CaseFilterPanel = ({ value, onApply, moduleOptions, members }: { value: AdvFilters; onApply: (v: AdvFilters) => void; moduleOptions: any[]; members: MemberOption[] }) => {
  const translate = useTranslate();
  const [draft, setDraft] = useState<AdvFilters>(value);
  useEffect(() => { setDraft(value); }, [value]);
  const set = (k: keyof AdvFilters) => (v: any) => setDraft((d) => ({ ...d, [k]: v }));
  const memberOpts = members.map((m) => ({ label: m.name ? `${m.name} (${m.username})` : m.username, value: m.username }));
  return (
    <div className="ms-filter-panel" data-testid="case-filter-panel">
      <div className="ms-filter-grid">
        <Form.Item label="ID"><Input allowClear value={draft.num} onChange={set('num')} placeholder={translate('qa.caseList.contains')} /></Form.Item>
        <Form.Item label={translate('qa.case.name')}><Input allowClear value={draft.name} onChange={set('name')} placeholder={translate('qa.caseList.contains')} /></Form.Item>
        <Form.Item label={translate('qa.case.module')}>
          <TreeSelect allowClear multiple treeCheckable={false} treeData={moduleOptions} value={draft.moduleIds} onChange={set('moduleIds')} placeholder={translate('qa.caseList.any')} />
        </Form.Item>
        <Form.Item label={translate('qa.case.priority')}><EnumSelect kind="priority" multiple value={draft.priority} onChange={set('priority')} placeholder={translate('qa.caseList.any')} /></Form.Item>
        <Form.Item label={translate('qa.case.reviewStatus')}><EnumSelect kind="review" multiple value={draft.reviewStatus} onChange={set('reviewStatus')} placeholder={translate('qa.caseList.any')} /></Form.Item>
        <Form.Item label={translate('qa.case.execResult')}><EnumSelect kind="exec" multiple value={draft.execResult} onChange={set('execResult')} placeholder={translate('qa.caseList.any')} /></Form.Item>
        <Form.Item label={translate('common.tags')}><Input allowClear value={draft.tags} onChange={set('tags')} placeholder={translate('qa.caseList.contains')} /></Form.Item>
        <Form.Item label={translate('common.createdBy')}><Select allowClear mode="multiple" options={memberOpts} value={draft.createdBy} onChange={set('createdBy')} placeholder={translate('qa.caseList.any')} /></Form.Item>
        <Form.Item label={translate('common.createdAt')}><DatePicker.RangePicker style={{ width: '100%' }} value={draft.created} onChange={(v) => set('created')(v)} /></Form.Item>
        <Form.Item label={translate('qa.updatedBy')}><Select allowClear mode="multiple" options={memberOpts} value={draft.updatedBy} onChange={set('updatedBy')} placeholder={translate('qa.caseList.any')} /></Form.Item>
        <Form.Item label={translate('common.updatedAt')}><DatePicker.RangePicker style={{ width: '100%' }} value={draft.updated} onChange={(v) => set('updated')(v)} /></Form.Item>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button onClick={() => { setDraft({}); onApply({}); }}>{translate('qa.caseList.reset')}</Button>
        <Button type="primary" onClick={() => onApply(draft)}>{translate('qa.caseList.filter')}</Button>
      </div>
    </div>
  );
};

/** Batch edit one attribute: case level, tags (update / append / clear) or a template field. */
const CaseBatchEditModal = ({ ids, onClose, onDone }: { ids: number[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const templates = useTemplates('case');
  const members = useMembers();
  const fields = useMemo(() => {
    const seen = new Map<number, FieldView>();
    templates.forEach((t) => t.fields.forEach((f) => { if (!seen.has(f.id)) seen.set(f.id, f); }));
    return Array.from(seen.values());
  }, [templates]);
  const [attr, setAttr] = useState<string | undefined>();
  const [priority, setPriority] = useState<string | undefined>();
  const [tagMode, setTagMode] = useState('update');
  const [tags, setTags] = useState<string[]>([]);
  const [value, setValue] = useState<any>();
  const run = useRun(onDone);
  const field = attr?.startsWith('f:') ? fields.find((f) => `f:${f.id}` === attr) : undefined;
  const ready = attr === 'priority' ? !!priority : attr === 'tags' ? tagMode === 'clear' || tags.length > 0 : !!field;
  const submit = async () => {
    const body: any = { ids, attr: field ? 'field' : attr };
    if (attr === 'priority') body.priority = priority;
    if (attr === 'tags') { body.tagMode = tagMode; body.tags = tags; }
    if (field) { body.fieldId = field.id; body.value = value ?? null; }
    if (await run(() => post('/functional-cases/batch-edit', body))) onClose();
  };
  return (
    <Modal visible title={translate('qa.caseList.batchEditTitle', { count: ids.length })} onCancel={onClose} onOk={submit} okButtonProps={{ disabled: !ready }}
      okText={translate('qa.caseList.update')}>
      <Form layout="vertical">
        <Form.Item label={translate('qa.caseList.attr')} required>
          <Select value={attr} onChange={(v) => { setAttr(v); setValue(undefined); }} placeholder={translate('qa.caseList.pickAttr')}>
            <Select.Option value="priority">{translate('qa.case.priority')}</Select.Option>
            <Select.Option value="tags">{translate('common.tags')}</Select.Option>
            {fields.map((f) => <Select.Option key={f.id} value={`f:${f.id}`}>{f.name}</Select.Option>)}
          </Select>
        </Form.Item>
        {attr === 'priority' && <Form.Item label={translate('qa.caseList.updateTo')} required><EnumSelect kind="priority" allowClear={false} value={priority} onChange={setPriority} /></Form.Item>}
        {attr === 'tags' && (
          <>
            <Form.Item label={translate('qa.caseList.tagMode')}>
              <Radio.Group value={tagMode} onChange={setTagMode}>
                <Radio value="update">{translate('qa.caseList.tagModes.update')}</Radio>
                <Radio value="append">{translate('qa.caseList.tagModes.append')}</Radio>
                <Radio value="clear">{translate('qa.caseList.tagModes.clear')}</Radio>
              </Radio.Group>
            </Form.Item>
            {tagMode !== 'clear' && <Form.Item label={translate('qa.caseList.updateTo')} required><TagsInput value={tags} onChange={setTags} /></Form.Item>}
          </>
        )}
        {field && <Form.Item label={translate('qa.caseList.updateTo')}><FieldInput field={field} value={value} onChange={setValue} members={members} /></Form.Item>}
      </Form>
    </Modal>
  );
};

export const CaseManagementPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [module, setModule] = useState<ModuleKey>('all');
  const [recycle, setRecycle] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [viewName, setViewName] = useState<'all' | 'myCreated' | 'myFollow'>('all');
  const [sort, setSort] = useState<SortState>({});
  const [colFilters, setColFilters] = useState<ColFilters>(NO_COL_FILTERS);
  const [adv, setAdv] = useState<AdvFilters>({});
  const [showAdv, setShowAdv] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<number | null | 'new'>(null);
  const [copying, setCopying] = useState<number | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [moving, setMoving] = useState<null | 'move' | 'copy'>(null);
  const [batchEdit, setBatchEdit] = useState(false);
  const [moveTo, setMoveTo] = useState<number | undefined>();
  const [treeKey, setTreeKey] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [cols, setCols] = useState<Record<string, boolean>>(readCols);
  const [moduleEditId, setModuleEditId] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<{ id: number; after: boolean } | null>(null);
  const moduleOptions = useModuleOptions('/case-modules');
  const members = useMembers();
  const templates = useTemplates('case');
  const [view, setView] = useState<'list' | 'minder'>('list');
  const [importing, setImporting] = useState<null | 'excel' | 'xmind'>(null);
  const [locale] = useLocaleState();
  const lang = locale.startsWith('zh') ? 'zh' as const : 'en' as const;
  const { nodes, pathOf, reload: reloadPaths } = useModulePaths();
  const moduleName = typeof module === 'number' ? nodes.find((n) => n.id === module)?.name || '' : translate(module === 'unplanned' ? 'qa.module.unplanned' : 'qa.case.all');
  const advActive = advCount(adv) > 0;

  const params = useMemo(() => {
    // the advanced filter replaces the column filters while it is active (baseline behaviour)
    const f = advActive ? {
      priority: csv(adv.priority), reviewStatus: csv(adv.reviewStatus), execResult: csv(adv.execResult), createdBy: csv(adv.createdBy), updatedBy: csv(adv.updatedBy),
      num: adv.num || undefined, name: adv.name || undefined, moduleIds: csv(adv.moduleIds), tags: adv.tags || undefined,
      createdFrom: dayStart(adv.created?.[0]), createdTo: dayEnd(adv.created?.[1]), updatedFrom: dayStart(adv.updated?.[0]), updatedTo: dayEnd(adv.updated?.[1]),
    } : {
      priority: csv(colFilters.priority), reviewStatus: csv(colFilters.reviewStatus), execResult: csv(colFilters.execResult),
      createdBy: csv(colFilters.createdBy), updatedBy: csv(colFilters.updatedBy),
    };
    return {
      ...f, keyword: keyword || undefined, view: viewName === 'all' ? undefined : viewName, sort: sort.field, order: sort.order, deleted: recycle || undefined,
      moduleId: !recycle && typeof module === 'number' ? module : undefined, unplanned: !recycle && module === 'unplanned' ? true : undefined,
    };
  }, [advActive, adv, colFilters, keyword, viewName, sort, recycle, module]);
  const list = usePagedList<CaseRow>('/functional-cases', params);
  const refresh = useCallback(() => { list.reload(); setTreeKey((k) => k + 1); setSelected([]); reloadPaths(); }, [list, reloadPaths]);
  const doExport = async (kind: 'excel' | 'xmind') => {
    try { const n = await exportCases(kind, module, moduleName, typeof module === 'number' ? pathOf(module) : '', selected, lang); Message.success(translate('qa.export.done', { count: n })); }
    catch (e: any) { Message.error(e.message); }
  };
  const run = useRun(refresh);
  const quiet = useRun(() => { list.reload(); setTreeKey((k) => k + 1); });
  const canEdit = tenant.can('case:update');
  const canAdd = tenant.can('case:add');
  const canDelete = tenant.can('case:delete');
  const canDrag = !recycle && canEdit && !sort.field;
  const visible = (k: string, dflt = true) => cols[k] ?? dflt;
  const setVisible = (k: string, on: boolean) => setCols((c) => { const n = { ...c, [k]: on }; try { localStorage.setItem(COLS_KEY, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const fieldDefs = useMemo(() => {
    const seen = new Map<number, FieldView>();
    templates.forEach((t) => t.fields.forEach((f) => { if (!seen.has(f.id)) seen.set(f.id, f); }));
    return Array.from(seen.values());
  }, [templates]);

  const selectAllPages = async () => {
    try { setSelected(await projectFetch<number[]>(`/functional-cases/ids${qs(params)}`)); } catch (e: any) { Message.error(e.message); }
  };
  const pageIds = list.data.map((r) => r.id);
  const pageChecked = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const pageSome = pageIds.some((id) => selected.includes(id));
  const selectionTitle = (
    <span style={{ display: 'inline-flex', alignItems: 'center' }} data-testid="select-all">
      <Checkbox checked={pageChecked} indeterminate={!pageChecked && pageSome}
        onChange={(on) => setSelected((s) => (on ? Array.from(new Set([...s, ...pageIds])) : s.filter((id) => !pageIds.includes(id))))} />
      <Dropdown trigger="click" position="bl" droplist={(
        <Menu onClickMenuItem={(k) => { if (k === 'page') setSelected((s) => Array.from(new Set([...s, ...pageIds]))); else selectAllPages(); }}>
          <Menu.Item key="page">{translate('qa.caseList.selectPage')}</Menu.Item>
          <Menu.Item key="all">{translate('qa.caseList.selectAll')}</Menu.Item>
        </Menu>
      )}>
        <Button type="text" size="mini" icon={<IconDown />} aria-label="select-menu" style={{ marginLeft: 2, color: 'var(--color-text-3)' }} />
      </Dropdown>
    </span>
  );

  const rowMenu = (r: CaseRow) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'delete') confirmDanger(translate('qa.case.deleteConfirm', { name: r.name }), translate('qa.case.deleteHint'), translate('common.delete'), () => run(() => del(`/functional-cases/${r.id}`), 'common.deleted'));
    }}>
      <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>
    </Menu>
  );

  const sortOrder = (k: string) => (sort.field === k ? (sort.order === 'asc' ? 'ascend' : 'descend') : undefined) as any;
  const enumFilters = (kind: 'priority' | 'review' | 'exec') => ENUMS[kind].map((v) => ({ text: <EnumTag kind={kind} code={v} />, value: v }));
  const memberFilters = members.map((m) => ({ text: m.name ? `${m.name} (${m.username})` : m.username, value: m.username }));
  const colFilter = (key: keyof ColFilters, filters: any[]) => (advActive ? {} : { filters, filterMultiple: true, filteredValue: colFilters[key] });

  const settingsPopup = (
    <div className="ms-col-settings" data-testid="column-settings">
      <div className="ms-col-settings-title">{translate('qa.caseList.columnSettings')}</div>
      <div className="ms-col-settings-hint">{translate('qa.caseList.fixedColumns')}</div>
      {OPTIONAL_COLS.map(([k, d]) => (
        <div key={k} className="ms-col-settings-row">
          <span>{translate(`qa.caseList.cols.${k}`)}</span>
          <Switch size="small" checked={visible(k, d)} onChange={(on) => setVisible(k, on)} aria-label={`col-${k}`} />
        </div>
      ))}
      {fieldDefs.length > 0 && <div className="ms-col-settings-hint" style={{ marginTop: 8 }}>{translate('qa.caseList.customFields')}</div>}
      {fieldDefs.map((f) => (
        <div key={f.id} className="ms-col-settings-row">
          <span>{f.name}</span>
          <Switch size="small" checked={visible(`f:${f.id}`, false)} onChange={(on) => setVisible(`f:${f.id}`, on)} />
        </div>
      ))}
    </div>
  );

  // drag handle sits in front of the row checkbox (baseline order)
  const dragHandle = (r: CaseRow) => (
    <span className={`ms-drag-handle${canDrag ? '' : ' ms-drag-handle-off'}`} draggable={canDrag} title={canDrag ? translate('qa.caseList.dragHint') : undefined}
      data-testid={canDrag ? `drag-${r.id}` : undefined}
      onDragStart={(e) => { if (!canDrag) return; setDragId(r.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(r.id)); }}
      onDragEnd={() => { setDragId(null); setOver(null); }}><IconDragDotVertical /></span>
  );

  const columns: TableColumnProps<CaseRow>[] = [
    {
      title: 'ID', dataIndex: 'num', width: 110, fixed: 'left', sorter: true, sortOrder: sortOrder('num'),
      render: (v, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => setViewing(r.id)}>{v}</span>,
    },
    {
      title: translate('qa.case.name'), dataIndex: 'name', width: 260, ellipsis: true, sorter: true, sortOrder: sortOrder('name'),
      render: (v, r) => <span role="link" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => setViewing(r.id)}>{v}</span>,
    },
    ...(visible('priority') ? [{
      title: translate('qa.case.priority'), dataIndex: 'priority', width: 120, ...colFilter('priority', enumFilters('priority')),
      render: (v: string, r: CaseRow) => (!recycle && canEdit ? (
        <Select size="small" bordered={false} arrowIcon={null} value={v} triggerProps={{ autoAlignPopupWidth: false }} style={{ width: 90 }} aria-label={`priority-${r.id}`}
          renderFormat={() => <EnumTag kind="priority" code={v} />}
          onChange={(p) => quiet(() => post('/functional-cases/batch-edit', { ids: [r.id], attr: 'priority', priority: p }), null)}>
          {ENUMS.priority.map((p) => <Select.Option key={p} value={p}><EnumTag kind="priority" code={p} /></Select.Option>)}
        </Select>
      ) : <EnumTag kind="priority" code={v} />),
    }] : []),
    ...(visible('reviewStatus') ? [{ title: translate('qa.case.reviewStatus'), dataIndex: 'reviewStatus', width: 130, ...colFilter('reviewStatus', enumFilters('review')), render: (v: string) => <EnumTag kind="review" code={v} /> }] : []),
    ...(visible('execResult') ? [{ title: translate('qa.case.execResult'), dataIndex: 'execResult', width: 130, ...colFilter('execResult', enumFilters('exec')), render: (v: string) => <EnumTag kind="exec" code={v} /> }] : []),
    ...(visible('module') ? [{
      title: translate('qa.case.module'), dataIndex: 'modulePath', width: 200,
      render: (v: string, r: CaseRow) => (moduleEditId === r.id ? (
        <TreeSelect size="small" autoFocus defaultPopupVisible allowClear treeData={moduleOptions} value={r.moduleId ?? undefined} placeholder={translate('qa.module.unplanned')}
          onVisibleChange={(o) => { if (!o) setModuleEditId(null); }}
          onChange={(m) => { setModuleEditId(null); quiet(() => post('/functional-cases/batch-move', { ids: [r.id], moduleId: m ?? null }), null); }} style={{ width: '100%' }} />
      ) : (
        <Tooltip content={v || translate('qa.module.unplanned')} mini>
          <span className="ms-ellipsis" style={{ cursor: !recycle && canEdit ? 'pointer' : undefined, display: 'block' }} onClick={() => { if (!recycle && canEdit) setModuleEditId(r.id); }}>
            {v || translate('qa.module.unplanned')}
          </span>
        </Tooltip>
      )),
    }] : []),
    ...(visible('tags') ? [{ title: translate('common.tags'), dataIndex: 'tags', width: 180, render: (_: any, r: CaseRow) => <TagList items={r.tags} /> }] : []),
    ...(recycle ? [
      { title: translate('qa.deletedBy'), dataIndex: 'deletedBy', width: 120 },
      { title: translate('qa.deletedAt'), dataIndex: 'deletedAt', width: 170, render: (v: string) => formatDateTime(v) },
    ] : [
      ...(visible('updatedBy') ? [{ title: translate('qa.updatedBy'), dataIndex: 'updatedBy', width: 130, ellipsis: true, ...colFilter('updatedBy', memberFilters), render: (v: string) => v || '-' }] : []),
      ...(visible('updatedAt') ? [{ title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 180, sorter: true, sortOrder: sortOrder('updatedAt'), render: (v: string) => formatDateTime(v) }] : []),
      ...(visible('createdBy') ? [{ title: translate('common.createdBy'), dataIndex: 'createdBy', width: 130, ellipsis: true, ...colFilter('createdBy', memberFilters) }] : []),
      ...(visible('createdAt') ? [{ title: translate('common.createdAt'), dataIndex: 'createdAt', width: 180, sorter: true, sortOrder: sortOrder('createdAt'), render: (v: string) => formatDateTime(v) }] : []),
    ]),
    ...(visible('bugCount', false) ? [{ title: translate('qa.case.bugCount'), dataIndex: 'bugCount', width: 90 }] : []),
    ...fieldDefs.filter((f) => visible(`f:${f.id}`, false)).map((f) => ({
      title: f.name, dataIndex: `f:${f.id}`, width: 150, ellipsis: true, render: (_: any, r: CaseRow) => fieldText(f, r.fields?.[String(f.id)], members),
    })),
    {
      title: (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {translate('common.actions')}
          {!recycle && (
            <Popover trigger="click" position="br" content={settingsPopup}>
              <Button type="text" size="mini" icon={<IconSettings />} aria-label="column-settings" style={{ color: 'var(--color-text-3)' }} />
            </Popover>
          )}
        </span>
      ),
      dataIndex: 'op', width: 170, fixed: 'right',
      render: (_: any, r) => (recycle ? (
        canDelete && (
          <Space size={0}>
            <Button type="text" size="small" onClick={() => run(() => post('/functional-cases/batch-restore', { ids: [r.id] }), 'common.restored')}>{translate('common.restore')}</Button>
            <Button type="text" size="small" status="danger" onClick={() => confirmDanger(translate('qa.deleteForeverConfirm', { count: 1 }), translate('qa.deleteForeverHint'), translate('qa.deleteForever'),
              () => run(() => post('/functional-cases/batch-delete-permanently', { ids: [r.id] }), 'common.deleted'))}>{translate('qa.deleteForever')}</Button>
          </Space>
        )
      ) : (
        <span className="ms-row-ops">
          {canEdit && <Button type="text" size="small" onClick={() => setEditing(r.id)}>{translate('common.edit')}</Button>}
          {canEdit && canAdd && <Divider type="vertical" />}
          {canAdd && <Button type="text" size="small" onClick={() => setCopying(r.id)}>{translate('common.copy')}</Button>}
          {canDelete && (canEdit || canAdd) && <Divider type="vertical" />}
          {canDelete && <Dropdown droplist={rowMenu(r)} trigger="click" position="br"><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>}
        </span>
      )),
    },
  ];
  const scrollX = columns.reduce((s, c) => s + (Number(c.width) || 150), 0) + 48;

  const filtered = !!keyword || advActive || viewName !== 'all' || Object.values(colFilters).some((v) => v.length > 0);
  const emptyNode = !recycle && !filtered && (canAdd || tenant.can('case:import')) ? (
    <div className="ms-table-empty" data-testid="case-empty">
      {translate('qa.caseList.emptyPrefix')}
      {canAdd && <Button type="text" size="small" onClick={() => setEditing('new')}>{translate('qa.caseList.createCase')}</Button>}
      {canAdd && tenant.can('case:import') && translate('qa.caseList.or')}
      {tenant.can('case:import') && <Button type="text" size="small" onClick={() => setImporting('excel')}>{translate('qa.import.button')}</Button>}
    </div>
  ) : <Empty />;

  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        {!collapsed && (
          <div className="ms-split-left" style={{ display: 'flex', flexDirection: 'column' }}>
            <ModuleTree api="/case-modules" selected={recycle ? -1 : module} onSelect={(k) => { setRecycle(false); setModule(k); }} editable={canEdit && canAdd}
              refreshKey={treeKey} onChanged={list.reload} allLabel={translate('qa.case.all')}
              recycle={{ active: recycle, onClick: () => setRecycle(true) }} />
          </div>
        )}
        <div className="ms-split-handle">
          <Tooltip content={translate(collapsed ? 'qa.caseList.expandTree' : 'qa.caseList.collapseTree')} mini position="right">
            <button type="button" className="ms-split-toggle" aria-label="toggle-tree" onClick={() => setCollapsed((c) => !c)}>
              {collapsed ? <IconDoubleRight /> : <IconDoubleLeft />}
            </button>
          </Tooltip>
        </div>
        <div className="ms-split-right">
          {!recycle && view === 'minder' ? (
            <div className="ms-case-toolbar ms-minder-toolbar" data-testid="minder-toolbar">
              <span className="ms-minder-title">{moduleName}<span style={{ color: 'var(--color-text-4)' }}>({list.total})</span></span>
              <Radio.Group type="button" value={view} onChange={setView} data-testid="case-view" className="ms-icon-radio">
                <Radio value="list" aria-label="list-view"><span title={translate('qa.minder.list')}><IconList /></span></Radio>
                <Radio value="minder" aria-label="minder-view"><span title={translate('qa.minder.title')}><IconMindMapping /></span></Radio>
              </Radio.Group>
            </div>
          ) : (
          <div className="ms-case-toolbar">
            <Space>
              {!recycle && canAdd && <Button type="primary" onClick={() => setEditing('new')}>{translate('qa.caseList.create')}</Button>}
              {!recycle && tenant.can('case:import') && <Button type="outline" onClick={() => setImporting('excel')}>{translate('qa.import.button')}</Button>}
              {recycle && <span style={{ fontSize: 16, fontWeight: 500 }}>{translate('qa.recycle')}</span>}
            </Space>
            <Space wrap>
              {(recycle || view === 'list') && (
                <Input.Search allowClear style={{ width: 240 }} placeholder={translate('qa.case.searchHint')} onSearch={(v) => setKeyword(v.trim())} onClear={() => setKeyword('')} />
              )}
              {!recycle && view === 'list' && (
                <>
                  <Select value={viewName} onChange={setViewName} style={{ width: 200 }} prefix={translate('qa.caseList.view')} aria-label="case-view-select">
                    {(['all', 'myCreated', 'myFollow'] as const).map((v) => <Select.Option key={v} value={v}>{translate(`qa.caseList.views.${v}`)}</Select.Option>)}
                  </Select>
                  <Button icon={<IconFilter />} type={showAdv || advActive ? 'outline' : 'secondary'} onClick={() => setShowAdv((s) => !s)} data-testid="filter-button">
                    {translate('qa.caseList.filter')}{advActive ? ` (${advCount(adv)})` : ''}
                  </Button>
                </>
              )}
              {!recycle && (
                <Radio.Group type="button" value={view} onChange={setView} data-testid="case-view" className="ms-icon-radio">
                  <Radio value="list" aria-label="list-view"><span title={translate('qa.minder.list')}><IconList /></span></Radio>
                  <Radio value="minder" aria-label="minder-view"><span title={translate('qa.minder.title')}><IconMindMapping /></span></Radio>
                </Radio.Group>
              )}
              <Tooltip content={translate('qa.caseList.refresh')} mini>
                <Button icon={<IconRefresh />} aria-label="refresh" onClick={refresh} />
              </Tooltip>
            </Space>
          </div>
          )}
          {!recycle && view === 'list' && showAdv && (
            <CaseFilterPanel value={adv} moduleOptions={moduleOptions} members={members} onApply={(v) => { setAdv(v); setSelected([]); }} />
          )}
          {!recycle && view === 'minder' ? (
            <CaseMinderView key={`${String(module)}-${treeKey}`} module={module} moduleName={moduleName} onModule={(k) => { setRecycle(false); setModule(k); }} onSaved={() => { list.reload(); setTreeKey((k) => k + 1); reloadPaths(); }} />
          ) : (<>
          <Table<CaseRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} scroll={{ x: scrollX }} border={false}
            pagination={{ ...list.pagination, showJumper: true }}
            rowSelection={{
              type: 'checkbox', selectedRowKeys: selected, checkCrossPage: true, preserveSelectedRowKeys: true, checkAll: false, columnTitle: selectionTitle, columnWidth: 80,
              renderCell: (origin: React.ReactNode, _checked: boolean, r: CaseRow) => <span className="ms-select-cell">{!recycle && dragHandle(r)}{origin}</span>,
              onChange: (keys) => setSelected(keys as number[]),
            }}
            onChange={(_p, sorter: any, filters: any, extra: any) => {
              if (extra?.action === 'sort') {
                const s = Array.isArray(sorter) ? sorter[0] : sorter;
                setSort(s?.direction ? { field: s.field, order: s.direction === 'ascend' ? 'asc' : 'desc' } : {});
              }
              if (extra?.action === 'filter') {
                setColFilters({
                  priority: filters?.priority || [], reviewStatus: filters?.reviewStatus || [], execResult: filters?.execResult || [],
                  createdBy: filters?.createdBy || [], updatedBy: filters?.updatedBy || [],
                });
              }
            }}
            onRow={(r) => ({
              onDragOver: (e: React.DragEvent) => {
                if (dragId == null || dragId === r.id) return;
                e.preventDefault();
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const after = e.clientY > rect.top + rect.height / 2;
                if (over?.id !== r.id || over.after !== after) setOver({ id: r.id, after });
              },
              onDrop: (e: React.DragEvent) => {
                e.preventDefault();
                if (dragId != null && dragId !== r.id) quiet(() => post('/functional-cases/drag', { id: dragId, targetId: r.id, after: over?.after ?? true }), null);
                setDragId(null); setOver(null);
              },
            }) as any}
            rowClassName={(r) => (over?.id === r.id ? (over.after ? 'ms-drop-after' : 'ms-drop-before') : '')}
            noDataElement={emptyNode} />
          {selected.length > 0 && (
            <div className="ms-batch-bar" data-testid="case-batch-bar">
              <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
              {!recycle && tenant.can('case:export') && (
                <Dropdown trigger="click" droplist={<Menu onClickMenuItem={(k) => doExport(k as any)}><Menu.Item key="excel">Excel</Menu.Item><Menu.Item key="xmind">XMind</Menu.Item></Menu>}>
                  <Button size="small">{translate('qa.export.button')} <IconDown /></Button>
                </Dropdown>
              )}
              {!recycle && canEdit && <Button size="small" onClick={() => setBatchEdit(true)}>{translate('common.edit')}</Button>}
              {!recycle && canEdit && <Button size="small" onClick={() => { setMoveTo(undefined); setMoving('move'); }}>{translate('qa.moveTo')}</Button>}
              {!recycle && canAdd && <Button size="small" onClick={() => { setMoveTo(undefined); setMoving('copy'); }}>{translate('qa.caseList.copyTo')}</Button>}
              {!recycle && canDelete && (
                <Button size="small" status="danger" onClick={() => confirmDanger(translate('qa.case.batchDeleteConfirm', { count: selected.length }), translate('qa.case.deleteHint'), translate('common.delete'),
                  () => run(() => post('/functional-cases/batch-delete', { ids: selected }), 'common.deleted'))}>{translate('common.delete')}</Button>
              )}
              {recycle && canDelete && (
                <>
                  <Button size="small" onClick={() => run(() => post('/functional-cases/batch-restore', { ids: selected }), 'common.restored')}>{translate('common.restore')}</Button>
                  <Button size="small" status="danger" onClick={() => confirmDanger(translate('qa.deleteForeverConfirm', { count: selected.length }), translate('qa.deleteForeverHint'), translate('qa.deleteForever'),
                    () => run(() => post('/functional-cases/batch-delete-permanently', { ids: selected }), 'common.deleted'))}>{translate('qa.deleteForever')}</Button>
                </>
              )}
              <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
            </div>
          )}
          </>)}
        </div>
      </div>
      {importing && <CaseImportModal initialKind={importing} onClose={() => setImporting(null)} onDone={refresh} />}
      {batchEdit && <CaseBatchEditModal ids={selected} onClose={() => setBatchEdit(false)} onDone={refresh} />}
      {moving && (
        <Modal visible title={translate(moving === 'move' ? 'qa.moveTo' : 'qa.caseList.copyTo')} onCancel={() => setMoving(null)}
          onOk={async () => { if (await run(() => post(moving === 'move' ? '/functional-cases/batch-move' : '/functional-cases/batch-copy', { ids: selected, moduleId: moveTo ?? null }))) setMoving(null); }}>
          <TreeSelect allowClear treeData={moduleOptions} value={moveTo} onChange={setMoveTo} placeholder={translate('qa.module.unplanned')} style={{ width: '100%' }} />
        </Modal>
      )}
      {(editing !== null || copying !== null) && (
        <CaseEditDrawer id={editing !== null && editing !== 'new' ? editing : null} copyFrom={copying ?? undefined} defaultModuleId={typeof module === 'number' ? module : undefined}
          onClose={() => { setEditing(null); setCopying(null); }} onSaved={() => refresh()} />
      )}
      {viewing !== null && <CaseDetailDrawer id={viewing} onClose={() => setViewing(null)} onChanged={refresh} onEdit={(id) => { setViewing(null); setEditing(id); }} />}
    </MsCard>
  );
};
