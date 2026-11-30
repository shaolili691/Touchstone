import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Button, Divider, Dropdown, Menu, Popover, Slider, Tooltip } from '@arco-design/web-react';
import {
  IconAlignLeft, IconCommand, IconDelete, IconDragArrow, IconFullscreen, IconFullscreenExit, IconLocation, IconOriginalSize, IconRight, IconSubscribeAdd,
  IconUnorderedList,
} from '@arco-design/web-react/icon';

/**
 * Mind-map viewer / editor laid out to the right, styled after the baseline minder:
 * the root is a filled topic, every topic carries type tags ("Module", "Case", …), collapsed topics show ⊕ where the line
 * enters them, the selected topic gets a floating menu, the top-right panel has expand level / full screen / save and the
 * bottom-left navigator has zoom, drag mode, fit, back to the root and the shortcut list.
 * Editing: double-click or F2 to edit, Tab = child, Enter = sibling, Delete = remove, arrows to move, Ctrl+Z = undo,
 * Ctrl+S = save, "/" = expand / collapse, Ctrl+Enter = enter the topic; drag a topic onto another to re-parent it.
 */
export type Topic = { id: string; title: string; children: Topic[]; collapsed?: boolean };
export type TopicTag = { text: string; color?: string; bg?: string };
export type TopicStyle = {
  kind?: 'root' | 'module' | 'case' | 'field';
  /** Text shown instead of the raw title (e.g. without the "case-P2:" prefix). */
  label?: string;
  /** Raw prefix kept when the label is edited ("case-P2:" + new label). */
  prefix?: string;
  tags?: TopicTag[];
  priority?: string;
  /** Shown as a link (e.g. "More cases…"). */
  link?: boolean;
  /** Cannot be renamed, deleted, moved or get children (placeholder topics). */
  locked?: boolean;
  /** Cannot be renamed, deleted or moved, but can get children (e.g. the fixed branches of a test plan). */
  fixed?: boolean;
};
export type InsertOption = { key: string; label: string; title: string };
export type MindMapHelpers = { apply: (fn: (t: Topic) => Topic) => void; addChild: (title: string) => void; select: (id: string | null) => void };

let seq = 0;
export const newId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;
export const topic = (title: string, children: Topic[] = []): Topic => ({ id: newId(), title, children });

// ---------------- tree helpers (immutable) ----------------

export const mapTree = (t: Topic, fn: (t: Topic) => Topic): Topic => fn({ ...t, children: t.children.map((c) => mapTree(c, fn)) });
const findPath = (t: Topic, id: string, path: Topic[] = []): Topic[] | null => {
  if (t.id === id) return [...path, t];
  for (const c of t.children) { const p = findPath(c, id, [...path, t]); if (p) return p; }
  return null;
};
const updateNode = (root: Topic, id: string, fn: (t: Topic) => Topic): Topic => mapTree(root, (t) => (t.id === id ? fn(t) : t));
const removeNode = (root: Topic, id: string): Topic => mapTree(root, (t) => ({ ...t, children: t.children.filter((c) => c.id !== id) }));
const contains = (t: Topic, id: string): boolean => t.id === id || t.children.some((c) => contains(c, id));
export const countTopics = (t: Topic): number => 1 + t.children.reduce((s, c) => s + countTopics(c), 0);
/** Expand down to `level` (1 = only the root's children visible); 0 = everything. */
export const expandToLevel = (root: Topic, level: number): Topic => {
  const walk = (t: Topic, depth: number): Topic => ({
    ...t, collapsed: level > 0 && depth >= level && t.children.length > 0, children: t.children.map((c) => walk(c, depth + 1)),
  });
  return walk(root, 0);
};

// ---------------- layout ----------------

const FONT = '14px "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif';
const MAX_TEXT = 320, LINE_H = 22, TAG_GAP = 8, PRIORITY_W = 26;
/** Per-kind metrics (baseline minder: big root, roomy first level, compact case details). */
const METRICS: Record<string, { font: number; padX: number; padY: number }> = {
  root: { font: 18, padX: 26, padY: 14 }, module: { font: 15, padX: 20, padY: 7 }, case: { font: 14, padX: 16, padY: 6 }, field: { font: 13, padX: 8, padY: 4 },
};
/** Horizontal gap after a topic and vertical gap between its children, by the parent's depth. */
const gapX = (depth: number) => (depth === 0 ? 112 : 64);
const gapY = (depth: number) => (depth === 0 ? 36 : 14);
let canvas: HTMLCanvasElement | null = null;
const measure = (text: string, font = FONT) => {
  if (!canvas) canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  return ctx.measureText(text || ' ').width;
};
const tagWidth = (t: TopicTag) => measure(t.text, '13px "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif') + 18; // .ms-minder-tag padding 2 × 8px + rounding

type Box = { t: Topic; s: TopicStyle; x: number; y: number; w: number; h: number; depth: number; parent?: Box };

const layout = (root: Topic, styleOf: (t: Topic, depth: number) => TopicStyle) => {
  const sizes = new Map<string, { w: number; h: number; sub: number; s: TopicStyle }>();
  const size = (t: Topic, depth: number): number => {
    const s = styleOf(t, depth);
    const label = s.label ?? t.title;
    const m = METRICS[s.kind || 'module'] || METRICS.module;
    const textW = measure(label) * (m.font / 14);
    const extra = (s.tags || []).reduce((sum, tg) => sum + tagWidth(tg) + TAG_GAP, 0) + (s.priority ? PRIORITY_W : 0);
    const shownText = Math.min(textW, MAX_TEXT);
    const w = Math.max(shownText + extra + m.padX * 2 + 6, 56);
    const lines = Math.max(1, Math.ceil(textW / MAX_TEXT));
    const h = lines * Math.max(LINE_H, m.font + 8) + m.padY * 2 + 2;
    const kids = t.collapsed ? [] : t.children;
    const childSum = kids.reduce((sum, c) => sum + size(c, depth + 1), 0) + Math.max(0, kids.length - 1) * gapY(depth);
    const sub = Math.max(h, childSum);
    sizes.set(t.id, { w, h, sub, s });
    return sub;
  };
  size(root, 0);
  const boxes: Box[] = [];
  let maxX = 0;
  const place = (t: Topic, x: number, top: number, depth: number, parent?: Box) => {
    const z = sizes.get(t.id)!;
    const box: Box = { t, s: z.s, x, y: top + (z.sub - z.h) / 2, w: z.w, h: z.h, depth, parent };
    boxes.push(box);
    maxX = Math.max(maxX, x + z.w);
    if (t.collapsed) return;
    const childSum = t.children.reduce((sum, c) => sum + sizes.get(c.id)!.sub, 0) + Math.max(0, t.children.length - 1) * gapY(depth);
    let y = top + (z.sub - childSum) / 2;
    t.children.forEach((c) => { place(c, x + z.w + gapX(depth), y, depth + 1, box); y += sizes.get(c.id)!.sub + gapY(depth); });
  };
  place(root, 40, 40, 0);
  return { boxes, width: maxX + 80, height: sizes.get(root.id)!.sub + 80 };
};

const PRIORITY_COLORS: Record<string, string> = { P0: 'rgb(var(--danger-6))', P1: 'rgb(var(--orangered-5))', P2: 'rgb(var(--link-6))', P3: 'rgb(var(--gray-6))' };

// ---------------- component ----------------

export const MindMap = ({
  root: rootProp, onChange, readOnly, height = 560, decorate, selectedId, onSelect, childOptions, siblingOptions, nodeMenuExtra, onSave, saving, dirty,
  rootTitle, headerExtra, crumbs, canDrop,
}: {
  root: Topic; onChange?: (root: Topic) => void; readOnly?: boolean; height?: number | string;
  decorate?: (t: Topic, depth: number) => TopicStyle;
  selectedId?: string | null; onSelect?: (id: string | null, t: Topic | null) => void;
  /** Types offered by "insert child" / "insert sibling" in the node menu (Tab / Enter use the first one). */
  childOptions?: (t: Topic, depth: number) => InsertOption[]; siblingOptions?: (t: Topic, depth: number) => InsertOption[];
  /** Extra buttons in the selected topic's floating menu (priority, review, details …). */
  nodeMenuExtra?: (t: Topic, depth: number, h: MindMapHelpers) => React.ReactNode;
  onSave?: () => void; saving?: boolean; dirty?: boolean;
  /** Shown as the first breadcrumb when a topic has been entered. */
  rootTitle?: string;
  /** Breadcrumb items before the root (e.g. "All cases" > parent modules of the module shown). */
  crumbs?: { label: string; onClick?: () => void }[];
  /** Rendered in the top-right panel before the standard buttons. */
  headerExtra?: React.ReactNode;
  /** Whether a dragged topic may be dropped onto (become a child of) the target topic. */
  canDrop?: (dragged: Topic, target: Topic) => boolean;
}) => {
  const translate = useTranslate();
  // read-only maps keep their own copy so topics can still be collapsed / expanded
  const [local, setLocal] = useState(rootProp);
  useEffect(() => { setLocal(rootProp); }, [rootProp]);
  const editable = !readOnly && !!onChange;
  const root = editable ? rootProp : local;
  const setTree = (t: Topic) => (editable ? onChange!(t) : setLocal(t));
  const outer = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(selectedId ?? null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hand, setHand] = useState(false);
  const [full, setFull] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; over?: string | null; moved: boolean } | null>(null);
  const history = useRef<Topic[]>([]);
  const panState = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const style = useCallback((t: Topic, depth: number): TopicStyle => {
    const d = decorate?.(t, depth) || {};
    return { ...d, kind: depth === 0 && t.id === root.id ? 'root' : d.kind || 'module' };
  }, [decorate, root.id]);
  const focusPath = useMemo(() => (focusId ? findPath(root, focusId) : null), [root, focusId]);
  const viewRoot = focusPath ? focusPath[focusPath.length - 1] : root;
  const { boxes, width, height: treeH } = useMemo(() => layout(viewRoot, (t, depth) => style(t, depth + (focusPath ? focusPath.length - 1 : 0))), [viewRoot, style, focusPath]);
  const selectedBox = sel ? boxes.find((b) => b.t.id === sel) || null : null;

  useEffect(() => { if (selectedId !== undefined) setSel(selectedId); }, [selectedId]);
  const select = useCallback((id: string | null) => {
    setSel(id);
    onSelect?.(id, id ? findPath(root, id)?.slice(-1)[0] || null : null);
  }, [onSelect, root]);

  const commit = useCallback((next: Topic) => {
    if (!editable) return;
    history.current = [...history.current.slice(-49), root];
    onChange!(next);
  }, [editable, onChange, root]);

  const apply = (fn: (t: Topic) => Topic) => { if (sel) commit(updateNode(root, sel, fn)); };
  const styleById = (id: string) => { const b = boxes.find((x) => x.t.id === id); return b?.s; };
  const startEdit = (id: string) => {
    if (!editable) return;
    const n = findPath(root, id)?.slice(-1)[0]; if (!n) return;
    const s = styleById(id);
    if (s?.locked || s?.fixed) return;
    finished.current = null; setEditing(id); setDraft(s?.label ?? n.title);
  };
  // naming a topic right after inserting it is part of the same undo step
  const justInserted = useRef<string | null>(null);
  // Enter finishes the edit and the textarea's blur on unmount must not finish it a second time
  const finished = useRef<string | null>(null);
  const finishEdit = (save: boolean) => {
    if (!editing || finished.current === editing) return;
    finished.current = editing;
    const text = draft.trim();
    const node = findPath(root, editing)?.slice(-1)[0];
    if (save && text && node) {
      const s = styleById(editing);
      const title = s?.prefix !== undefined ? `${s.prefix}${text}` : text;
      if (title !== node.title) {
        const merge = justInserted.current === editing;
        (merge ? onChange! : commit)(updateNode(root, editing, (t) => ({ ...t, title })));
      }
    }
    justInserted.current = null;
    setEditing(null);
    wrap.current?.focus();
  };
  const addChild = (title = '') => {
    if (!sel || !editable) return;
    const n = topic(title || translate('qa.minder.newTopic'));
    commit(updateNode(root, sel, (t) => ({ ...t, collapsed: false, children: [...t.children, n] })));
    select(n.id);
    // new topics open for typing right away (the type prefix stays)
    justInserted.current = n.id;
    setTimeout(() => { finished.current = null; setEditing(n.id); setDraft(''); }, 0);
  };
  const addSibling = (title = '') => {
    if (!sel || !editable) return;
    const path = findPath(root, sel);
    if (!path || path.length < 2) { addChild(title); return; }
    const parent = path[path.length - 2];
    const n = topic(title || translate('qa.minder.newTopic'));
    commit(updateNode(root, parent.id, (t) => {
      const i = t.children.findIndex((c) => c.id === sel);
      const children = [...t.children]; children.splice(i + 1, 0, n);
      return { ...t, children };
    }));
    select(n.id);
    justInserted.current = n.id;
    setTimeout(() => { finished.current = null; setEditing(n.id); setDraft(''); }, 0);
  };
  const remove = () => {
    if (!sel || !editable || sel === root.id || styleById(sel)?.locked || styleById(sel)?.fixed) return;
    const path = findPath(root, sel);
    if (focusId && path?.some((p) => p.id === focusId) && sel === focusId) setFocusId(null);
    commit(removeNode(root, sel));
    select(path && path.length > 1 ? path[path.length - 2].id : null);
  };
  const undo = () => { const prev = history.current.pop(); if (prev && onChange) onChange(prev); };
  // keep the toggled topic where it is on screen while the tree re-lays out around it
  const anchor = useRef<{ id: string; x: number; y: number } | null>(null);
  const pin = (id: string) => { const b = boxes.find((x) => x.t.id === id); if (b) anchor.current = { id, x: b.x, y: b.y }; };
  const toggle = (id: string) => { pin(id); setTree(updateNode(root, id, (t) => ({ ...t, collapsed: !t.collapsed }))); };
  const setLevel = (level: number) => pin(viewRoot.id) || setTree(updateNode(root, viewRoot.id, (t) => expandToLevel(t, level)));

  const fit = useCallback(() => {
    const el = wrap.current; if (!el) return;
    const z = Math.min(1, (el.clientWidth - 40) / width, (el.clientHeight - 40) / treeH);
    const zz = Math.max(0.3, +z.toFixed(2));
    setZoom(zz); setPan({ x: Math.max(0, (el.clientWidth - width * zz) / 2), y: Math.max(0, (el.clientHeight - treeH * zz) / 2) });
  }, [width, treeH]);
  // back to the root: root at the left, vertically centred, 100%
  const locate = useCallback(() => {
    const el = wrap.current; const rb = boxes[0]; if (!el || !rb) return;
    setZoom(1); setPan({ x: 40 - rb.x + 40, y: el.clientHeight / 2 - (rb.y + rb.h / 2) });
  }, [boxes]);
  useLayoutEffect(() => { locate(); }, [viewRoot.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const a = anchor.current; if (!a) return;
    anchor.current = null;
    const b = boxes.find((x) => x.t.id === a.id);
    if (b) setPan((p) => ({ x: p.x - (b.x - a.x) * zoom, y: p.y - (b.y - a.y) * zoom }));
  }, [boxes]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === outer.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else outer.current?.requestFullscreen?.().catch(() => {});
  };
  const enter = (id: string) => {
    const n = findPath(root, id)?.slice(-1)[0]; if (!n) return;
    if (n.collapsed) setTree(updateNode(root, id, (t) => ({ ...t, collapsed: false })));
    setFocusId(id === root.id ? null : id);
  };

  const firstChildOpt = (t: Topic, depth: number) => childOptions?.(t, depth)?.[0]?.title;
  const firstSiblingOpt = (t: Topic, depth: number) => siblingOptions?.(t, depth)?.[0]?.title;
  const onKey = (e: React.KeyboardEvent) => {
    if (editing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (onSave && editable) onSave(); return; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (!sel) return;
    const path = findPath(root, sel); if (!path) return;
    const node = path[path.length - 1]; const parent = path[path.length - 2];
    const depth = path.length - 1;
    if (mod && e.key === 'Enter') { e.preventDefault(); enter(sel); return; }
    switch (e.key) {
      case 'Tab': e.preventDefault(); if (editable && (!childOptions || firstChildOpt(node, depth) !== undefined)) addChild(firstChildOpt(node, depth)); break;
      case 'Enter': e.preventDefault(); if (editable && (!siblingOptions || firstSiblingOpt(node, depth) !== undefined)) addSibling(firstSiblingOpt(node, depth)); break;
      case 'Delete': case 'Backspace': e.preventDefault(); remove(); break;
      case 'F2': case ' ': e.preventDefault(); startEdit(sel); break;
      case '/': e.preventDefault(); if (node.children.length) toggle(sel); break;
      case 'ArrowLeft': if (parent) select(parent.id); break;
      case 'ArrowRight': if (node.children.length && !node.collapsed) select(node.children[0].id); break;
      case 'ArrowUp': case 'ArrowDown': {
        if (!parent) break;
        const i = parent.children.findIndex((c) => c.id === sel);
        const j = e.key === 'ArrowUp' ? i - 1 : i + 1;
        if (parent.children[j]) select(parent.children[j].id);
        e.preventDefault(); break;
      }
      default:
    }
  };

  // drag a topic onto another to re-parent; drag the background (or anything in drag mode) to pan
  const onMouseMove = (e: React.MouseEvent) => {
    if (panState.current) {
      const p = panState.current;
      setPan({ x: p.px + e.clientX - p.x, y: p.py + e.clientY - p.y });
      return;
    }
    if (drag) {
      const moved = drag.moved || Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 6;
      const target = (e.target as HTMLElement).closest('[data-topic]')?.getAttribute('data-topic') || null;
      setDrag({ ...drag, moved, over: target });
    }
  };
  const onMouseUp = () => {
    panState.current = null;
    if (drag?.moved && drag.over && drag.over !== drag.id && editable) {
      const dragged = findPath(root, drag.id)?.slice(-1)[0];
      if (dragged && !contains(dragged, drag.over)) {
        const without = removeNode(root, drag.id);
        const target = findPath(root, drag.over)?.slice(-1)[0];
        if (!styleById(drag.over)?.locked && target && (!canDrop || canDrop(dragged, target))) commit(updateNode(without, drag.over, (t) => ({ ...t, collapsed: false, children: [...t.children, dragged] })));
      }
    }
    setDrag(null);
  };

  const nodeStyle = (b: Box): React.CSSProperties => {
    const kind = b.s.kind;
    const m = METRICS[kind || 'module'] || METRICS.module;
    const base: React.CSSProperties = {
      position: 'absolute', left: b.x, top: b.y, width: b.w, minHeight: b.h, boxSizing: 'border-box', padding: `${m.padY}px ${m.padX}px`,
      borderRadius: 4, fontSize: m.font, lineHeight: `${Math.max(LINE_H, m.font + 8)}px`, wordBreak: 'break-word', cursor: hand ? 'grab' : 'pointer', userSelect: 'none',
      border: '1px solid transparent', display: 'flex', alignItems: 'center', gap: TAG_GAP, color: 'var(--color-text-1)',
    };
    if (kind === 'root') Object.assign(base, { background: 'rgb(var(--ms-minder-main))', color: '#fff', borderRadius: 6 });
    else if (kind === 'module') Object.assign(base, { background: 'rgb(var(--ms-minder-light))', borderColor: 'rgb(var(--ms-minder-main))' });
    else if (kind === 'case') Object.assign(base, { background: 'var(--color-bg-2)', borderColor: 'rgba(var(--ms-minder-main), 0.6)' });
    else Object.assign(base, { background: 'transparent', color: 'var(--color-text-2)' });
    if (b.s.link) Object.assign(base, { color: 'rgb(var(--primary-6))', borderStyle: 'dashed', borderColor: 'rgb(var(--ms-minder-main))', background: 'transparent' });
    if (sel === b.t.id) Object.assign(base, { boxShadow: '0 0 0 2px rgb(var(--primary-6))' });
    if (drag?.moved && drag.over === b.t.id && drag.id !== b.t.id) Object.assign(base, { boxShadow: '0 0 0 2px rgb(var(--success-6))' });
    if (drag?.moved && drag.id === b.t.id) base.opacity = 0.5;
    return base;
  };

  // connector: from the root's top / bottom centre (baseline style) or a topic's right side, into the child's left side
  const linkPath = (p: Box, b: Box) => {
    const x2 = b.x - 8, y2 = b.y + b.h / 2;
    const cy = b.y + b.h / 2;
    let x1 = p.x + p.w, y1 = p.y + p.h / 2;
    // root: leave from the top / bottom edge at 3/4 of its width and bend towards the child (baseline minder)
    if (p.s.kind === 'root' && (cy < p.y || cy > p.y + p.h)) {
      x1 = p.x + p.w * 0.75; y1 = cy < p.y ? p.y : p.y + p.h;
      return `M${x1},${y1} C${x1 + (x2 - x1) * 0.35},${y2} ${x1 + (x2 - x1) * 0.6},${y2} ${x2},${y2}`;
    }
    const mx = (x1 + x2) / 2;
    return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
  };

  const iconBtn = (title: string, icon: React.ReactNode, onClick: () => void, active?: boolean, label?: string) => (
    <Tooltip content={title} mini>
      <Button size="small" type="text" icon={icon} onClick={onClick} aria-label={label || title} className={`ms-minder-icon-btn${active ? ' ms-minder-icon-btn-active' : ''}`} />
    </Tooltip>
  );

  const insertMenu = (opts: InsertOption[], onPick: (title: string) => void, title: string) => (
    <Menu onClickMenuItem={(k) => { const o = opts.find((x) => x.key === k); if (o) onPick(o.title); }}>
      <div className="ms-minder-menu-title">{title}</div>
      {opts.map((o) => <Menu.Item key={o.key}>{o.label}</Menu.Item>)}
    </Menu>
  );

  // floating menu above the selected topic
  const floatMenu = (() => {
    if (!selectedBox || editing) return null;
    const b = selectedBox;
    const depth = b.depth + (focusPath ? focusPath.length - 1 : 0);
    const kids = editable && !b.s.locked ? (childOptions ? childOptions(b.t, depth) : [{ key: 'topic', label: translate('qa.minder.newTopic'), title: '' }]) : [];
    const sibs = editable && b.s.kind !== 'root' && !b.s.locked && !b.s.fixed ? (siblingOptions ? siblingOptions(b.t, depth) : [{ key: 'topic', label: translate('qa.minder.newTopic'), title: '' }]) : [];
    const helpers: MindMapHelpers = { apply, addChild, select };
    const extra = nodeMenuExtra?.(b.t, depth, helpers);
    const canEnter = b.t.children.length > 0 && b.t.id !== viewRoot.id;
    const canDelete = editable && b.s.kind !== 'root' && !b.s.locked && !b.s.fixed;
    if (!kids.length && !sibs.length && !extra && !canEnter && !canDelete) return null;
    return (
      <div key={b.t.id} className="ms-minder-float-menu" style={{ left: pan.x + b.x * zoom, top: pan.y + b.y * zoom - 44 }} data-testid="minder-node-menu">
        {sibs.length > 0 && (
          <Dropdown trigger="click" droplist={insertMenu(sibs, (t) => addSibling(t), translate('qa.minder.addSibling'))}>
            <Tooltip content={translate('qa.minder.addSibling')} mini><Button size="small" type="text" icon={<IconAlignLeft />} aria-label="insert-sibling" className="ms-minder-icon-btn" /></Tooltip>
          </Dropdown>
        )}
        {kids.length > 0 && (
          <Dropdown trigger="click" droplist={insertMenu(kids, (t) => addChild(t), translate('qa.minder.addChild'))}>
            <Tooltip content={translate('qa.minder.addChild')} mini><Button size="small" type="text" icon={<IconSubscribeAdd />} aria-label="insert-child" className="ms-minder-icon-btn" /></Tooltip>
          </Dropdown>
        )}
        {extra}
        {canEnter && iconBtn(translate('qa.minder.enterNode'), <IconRight />, () => enter(b.t.id), false, 'enter-node')}
        {canDelete && iconBtn(translate('common.delete'), <IconDelete />, remove, false, 'delete-topic')}
      </div>
    );
  })();

  const shortcuts: [string, string][] = [
    [translate('qa.minder.keys.expand'), '/'],
    [translate('qa.minder.enterNode'), 'Ctrl + Enter'],
    ...(editable ? [
      [translate('qa.minder.addChild'), 'Tab'], [translate('qa.minder.addSibling'), 'Enter'], [translate('qa.minder.keys.edit'), 'F2'],
      [translate('common.delete'), 'Delete'], [translate('qa.minder.undo'), 'Ctrl + Z'], ...(onSave ? [[translate('common.save'), 'Ctrl + S']] : []),
    ] as [string, string][] : []),
  ];

  return (
    <div ref={outer} className="ms-minder" style={{ height: full ? '100vh' : height }} data-testid="mindmap-wrap">
      {(focusPath || (crumbs && crumbs.length > 0)) && (() => {
        const inner = (focusPath || [root]).map((p, i) => ({
          key: p.id, label: i === 0 ? rootTitle || p.title : (decorate?.(p, i)?.label ?? p.title), onClick: () => setFocusId(i === 0 ? null : p.id),
        }));
        const items = [...(crumbs || []).map((c, i) => ({ key: `outer-${i}`, ...c })), ...inner];
        return (
          <div className="ms-minder-crumbs" data-testid="minder-crumbs">
            {items.map((c, i) => (
              <React.Fragment key={c.key}>
                {i > 0 && <IconRight className="ms-minder-crumb-sep" />}
                {i < items.length - 1
                  ? <span className="ms-minder-crumb" role="link" tabIndex={0} onClick={c.onClick}>{c.label}</span>
                  : <span className="ms-minder-crumb-current">{c.label}</span>}
              </React.Fragment>
            ))}
          </div>
        );
      })()}
      <div className="ms-minder-header">
        {headerExtra}
        <Dropdown trigger="click" position="br" droplist={(
          <Menu onClickMenuItem={(k) => setLevel(Number(k))}>
            {[1, 2, 3].map((l) => <Menu.Item key={String(l)}>{translate('qa.minder.expandLevel', { level: l })}</Menu.Item>)}
            <Menu.Item key="0">{translate('qa.minder.expandAll')}</Menu.Item>
          </Menu>
        )}>
          <Tooltip content={translate('qa.minder.expandTo')} mini><Button size="small" type="text" icon={<IconUnorderedList />} aria-label="expand-level" className="ms-minder-icon-btn" /></Tooltip>
        </Dropdown>
        <Divider type="vertical" style={{ margin: '0 4px' }} />
        {iconBtn(translate(full ? 'qa.minder.exitFullscreen' : 'qa.minder.fullscreen'), full ? <IconFullscreenExit /> : <IconFullscreen />, toggleFull, false, 'fullscreen')}
        {onSave && editable && (
          <Button size="small" type="outline" loading={saving} onClick={onSave} style={{ marginLeft: 8 }} data-testid="minder-save">
            {translate('common.save')} (Ctrl + S){dirty ? ' *' : ''}
          </Button>
        )}
      </div>
      <div ref={wrap} tabIndex={0} onKeyDown={onKey} data-testid="mindmap" className="ms-minder-canvas"
        style={{ cursor: panState.current ? 'grabbing' : hand ? 'grab' : 'default' }}
        onMouseDown={(e) => {
          const target = e.target as HTMLElement;
          // ignore popups (portals bubble through React) and the floating menu
          if (!wrap.current?.contains(target) || target.closest('.ms-minder-float-menu')) return;
          if (hand || !target.closest('[data-topic]')) {
            panState.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
            if (!(e.target as HTMLElement).closest('[data-topic]')) select(null);
          }
        }}
        onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) { setZoom((z) => Math.min(2, Math.max(0.3, +(z - Math.sign(e.deltaY) * 0.1).toFixed(2)))); return; }
          setPan((p) => ({ x: p.x - (e.shiftKey ? e.deltaY : e.deltaX), y: p.y - (e.shiftKey ? 0 : e.deltaY) }));
        }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width, height: treeH, transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '0 0' }}>
          <svg width={width} height={treeH} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'visible' }}>
            {boxes.filter((b) => b.parent).map((b) => <path key={b.t.id} d={linkPath(b.parent!, b)} fill="none" stroke="rgb(var(--ms-minder-main))" strokeWidth={1.5} />)}
          </svg>
          {boxes.map((b) => {
            const label = b.s.label ?? b.t.title;
            return (
              <div key={b.t.id} data-topic={b.t.id} style={nodeStyle(b)} title={label}
                onMouseDown={(e) => {
                  if (e.button !== 0 || hand) return;
                  select(b.t.id); wrap.current?.focus();
                  if (editable && b.depth > 0 && !editing && !b.s.locked && !b.s.fixed) setDrag({ id: b.t.id, x: e.clientX, y: e.clientY, moved: false });
                }}
                onDoubleClick={(e) => { e.stopPropagation(); startEdit(b.t.id); }}>
                {b.s.priority && <span className="ms-minder-priority" style={{ background: PRIORITY_COLORS[b.s.priority] || PRIORITY_COLORS.P2 }}>{b.s.priority}</span>}
                {editing === b.t.id ? (
                  <textarea autoFocus value={draft} onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(n, n); }} onChange={(e) => setDraft(e.target.value)}
                    rows={Math.max(1, Math.ceil(measure(draft) / MAX_TEXT))} onBlur={() => finishEdit(true)} onMouseDown={(e) => e.stopPropagation()}
                    placeholder={translate('qa.minder.newTopic')}
                    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishEdit(true); } if (e.key === 'Escape') finishEdit(false); }}
                    style={{ flex: 1, minWidth: 80, border: 'none', outline: 'none', resize: 'none', font: 'inherit', background: 'transparent', color: 'inherit', padding: 0 }} />
                ) : <span style={{ flex: 1, minWidth: 0 }}>{label}</span>}
                {(b.s.tags || []).map((tg, i) => (
                  <span key={i} className="ms-minder-tag" style={{ background: tg.bg || 'rgb(var(--yellow-2))', color: tg.color || 'var(--color-text-1)' }}>{tg.text}</span>
                ))}
                {b.depth > 0 && (b.t.children.length > 0 ? (
                  <span role="button" aria-label="toggle" className="ms-minder-expander" title={b.t.collapsed ? String(b.t.children.length) : undefined}
                    onMouseDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); toggle(b.t.id); }}>
                    {b.t.collapsed ? '+' : '−'}
                  </span>
                ) : <span className="ms-minder-dot" />)}
              </div>
            );
          })}
        </div>
        {floatMenu}
      </div>
      <div className="ms-minder-navigator" data-testid="minder-navigator">
        <Slider style={{ width: 100, margin: '0 8px' }} min={30} max={200} value={Math.round(zoom * 100)} onChange={(v) => setZoom((v as number) / 100)}
          formatTooltip={(v) => `${v}%`} aria-label="zoom" />
        {iconBtn(translate('qa.minder.drag'), <IconDragArrow />, () => setHand((h) => !h), hand, 'drag-mode')}
        {iconBtn(translate('qa.minder.fit'), <IconOriginalSize />, fit, false, 'fit')}
        {iconBtn(translate('qa.minder.locateRoot'), <IconLocation />, locate, false, 'locate-root')}
        <Popover trigger="click" position="top" content={(
          <div style={{ minWidth: 220 }} data-testid="minder-shortcuts">
            <div style={{ fontWeight: 500, marginBottom: 8 }}>{translate('qa.minder.shortcuts')}</div>
            {shortcuts.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '3px 0' }}><span>{k}</span><span className="ms-minder-key">{v}</span></div>
            ))}
          </div>
        )}>
          <Tooltip content={translate('qa.minder.shortcuts')} mini><Button size="small" type="text" icon={<IconCommand />} aria-label="shortcuts" className="ms-minder-icon-btn" /></Tooltip>
        </Popover>
      </div>
    </div>
  );
};

export { findPath, updateNode };
