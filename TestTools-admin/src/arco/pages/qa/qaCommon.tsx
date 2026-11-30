import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Checkbox, Dropdown, Empty, Input, Menu, Message, Modal, Select, Spin, Table, TableColumnProps, Tag, Tooltip, Tree,
} from '@arco-design/web-react';
import { IconDelete, IconFolder, IconMore, IconPlus, IconPlusCircleFill, IconShrink, IconExpand } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { formatDateTime } from '../../../i18n/index.ts';
import { useRun, confirmDanger } from '../common.tsx';

/* ================= query helpers ================= */

export const qs = (params: Record<string, any>) => {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const post = (path: string, body?: any) => projectFetch(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
export const put = (path: string, body?: any) => projectFetch(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) });
export const del = (path: string) => projectFetch(path, { method: 'DELETE' });

/** Remote-paged table state: { items, total } endpoints with page/pageSize. */
export const usePagedList = <T,>(path: string | null, params: Record<string, any>) => {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify(params);
  useEffect(() => { setPage(1); }, [key]);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      const r = await projectFetch<{ items: T[]; total: number }>(`${path}${qs({ ...params, page, pageSize })}`);
      setData(r.items); setTotal(r.total);
    } catch (e: any) { Message.error(e.message); setData([]); setTotal(0); } finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, page, pageSize]);
  useEffect(() => { load(); }, [load]);
  const pagination = {
    current: page, pageSize, total, showTotal: true, sizeCanChange: true, sizeOptions: [10, 20, 50, 100],
    onChange: (p: number, s: number) => { setPage(p); setPageSize(s); },
  };
  return { data, total, loading, reload: load, pagination };
};

/* ================= members ================= */

export type MemberOption = { userId: number; username: string; name?: string };
export const memberLabel = (m: MemberOption) => (m.name ? `${m.name} (${m.username})` : m.username);

export const useMembers = () => {
  const [members, setMembers] = useState<MemberOption[]>([]);
  useEffect(() => { projectFetch<MemberOption[]>('/workbench/members').then(setMembers).catch(() => setMembers([])); }, []);
  return members;
};

export const MemberSelect = ({ members, value, onChange, multiple, placeholder, allowClear = true, style }: {
  members: MemberOption[]; value?: any; onChange: (v: any) => void; multiple?: boolean; placeholder?: string; allowClear?: boolean; style?: React.CSSProperties;
}) => (
  <Select mode={multiple ? 'multiple' : undefined} showSearch allowClear={allowClear} value={value} onChange={onChange} placeholder={placeholder} style={style}
    filterOption={(input, option: any) => String(option?.props?.extra ?? '').toLowerCase().includes(input.toLowerCase())}>
    {members.map((m) => <Select.Option key={m.userId} value={m.userId} extra={`${m.username} ${m.name || ''}`}>{memberLabel(m)}</Select.Option>)}
  </Select>
);

/* ================= status tags ================= */

const COLORS: Record<string, Record<string, string>> = {
  review: { UN_REVIEWED: 'gray', UNDER_REVIEWED: 'arcoblue', PASS: 'green', UN_PASS: 'red', RE_REVIEWED: 'orange' },
  exec: { PENDING: 'gray', SUCCESS: 'green', ERROR: 'red', BLOCKED: 'orange' },
  plan: { PREPARED: 'gray', UNDERWAY: 'arcoblue', COMPLETED: 'green', ARCHIVED: 'gray' },
  bug: { NEW: 'arcoblue', IN_PROCESS: 'orange', RESOLVED: 'green', REJECTED: 'gray', CLOSED: 'gray' },
  severity: { CRITICAL: 'red', MAJOR: 'orangered', NORMAL: 'arcoblue', TRIVIAL: 'gray' },
  priority: { P0: 'red', P1: 'orangered', P2: 'arcoblue', P3: 'gray' },
};

export type EnumKind = 'review' | 'exec' | 'plan' | 'bug' | 'severity' | 'priority';

/** enum.<kind>.<CODE> */
export const useEnumLabel = () => {
  const translate = useTranslate();
  return useCallback((kind: EnumKind, code?: string | null) => (code ? (kind === 'priority' ? code : translate(`qa.enum.${kind}.${code}`, { _: code })) : '-'), [translate]);
};

export const EnumTag = ({ kind, code }: { kind: EnumKind; code?: string | null }) => {
  const label = useEnumLabel();
  if (!code) return <span style={{ color: 'var(--color-text-4)' }}>-</span>;
  return <Tag size="small" color={COLORS[kind][code] || 'gray'} bordered={kind === 'priority'}>{label(kind, code)}</Tag>;
};

export const ENUMS: Record<string, string[]> = {
  review: ['UN_REVIEWED', 'UNDER_REVIEWED', 'PASS', 'UN_PASS', 'RE_REVIEWED'],
  exec: ['PENDING', 'SUCCESS', 'ERROR', 'BLOCKED'],
  plan: ['PREPARED', 'UNDERWAY', 'COMPLETED', 'ARCHIVED'],
  bug: ['NEW', 'IN_PROCESS', 'RESOLVED', 'REJECTED', 'CLOSED'],
  severity: ['CRITICAL', 'MAJOR', 'NORMAL', 'TRIVIAL'],
  priority: ['P0', 'P1', 'P2', 'P3'],
};

export const EnumSelect = ({ kind, value, onChange, placeholder, options, style, allowClear = true, multiple }: {
  kind: EnumKind; value?: any; onChange: (v: any) => void; placeholder?: string; options?: string[]; style?: React.CSSProperties; allowClear?: boolean; multiple?: boolean;
}) => {
  const label = useEnumLabel();
  return (
    <Select allowClear={allowClear} mode={multiple ? 'multiple' : undefined} value={value} onChange={onChange} placeholder={placeholder} style={style}>
      {(options || ENUMS[kind]).map((c) => <Select.Option key={c} value={c}>{label(kind, c)}</Select.Option>)}
    </Select>
  );
};

/** Progress bar with success / error / blocked / pending segments (plan and review progress). */
export const StackBar = ({ parts, total, width = 140 }: { parts: { value: number; color: string; label: string }[]; total: number; width?: number }) => (
  <Tooltip content={parts.map((p) => `${p.label}: ${p.value}`).join('  ')}>
    <div style={{ display: 'flex', width, height: 8, borderRadius: 4, overflow: 'hidden', background: 'var(--color-text-n8)' }}>
      {total > 0 && parts.map((p, i) => <div key={i} style={{ width: `${(100 * p.value) / total}%`, background: p.color }} />)}
    </div>
  </Tooltip>
);

/* ================= module tree ================= */

type ModuleNodeRow = { id: number; name: string; parentId: number | null; pos: number; count: number };
export type ModuleKey = 'all' | 'unplanned' | number;

/**
 * Module tree with counts (own + descendants), search, add / rename / delete from the "more" menu and drag to move.
 * `api` = '/case-modules' or '/plan-modules'.
 */
export const ModuleTree = ({ api, selected, onSelect, editable, refreshKey, onChanged, footer, allLabel, recycle, headerAction, unplannedLabel, deleteHint, searchPlaceholder }: {
  api: string; selected: ModuleKey; onSelect: (k: ModuleKey) => void; editable: boolean; refreshKey?: any; onChanged?: () => void;
  footer?: React.ReactNode; allLabel?: string;
  /** Shown to the right of the search box (e.g. the review list's "Create" button). */
  headerAction?: React.ReactNode; unplannedLabel?: string; deleteHint?: string; searchPlaceholder?: string;
  /** Recycle bin entry under the tree, with the count from the tree endpoint. */
  recycle?: { active: boolean; onClick: () => void };
}) => {
  const translate = useTranslate();
  const [nodes, setNodes] = useState<ModuleNodeRow[] | null>(null);
  const [counts, setCounts] = useState({ all: 0, unplanned: 0, recycle: undefined as number | undefined });
  const [keyword, setKeyword] = useState('');
  const [expanded, setExpanded] = useState<string[] | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await projectFetch<{ nodes: ModuleNodeRow[]; all: number; unplanned: number; recycle?: number | null }>(`${api}/tree`);
      setNodes(r.nodes); setCounts({ all: r.all, unplanned: r.unplanned, recycle: r.recycle ?? undefined });
    } catch (e: any) { setNodes([]); Message.error(e.message); }
  }, [api]);
  useEffect(() => { load(); }, [load, refreshKey]);
  const run = useRun(() => { load(); onChanged?.(); });

  const prompt = (title: string, initial: string, onOk: (name: string) => Promise<any>) => {
    let value = initial;
    Modal.confirm({
      title, icon: null,
      content: <Input autoFocus defaultValue={initial} maxLength={100} placeholder={translate('qa.module.namePlaceholder')} onChange={(v) => { value = v; }} />,
      onOk: async () => { if (!value.trim()) { Message.warning(translate('qa.module.namePlaceholder')); throw new Error('empty'); } const ok = await run(() => onOk(value.trim())); if (!ok) throw new Error('failed'); },
    });
  };

  const { treeData, totals } = useMemo(() => {
    const list = nodes || [];
    const totals: Record<number, number> = {};
    const childrenOf = (pid: number | null) => list.filter((n) => n.parentId === pid).sort((a, b) => a.pos - b.pos || a.id - b.id);
    const sum = (n: ModuleNodeRow): number => { const t = n.count + childrenOf(n.id).reduce((s, c) => s + sum(c), 0); totals[n.id] = t; return t; };
    childrenOf(null).forEach(sum);
    const k = keyword.trim().toLowerCase();
    const matches = (n: ModuleNodeRow): boolean => !k || n.name.toLowerCase().includes(k) || childrenOf(n.id).some(matches);
    const build = (pid: number | null): any[] => childrenOf(pid).filter(matches).map((n) => ({ key: String(n.id), title: n.name, children: build(n.id), raw: n }));
    return { treeData: build(null), totals };
  }, [nodes, keyword]);

  const moreMenu = (n: ModuleNodeRow) => (
    <Menu onClickMenuItem={(key, e) => {
      e.stopPropagation();
      if (key === 'add') prompt(translate('qa.module.addChild'), '', (name) => post(api, { name, parentId: n.id }));
      if (key === 'rename') prompt(translate('qa.module.rename'), n.name, (name) => put(`${api}/${n.id}`, { name }));
      if (key === 'delete') confirmDanger(translate('qa.module.deleteConfirm', { name: n.name }), deleteHint || translate(api === '/case-modules' ? 'qa.module.deleteCaseHint' : 'qa.module.deletePlanHint'),
        translate('common.delete'), () => run(() => del(`${api}/${n.id}`), 'common.deleted').then(() => { if (selected === n.id) onSelect('all'); }));
    }}>
      <Menu.Item key="rename">{translate('qa.module.rename')}</Menu.Item>
      <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>
    </Menu>
  );

  const onDrop = ({ dragNode, dropNode, dropPosition }: any) => {
    const drag: ModuleNodeRow = dragNode.props.dataRef.raw;
    const drop: ModuleNodeRow = dropNode.props.dataRef.raw;
    let parentId: number | null; let pos: number;
    if (dropPosition === 0) { parentId = drop.id; pos = 0; }
    else {
      parentId = drop.parentId;
      const siblings = (nodes || []).filter((x) => x.parentId === parentId && x.id !== drag.id).sort((a, b) => a.pos - b.pos || a.id - b.id);
      const idx = siblings.findIndex((x) => x.id === drop.id);
      pos = dropPosition < 0 ? idx : idx + 1;
    }
    run(() => put(`${api}/move`, { id: drag.id, parentId, pos }), null);
  };

  const fixed = (key: ModuleKey, label: string, count: number) => (
    <div className={`ms-group-item${selected === key ? ' ms-group-item-active' : ''}`} onClick={() => onSelect(key)} style={{ paddingLeft: 28 }}>
      <span className="ms-group-item-name">{label}</span>
      <span style={{ color: 'var(--color-text-4)' }}>{count}</span>
    </div>
  );
  // all parent keys (for "expand all"); null = Arco's default (first level open)
  const parentKeys = useMemo(() => (nodes || []).filter((n) => (nodes || []).some((c) => c.parentId === n.id)).map((n) => String(n.id)), [nodes]);
  const allExpanded = expanded !== null && parentKeys.length > 0 && parentKeys.every((k) => expanded.includes(k));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search allowClear placeholder={searchPlaceholder || translate('qa.module.search')} value={keyword} onChange={setKeyword} style={{ flex: 1, minWidth: 0 }} />
        {headerAction}
      </div>
      <div className={`ms-tree-all${selected === 'all' ? ' ms-tree-all-active' : ''}`} onClick={() => onSelect('all')} data-testid="module-all">
        <span className="ms-tree-all-name">
          <IconFolder className="ms-tree-all-icon" />
          <span>{allLabel || translate('qa.module.all')}</span>
          <span className="ms-tree-all-count">({counts.all})</span>
        </span>
        <span style={{ display: 'inline-flex', gap: 2 }} onClick={(e) => e.stopPropagation()}>
          <Tooltip content={translate(allExpanded ? 'qa.module.collapseAll' : 'qa.module.expandAll')} mini>
            <Button size="mini" type="text" aria-label="expand-all" icon={allExpanded ? <IconShrink /> : <IconExpand />}
              onClick={() => setExpanded(allExpanded ? [] : parentKeys)} />
          </Tooltip>
          {editable && (
            <Tooltip content={translate('qa.module.add')} mini>
              <Button size="mini" type="text" aria-label="add-module" icon={<IconPlusCircleFill style={{ fontSize: 18, color: 'rgb(var(--primary-6))' }} />}
                onClick={() => prompt(translate('qa.module.add'), '', (name) => post(api, { name }))} />
            </Tooltip>
          )}
        </span>
      </div>
      <div style={{ flex: 1, overflow: 'auto', marginTop: 4 }} className="ms-module-tree">
        {fixed('unplanned', unplannedLabel || translate('qa.module.unplanned'), counts.unplanned)}
        {nodes === null ? <Spin style={{ display: 'block', margin: 24 }} /> : (
          <Tree treeData={treeData} blockNode draggable={editable} onDrop={onDrop} selectedKeys={typeof selected === 'number' ? [String(selected)] : []}
            {...(expanded !== null ? { expandedKeys: expanded, onExpand: (keys: string[]) => setExpanded(keys) } : {})}
            onSelect={(keys) => { if (keys[0]) onSelect(Number(keys[0])); }}
            renderExtra={(node: any) => (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, position: 'absolute', right: 4, top: 0, height: '100%' }}>
                <span style={{ color: 'var(--color-text-4)', marginRight: 4 }}>{totals[node.dataRef.raw.id] ?? 0}</span>
                {editable && (
                  <Tooltip content={translate('qa.module.addChild')} mini>
                    <Button size="mini" type="text" icon={<IconPlus />} className="ms-tree-more" aria-label="add-child"
                      onClick={(e) => { e.stopPropagation(); prompt(translate('qa.module.addChild'), '', (name) => post(api, { name, parentId: node.dataRef.raw.id })); }} />
                  </Tooltip>
                )}
                {editable && (
                  <Dropdown droplist={moreMenu(node.dataRef.raw)} trigger="click" position="br">
                    <Button size="mini" type="text" icon={<IconMore />} className="ms-tree-more" onClick={(e) => e.stopPropagation()} />
                  </Dropdown>
                )}
              </span>
            )}
          />
        )}
      </div>
      {recycle && <RecycleEntry active={recycle.active} count={counts.recycle} onClick={recycle.onClick} />}
      {footer}
    </div>
  );
};

export const RecycleEntry = ({ active, count, onClick }: { active: boolean; count?: number; onClick: () => void }) => {
  const translate = useTranslate();
  return (
    <div className={`ms-group-item${active ? ' ms-group-item-active' : ''}`} onClick={onClick} style={{ borderTop: '1px solid var(--color-text-n8)', borderRadius: 0, marginTop: 8 }}>
      <span className="ms-group-item-name"><IconDelete style={{ marginRight: 6, color: 'var(--color-text-4)' }} />{translate('qa.recycle')}</span>
      {count !== undefined && <span style={{ color: 'var(--color-text-4)' }}>{count}</span>}
    </div>
  );
};

/* ================= case picker (associate cases) ================= */

type PickRow = { id: number; num: number; name: string; priority: string; modulePath?: string; reviewStatus: string; execResult: string; tags: string[] };

/**
 * Choose functional cases (baseline associate drawer): module tree with check boxes on the left — checking a module (or "All" / "Unplanned")
 * selects every case in it, and each module shows "selected / total"; the table's row selection is the same selection, across pages.
 * `exclude` hides cases already linked.
 */
export const CasePickerModal = ({ title, exclude, onClose, onOk }: { title: string; exclude?: Record<string, any>; onClose: () => void; onOk: (ids: number[]) => Promise<boolean | void> }) => {
  const translate = useTranslate();
  const [module, setModule] = useState<ModuleKey>('all');
  const [keyword, setKeyword] = useState('');
  const [moduleKeyword, setModuleKeyword] = useState('');
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [nodes, setNodes] = useState<ModuleNodeRow[] | null>(null);
  /** every selectable case: [id, moduleId (0 = unplanned)] */
  const [pairs, setPairs] = useState<number[][] | null>(null);
  const excludeKey = JSON.stringify(exclude || {});
  useEffect(() => {
    projectFetch<{ nodes: ModuleNodeRow[] }>('/case-modules/tree').then((r) => setNodes(r.nodes)).catch((e) => { setNodes([]); Message.error(e.message); });
    projectFetch<number[][]>(`/functional-cases/id-modules${qs(exclude || {})}`).then(setPairs).catch((e) => { setPairs([]); Message.error(e.message); });
  }, [excludeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const params = { keyword, moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined, ...exclude };
  const list = usePagedList<PickRow>('/functional-cases', params);

  // module → case ids of its whole subtree
  const { treeData, idsOf, unplannedIds, allIds } = useMemo(() => {
    const ns = nodes || [];
    const direct = new Map<number, number[]>();
    (pairs || []).forEach(([id, m]) => { const l = direct.get(m) || []; l.push(id); direct.set(m, l); });
    const childrenOf = (pid: number | null) => ns.filter((n) => n.parentId === pid).sort((x, y) => x.pos - y.pos || x.id - y.id);
    const idsOf = new Map<number, number[]>();
    const collect = (n: ModuleNodeRow): number[] => {
      const ids = [...(direct.get(n.id) || []), ...childrenOf(n.id).flatMap(collect)];
      idsOf.set(n.id, ids); return ids;
    };
    childrenOf(null).forEach(collect);
    const k = moduleKeyword.trim().toLowerCase();
    const matches = (n: ModuleNodeRow): boolean => !k || n.name.toLowerCase().includes(k) || childrenOf(n.id).some(matches);
    const build = (pid: number | null): any[] => childrenOf(pid).filter(matches).map((n) => ({ key: String(n.id), title: n.name, children: build(n.id), raw: n }));
    return { treeData: build(null), idsOf, unplannedIds: direct.get(0) || [], allIds: (pairs || []).map((x) => x[0]) };
  }, [nodes, pairs, moduleKeyword]);

  const countIn = (ids: number[]) => ids.reduce((c, id) => c + (selected.has(id) ? 1 : 0), 0);
  const toggle = (ids: number[], on: boolean) => setSelected((prev) => {
    const next = new Set(prev); ids.forEach((id) => (on ? next.add(id) : next.delete(id))); return next;
  });
  const stateOf = (ids: number[]) => { const c = countIn(ids); return { checked: ids.length > 0 && c === ids.length, half: c > 0 && c < ids.length }; };
  const checkedKeys: string[] = []; const halfKeys: string[] = [];
  idsOf.forEach((ids, id) => { const st = stateOf(ids); if (st.checked) checkedKeys.push(String(id)); else if (st.half) halfKeys.push(String(id)); });
  const all = stateOf(allIds); const unplanned = stateOf(unplannedIds);
  const pageIds = list.data.map((r) => r.id);

  const row = (key: 'all' | 'unplanned', label: React.ReactNode, ids: number[], st: { checked: boolean; half: boolean }) => (
    <div className={`ms-picker-row${module === key ? ' ms-picker-row-active' : ''}`} onClick={() => setModule(key)} data-testid={`picker-module-${key}`}>
      <span onClick={(e) => e.stopPropagation()}>
        <Checkbox checked={st.checked} indeterminate={st.half} disabled={!ids.length} onChange={(v) => toggle(ids, v)} />
      </span>
      <span className="ms-picker-row-name">{label}</span>
      <span className="ms-picker-count">{countIn(ids)}/{ids.length}</span>
    </div>
  );
  const columns: TableColumnProps<PickRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 90 },
    { title: translate('qa.case.name'), dataIndex: 'name', ellipsis: true },
    { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
    { title: translate('qa.case.module'), dataIndex: 'modulePath', width: 160, ellipsis: true, render: (v) => v || translate('qa.module.unplanned') },
    { title: translate('qa.case.reviewStatus'), dataIndex: 'reviewStatus', width: 100, render: (v) => <EnumTag kind="review" code={v} /> },
  ];
  const loading = nodes === null || pairs === null;
  return (
    <Modal visible title={title} style={{ width: 1100 }} onCancel={onClose} confirmLoading={busy}
      okText={translate('qa.associateCount', { count: selected.size })} okButtonProps={{ disabled: !selected.size }}
      onOk={async () => { setBusy(true); try { const ok = await onOk(Array.from(selected)); if (ok !== false) onClose(); } finally { setBusy(false); } }}>
      <div style={{ display: 'flex', gap: 16, height: 540 }}>
        <div style={{ width: 260, borderRight: '1px solid var(--color-text-n8)', paddingRight: 12, display: 'flex', flexDirection: 'column' }} data-testid="picker-modules">
          <Input.Search allowClear placeholder={translate('qa.module.search')} value={moduleKeyword} onChange={setModuleKeyword} style={{ marginBottom: 8 }} />
          {loading ? <Spin style={{ display: 'block', margin: 24 }} /> : (
            <div style={{ flex: 1, overflow: 'auto' }}>
              {row('all', translate('qa.module.all'), allIds, all)}
              {row('unplanned', translate('qa.module.unplanned'), unplannedIds, unplanned)}
              <Tree treeData={treeData} blockNode checkable checkStrictly checkedKeys={checkedKeys} halfCheckedKeys={halfKeys}
                selectedKeys={typeof module === 'number' ? [String(module)] : []} onSelect={(keys) => { if (keys[0]) setModule(Number(keys[0])); }}
                onCheck={(_keys, extra: any) => toggle(idsOf.get(Number(extra.node?.props?._key ?? extra.node?.props?.dataRef?.key)) || [], extra.checked)}
                renderExtra={(node: any) => {
                  const ids = idsOf.get(node.dataRef.raw.id) || [];
                  return <span className="ms-picker-count" style={{ position: 'absolute', right: 4, top: 0, lineHeight: '32px' }}>{countIn(ids)}/{ids.length}</span>;
                }} />
            </div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <Input.Search allowClear placeholder={translate('qa.case.searchHint')} value={keyword} onChange={setKeyword} style={{ width: 280, marginBottom: 12 }} />
          <div style={{ flex: 1, overflow: 'auto' }}>
            <Table<PickRow> rowKey="id" size="small" loading={list.loading} columns={columns} data={list.data} border={false}
              pagination={{ ...list.pagination, size: 'small' } as any}
              rowSelection={{
                type: 'checkbox', checkCrossPage: true, preserveSelectedRowKeys: true, selectedRowKeys: Array.from(selected),
                onSelect: (checked: boolean, record: PickRow) => toggle([record.id], checked),
                onSelectAll: (checked: boolean) => toggle(pageIds, checked),
              } as any} />
          </div>
          <div className="ms-picker-footer" data-testid="picker-selected">
            {translate('qa.pickerSelected', { count: selected.size })}
            {selected.size > 0 && <span className="ms-link" role="button" tabIndex={0} style={{ marginLeft: 12 }} onClick={() => setSelected(new Set())}>{translate('qa.pickerClear')}</span>}
          </div>
        </div>
      </div>
    </Modal>
  );
};

/* ================= comments / history ================= */

type CommentRow = { id: number; content: string; createdBy: string; createdAt: string; mine: boolean };

export const CommentsPanel = ({ base, canComment, onChanged }: { base: string; canComment: boolean; onChanged?: () => void }) => {
  const translate = useTranslate();
  const [rows, setRows] = useState<CommentRow[] | null>(null);
  const [text, setText] = useState('');
  const load = useCallback(() => projectFetch<CommentRow[]>(`${base}/comments`).then(setRows).catch(() => setRows([])), [base]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(() => { load(); onChanged?.(); });
  if (rows === null) return <Spin />;
  return (
    <div>
      {rows.length === 0 && <Empty description={translate('qa.comment.empty')} />}
      {rows.map((c) => (
        <div key={c.id} style={{ display: 'flex', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--color-text-n8)' }}>
          <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'rgb(var(--primary-5))', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {(c.createdBy || '?').slice(0, 1).toUpperCase()}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ color: 'var(--color-text-4)', fontSize: 12 }}>{c.createdBy} · {formatDateTime(c.createdAt)}
              {c.mine && canComment && <Button type="text" size="mini" status="danger" style={{ marginLeft: 8 }} onClick={() => run(() => del(`${base}/comments/${c.id}`), 'common.deleted')}>{translate('common.delete')}</Button>}
            </div>
            <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{c.content}</div>
          </div>
        </div>
      ))}
      {canComment && (
        <div style={{ marginTop: 16 }}>
          <Input.TextArea value={text} onChange={setText} maxLength={2000} showWordLimit autoSize={{ minRows: 3, maxRows: 8 }} placeholder={translate('qa.comment.placeholder')} />
          <div style={{ textAlign: 'right', marginTop: 8 }}>
            <Button type="primary" disabled={!text.trim()} onClick={async () => { if (await run(() => post(`${base}/comments`, { content: text }), null)) setText(''); }}>{translate('qa.comment.submit')}</Button>
          </div>
        </div>
      )}
    </div>
  );
};

type HistoryRow = { id: number; action: string; detail?: string; createdBy: string; createdAt: string };

export const HistoryPanel = ({ path }: { path: string }) => {
  const translate = useTranslate();
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  useEffect(() => { projectFetch<HistoryRow[]>(path).then(setRows).catch(() => setRows([])); }, [path]);
  return (
    <Table<HistoryRow> rowKey="id" size="small" loading={rows === null} data={rows || []} pagination={{ pageSize: 10 }} border={false}
      columns={[
        { title: translate('qa.history.action'), dataIndex: 'action', width: 120, render: (v) => translate(`qa.history.actions.${v}`, { _: v }) },
        { title: translate('qa.history.detail'), dataIndex: 'detail', render: (v) => v || '-' },
        { title: translate('qa.history.by'), dataIndex: 'createdBy', width: 140 },
        { title: translate('qa.history.at'), dataIndex: 'createdAt', width: 180, render: (v) => formatDateTime(v) },
      ]} />
  );
};

/** Label + value rows used in detail drawers. */
export const InfoRow = ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => (
  <div style={{ display: 'flex', padding: '6px 0' }}>
    <div style={{ width: 96, flexShrink: 0, color: 'var(--color-text-3)' }}>{label}</div>
    <div style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>{children}</div>
  </div>
);

export const Stat = ({ label, value, color }: { label: React.ReactNode; value: React.ReactNode; color?: string }) => (
  <div style={{ padding: '12px 16px', borderRadius: 'var(--border-radius-medium)', background: 'var(--color-text-n9)', minWidth: 120 }}>
    <div style={{ color: 'var(--color-text-3)', fontSize: 12 }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 500, color: color || 'var(--color-text-1)', marginTop: 4 }}>{value}</div>
  </div>
);

/** CSS donut for result distributions (report, workbench). */
/** Ring chart (SVG, so it also renders in PDF export); segments in order, empty = grey ring. */
export const Donut = ({ parts, size = 140, center, thickness }: { parts: { value: number; color: string }[]; size?: number; center?: React.ReactNode; thickness?: number }) => {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const stroke = thickness ?? size * 0.16;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: 'block' }}>
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: 'var(--color-fill-3)' }} strokeWidth={stroke} />
        {total > 0 && parts.filter((p) => p.value > 0).map((p, i) => {
          const len = (c * p.value) / total;
          const el = <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: p.color }} strokeWidth={stroke} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} />;
          acc += len;
          return el;
        })}
        </g>
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>{center}</div>
    </div>
  );
};

export const RESULT_COLORS: Record<string, string> = {
  SUCCESS: 'rgb(var(--success-6))', ERROR: 'rgb(var(--danger-6))', BLOCKED: 'rgb(var(--warning-6))', PENDING: 'var(--color-text-input-border)',
  PASS: 'rgb(var(--success-6))', UN_PASS: 'rgb(var(--danger-6))', UNDER_REVIEWED: 'rgb(var(--link-6))', RE_REVIEWED: 'rgb(var(--warning-6))', UN_REVIEWED: 'var(--color-text-input-border)',
};

export const TagsInput = ({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) => {
  const translate = useTranslate();
  return <Select mode="multiple" allowCreate value={value} onChange={onChange} placeholder={translate('qa.tagsPlaceholder')} maxTagCount={6} />;
};
