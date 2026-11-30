import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Dropdown, Form, Input, Menu, Message, Modal, Select, Spin, Tooltip, Tree, TreeSelect,
} from '@arco-design/web-react';
import {
  IconClose, IconExpand, IconFolder, IconMore, IconPlus, IconPlusCircleFill, IconShrink,
} from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { MsCard, confirmDanger, useRun } from '../common.tsx';
import { del, post, put } from '../qa/qaCommon.tsx';
import {
  ApiRequest, MethodName, Protocol, RequestWorkbench, useProtocols, RunResult, emptyRequest, normalizeRequest, requestSummary, runRequest,
} from './apiCommon.tsx';

type ModuleRow = { id: number; name: string; parentId: number | null; pos: number };
type DebugRow = { id: number; name: string; moduleId: number | null; protocol: Protocol; method?: string; path?: string };
type DebugTab = {
  key: string; id?: number; name: string; moduleId: number | null; protocol: Protocol; request: ApiRequest; dirty: boolean; result: RunResult | null; sending: boolean;
};

let seq = 0;
const newKey = () => `t${Date.now()}-${++seq}`;
const UNPLANNED = 'm-0';

/** Ask for a name in a small dialog. */
const usePrompt = (run: ReturnType<typeof useRun>, onDone?: () => void) => (title: string, initial: string, onOk: (name: string) => Promise<any>) => {
  let value = initial;
  Modal.confirm({
    title, icon: null,
    content: <Input autoFocus defaultValue={initial} maxLength={100} onChange={(v) => { value = v; }} />,
    onOk: async () => { if (!value.trim()) throw new Error('empty'); const ok = await run(() => onOk(value.trim())); if (!ok) throw new Error('failed'); onDone?.(); },
  });
};

/**
 * Left panel (baseline "接口调试"): search + New request, "All requests (n)" with expand / new folder,
 * then the folder tree — "Unplanned request" first (requests without a folder), folders with their request counts, requests as leaves.
 */
const DebugSide = ({ modules, items, onOpen, onNew, canAdd, editable, run, onChanged, activeId }: {
  modules: ModuleRow[] | null; items: DebugRow[]; onOpen: (row: DebugRow) => void; onNew: () => void; canAdd: boolean; editable: boolean;
  run: ReturnType<typeof useRun>; onChanged: () => void; activeId?: number;
}) => {
  const translate = useTranslate();
  const prompt = usePrompt(run, onChanged);
  const [keyword, setKeyword] = useState('');
  const [expanded, setExpanded] = useState<string[] | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const k = keyword.trim().toLowerCase();
  const { treeData, folderKeys } = useMemo(() => {
    const list = modules || [];
    const itemMatches = (r: DebugRow) => !k || r.name.toLowerCase().includes(k) || (r.path || '').toLowerCase().includes(k);
    const totals: Record<number, number> = {};
    const childrenOf = (pid: number | null) => list.filter((m) => m.parentId === pid).sort((a, b) => a.pos - b.pos || a.id - b.id);
    const total = (m: ModuleRow): number => {
      const t = items.filter((r) => r.moduleId === m.id).length + childrenOf(m.id).reduce((s, c) => s + total(c), 0);
      totals[m.id] = t; return t;
    };
    childrenOf(null).forEach(total);
    const leaves = (mid: number | null) => items.filter((r) => r.moduleId === mid && itemMatches(r))
      .map((r) => ({ key: `r-${r.id}`, title: r.name, isLeaf: true, raw: r }));
    const folders = (pid: number | null): any[] => childrenOf(pid)
      .map((m) => ({ key: `m-${m.id}`, title: m.name, folder: m, count: totals[m.id] ?? 0, children: [...folders(m.id), ...leaves(m.id)] }))
      .filter((n) => !k || n.title.toLowerCase().includes(k) || n.children.length > 0);
    const unplanned = { key: UNPLANNED, title: translate('apiTest.debug.unplanned'), count: items.filter((r) => r.moduleId == null).length, children: leaves(null), virtual: true };
    const data = [unplanned, ...folders(null)];
    return { treeData: data, folderKeys: [UNPLANNED, ...list.map((m) => `m-${m.id}`)] };
  }, [modules, items, k, translate]);

  const expandedKeys = expanded ?? folderKeys;
  const allExpanded = folderKeys.every((x) => expandedKeys.includes(x));

  const folderMenu = (m: ModuleRow) => (
    <Menu onClickMenuItem={(key, e) => {
      e.stopPropagation();
      if (key === 'rename') prompt(translate('qa.module.rename'), m.name, (name) => put(`/api-debug-modules/${m.id}`, { name }));
      if (key === 'delete') confirmDanger(translate('qa.module.deleteConfirm', { name: m.name }), translate('apiTest.debug.deleteFolderHint'), translate('common.delete'),
        () => run(() => del(`/api-debug-modules/${m.id}`), 'common.deleted').then(onChanged));
    }}>
      <Menu.Item key="rename">{translate('qa.module.rename')}</Menu.Item>
      <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>
    </Menu>
  );
  const itemMenu = (r: DebugRow) => (
    <Menu onClickMenuItem={(key, e) => {
      e.stopPropagation();
      if (key === 'delete') confirmDanger(translate('apiTest.debug.deleteConfirm', { name: r.name }), '', translate('common.delete'),
        () => run(() => del(`/api-debug/${r.id}`), 'common.deleted').then(onChanged));
    }}>
      <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>
    </Menu>
  );
  const selectedKeys = activeId ? [`r-${activeId}`] : selectedFolder ? [selectedFolder] : [];

  return (
    <div className="ms-debug-side" data-testid="debug-side">
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <Input allowClear placeholder={translate('apiTest.debug.searchTip')} value={keyword} onChange={setKeyword} style={{ flex: 1, minWidth: 0 }} />
        {canAdd && <Button type="primary" onClick={onNew} data-testid="debug-new">{translate('apiTest.newRequest')}</Button>}
      </div>
      <div className="ms-tree-all" style={{ cursor: 'default' }} data-testid="debug-all">
        <span className="ms-tree-all-name">
          <IconFolder className="ms-tree-all-icon" />
          <span>{translate('apiTest.debug.allRequest')}</span>
          <span className="ms-tree-all-count">({items.length})</span>
        </span>
        <span style={{ display: 'inline-flex', gap: 2 }}>
          <Tooltip content={translate(allExpanded ? 'qa.module.collapseAll' : 'qa.module.expandAll')} mini>
            <Button size="mini" type="text" aria-label="expand-all" icon={allExpanded ? <IconShrink /> : <IconExpand />}
              onClick={() => setExpanded(allExpanded ? [] : folderKeys)} />
          </Tooltip>
          {canAdd && (
            <Tooltip content={translate('apiTest.debug.newFolder')} mini>
              <Button size="mini" type="text" aria-label="new-folder" icon={<IconPlusCircleFill style={{ fontSize: 18, color: 'rgb(var(--primary-6))' }} />}
                onClick={() => prompt(translate('apiTest.debug.newFolder'), '', (name) => post('/api-debug-modules', { name }))} />
            </Tooltip>
          )}
        </span>
      </div>
      <div style={{ flex: 1, overflow: 'auto', marginTop: 4 }} className="ms-module-tree">
        {modules === null ? <Spin style={{ display: 'block', margin: 24 }} /> : (
          <Tree treeData={treeData} blockNode expandedKeys={k ? folderKeys : expandedKeys} onExpand={(keys) => setExpanded(keys as string[])} selectedKeys={selectedKeys}
            onSelect={(_keys, extra: any) => {
              const ref = extra.node.props.dataRef;
              if (ref.raw) { setSelectedFolder(null); onOpen(ref.raw); return; }
              setSelectedFolder(ref.key);
            }}
            renderTitle={(node: any) => {
              const raw: DebugRow | undefined = node.dataRef.raw;
              return raw
                ? <span className="ms-debug-leaf"><MethodName protocol={raw.protocol} method={raw.method} /><span className="ms-ellipsis">{raw.name}</span></span>
                : <span className="ms-ellipsis">{node.title}</span>;
            }}
            renderExtra={(node: any) => {
              const ref = node.dataRef;
              return (
                <span className="ms-debug-extra">
                  {!ref.raw && <span className="ms-tree-count">{ref.count}</span>}
                  {editable && ref.folder && (
                    <Tooltip content={translate('qa.module.addChild')} mini>
                      <Button size="mini" type="text" icon={<IconPlus />} className="ms-tree-more" aria-label="add-child"
                        onClick={(e) => { e.stopPropagation(); prompt(translate('qa.module.addChild'), '', (name) => post('/api-debug-modules', { name, parentId: ref.folder.id })); }} />
                    </Tooltip>
                  )}
                  {editable && (ref.folder || ref.raw) && (
                    <Dropdown droplist={ref.raw ? itemMenu(ref.raw) : folderMenu(ref.folder)} trigger="click" position="br">
                      <Button size="mini" type="text" icon={<IconMore />} className="ms-tree-more" onClick={(e) => e.stopPropagation()} />
                    </Dropdown>
                  )}
                </span>
              );
            }} />
        )}
      </div>
    </div>
  );
};

/** Request tabs (baseline editable tab bar): method + name, unsaved dot, close; then "+" and "more". */
const RequestTabBar = ({ tabs, active, onActive, onClose, onAdd, onCloseMany, canAdd }: {
  tabs: DebugTab[]; active: string; onActive: (k: string) => void; onClose: (k: string) => void; onAdd: () => void;
  onCloseMany: (keys: string[]) => void; canAdd: boolean;
}) => {
  const translate = useTranslate();
  return (
    <div className="ms-req-tabbar" data-testid="debug-tabs">
      <div className="ms-req-tabs">
        {tabs.map((t) => {
          const s = requestSummary(t.protocol, t.request);
          return (
            <div key={t.key} className={`ms-req-tab${t.key === active ? ' ms-req-tab-active' : ''}`} onClick={() => onActive(t.key)} title={t.name}>
              <MethodName protocol={t.protocol} method={s.method} style={{ marginRight: 4 }} />
              <span className="ms-ellipsis" style={{ maxWidth: 144 }}>{t.name}</span>
              {t.dirty && <span className="ms-req-tab-dot" />}
              <IconClose className="ms-req-tab-close" onClick={(e) => { e.stopPropagation(); onClose(t.key); }} />
            </div>
          );
        })}
      </div>
      {canAdd && <Button size="small" type="text" className="ms-req-tab-btn" icon={<IconPlus />} aria-label="add-tab" onClick={onAdd} />}
      <Dropdown trigger="click" position="br" droplist={(
        <Menu onClickMenuItem={(key) => onCloseMany(key === 'all' ? tabs.map((t) => t.key) : tabs.filter((t) => t.key !== active).map((t) => t.key))}>
          <Menu.Item key="all">{translate('apiTest.debug.closeAll')}</Menu.Item>
          <Menu.Item key="others">{translate('apiTest.debug.closeOthers')}</Menu.Item>
        </Menu>
      )}>
        <Button size="small" type="text" className="ms-req-tab-btn" icon={<IconMore />} aria-label="tab-more" />
      </Dropdown>
    </div>
  );
};

export const ApiDebugPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const protocols = useProtocols();
  const [modules, setModules] = useState<ModuleRow[] | null>(null);
  const [items, setItems] = useState<DebugRow[]>([]);
  const [tabs, setTabs] = useState<DebugTab[]>([]);
  const [active, setActive] = useState<string>('');
  const [saving, setSaving] = useState<DebugTab | null>(null);
  const canAdd = tenant.can('api.debug:add');
  const canEdit = tenant.can('api.debug:update');
  const canRun = tenant.can('api.debug:execute');

  const load = useCallback(async () => {
    try {
      const [tree, list] = await Promise.all([
        projectFetch<{ nodes: ModuleRow[] }>('/api-debug-modules/tree'),
        projectFetch<DebugRow[]>('/api-debug'),
      ]);
      setModules(tree.nodes); setItems(list);
    } catch (e: any) { Message.error(e.message); setModules([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = useRun(load);

  const patch = (key: string, p: Partial<DebugTab>) => setTabs((ts) => ts.map((t) => (t.key === key ? { ...t, ...p } : t)));
  const addTab = (tab: DebugTab) => { setTabs((ts) => [...ts, tab]); setActive(tab.key); };
  const create = (protocol: Protocol = 'HTTP') => addTab({
    key: newKey(), name: translate('apiTest.debug.untitled'), moduleId: null, protocol, request: emptyRequest(protocol), dirty: false, result: null, sending: false,
  });
  // always keep one request open (baseline: at least one tab)
  useEffect(() => { if (modules && tabs.length === 0) create('HTTP'); }, [modules, tabs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (row: DebugRow) => {
    const existing = tabs.find((t) => t.id === row.id);
    if (existing) { setActive(existing.key); return; }
    try {
      const d = await projectFetch<any>(`/api-debug/${row.id}`);
      addTab({ key: newKey(), id: d.id, name: d.name, moduleId: d.moduleId, protocol: d.protocol, request: normalizeRequest(d.protocol, d.request), dirty: false, result: null, sending: false });
    } catch (e: any) { Message.error(e.message); }
  };

  const closeMany = (keys: string[]) => {
    const doClose = () => setTabs((ts) => {
      const next = ts.filter((x) => !keys.includes(x.key));
      if (keys.includes(active)) setActive(next[next.length - 1]?.key || '');
      return next;
    });
    if (tabs.some((t) => keys.includes(t.key) && t.dirty)) Modal.confirm({ title: translate('apiTest.debug.closeUnsaved'), onOk: doClose });
    else doClose();
  };

  const send = async (t: DebugTab) => {
    patch(t.key, { sending: true });
    try { patch(t.key, { result: await runRequest(t.protocol, t.request), sending: false }); } catch (e: any) { Message.error(e.message); patch(t.key, { sending: false }); }
  };

  const save = async (t: DebugTab, name?: string, moduleId?: number | null) => {
    const body = { name: name ?? t.name, moduleId: moduleId === undefined ? t.moduleId : moduleId, protocol: t.protocol, request: t.request };
    const ok = await run(async () => {
      if (t.id) { await put(`/api-debug/${t.id}`, body); patch(t.key, { dirty: false, name: body.name, moduleId: body.moduleId }); } else {
        const r = await post('/api-debug', body);
        patch(t.key, { id: r.id, dirty: false, name: body.name, moduleId: body.moduleId ?? null });
      }
    }, 'common.saved');
    return ok;
  };

  const moduleTree = useMemo(() => {
    const build = (pid: number | null): any[] => (modules || []).filter((m) => m.parentId === pid).map((m) => ({ key: m.id, title: m.name, children: build(m.id) }));
    return build(null);
  }, [modules]);
  const current = tabs.find((t) => t.key === active);
  const canSave = (t?: DebugTab) => !!t && (t.id ? canEdit : canAdd);
  const startSave = (t: DebugTab) => (t.id ? save(t) : setSaving(t));

  // Ctrl+S / ⌘+S saves the current request
  const saveRef = useRef<() => void>(() => {});
  saveRef.current = () => { if (current && canSave(current)) startSave(current); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveRef.current(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        <div className="ms-split-left" style={{ width: 300, padding: '12px 16px', display: 'flex', flexDirection: 'column' }}>
          <DebugSide modules={modules} items={items} onOpen={open} onNew={() => create('HTTP')} canAdd={canAdd} editable={canEdit} run={run} onChanged={load} activeId={current?.id} />
        </div>
        <div className="ms-split-right" style={{ minWidth: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          <RequestTabBar tabs={tabs} active={active} onActive={setActive} onClose={(k) => closeMany([k])} onCloseMany={closeMany} onAdd={() => create('HTTP')} canAdd={canAdd} />
          {current && (
            <div key={current.key} className="ms-debug-body">
              <RequestWorkbench protocol={current.protocol} value={current.request} result={current.result} sending={current.sending}
                onChange={(v) => patch(current.key, { request: v, dirty: true })}
                onSend={canRun ? () => send(current) : undefined}
                protocolSelect={(
                  <Tooltip content={current.id ? translate('apiTest.debug.protocolLocked') : undefined}>
                    <Select value={current.protocol} disabled={!!current.id} style={{ width: 110, flex: 'none' }} data-testid="request-protocol"
                      onChange={(p: Protocol) => patch(current.key, { protocol: p, request: emptyRequest(p), result: null, dirty: false })}>
                      {protocols.map((p) => <Select.Option key={p.protocol} value={p.protocol}>{p.protocol}</Select.Option>)}
                    </Select>
                  </Tooltip>
                )}
                actions={canSave(current) && (
                  <Button className="ms-btn-outline-secondary" onClick={() => startSave(current)} data-testid="request-save">{translate('apiTest.saveShortcut')}</Button>
                )} />
            </div>
          )}
        </div>
      </div>
      {saving && <SaveDebugModal tab={saving} moduleTree={moduleTree} onClose={() => setSaving(null)} onSave={async (name, moduleId) => { if (await save(saving, name, moduleId)) { setSaving(null); load(); } }} />}
    </MsCard>
  );
};

const SaveDebugModal = ({ tab, moduleTree, onClose, onSave }: { tab: DebugTab; moduleTree: any[]; onClose: () => void; onSave: (name: string, moduleId: number | null) => void }) => {
  const translate = useTranslate();
  const [name, setName] = useState(tab.name === translate('apiTest.debug.untitled') ? requestSummary(tab.protocol, tab.request).path || '' : tab.name);
  const [moduleId, setModuleId] = useState<number | undefined>(tab.moduleId ?? undefined);
  return (
    <Modal visible title={translate('apiTest.debug.saveTitle')} onCancel={onClose} okButtonProps={{ disabled: !name.trim() }} onOk={() => onSave(name.trim(), moduleId ?? null)}>
      <Form layout="vertical">
        <Form.Item label={translate('apiTest.name')} required><Input autoFocus maxLength={255} value={name} onChange={setName} /></Form.Item>
        <Form.Item label={translate('apiTest.debug.folder')}>
          <TreeSelect allowClear treeData={moduleTree} value={moduleId} onChange={setModuleId} placeholder={translate('apiTest.debug.rootFolder')} />
        </Form.Item>
      </Form>
    </Modal>
  );
};
