import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocaleState, useTranslate } from 'react-admin';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Button, Checkbox, DatePicker, Divider, Dropdown, Empty, Form, Input, Menu, Message, Modal, Pagination, Popconfirm, Popover, Radio, Select, Space, Spin,
  Switch, Table, TableColumnProps, Tabs, Tag, Tooltip, TreeSelect,
} from '@arco-design/web-react';
import {
  IconCheckCircleFill, IconCloseCircleFill, IconCopy, IconDoubleLeft, IconDoubleRight, IconDown, IconEdit, IconExclamationCircleFill, IconFilter,
  IconCheckCircle, IconFile, IconFolder, IconLeft, IconLink, IconList, IconMindMapping, IconMore, IconPlus, IconQuestionCircle, IconRefresh, IconSettings, IconUser,
} from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList, useRun } from '../common.tsx';
import { FollowButton } from '../workbench/follow.tsx';
import {
  CasePickerModal, ENUMS, EnumSelect, EnumTag, MemberSelect, ModuleKey, ModuleTree, RESULT_COLORS, StackBar, TagsInput, del, post, put, qs, useMembers, usePagedList,
} from './qaCommon.tsx';
import { CaseDetailDrawer, CaseEditDrawer, useModuleOptions } from './cases.tsx';
import { RichEditor, RichView } from './qaExtras.tsx';
import {
  HiddenCases, MORE_PREFIX, buildCaseTopics, caseDecorator, moduleCrumbs, pageCaseTopics, revealMore, useModulePaths,
} from './caseMinder.tsx';
import { MindMap, Topic } from './mindmap/MindMap.tsx';
import { ExportCase } from './mindmap/xmind.ts';

const useMinderLang = () => { const [locale] = useLocaleState(); return locale.startsWith('zh') ? 'zh' as const : 'en' as const; };

type ReviewRow = {
  id: number; num: number; name: string; status: string; passRule: string; startAt?: string; endAt?: string; description?: string; tags: string[];
  createdBy: string; createdAt: string; reviewers: { id: number; name: string }[]; caseCount: number; passCount: number; unPassCount: number;
  underReviewedCount: number; reReviewedCount: number; reviewedCount: number; passRate: number; moduleId?: number | null; modulePath?: string | null; moduleName?: string | null;
};

const LIST_PATH = '/case-management/caseManagementReview';
const CREATE_PATH = '/case-management/caseManagementReviewCreate';
const DETAIL_PATH = '/case-management/caseManagementReviewDetail';
const CASE_PATH = '/case-management/caseManagementReviewDetailCaseDetail';

const csv = (v?: (string | number)[]) => (v && v.length ? v.join(',') : undefined);
const dayStart = (d?: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d?: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : undefined);
const isBlankHtml = (v: string) => !v.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() && !/<img/i.test(v);

export const reviewParts = (r: { passCount: number; unPassCount: number; underReviewedCount: number; reReviewedCount: number; caseCount: number }, t: (k: string) => string) => [
  { value: r.passCount, color: RESULT_COLORS.PASS, label: t('qa.enum.review.PASS') },
  { value: r.unPassCount, color: RESULT_COLORS.UN_PASS, label: t('qa.enum.review.UN_PASS') },
  { value: r.underReviewedCount, color: RESULT_COLORS.UNDER_REVIEWED, label: t('qa.enum.review.UNDER_REVIEWED') },
  { value: r.reReviewedCount, color: RESULT_COLORS.RE_REVIEWED, label: t('qa.enum.review.RE_REVIEWED') },
  { value: r.caseCount - r.passCount - r.unPassCount - r.underReviewedCount - r.reReviewedCount, color: RESULT_COLORS.UN_REVIEWED, label: t('qa.enum.review.UN_REVIEWED') },
];

/** Pass rule shown as a small coloured tag (baseline: single = green, multiple = blue). */
const PassRuleTag = ({ rule }: { rule: string }) => {
  const translate = useTranslate();
  const single = rule === 'SINGLE';
  return (
    <Tag size="small" style={{ background: single ? 'rgb(var(--success-1))' : 'rgb(var(--link-1))', color: single ? 'rgb(var(--success-6))' : 'rgb(var(--link-6))', border: 'none' }}>
      {translate(single ? 'qa.rv.single' : 'qa.rv.multi')}
    </Tag>
  );
};

/** Review result with an icon (baseline review-result column). */
const RESULT_ICON: Record<string, React.ReactNode> = {
  PASS: <IconCheckCircleFill style={{ color: RESULT_COLORS.PASS }} />,
  UN_PASS: <IconCloseCircleFill style={{ color: RESULT_COLORS.UN_PASS }} />,
  UNDER_REVIEWED: <IconExclamationCircleFill style={{ color: RESULT_COLORS.UNDER_REVIEWED }} />,
  RE_REVIEWED: <IconRefresh style={{ color: RESULT_COLORS.RE_REVIEWED }} />,
  UN_REVIEWED: <span className="ms-result-dot" />,
};
export const ReviewResult = ({ code }: { code?: string | null }) => {
  const translate = useTranslate();
  if (!code) return <span style={{ color: 'var(--color-text-4)' }}>-</span>;
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>{RESULT_ICON[code]}{translate(`qa.enum.review.${code}`)}</span>;
};

/** Delete confirmation (baseline: "Delete {name}?" + the review's status). */
const confirmDeleteReview = (r: { id: number; name: string; status: string }, translate: (k: string, o?: any) => string, run: (fn: () => Promise<any>, ok?: string | null) => Promise<boolean>, after?: () => void) =>
  Modal.confirm({
    title: translate('qa.rv.deleteTitle', { name: r.name }),
    content: translate('qa.rv.deleteContent', { status: translate(`qa.enum.plan.${r.status}`) }),
    okText: translate('qa.rv.confirmDelete'), okButtonProps: { status: 'danger' },
    onOk: async () => { if (await run(() => del(`/case-reviews/${r.id}`), 'common.deleted')) after?.(); },
  });

const confirmArchive = (r: { id: number; name: string }, translate: (k: string, o?: any) => string, run: (fn: () => Promise<any>, ok?: string | null) => Promise<boolean>) =>
  Modal.confirm({
    title: translate('qa.rv.archiveTitle', { name: r.name }), content: translate('qa.rv.archiveContent'), okText: translate('qa.archive'),
    onOk: () => run(() => post(`/case-reviews/${r.id}/archive`), 'qa.rv.archiveDone'),
  });

/* ================= list ================= */

type ReviewAdv = {
  num?: string; name?: string; status?: string[]; passRule?: string[]; reviewers?: number[]; createdBy?: string[]; moduleIds?: number[]; tags?: string;
  description?: string; start?: string[]; end?: string[];
};
const advCount = (a: ReviewAdv) => Object.values(a).filter((v) => (Array.isArray(v) ? v.some((x) => x !== '' && x != null) : !!v)).length;
const REVIEW_COLS_KEY = 'ms.reviewColumns';
const REVIEW_OPTIONAL_COLS: [string, boolean][] = [
  ['caseCount', true], ['status', true], ['passRate', true], ['passRule', true], ['reviewers', true], ['createdBy', true], ['module', true],
  ['tags', true], ['description', true], ['cycle', true], ['createdAt', true],
];
const readReviewCols = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(REVIEW_COLS_KEY) || '{}') || {}; } catch { return {}; } };

const ReviewFilterPanel = ({ value, onApply, moduleOptions }: { value: ReviewAdv; onApply: (v: ReviewAdv) => void; moduleOptions: any[] }) => {
  const translate = useTranslate();
  const members = useMembers();
  const [draft, setDraft] = useState<ReviewAdv>(value);
  useEffect(() => { setDraft(value); }, [value]);
  const set = (k: keyof ReviewAdv) => (v: any) => setDraft((d) => ({ ...d, [k]: v }));
  const any = translate('qa.caseList.any');
  return (
    <div className="ms-filter-panel" data-testid="review-filter-panel">
      <div className="ms-filter-grid">
        <Form.Item label="ID"><Input allowClear value={draft.num} onChange={set('num')} placeholder={translate('qa.caseList.contains')} /></Form.Item>
        <Form.Item label={translate('qa.review.name')}><Input allowClear value={draft.name} onChange={set('name')} placeholder={translate('qa.caseList.contains')} /></Form.Item>
        <Form.Item label={translate('qa.review.status')}><EnumSelect kind="plan" multiple value={draft.status} onChange={set('status')} placeholder={any} /></Form.Item>
        <Form.Item label={translate('qa.rv.type')}>
          <Select allowClear mode="multiple" value={draft.passRule} onChange={set('passRule')} placeholder={any}
            options={[{ label: translate('qa.rv.single'), value: 'SINGLE' }, { label: translate('qa.rv.multi'), value: 'MULTIPLE' }]} />
        </Form.Item>
        <Form.Item label={translate('qa.rv.reviewer')}><MemberSelect multiple members={members} value={draft.reviewers} onChange={set('reviewers')} placeholder={any} /></Form.Item>
        <Form.Item label={translate('common.createdBy')}>
          <Select allowClear mode="multiple" value={draft.createdBy} onChange={set('createdBy')} placeholder={any}
            options={members.map((m) => ({ label: m.name ? `${m.name} (${m.username})` : m.username, value: m.username }))} />
        </Form.Item>
        <Form.Item label={translate('qa.case.module')}><TreeSelect allowClear multiple treeData={moduleOptions} value={draft.moduleIds} onChange={set('moduleIds')} placeholder={any} /></Form.Item>
        <Form.Item label={translate('common.tags')}><Input allowClear value={draft.tags} onChange={set('tags')} placeholder={translate('qa.caseList.contains')} /></Form.Item>
        <Form.Item label={translate('common.description')}><Input allowClear value={draft.description} onChange={set('description')} placeholder={translate('qa.caseList.contains')} /></Form.Item>
        <Form.Item label={translate('qa.rv.startTime')}><DatePicker.RangePicker style={{ width: '100%' }} value={draft.start} onChange={(v) => set('start')(v)} /></Form.Item>
        <Form.Item label={translate('qa.rv.endTime')}><DatePicker.RangePicker style={{ width: '100%' }} value={draft.end} onChange={(v) => set('end')(v)} /></Form.Item>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button onClick={() => { setDraft({}); onApply({}); }}>{translate('qa.caseList.reset')}</Button>
        <Button type="primary" onClick={() => onApply(draft)}>{translate('qa.caseList.filter')}</Button>
      </div>
    </div>
  );
};

/** Selection column header: checkbox + "select current page / all pages" (baseline table). */
const SelectionTitle = ({ pageIds, selected, setSelected, selectAll }: { pageIds: number[]; selected: number[]; setSelected: (f: (s: number[]) => number[]) => void; selectAll: () => void }) => {
  const translate = useTranslate();
  const checked = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const some = pageIds.some((id) => selected.includes(id));
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center' }} data-testid="select-all">
      <Checkbox checked={checked} indeterminate={!checked && some}
        onChange={(on) => setSelected((s) => (on ? Array.from(new Set([...s, ...pageIds])) : s.filter((id) => !pageIds.includes(id))))} />
      <Dropdown trigger="click" position="bl" droplist={(
        <Menu onClickMenuItem={(k) => { if (k === 'page') setSelected((s) => Array.from(new Set([...s, ...pageIds]))); else selectAll(); }}>
          <Menu.Item key="page">{translate('qa.caseList.selectPage')}</Menu.Item>
          <Menu.Item key="all">{translate('qa.caseList.selectAll')}</Menu.Item>
        </Menu>
      )}>
        <Button type="text" size="mini" icon={<IconDown />} aria-label="select-menu" style={{ marginLeft: 2, color: 'var(--color-text-3)' }} />
      </Dropdown>
    </span>
  );
};

export const ReviewListPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const members = useMembers();
  const moduleOptions = useModuleOptions('/case-review-modules');
  const [module, setModule] = useState<ModuleKey>('all');
  const [showType, setShowType] = useState<'all' | 'reviewByMe' | 'createByMe'>('all');
  const [keyword, setKeyword] = useState('');
  const [viewName, setViewName] = useState<'all' | 'myFollow'>('all');
  const [sort, setSort] = useState<{ field?: string; order?: 'asc' | 'desc' }>({});
  const [colFilters, setColFilters] = useState<{ status: string[]; reviewers: number[] }>({ status: [], reviewers: [] });
  const [adv, setAdv] = useState<ReviewAdv>({});
  const [showAdv, setShowAdv] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [moving, setMoving] = useState(false);
  const [moveTo, setMoveTo] = useState<number | undefined>();
  const [treeKey, setTreeKey] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [cols, setCols] = useState<Record<string, boolean>>(readReviewCols);
  const advActive = advCount(adv) > 0;
  const canAdd = tenant.can('case.review:add');
  const canEdit = tenant.can('case.review:update');
  const canDelete = tenant.can('case.review:delete');

  const params = useMemo(() => {
    const f = advActive ? {
      num: adv.num || undefined, name: adv.name || undefined, status: csv(adv.status), passRule: csv(adv.passRule), reviewers: csv(adv.reviewers),
      createdBy: csv(adv.createdBy), moduleIds: csv(adv.moduleIds), tags: adv.tags || undefined, description: adv.description || undefined,
      startFrom: dayStart(adv.start?.[0]), startTo: dayEnd(adv.start?.[1]), endFrom: dayStart(adv.end?.[0]), endTo: dayEnd(adv.end?.[1]),
    } : { status: csv(colFilters.status), reviewers: csv(colFilters.reviewers) };
    // the advanced filter searches all modules (baseline: the tree is reset to "all")
    return {
      ...f, keyword: keyword || undefined, view: showType === 'all' ? undefined : showType, followed: viewName === 'myFollow' || undefined,
      sort: sort.field, order: sort.order,
      moduleId: !advActive && typeof module === 'number' ? module : undefined, unplanned: !advActive && module === 'unplanned' ? true : undefined,
    };
  }, [advActive, adv, colFilters, keyword, showType, viewName, sort, module]);
  const list = usePagedList<ReviewRow>('/case-reviews', params);
  const refresh = useCallback(() => { list.reload(); setTreeKey((k) => k + 1); setSelected([]); }, [list]);
  const run = useRun(refresh);
  const goCreate = () => navigate(`${tenant.basename}${CREATE_PATH}${qs({ moduleId: typeof module === 'number' ? module : undefined })}`);
  const open = (id: number) => navigate(`${tenant.basename}${DETAIL_PATH}/${id}`);
  const visible = (k: string, dflt = true) => cols[k] ?? dflt;
  const setVisible = (k: string, on: boolean) => setCols((c) => { const n = { ...c, [k]: on }; try { localStorage.setItem(REVIEW_COLS_KEY, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const sortOrder = (k: string) => (sort.field === k ? (sort.order === 'asc' ? 'ascend' : 'descend') : undefined) as any;
  const colFilter = (key: 'status' | 'reviewers', filters: any[]) => (advActive ? {} : { filters, filterMultiple: true, filteredValue: colFilters[key] as any[] });

  const settingsPopup = (
    <div className="ms-col-settings" data-testid="column-settings">
      <div className="ms-col-settings-title">{translate('qa.caseList.columnSettings')}</div>
      <div className="ms-col-settings-hint">{translate('qa.caseList.fixedColumns')}</div>
      {REVIEW_OPTIONAL_COLS.map(([k, d]) => (
        <div key={k} className="ms-col-settings-row">
          <span>{translate(`qa.rv.cols.${k}`)}</span>
          <Switch size="small" checked={visible(k, d)} onChange={(on) => setVisible(k, on)} aria-label={`col-${k}`} />
        </div>
      ))}
    </div>
  );

  const rowMenu = (r: ReviewRow) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'archive') confirmArchive(r, translate, run);
      if (key === 'delete') confirmDeleteReview(r, translate, run);
    }}>
      {canEdit && r.status === 'COMPLETED' && <Menu.Item key="archive">{translate('qa.archive')}</Menu.Item>}
      {canDelete && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
    </Menu>
  );

  const columns: TableColumnProps<ReviewRow>[] = [
    {
      title: 'ID', dataIndex: 'num', width: 110, fixed: 'left', sorter: true, sortOrder: sortOrder('num'),
      render: (v, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => open(r.id)}>{v}</span>,
    },
    { title: translate('qa.review.name'), dataIndex: 'name', width: 220, ellipsis: true, sorter: true, sortOrder: sortOrder('name'), render: (v) => <Tooltip content={v} mini><span>{v}</span></Tooltip> },
    ...(visible('caseCount') ? [{ title: translate('qa.rv.caseCount'), dataIndex: 'caseCount', width: 110 }] : []),
    ...(visible('status') ? [{
      title: translate('qa.review.status'), dataIndex: 'status', width: 150, ...colFilter('status', ENUMS.plan.map((v) => ({ text: <EnumTag kind="plan" code={v} />, value: v }))),
      render: (v: string) => <EnumTag kind="plan" code={v} />,
    }] : []),
    ...(visible('passRate') ? [{
      title: (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {translate('qa.review.passRate')}
          <Tooltip content={translate('qa.rv.passRateTip')}><IconQuestionCircle style={{ color: 'var(--color-text-4)' }} /></Tooltip>
        </span>
      ),
      dataIndex: 'passRate', width: 200,
      render: (v: number, r: ReviewRow) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><StackBar width={100} total={r.caseCount} parts={reviewParts(r, translate)} /><span>{v}%</span></span>,
    }] : []),
    ...(visible('passRule') ? [{ title: translate('qa.rv.type'), dataIndex: 'passRule', width: 120, render: (v: string) => <PassRuleTag rule={v} /> }] : []),
    ...(visible('reviewers') ? [{
      title: translate('qa.rv.reviewer'), dataIndex: 'reviewers', width: 160, ...colFilter('reviewers', members.map((m) => ({ text: m.name || m.username, value: m.userId }))),
      render: (_: any, r: ReviewRow) => { const s = r.reviewers.map((x) => x.name).join('、'); return <Tooltip content={s} mini><span className="ms-ellipsis" style={{ display: 'block' }}>{s || '-'}</span></Tooltip>; },
    }] : []),
    ...(visible('createdBy') ? [{ title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, ellipsis: true }] : []),
    ...(visible('module') ? [{
      title: translate('qa.case.module'), dataIndex: 'moduleName', width: 140,
      render: (v: string, r: ReviewRow) => <Tooltip content={r.modulePath || translate('qa.rv.unplanned')} mini><span className="ms-ellipsis" style={{ display: 'block' }}>{v || translate('qa.rv.unplanned')}</span></Tooltip>,
    }] : []),
    ...(visible('tags') ? [{ title: translate('common.tags'), dataIndex: 'tags', width: 170, render: (_: any, r: ReviewRow) => <TagList items={r.tags} /> }] : []),
    ...(visible('description') ? [{ title: translate('common.description'), dataIndex: 'description', width: 150, ellipsis: true, render: (v: string) => v || '-' }] : []),
    ...(visible('cycle') ? [{ title: translate('qa.review.period'), dataIndex: 'startAt', width: 330, render: (_: any, r: ReviewRow) => (r.startAt && r.endAt ? `${formatDateTime(r.startAt)} - ${formatDateTime(r.endAt)}` : '-') }] : []),
    ...(visible('createdAt') ? [{ title: translate('common.createdAt'), dataIndex: 'createdAt', width: 180, sorter: true, sortOrder: sortOrder('createdAt'), render: (v: string) => formatDateTime(v) }] : []),
    {
      title: (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {translate('common.actions')}
          <Popover trigger="click" position="br" content={settingsPopup}>
            <Button type="text" size="mini" icon={<IconSettings />} aria-label="column-settings" style={{ color: 'var(--color-text-3)' }} />
          </Popover>
        </span>
      ),
      dataIndex: 'op', width: 130, fixed: 'right',
      render: (_: any, r) => (
        <span className="ms-row-ops">
          {canEdit && r.status !== 'ARCHIVED' && <Button type="text" size="small" onClick={() => navigate(`${tenant.basename}${CREATE_PATH}?id=${r.id}`)}>{translate('common.edit')}</Button>}
          {canEdit && r.status !== 'ARCHIVED' && (canDelete || r.status === 'COMPLETED') && <Divider type="vertical" />}
          {(canDelete || (canEdit && r.status === 'COMPLETED')) && (
            <Dropdown droplist={rowMenu(r)} trigger="click" position="br"><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>
          )}
        </span>
      ),
    },
  ];
  const scrollX = columns.reduce((s, c) => s + (Number(c.width) || 150), 0) + 60;
  const filtered = !!keyword || advActive || showType !== 'all' || viewName !== 'all' || colFilters.status.length > 0 || colFilters.reviewers.length > 0;
  const emptyNode = !filtered ? (
    <div className="ms-table-empty" data-testid="review-empty">
      {translate(canAdd ? 'qa.rv.emptyPrefix' : 'qa.rv.emptyNoPermission')}
      {canAdd && <Button type="text" size="small" onClick={goCreate}>{translate('qa.review.create')}</Button>}
    </div>
  ) : <Empty />;

  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        {!collapsed && !advActive && (
          <div className="ms-split-left" style={{ display: 'flex', flexDirection: 'column' }}>
            <ModuleTree api="/case-review-modules" selected={module} onSelect={(k) => { setModule(k); setSelected([]); }} editable={canEdit && canAdd}
              refreshKey={treeKey} onChanged={refresh} allLabel={translate('qa.review.all')} unplannedLabel={translate('qa.rv.unplanned')}
              searchPlaceholder={translate('qa.rv.moduleSearch')} deleteHint={translate('qa.rv.deleteModuleHint')}
              headerAction={canAdd ? <Button type="primary" onClick={goCreate} data-testid="review-create">{translate('qa.caseList.create')}</Button> : undefined} />
          </div>
        )}
        {!advActive && (
          <div className="ms-split-handle">
            <Tooltip content={translate(collapsed ? 'qa.caseList.expandTree' : 'qa.caseList.collapseTree')} mini position="right">
              <button type="button" className="ms-split-toggle" aria-label="toggle-tree" onClick={() => setCollapsed((c) => !c)}>
                {collapsed ? <IconDoubleRight /> : <IconDoubleLeft />}
              </button>
            </Tooltip>
          </div>
        )}
        <div className="ms-split-right">
          <div className="ms-case-toolbar">
            <Radio.Group type="button" value={showType} onChange={(v) => { setShowType(v); setColFilters({ status: [], reviewers: [] }); setSelected([]); }} data-testid="review-show-type">
              <Radio value="all">{translate('qa.rv.showAll')}</Radio>
              <Radio value="reviewByMe">{translate('qa.rv.reviewByMe')}</Radio>
              <Radio value="createByMe">{translate('qa.rv.createByMe')}</Radio>
            </Radio.Group>
            <Space wrap>
              <Input.Search allowClear style={{ width: 240 }} placeholder={translate('qa.rv.searchHint')} onSearch={(v) => setKeyword(v.trim())} onClear={() => setKeyword('')} />
              <Select value={viewName} onChange={setViewName} style={{ width: 200 }} prefix={translate('qa.caseList.view')} aria-label="review-view-select">
                <Select.Option value="all">{translate('qa.caseList.views.all')}</Select.Option>
                <Select.Option value="myFollow">{translate('qa.caseList.views.myFollow')}</Select.Option>
              </Select>
              <Button icon={<IconFilter />} type={showAdv || advActive ? 'outline' : 'secondary'} onClick={() => setShowAdv((s) => !s)} data-testid="filter-button">
                {translate('qa.caseList.filter')}{advActive ? ` (${advCount(adv)})` : ''}
              </Button>
              <Tooltip content={translate('qa.caseList.refresh')} mini>
                <Button icon={<IconRefresh />} aria-label="refresh" onClick={refresh} />
              </Tooltip>
            </Space>
          </div>
          {showAdv && <ReviewFilterPanel value={adv} moduleOptions={moduleOptions} onApply={(v) => { setAdv(v); setSelected([]); }} />}
          <Table<ReviewRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} scroll={{ x: scrollX }} border={false}
            pagination={{ ...list.pagination, showJumper: true }}
            rowSelection={{
              type: 'checkbox', selectedRowKeys: selected, checkCrossPage: true, preserveSelectedRowKeys: true, checkAll: false, columnWidth: 64,
              columnTitle: <SelectionTitle pageIds={list.data.map((r) => r.id)} selected={selected} setSelected={setSelected}
                selectAll={async () => { try { setSelected(await projectFetch<number[]>(`/case-reviews/ids${qs(params)}`)); } catch (e: any) { Message.error(e.message); } }} />,
              onChange: (keys) => setSelected(keys as number[]),
            }}
            onChange={(_p, sorter: any, filters: any, extra: any) => {
              if (extra?.action === 'sort') {
                const s = Array.isArray(sorter) ? sorter[0] : sorter;
                setSort(s?.direction ? { field: s.field, order: s.direction === 'ascend' ? 'asc' : 'desc' } : {});
              }
              if (extra?.action === 'filter') setColFilters({ status: filters?.status || [], reviewers: filters?.reviewers || [] });
            }}
            noDataElement={emptyNode} />
          {selected.length > 0 && (
            <div className="ms-batch-bar" data-testid="review-batch-bar">
              <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
              {canEdit && <Button size="small" onClick={() => { setMoveTo(undefined); setMoving(true); }}>{translate('qa.moveTo')}</Button>}
              <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
            </div>
          )}
        </div>
      </div>
      {moving && (
        <Modal visible title={<span>{translate('qa.rv.batchMove')}<span style={{ color: 'var(--color-text-4)', marginLeft: 4, fontWeight: 400 }}>{translate('qa.rv.batchMoveSub', { count: selected.length })}</span></span>}
          okText={translate('qa.rv.batchMoveConfirm', { count: selected.length })} onCancel={() => setMoving(false)}
          onOk={async () => { if (await run(() => post('/case-reviews/batch-move', { ids: selected, moduleId: moveTo ?? null }), 'qa.rv.batchMoveDone')) setMoving(false); }}>
          <TreeSelect allowClear treeData={moduleOptions} value={moveTo} onChange={setMoveTo} placeholder={translate('qa.rv.unplanned')} style={{ width: '100%' }} />
        </Modal>
      )}
    </MsCard>
  );
};

/* ================= create / edit / copy (full page, baseline caseManagementReviewCreate) ================= */

export const ReviewFormPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const editId = Number(search.get('id')) || null;
  const copyId = Number(search.get('copyId')) || null;
  const members = useMembers();
  const moduleOptions = useModuleOptions('/case-review-modules');
  const [loading, setLoading] = useState(!!(editId || copyId));
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '', description: '', moduleId: (Number(search.get('moduleId')) || undefined) as number | undefined, passRule: 'SINGLE',
    reviewerIds: [] as number[], tags: [] as string[], period: [] as string[],
  });
  const [caseIds, setCaseIds] = useState<number[]>([]);
  const [copyCount, setCopyCount] = useState(0);
  const [picking, setPicking] = useState(false);
  const [touched, setTouched] = useState(false);
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    const src = editId || copyId;
    if (!src) return;
    projectFetch<ReviewRow>(`/case-reviews/${src}`).then((r) => {
      setForm({
        name: copyId ? `copy_${r.name}`.slice(0, 200) : r.name, description: r.description || '', moduleId: r.moduleId ?? undefined, passRule: r.passRule,
        reviewerIds: r.reviewers.map((x) => x.id), tags: r.tags || [], period: r.startAt && r.endAt ? [r.startAt, r.endAt] : [],
      });
      setCopyCount(r.caseCount);
    }).catch((e) => Message.error(e.message)).finally(() => setLoading(false));
  }, [editId, copyId]);

  const back = () => navigate(-1);
  const valid = !!form.name.trim() && form.reviewerIds.length > 0;
  const body = () => ({
    name: form.name.trim(), description: form.description, moduleId: form.moduleId ?? null, passRule: form.passRule, reviewerIds: form.reviewerIds, tags: form.tags,
    startAt: form.period[0] ? new Date(form.period[0]).toISOString() : null, endAt: form.period[1] ? new Date(form.period[1]).toISOString() : null,
  });
  const save = async (startReview: boolean) => {
    setTouched(true);
    if (!valid) return;
    setSaving(true);
    try {
      if (editId) {
        await put(`/case-reviews/${editId}`, body());
        Message.success(translate('common.saved'));
        navigate(`${tenant.basename}${DETAIL_PATH}/${editId}`, { replace: true });
      } else {
        const created = await post('/case-reviews', { ...body(), caseIds, copyFromId: copyId }) as { id: number };
        Message.success(translate('qa.rv.createDone'));
        navigate(startReview ? `${tenant.basename}${DETAIL_PATH}/${created.id}` : `${tenant.basename}${LIST_PATH}`, { replace: true });
      }
    } catch (e: any) { Message.error(e.message); } finally { setSaving(false); }
  };

  const hint = (text: string) => <Tooltip content={text} position="right"><IconQuestionCircle style={{ marginLeft: 4, color: 'var(--color-text-4)' }} /></Tooltip>;
  return (
    <MsCard full title={(
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <Button size="mini" shape="circle" icon={<IconLeft />} onClick={back} aria-label="back" />
        {translate(editId ? 'qa.review.edit' : copyId ? 'qa.rv.copyTitle' : 'qa.review.create')}
      </span>
    )}>
      {loading ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <div className="ms-review-form">
          <Form layout="vertical" style={{ width: 732, maxWidth: '100%' }}>
            <Form.Item label={translate('qa.review.name')} required
              validateStatus={touched && !form.name.trim() ? 'error' : undefined} help={touched && !form.name.trim() ? translate('qa.rv.nameRequired') : undefined}>
              <Input autoFocus value={form.name} onChange={set('name')} maxLength={200} placeholder={translate('qa.rv.namePlaceholder')} />
            </Form.Item>
            <Form.Item label={translate('common.description')}>
              <Input.TextArea value={form.description} onChange={set('description')} maxLength={1000} placeholder={translate('qa.rv.descPlaceholder')} autoSize={{ minRows: 2 }} />
            </Form.Item>
            <Form.Item label={translate('qa.case.module')}>
              <TreeSelect allowClear showSearch treeData={moduleOptions} value={form.moduleId} onChange={set('moduleId')} placeholder={translate('qa.rv.unplanned')} style={{ width: 436 }} />
            </Form.Item>
            {!editId && (
              <Form.Item label={translate('qa.rv.type')}>
                <Radio.Group value={form.passRule} onChange={set('passRule')}>
                  <Radio value="SINGLE">{translate('qa.rv.single')}{hint(translate('qa.rv.singleTip'))}</Radio>
                  <Radio value="MULTIPLE">{translate('qa.rv.multi')}{hint(translate('qa.rv.multiTip'))}</Radio>
                </Radio.Group>
              </Form.Item>
            )}
            <Form.Item label={translate('qa.rv.defaultReviewer')} required extra={translate('qa.rv.defaultReviewerTip')}
              validateStatus={touched && !form.reviewerIds.length ? 'error' : undefined}>
              <MemberSelect multiple members={members} value={form.reviewerIds} onChange={set('reviewerIds')} placeholder={translate('qa.rv.reviewerPlaceholder')} />
            </Form.Item>
            <Form.Item label={translate('common.tags')}><TagsInput value={form.tags} onChange={set('tags')} /></Form.Item>
            <Form.Item label={translate('qa.review.period')}>
              <DatePicker.RangePicker showTime style={{ width: 436 }} value={form.period} onChange={(v) => set('period')(v || [])} />
            </Form.Item>
            {!editId && (
              <Form.Item label={(
                <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                  {translate('qa.rv.pickCases')}
                  {!copyId && <><Divider type="vertical" /><Button type="text" size="mini" disabled={!caseIds.length} onClick={() => setCaseIds([])}>{translate('qa.rv.clearSelected')}</Button></>}
                </span>
              )}>
                <div className="ms-pick-cases" data-testid="pick-cases">
                  <span>{translate('qa.rv.selectedCases', { count: copyId ? copyCount : caseIds.length })}</span>
                  {!copyId && tenant.can('case.review:associate') && (
                    <><Divider type="vertical" /><Button type="text" size="small" onClick={() => setPicking(true)}>{translate('qa.review.associateCases')}</Button></>
                  )}
                </div>
              </Form.Item>
            )}
          </Form>
        </div>
      )}
      <div className="ms-page-footer">
        <Button onClick={back} disabled={saving}>{translate('common.cancel')}</Button>
        {editId ? (
          <Button type="primary" loading={saving} onClick={() => save(false)}>{translate('qa.rv.update')}</Button>
        ) : (
          <>
            <Button type="secondary" loading={saving} onClick={() => save(false)}>{translate('common.save')}</Button>
            <Button type="primary" disabled={saving} onClick={() => save(true)} data-testid="save-and-review">{translate('qa.review.doReview')}</Button>
          </>
        )}
      </div>
      {picking && (
        <CasePickerModal title={translate('qa.review.associateCases')} onClose={() => setPicking(false)}
          onOk={async (ids) => { setCaseIds((s) => Array.from(new Set([...s, ...ids]))); }} />
      )}
    </MsCard>
  );
};

/* ================= detail ================= */

type ItemRow = {
  caseId: number; num: number; name: string; priority: string; moduleId?: number | null; modulePath?: string; moduleName?: string; status: string; deleted: boolean;
  createdBy?: string; tags: string[]; reviewers: { id: number; name: string; status: string }[]; myStatus?: string | null;
};

/** Review header shared by the detail page and the one-case review page. */
const ReviewHeader = ({ review, onBack, extra, children }: { review: ReviewRow | null; onBack: () => void; extra?: React.ReactNode; children?: React.ReactNode }) => {
  const translate = useTranslate();
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
      <Space>
        <Button size="mini" shape="circle" icon={<IconLeft />} onClick={onBack} aria-label="back" />
        <Tooltip content={review?.name} mini><span className="ms-ellipsis" style={{ fontSize: 16, fontWeight: 500, maxWidth: 300, display: 'inline-block' }}>{review?.name}</span></Tooltip>
        {review && (
          <span className="ms-rule-pill"><IconUser />{translate(review.passRule === 'SINGLE' ? 'qa.rv.single' : 'qa.rv.multi')}</span>
        )}
        {children}
      </Space>
      {extra}
    </div>
  );
};

const BatchReviewModal = ({ reviewId, caseIds, onClose, onDone }: { reviewId: number; caseIds: number[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const [status, setStatus] = useState('PASS');
  const [content, setContent] = useState('');
  const run = useRun(onDone);
  return (
    <Modal visible style={{ width: 680 }} onCancel={onClose} okButtonProps={{ disabled: status === 'UN_PASS' && isBlankHtml(content) }}
      title={<span>{translate('qa.rv.batchReview')}<Tooltip content={translate('qa.rv.batchReviewTip')}><IconQuestionCircle style={{ margin: '0 4px', color: 'var(--color-text-4)' }} /></Tooltip>
        <span style={{ color: 'var(--color-text-4)', fontWeight: 400 }}>({translate('qa.rv.selectedCases', { count: caseIds.length })})</span></span>}
      onOk={async () => {
        let res: any;
        if (await run(async () => { res = await post(`/case-reviews/${reviewId}/cases/batch-review`, { caseIds, status, content: isBlankHtml(content) ? null : content }); }, null)) {
          Message.success(res?.skipped ? translate('qa.rv.batchReviewSkipped', { done: res.reviewed, skipped: res.skipped }) : translate('qa.rv.reviewDone'));
          onClose();
        }
      }}>
      <Form layout="vertical">
        <Form.Item label={translate('qa.review.result')}>
          <Radio.Group value={status} onChange={setStatus}>
            <Radio value="PASS"><ReviewResult code="PASS" /></Radio>
            <Radio value="UN_PASS"><ReviewResult code="UN_PASS" /></Radio>
          </Radio.Group>
        </Form.Item>
        <Form.Item label={translate('qa.rv.reason')} required={status === 'UN_PASS'}>
          <RichEditor value={content} onChange={setContent} height={160} placeholder={translate('qa.rv.reasonPlaceholder')} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

const ChangeReviewersModal = ({ reviewId, caseIds, initial, onClose, onDone }: { reviewId: number; caseIds: number[]; initial: number[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const members = useMembers();
  const [ids, setIds] = useState<number[]>(initial);
  const [append, setAppend] = useState(false);
  const run = useRun(onDone);
  return (
    <Modal visible title={translate(caseIds.length > 1 ? 'qa.rv.batchChangeReviewer' : 'qa.rv.changeReviewer')} onCancel={onClose} okButtonProps={{ disabled: !ids.length }}
      onOk={async () => { if (await run(() => post(`/case-reviews/${reviewId}/cases/reviewers`, { caseIds, reviewerIds: ids, append }))) onClose(); }}>
      <Form layout="vertical">
        <Form.Item label={translate('qa.rv.chooseReviewer')} required>
          <MemberSelect multiple members={members} value={ids} onChange={setIds} placeholder={translate('qa.rv.reviewerPlaceholder')} />
        </Form.Item>
        {caseIds.length > 1 && (
          <Form.Item label={translate('qa.rv.append')} extra={<div>{translate('qa.rv.appendTip1')}<br />{translate('qa.rv.appendTip2')}</div>}>
            <Switch size="small" checked={append} onChange={setAppend} />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
};

/* ================= review mind map (baseline caseReviewMinder) ================= */

const STATUS_TAG: Record<string, { bg: string; color: string }> = {
  PASS: { bg: 'rgb(var(--success-1))', color: 'rgb(var(--success-6))' },
  UN_PASS: { bg: 'rgb(var(--danger-1))', color: 'rgb(var(--danger-6))' },
  UNDER_REVIEWED: { bg: 'rgb(var(--link-1))', color: 'rgb(var(--link-6))' },
  RE_REVIEWED: { bg: 'rgb(var(--warning-1))', color: 'rgb(var(--warning-6))' },
};

/** Review form in the floating menu of a case topic (baseline reviewSubmit). */
const MinderReviewForm = ({ reviewId, caseId, onDone }: { reviewId: number; caseId: number; onDone: () => void }) => {
  const translate = useTranslate();
  const [status, setStatus] = useState('PASS');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const blank = isBlankHtml(content);
  return (
    <div style={{ width: 440 }} data-testid="minder-review-form" onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Radio.Group value={status} onChange={setStatus}>
        <Radio value="PASS"><ReviewResult code="PASS" /></Radio>
        <Radio value="UN_PASS"><ReviewResult code="UN_PASS" /></Radio>
        <Radio value="UNDER_REVIEWED">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><IconExclamationCircleFill style={{ color: 'rgb(var(--warning-6))' }} />{translate('qa.rv.suggestion')}</span>
        </Radio>
      </Radio.Group>
      <div style={{ margin: '8px 0' }}>
        <RichEditor value={content} onChange={setContent} height={120} placeholder={translate(status === 'PASS' ? 'qa.review.opinionPlaceholder' : 'qa.rv.reasonPlaceholder')} />
      </div>
      <Button type="primary" size="small" loading={busy} disabled={status !== 'PASS' && blank}
        onClick={async () => {
          setBusy(true);
          try {
            await post(`/case-reviews/${reviewId}/cases/${caseId}/review`, { status, content: blank ? null : content });
            Message.success(translate('qa.rv.reviewDone'));
            setContent(''); setStatus('PASS');
            onDone();
          } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
        }}>{translate('qa.rv.submitReview')}</Button>
    </div>
  );
};

type CaseStatus = { caseId: number; status: string; myStatus?: string | null };

/**
 * Mind-map mode of the review detail: the review's cases under their modules (read only), each case tagged with its review
 * result (or "my result" in multiple review). Selecting a case offers "Review" (reviewers only) and "Details".
 */
const ReviewMinderView = ({ reviewId, module, rootTitle, onlyMine, archived, onReviewed, onDetail, onModule }: {
  reviewId: number; module: ModuleKey; rootTitle: string; onlyMine: boolean; archived: boolean; onReviewed: () => void; onDetail: (caseId: number) => void;
  onModule?: (k: ModuleKey) => void;
}) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const lang = useMinderLang();
  const { pathOf, nodes } = useModulePaths();
  const [root, setRoot] = useState<Topic | null>(null);
  const [hidden, setHidden] = useState<HiddenCases>(new Map());
  const moreLabel = useCallback((n: number) => translate('qa.minder.moreCases', { count: n }), [translate]);
  const [caseOf, setCaseOf] = useState<Map<string, number>>(new Map());
  const [statuses, setStatuses] = useState<Map<number, CaseStatus>>(new Map());
  const basePath = typeof module === 'number' ? pathOf(module) : '';
  const ready = typeof module !== 'number' || (nodes.length > 0 && !!basePath);

  const loadStatuses = useCallback(async () => {
    const rows = await projectFetch<CaseStatus[]>(`/case-reviews/${reviewId}/case-statuses`);
    setStatuses(new Map(rows.map((r) => [r.caseId, r])));
  }, [reviewId]);
  useEffect(() => {
    if (!ready) return;
    (async () => {
      try {
        const q = qs({ reviewId, moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined, pageSize: 5000 });
        const [d] = await Promise.all([projectFetch<{ cases: ExportCase[] }>(`/functional-cases/export-data${q}`), loadStatuses()]);
        const byNum = new Map(d.cases.map((c) => [c.num, c.id]));
        const tree = buildCaseTopics(d.cases, module, rootTitle, basePath, lang, [], translate('qa.minder.unplannedCase'));
        // remember which topic is which case, then hide the "id:" topics (read-only view)
        const map = new Map<string, number>();
        const strip = (t: Topic): Topic => {
          const idTopic = t.children.find((c) => /^\s*id\s*[:：]/i.test(c.title));
          if (idTopic) { const num = parseInt(idTopic.title.replace(/^\s*id\s*[:：]\s*/i, ''), 10); const cid = byNum.get(num); if (cid) map.set(t.id, cid); }
          return { ...t, children: t.children.filter((c) => c !== idTopic).map(strip) };
        };
        setCaseOf(map);
        const paged = pageCaseTopics(strip(tree), moreLabel);
        setRoot(paged.root); setHidden(paged.hidden);
      } catch (e: any) { Message.error(e.message); setRoot(null); }
    })();
  }, [ready, reviewId, module, rootTitle, basePath, lang, translate, loadStatuses, moreLabel]);

  const decorate = useMemo(() => caseDecorator(translate, (t) => {
    const cid = caseOf.get(t.id); const st = cid ? statuses.get(cid) : undefined;
    const code = st ? (onlyMine ? st.myStatus : st.status) : undefined;
    if (!code || !STATUS_TAG[code]) return [];
    return [{ text: translate(`qa.enum.review.${code}`), ...STATUS_TAG[code] }];
  }), [translate, caseOf, statuses, onlyMine]);

  if (!root) return <Spin style={{ display: 'block', margin: 48 }} />;
  return (
    <MindMap root={root} readOnly height="calc(100vh - 330px)" decorate={decorate} rootTitle={rootTitle}
      crumbs={moduleCrumbs(nodes, module, translate('qa.review.allCases'), onModule)}
      onSelect={(sid) => {
        if (!sid?.startsWith(MORE_PREFIX)) return;
        const r = revealMore(root, hidden, sid.slice(MORE_PREFIX.length), moreLabel);
        setRoot(r.root); setHidden(r.hidden);
      }}
      nodeMenuExtra={(t) => {
        const cid = caseOf.get(t.id);
        if (!cid) return null;
        const st = statuses.get(cid);
        const canReview = !archived && tenant.can('case.review:review') && st?.myStatus !== undefined && st?.myStatus !== null;
        return (
          <>
            {canReview && (
              <Popover trigger="click" position="bl" content={<MinderReviewForm reviewId={reviewId} caseId={cid} onDone={() => { loadStatuses(); onReviewed(); }} />}>
                <Tooltip content={translate('qa.minder.review')} mini>
                  <Button size="small" type="text" icon={<IconCheckCircle />} aria-label="minder-review" className="ms-minder-icon-btn" />
                </Tooltip>
              </Popover>
            )}
            <Tooltip content={translate('qa.minder.detail')} mini>
              <Button size="small" type="text" icon={<IconFile />} aria-label="minder-detail" className="ms-minder-icon-btn" onClick={() => onDetail(cid)} />
            </Tooltip>
          </>
        );
      }} />
  );
};

export const ReviewDetailPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const members = useMembers();
  const caseModules = useModuleOptions('/case-modules');
  const [review, setReview] = useState<ReviewRow | null>(null);
  const [module, setModule] = useState<ModuleKey>('all');
  const [keyword, setKeyword] = useState('');
  const [sort, setSort] = useState<{ field?: string; order?: 'asc' | 'desc' }>({});
  const [colFilters, setColFilters] = useState<{ status: string[]; priority: string[]; reviewers: number[] }>({ status: [], priority: [], reviewers: [] });
  const [onlyMine, setOnlyMine] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [picking, setPicking] = useState(false);
  const [batchReview, setBatchReview] = useState(false);
  const [changing, setChanging] = useState<{ ids: number[]; initial: number[] } | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [editingCase, setEditingCase] = useState<number | null>(null);
  const [treeKey, setTreeKey] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState<'list' | 'minder'>('list');
  const loadReview = useCallback(() => projectFetch<ReviewRow>(`/case-reviews/${id}`).then(setReview).catch((e) => Message.error(e.message)), [id]);
  useEffect(() => { loadReview(); }, [loadReview]);
  const params = useMemo(() => ({
    keyword: keyword || undefined, status: csv(colFilters.status), priority: csv(colFilters.priority), reviewers: csv(colFilters.reviewers), sort: sort.field, order: sort.order,
    moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined,
  }), [keyword, colFilters, sort, module]);
  const list = usePagedList<ItemRow>(`/case-reviews/${id}/cases`, params);
  const refresh = useCallback(() => { list.reload(); loadReview(); setSelected([]); setTreeKey((k) => k + 1); }, [list, loadReview]);
  const run = useRun(refresh);
  const archived = review?.status === 'ARCHIVED';
  const canAssociate = tenant.can('case.review:associate') && !archived;
  const canUpdate = tenant.can('case.review:update') && !archived;
  const canReview = tenant.can('case.review:review') && !archived;
  const isReviewer = (r: ItemRow) => r.myStatus !== undefined && r.myStatus !== null;
  const goReview = (r: ItemRow) => navigate(`${tenant.basename}${CASE_PATH}/${id}?caseId=${r.caseId}`);
  const sortOrder = (k: string) => (sort.field === k ? (sort.order === 'asc' ? 'ascend' : 'descend') : undefined) as any;

  const rowMenu = (r: ItemRow) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'reviewers') setChanging({ ids: [r.caseId], initial: r.reviewers.map((u) => u.id) });
      if (key === 'reReview') run(() => post(`/case-reviews/${id}/cases/${r.caseId}/re-review`));
    }}>
      <Menu.Item key="reviewers">{translate('qa.rv.changeReviewer')}</Menu.Item>
      {r.status !== 'UN_REVIEWED' && <Menu.Item key="reReview">{translate('qa.review.reReview')}</Menu.Item>}
    </Menu>
  );

  const columns: TableColumnProps<ItemRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 110, sorter: true, sortOrder: sortOrder('num'), render: (v, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => goReview(r)}>{v}</span> },
    { title: translate('qa.case.name'), dataIndex: 'name', width: 240, ellipsis: true, sorter: true, sortOrder: sortOrder('name'), render: (v, r) => <span role="link" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => setViewing(r.caseId)}>{v}</span> },
    {
      title: translate('qa.case.priority'), dataIndex: 'priority', width: 120, filters: ENUMS.priority.map((v) => ({ text: <EnumTag kind="priority" code={v} />, value: v })), filterMultiple: true,
      filteredValue: colFilters.priority, render: (v) => <EnumTag kind="priority" code={v} />,
    },
    {
      title: <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>{translate('qa.rv.reviewer')}<Tooltip content={translate('qa.rv.reviewerTip')}><IconQuestionCircle style={{ color: 'rgb(var(--primary-6))' }} /></Tooltip></span>,
      dataIndex: 'reviewers', width: 200, filters: members.map((m) => ({ text: m.name || m.username, value: m.userId })), filterMultiple: true, filteredValue: colFilters.reviewers as any[],
      render: (_: any, r) => {
        const names = r.reviewers.map((u) => u.name).join('、');
        return <Tooltip content={<div>{r.reviewers.map((u) => <div key={u.id}>{u.name}: {translate(`qa.enum.review.${u.status}`)}</div>)}</div>}><span className="ms-ellipsis" style={{ display: 'block' }}>{names || '-'}</span></Tooltip>;
      },
    },
    {
      title: translate(onlyMine ? 'qa.rv.myReviewStatus' : 'qa.review.result'), dataIndex: 'status', width: 140,
      filters: ENUMS.review.map((v) => ({ text: <EnumTag kind="review" code={v} />, value: v })), filterMultiple: true, filteredValue: colFilters.status,
      render: (v, r) => <ReviewResult code={onlyMine ? r.myStatus ?? undefined : v} />,
    },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, ellipsis: true },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 200, fixed: 'right',
      render: (_: any, r) => (
        <span className="ms-row-ops">
          {tenant.can('case.review:review') && (
            <Tooltip content={translate('qa.rv.reviewDisabledTip')} disabled={isReviewer(r)} mini>
              <Button type="text" size="small" disabled={!isReviewer(r) || archived} onClick={() => goReview(r)}>{translate('qa.review.doReview')}</Button>
            </Tooltip>
          )}
          {canAssociate && (
            <>
              <Divider type="vertical" />
              <Popconfirm title={translate('qa.rv.disassociateTip')} content={translate('qa.rv.disassociateTipContent')}
                onOk={() => run(() => post(`/case-reviews/${id}/cases/remove`, { caseIds: [r.caseId] }), 'qa.rv.disassociateDone')}>
                <Button type="text" size="small">{translate('qa.disassociate')}</Button>
              </Popconfirm>
            </>
          )}
          {canUpdate && (
            <>
              <Divider type="vertical" />
              <Dropdown droplist={rowMenu(r)} trigger="click" position="br"><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>
            </>
          )}
        </span>
      ),
    },
  ];

  const moreMenu = (
    <Menu onClickMenuItem={(key) => {
      if (!review) return;
      if (key === 'archive') confirmArchive(review, translate, run);
      if (key === 'delete') confirmDeleteReview(review, translate, run, () => navigate(`${tenant.basename}${LIST_PATH}`));
    }}>
      {tenant.can('case.review:update') && review?.status === 'COMPLETED' && <Menu.Item key="archive">{translate('qa.archive')}</Menu.Item>}
      {tenant.can('case.review:delete') && <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>}
    </Menu>
  );
  const findTitle = (nodes: any[], key: number): string | undefined => {
    for (const n of nodes) { if (n.key === key) return n.title; const t = findTitle(n.children || [], key); if (t) return t; }
    return undefined;
  };
  const moduleTitle = typeof module === 'number' ? findTitle(caseModules, module) || '' : translate(module === 'unplanned' ? 'qa.module.unplanned' : 'qa.review.allCases');

  return (
    <>
      <MsCard>
        <ReviewHeader review={review} onBack={() => navigate(`${tenant.basename}${LIST_PATH}`)}
          extra={review && (
            <Space wrap>
              {canAssociate && <Button icon={<IconLink />} onClick={() => setPicking(true)}>{translate('qa.review.associateCases')}</Button>}
              {canUpdate && <Button icon={<IconEdit />} onClick={() => navigate(`${tenant.basename}${CREATE_PATH}?id=${id}`)}>{translate('common.edit')}</Button>}
              {tenant.can('case.review:add') && <Button icon={<IconCopy />} onClick={() => navigate(`${tenant.basename}${CREATE_PATH}?copyId=${id}`)}>{translate('common.copy')}</Button>}
              <FollowButton type="review" id={id} size="default" />
              {(tenant.can('case.review:delete') || (tenant.can('case.review:update') && review.status === 'COMPLETED')) && (
                <Dropdown droplist={moreMenu} trigger="click" position="br"><Button icon={<IconMore />}>{translate('qa.rv.more')}</Button></Dropdown>
              )}
            </Space>
          )}>
          {review && <EnumTag kind="plan" code={review.status} />}
        </ReviewHeader>
        {review && (
          <div style={{ marginTop: 16, width: 476, maxWidth: '100%' }} data-testid="review-progress">
            <div style={{ display: 'flex', gap: 24, marginBottom: 4, color: 'var(--color-text-4)' }}>
              <span>{translate('qa.rv.reviewedCase')} <span style={{ color: 'var(--color-text-1)', marginLeft: 8 }}>{review.status === 'PREPARED' ? '-' : `${review.reviewedCount}/${review.caseCount}`}</span></span>
              <span>{translate('qa.review.passRate')} <span style={{ color: 'var(--color-text-1)', marginLeft: 8 }}>{review.status === 'PREPARED' ? '-' : `${review.passRate}%`}</span></span>
            </div>
            <StackBar width={476} total={review.caseCount} parts={reviewParts(review, translate)} />
          </div>
        )}
      </MsCard>
      <MsCard className="ms-split-card">
        <div className="ms-split">
          {!collapsed && (
            <div className="ms-split-left" style={{ display: 'flex', flexDirection: 'column' }}>
              <ModuleTree api={`/case-reviews/${id}/case-modules`} selected={module} onSelect={(k) => { setModule(k); setSelected([]); }} editable={false}
                refreshKey={treeKey} allLabel={translate('qa.review.allCases')} />
            </div>
          )}
          <div className="ms-split-handle">
            <button type="button" className="ms-split-toggle" aria-label="toggle-tree" onClick={() => setCollapsed((c) => !c)}>{collapsed ? <IconDoubleRight /> : <IconDoubleLeft />}</button>
          </div>
          <div className="ms-split-right">
            <div className="ms-case-toolbar">
              <Space>
                <span style={{ fontWeight: 500 }}><IconFolder style={{ marginRight: 4, color: 'var(--color-text-4)' }} />{moduleTitle}
                  <span style={{ color: 'var(--color-text-4)', marginLeft: 4 }}>({list.total})</span></span>
                {review?.passRule === 'MULTIPLE' && (
                  <span><Switch size="small" checked={onlyMine} onChange={setOnlyMine} style={{ marginRight: 4 }} />{translate('qa.rv.myReviewStatus')}</span>
                )}
                <span style={{ color: 'rgb(var(--warning-6))' }}>{translate('qa.rv.cannotReviewTip')}</span>
              </Space>
              <Space>
                {view === 'list' && <Input.Search allowClear style={{ width: 240 }} placeholder={translate('qa.review.searchHint')} onSearch={(v) => setKeyword(v.trim())} onClear={() => setKeyword('')} />}
                <Radio.Group type="button" value={view} onChange={(v) => { setView(v); setSelected([]); }} data-testid="review-view" className="ms-icon-radio">
                  <Radio value="list" aria-label="list-view"><span title={translate('qa.minder.list')}><IconList /></span></Radio>
                  <Radio value="minder" aria-label="minder-view"><span title={translate('qa.minder.title')}><IconMindMapping /></span></Radio>
                </Radio.Group>
                {view === 'list' && <Tooltip content={translate('qa.caseList.refresh')} mini><Button icon={<IconRefresh />} aria-label="refresh" onClick={refresh} /></Tooltip>}
              </Space>
            </div>
            {view === 'minder' ? (
              <ReviewMinderView key={`${String(module)}-${treeKey}-${onlyMine}`} reviewId={id} module={module} rootTitle={moduleTitle} onlyMine={onlyMine} archived={archived}
                onReviewed={() => { list.reload(); loadReview(); }} onDetail={setViewing} onModule={(k) => { setModule(k); setSelected([]); }} />
            ) : (<>
            <Table<ItemRow> rowKey="caseId" loading={list.loading} columns={columns} data={list.data} pagination={{ ...list.pagination, showJumper: true }} scroll={{ x: 1150 }} border={false}
              rowSelection={{ type: 'checkbox', selectedRowKeys: selected, checkCrossPage: true, preserveSelectedRowKeys: true, onChange: (keys) => setSelected(keys as number[]) }}
              onChange={(_p, sorter: any, filters: any, extra: any) => {
                if (extra?.action === 'sort') {
                  const s = Array.isArray(sorter) ? sorter[0] : sorter;
                  setSort(s?.direction ? { field: s.field, order: s.direction === 'ascend' ? 'asc' : 'desc' } : {});
                }
                if (extra?.action === 'filter') setColFilters({ status: filters?.status || [], priority: filters?.priority || [], reviewers: filters?.reviewers || [] });
              }}
              noDataElement={!keyword && canAssociate ? (
                <div className="ms-table-empty">{translate('qa.rv.emptyPrefix')}<Button type="text" size="small" onClick={() => setPicking(true)}>{translate('qa.review.associateCases')}</Button></div>
              ) : <Empty />} />
            {selected.length > 0 && (
              <div className="ms-batch-bar" data-testid="review-case-batch-bar">
                <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
                {canReview && <Button size="small" onClick={() => setBatchReview(true)}>{translate('qa.rv.batchReview')}</Button>}
                {canUpdate && <Button size="small" onClick={() => setChanging({ ids: selected, initial: [] })}>{translate('qa.rv.changeReviewer')}</Button>}
                {canUpdate && <Button size="small" onClick={() => run(() => post(`/case-reviews/${id}/cases/batch-re-review`, { caseIds: selected }))}>{translate('qa.review.reReview')}</Button>}
                {canAssociate && (
                  <Button size="small" status="danger" onClick={() => Modal.confirm({
                    title: translate('qa.rv.disassociateConfirm', { count: selected.length }), content: translate('qa.rv.disassociateTipContent'), okButtonProps: { status: 'danger' },
                    onOk: () => run(() => post(`/case-reviews/${id}/cases/remove`, { caseIds: selected }), 'qa.rv.disassociateDone'),
                  })}>{translate('qa.disassociate')}</Button>
                )}
                <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
              </div>
            )}
            </>)}
          </div>
        </div>
      </MsCard>
      {picking && (
        <CasePickerModal title={translate('qa.review.associateCases')} exclude={{ excludeReviewId: id }} onClose={() => setPicking(false)}
          onOk={(ids) => run(() => post(`/case-reviews/${id}/cases`, { caseIds: ids }), 'qa.rv.associateDone')} />
      )}
      {batchReview && <BatchReviewModal reviewId={id} caseIds={selected} onClose={() => setBatchReview(false)} onDone={refresh} />}
      {changing && <ChangeReviewersModal reviewId={id} caseIds={changing.ids} initial={changing.initial} onClose={() => setChanging(null)} onDone={refresh} />}
      {viewing !== null && <CaseDetailDrawer id={viewing} onClose={() => setViewing(null)} onChanged={refresh} onEdit={(cid) => { setViewing(null); setEditingCase(cid); }} />}
      {editingCase !== null && <CaseEditDrawer id={editingCase} onClose={() => setEditingCase(null)} onSaved={refresh} />}
    </>
  );
};

/* ================= review one case at a time (baseline caseManagementReviewDetailCaseDetail) ================= */

type CaseFull = {
  id: number; num: number; name: string; modulePath?: string; priority: string; editMode: 'STEP' | 'TEXT'; precondition?: string;
  steps: { num: number; description?: string; expected?: string }[]; textDescription?: string; textExpected?: string; remark?: string; tags: string[];
  createdBy: string; createdAt: string; updatedBy?: string; updatedAt: string;
};
type HistoryRow = { id: number; username: string; status: string; content?: string; createdAt: string };
const AUTO_NEXT_KEY = 'ms.reviewAutoNext';

export const ReviewCasePage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const [search, setSearch] = useSearchParams();
  const caseId = Number(search.get('caseId')) || null;
  const [review, setReview] = useState<ReviewRow | null>(null);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [onlyMine, setOnlyMine] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [detail, setDetail] = useState<CaseFull | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [tab, setTab] = useState('detail');
  const [result, setResult] = useState('PASS');
  const [reason, setReason] = useState('');
  const [reasonOpen, setReasonOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [autoNext, setAutoNext] = useState(() => { try { return localStorage.getItem(AUTO_NEXT_KEY) !== '0'; } catch { return true; } });
  const pageSize = 20;

  const loadReview = useCallback(() => projectFetch<ReviewRow>(`/case-reviews/${id}`).then(setReview).catch((e) => Message.error(e.message)), [id]);
  useEffect(() => { loadReview(); }, [loadReview]);
  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      const r = await projectFetch<{ items: ItemRow[]; total: number }>(`/case-reviews/${id}/cases${qs({ keyword: keyword || undefined, status: onlyMine ? undefined : csv(statusFilter), mine: onlyMine || undefined, page, pageSize })}`);
      setItems(r.items); setTotal(r.total);
      return r.items;
    } catch (e: any) { Message.error(e.message); return []; } finally { setListLoading(false); }
  }, [id, keyword, statusFilter, onlyMine, page]);
  useEffect(() => { loadList().then((rows) => { if (!caseId && rows[0]) setSearch({ caseId: String(rows[0].caseId) }, { replace: true }); }); }, [loadList]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadCase = useCallback(async () => {
    if (!caseId) return;
    setDetailLoading(true);
    try { setDetail(await projectFetch<CaseFull>(`/functional-cases/${caseId}`)); } catch (e: any) { Message.error(e.message); setDetail(null); } finally { setDetailLoading(false); }
    projectFetch<HistoryRow[]>(`/case-reviews/${id}/cases/${caseId}/history`).then(setHistory).catch(() => setHistory([]));
  }, [id, caseId]);
  useEffect(() => { loadCase(); setResult('PASS'); setReason(''); }, [loadCase]);

  const current = items.find((r) => r.caseId === caseId);
  const idx = items.findIndex((r) => r.caseId === caseId);
  const select = (cid: number) => setSearch({ caseId: String(cid) });
  const archived = review?.status === 'ARCHIVED';
  const canSubmit = !!current && current.myStatus !== undefined && current.myStatus !== null && !archived && tenant.can('case.review:review');
  const reasonNeeded = result !== 'PASS' && isBlankHtml(reason);

  const submit = async () => {
    if (!caseId || reasonNeeded) return;
    setBusy(true);
    try {
      await post(`/case-reviews/${id}/cases/${caseId}/review`, { status: result, content: isBlankHtml(reason) ? null : reason });
      Message.success(translate('qa.rv.reviewDone'));
      setReasonOpen(false);
      const rows = await loadList();
      loadReview();
      if (autoNext) {
        const pos = rows.findIndex((r) => r.caseId === caseId);
        const next = rows[pos + 1];
        if (next) { select(next.caseId); return; }
      }
      loadCase(); setResult('PASS'); setReason('');
    } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
  };

  const statusOf = (r: ItemRow) => (onlyMine ? r.myStatus : r.status);
  const info = (label: string, value: React.ReactNode) => (
    <div className="ms-review-info"><span className="ms-review-info-label">{label}</span><span>{value}</span></div>
  );

  return (
    <MsCard full className="ms-review-case-card" bodyStyle={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '0 0 16px' }}>
        <ReviewHeader review={review} onBack={() => navigate(`${tenant.basename}${DETAIL_PATH}/${id}`)}>
          {review?.passRule === 'MULTIPLE' && (
            <span style={{ marginLeft: 8 }}><Switch size="small" checked={onlyMine} onChange={(v) => { setOnlyMine(v); setPage(1); }} style={{ marginRight: 6 }} />{translate('qa.rv.myReviewStatus')}</span>
          )}
        </ReviewHeader>
      </div>
      <div className="ms-review-case">
        <div className="ms-review-case-list">
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <Input.Search allowClear placeholder={translate('qa.review.searchHint')} onSearch={(v) => { setKeyword(v.trim()); setPage(1); }} onClear={() => { setKeyword(''); setPage(1); }} style={{ flex: 1 }} />
            <Select mode="multiple" allowClear disabled={onlyMine} maxTagCount={0} placeholder={translate('qa.review.result')} value={statusFilter} style={{ width: 120 }}
              onChange={(v) => { setStatusFilter(v); setPage(1); }} aria-label="result-filter" triggerProps={{ autoAlignPopupWidth: false }}>
              {ENUMS.review.map((v) => <Select.Option key={v} value={v}><EnumTag kind="review" code={v} /></Select.Option>)}
            </Select>
          </div>
          <Spin loading={listLoading} style={{ display: 'block', flex: 1, minHeight: 0, overflow: 'auto' }}>
            {items.map((r) => (
              <div key={r.caseId} className={`ms-review-case-item${r.caseId === caseId ? ' ms-review-case-item-active' : ''}`} onClick={() => select(r.caseId)} data-testid={`review-case-${r.caseId}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span>{r.num}</span><ReviewResult code={statusOf(r) || 'UN_REVIEWED'} /></div>
                <Tooltip content={r.name} mini><div className="ms-ellipsis">{r.name}</div></Tooltip>
              </div>
            ))}
            {!listLoading && items.length === 0 && <Empty />}
          </Spin>
          {total > pageSize && <Pagination size="mini" simple total={total} current={page} pageSize={pageSize} onChange={setPage} style={{ marginTop: 8 }} />}
        </div>
        <div className="ms-review-case-main">
          {!caseId || !items.length ? <Empty style={{ marginTop: 80 }} /> : (
            <Spin loading={detailLoading} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div className="ms-review-case-content">
                <div className="ms-review-case-box">
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12, gap: 16 }}>
                    <Tooltip content={detail ? `【${detail.num}】${detail.name}` : ''} mini>
                      <span className="ms-link ms-ellipsis" style={{ flex: 1, fontWeight: 500 }} role="link" tabIndex={0} onClick={() => caseId && setTab('detail')}>
                        {detail ? `【${detail.num}】${detail.name}` : ''}
                      </span>
                    </Tooltip>
                    {tenant.can('case:update') && <Button size="mini" type="outline" onClick={() => setEditing(true)}>{translate('common.edit')}</Button>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                    <span><IconFolder style={{ marginRight: 4, color: 'var(--color-text-4)' }} />{detail?.modulePath || translate('qa.module.unplanned')}</span>
                    <span><span style={{ color: 'var(--color-text-4)', marginRight: 8 }}>{translate('qa.case.priority')}</span><EnumTag kind="priority" code={detail?.priority} /></span>
                    <span><span style={{ color: 'var(--color-text-4)', marginRight: 8 }}>{translate('qa.review.result')}</span><ReviewResult code={current?.status} /></span>
                  </div>
                </div>
                <Tabs activeTab={tab} onChange={setTab}>
                  <Tabs.TabPane key="detail" title={translate('qa.rv.caseDetail')} />
                  <Tabs.TabPane key="base" title={translate('qa.rv.caseBaseInfo')} />
                  <Tabs.TabPane key="history" title={translate('qa.review.history')} />
                </Tabs>
                {detail && tab === 'detail' && (
                  <div data-testid="review-case-detail">
                    <div className="ms-section-title">{translate('qa.case.precondition')}</div>
                    <RichView html={detail.precondition} empty={<span style={{ color: 'var(--color-text-4)' }}>-</span>} />
                    <div className="ms-section-title">{translate(detail.editMode === 'TEXT' ? 'qa.case.modeText' : 'qa.case.modeStep')}</div>
                    {detail.editMode === 'TEXT' ? (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                        <div><div style={{ color: 'var(--color-text-4)' }}>{translate('qa.case.stepDescription')}</div><RichView html={detail.textDescription} empty="-" /></div>
                        <div><div style={{ color: 'var(--color-text-4)' }}>{translate('qa.case.expected')}</div><RichView html={detail.textExpected} empty="-" /></div>
                      </div>
                    ) : (
                      <Table size="small" border={false} pagination={false} rowKey="num" data={detail.steps} noDataElement="-"
                        columns={[
                          { title: '#', dataIndex: 'num', width: 50 },
                          { title: translate('qa.case.stepDescription'), dataIndex: 'description', render: (v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v || '-'}</span> },
                          { title: translate('qa.case.expected'), dataIndex: 'expected', render: (v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v || '-'}</span> },
                        ]} />
                    )}
                    <div className="ms-section-title">{translate('qa.case.remark')}</div>
                    <RichView html={detail.remark} empty={<span style={{ color: 'var(--color-text-4)' }}>-</span>} />
                  </div>
                )}
                {detail && tab === 'base' && (
                  <div>
                    {info(translate('qa.case.module'), detail.modulePath || translate('qa.module.unplanned'))}
                    {info(translate('qa.case.priority'), <EnumTag kind="priority" code={detail.priority} />)}
                    {info(translate('common.tags'), detail.tags.length ? <TagList items={detail.tags} /> : '-')}
                    {info(translate('common.createdBy'), detail.createdBy)}
                    {info(translate('common.createdAt'), formatDateTime(detail.createdAt))}
                    {info(translate('qa.updatedBy'), detail.updatedBy || '-')}
                    {info(translate('common.updatedAt'), formatDateTime(detail.updatedAt))}
                  </div>
                )}
                {tab === 'history' && (history === null ? <Spin /> : history.length === 0 ? <Empty /> : history.map((h) => (
                  <div key={h.id} className="ms-review-history">
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span><span style={{ fontWeight: 500, marginRight: 8 }}>{h.username}</span><ReviewResult code={h.status} /></span>
                      <span style={{ color: 'var(--color-text-4)' }}>{formatDateTime(h.createdAt)}</span>
                    </div>
                    {h.content && <div style={{ marginTop: 4 }}><RichView html={h.content} /></div>}
                  </div>
                )))}
              </div>
              <div className="ms-review-case-footer" data-testid="review-form">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontWeight: 500 }}>{translate('qa.rv.startReview')}</span>
                  <span>
                    <Switch size="small" checked={autoNext} onChange={(v) => { setAutoNext(v); try { localStorage.setItem(AUTO_NEXT_KEY, v ? '1' : '0'); } catch { /* ignore */ } }} style={{ marginRight: 6 }} />
                    {translate('qa.rv.autoNext')}
                    <Tooltip content={<div>{translate('qa.rv.autoNextTip1')}<br />{translate('qa.rv.autoNextTip2')}</div>}><IconQuestionCircle style={{ marginLeft: 4, color: 'var(--color-text-4)' }} /></Tooltip>
                  </span>
                </div>
                {!canSubmit && <div style={{ color: 'rgb(var(--warning-6))', marginBottom: 8 }}>{translate(archived ? 'error.review.archived' : 'qa.rv.reviewDisabledTip')}</div>}
                <Radio.Group value={result} onChange={(v) => { setResult(v); if (v !== 'PASS') setReasonOpen(true); }} disabled={!canSubmit}>
                  <Radio value="PASS"><ReviewResult code="PASS" /></Radio>
                  <Radio value="UN_PASS"><ReviewResult code="UN_PASS" /></Radio>
                  <Radio value="UNDER_REVIEWED">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><IconExclamationCircleFill style={{ color: 'rgb(var(--warning-6))' }} />{translate('qa.rv.suggestion')}</span>
                    <Tooltip content={translate('qa.rv.suggestionTip')}><IconQuestionCircle style={{ marginLeft: 4, color: 'var(--color-text-4)' }} /></Tooltip>
                  </Radio>
                </Radio.Group>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                  <Button size="small" icon={<IconPlus />} disabled={!canSubmit} onClick={() => setReasonOpen(true)}>{translate('qa.rv.reason')}</Button>
                  {!isBlankHtml(reason) && <span style={{ color: 'var(--color-text-4)' }}>{translate('qa.rv.reasonAdded')}</span>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                  <Button type="primary" loading={busy} disabled={!canSubmit || reasonNeeded} onClick={submit} data-testid="submit-review">{translate('qa.rv.submitReview')}</Button>
                  <Button disabled={idx <= 0} onClick={() => idx > 0 && select(items[idx - 1].caseId)}>{translate('qa.prev')}</Button>
                  <Button disabled={idx < 0 || idx >= items.length - 1} onClick={() => idx >= 0 && idx < items.length - 1 && select(items[idx + 1].caseId)}>{translate('qa.next')}</Button>
                </div>
              </div>
            </Spin>
          )}
        </div>
      </div>
      {reasonOpen && (
        <Modal visible title={translate('qa.rv.reason')} style={{ width: 680 }} onCancel={() => setReasonOpen(false)} okText={translate('qa.rv.submitReview')} confirmLoading={busy}
          okButtonProps={{ disabled: reasonNeeded || !canSubmit }} onOk={submit}>
          <RichEditor value={reason} onChange={setReason} height={200} placeholder={translate('qa.rv.reasonPlaceholder')} />
        </Modal>
      )}
      {editing && caseId && <CaseEditDrawer id={caseId} onClose={() => setEditing(false)} onSaved={() => { loadCase(); loadList(); }} />}
    </MsCard>
  );
};
