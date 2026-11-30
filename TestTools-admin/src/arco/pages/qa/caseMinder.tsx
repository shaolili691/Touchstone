import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocaleState, useTranslate } from 'react-admin';
import {
  Alert, Button, Checkbox, Dropdown, Menu, Message, Modal, Result, Space, Spin, Tooltip, Upload,
} from '@arco-design/web-react';
import { IconFile, IconMindMapping, IconQuestionCircle } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { confirmDanger } from '../common.tsx';
import { InsertOption, MindMap, Topic, TopicStyle, TopicTag, expandToLevel, mapTree } from './mindmap/MindMap.tsx';
import {
  ExportCase, ImportCase, KEYWORDS, caseNums, caseTopicKind, casesToTopic, downloadBlob, keywordsFor, readXmind, topicToCases, writeXmind,
} from './mindmap/xmind.ts';
import { TemplateFieldInfo, caseTemplateExcel, caseTemplateFileName, exportCasesExcel, parseCasesExcel } from './mindmap/excel.ts';
import { ModuleKey, post, qs } from './qaCommon.tsx';

type ExportData = { fields: string[]; modules: string[]; cases: ExportCase[] };
type TreeNode = { id: number; name: string; parentId: number | null };

/** "/a/b" for a module id. */
export const useModulePaths = (api = '/case-modules') => {
  const [nodes, setNodes] = useState<TreeNode[]>([]);
  const load = useCallback(() => projectFetch<{ nodes: TreeNode[] }>(`${api}/tree`).then((r) => setNodes(r.nodes)).catch(() => setNodes([])), [api]);
  useEffect(() => { load(); }, [load]);
  const pathOf = useCallback((id?: number | null): string => {
    const parts: string[] = []; let cur = nodes.find((n) => n.id === id); let guard = 0;
    while (cur && guard++ < 50) { parts.unshift(cur.name); const pid = cur.parentId; cur = nodes.find((n) => n.id === pid); }
    return parts.length ? `/${parts.join('/')}` : '';
  }, [nodes]);
  const treeData = useMemo(() => {
    const build = (pid: number | null): any[] => nodes.filter((n) => n.parentId === pid).map((n) => ({ key: n.id, title: n.name, children: build(n.id) }));
    return build(null);
  }, [nodes]);
  return { nodes, pathOf, treeData, reload: load };
};

const useLang = () => { const [locale] = useLocaleState(); return locale.startsWith('zh') ? 'zh' as const : 'en' as const; };

/* ================= topic decoration and insert menus (shared by the case and review mind maps) ================= */

const FIELD_RE = /^\s*([^:：]+?)\s*[:：]\s*([\s\S]*)$/;
const CASE_TITLE_RE = /^(\s*case\s*(?:-\s*(p\d))?\s*[:：]\s*)([\s\S]*)$/i;
export const UNPLANNED_TOPIC_ID = 'unplanned-topic';
/** Placeholder topic "More cases (n)…" under a module; its id is MORE_PREFIX + the module topic id. */
export const MORE_PREFIX = 'more:';
const CASE_PAGE = 100;
export type HiddenCases = Map<string, Topic[]>;
const isCaseTopic = (t: Topic) => CASE_TITLE_RE.test(t.title);

/**
 * Baseline minder shows modules first and at most 100 cases per module, with a "more cases" topic for the rest.
 * The remaining case topics are kept aside (hidden) and are put back before saving or comparing content.
 */
export const pageCaseTopics = (root: Topic, moreLabel: (n: number) => string): { root: Topic; hidden: HiddenCases } => {
  const hidden: HiddenCases = new Map();
  const walk = (t: Topic): Topic => {
    const kids = t.children.map((c) => (isCaseTopic(c) ? c : walk(c)));
    const modules = kids.filter((c) => !isCaseTopic(c));
    const cases = kids.filter(isCaseTopic);
    // the module shown at the root keeps its own cases behind "more" when it has sub-modules (baseline shows the sub-modules)
    const shown = t.id === root.id && modules.length > 0 ? 0 : CASE_PAGE;
    if (cases.length <= shown) return { ...t, children: [...modules, ...cases] };
    hidden.set(t.id, cases.slice(shown));
    return { ...t, children: [...modules, ...cases.slice(0, shown), { id: MORE_PREFIX + t.id, title: moreLabel(cases.length - shown), children: [] }] };
  };
  return { root: walk(root), hidden };
};

/** Moves the next page (or everything) of hidden cases of one module back into the tree, before its "more" topic. */
export const revealMore = (root: Topic, hidden: HiddenCases, parentId: string, moreLabel: (n: number) => string, all = false): { root: Topic; hidden: HiddenCases } => {
  const rest = hidden.get(parentId);
  if (!rest) return { root, hidden };
  const take = all ? rest : rest.slice(0, CASE_PAGE);
  const left = rest.slice(take.length);
  const next = new Map(hidden);
  if (left.length) next.set(parentId, left); else next.delete(parentId);
  const moreId = MORE_PREFIX + parentId;
  const tree = mapTree(root, (t) => {
    if (t.id !== parentId) return t;
    const i = t.children.findIndex((c) => c.id === moreId);
    const before = i < 0 ? t.children : t.children.slice(0, i);
    const after = i < 0 ? [] : t.children.slice(i + 1);
    return { ...t, children: [...before, ...take, ...(left.length ? [{ id: moreId, title: moreLabel(left.length), children: [] }] : []), ...after] };
  });
  return { root: tree, hidden: next };
};
export const revealAllMore = (root: Topic, hidden: HiddenCases, moreLabel: (n: number) => string) =>
  Array.from(hidden.keys()).reduce((acc, id) => revealMore(acc.root, acc.hidden, id, moreLabel, true), { root, hidden }).root;

/**
 * Display of a topic: modules and the root carry a "Module" tag, cases show their name with a priority mark and a "Case" tag,
 * field topics ("前置条件:…") show the value with the field name as tag.
 */
export const caseDecorator = (translate: (k: string) => string, extraTags?: (t: Topic) => TopicTag[]) => (t: Topic, depth: number): TopicStyle => {
  const moduleTag = { text: translate('qa.minder.tagModule') };
  if (depth === 0) return { kind: 'root', tags: [moduleTag] };
  if (t.id.startsWith(MORE_PREFIX)) return { kind: 'field', link: true, locked: true, tags: [] };
  if (t.id === UNPLANNED_TOPIC_ID) return { kind: 'module', locked: true, tags: [moduleTag] };
  const cm = t.title.match(CASE_TITLE_RE);
  if (cm) {
    return {
      kind: 'case', label: cm[3], prefix: cm[1], priority: (cm[2] || 'P2').toUpperCase(),
      tags: [...(extraTags?.(t) || []), { text: translate('qa.minder.tagCase'), bg: 'rgb(var(--primary-2))', color: 'rgb(var(--primary-6))' }],
    };
  }
  const k = caseTopicKind(t.title);
  if (k.kind === 'field') {
    const fm = t.title.match(FIELD_RE);
    if (fm) return { kind: 'field', label: fm[2], prefix: t.title.slice(0, t.title.length - fm[2].length), tags: [{ text: fm[1].toLowerCase() === 'id' ? 'ID' : fm[1], bg: 'var(--color-fill-2)', color: 'var(--color-text-2)' }] };
    return { kind: 'field', tags: [] };
  }
  return { kind: 'module', tags: [moduleTag] };
};

/** What can be inserted under / next to a topic (baseline minder insert menus). */
export const caseInsertOptions = (translate: (k: string) => string, lang: 'zh' | 'en') => {
  const kw = keywordsFor(lang);
  const both = (k: keyof ReturnType<typeof keywordsFor>) => [KEYWORDS.zh[k], KEYWORDS.en[k]].map((x) => x.toLowerCase());
  const opt = (key: string, label: string, title: string): InsertOption => ({ key, label, title });
  const moduleOpt = opt('module', translate('qa.minder.tagModule'), translate('qa.minder.newModule'));
  const caseOpt = opt('case', translate('qa.minder.tagCase'), `case-P2:${translate('qa.minder.newCase')}`);
  const caseFields = [opt('pre', kw.pre, `${kw.pre}:`), opt('steps', kw.steps, kw.steps), opt('text', kw.text, `${kw.text}:`), opt('remark', kw.remark, `${kw.remark}:`), opt('tags', kw.tags, `${kw.tags}:`)];
  const labelOf = (t: Topic) => (t.title.match(FIELD_RE)?.[1] || t.title).trim().toLowerCase();
  const children = (t: Topic, depth: number): InsertOption[] => {
    if (t.id === UNPLANNED_TOPIC_ID) return [caseOpt];
    if (depth === 0) return [moduleOpt, caseOpt];
    const k = caseTopicKind(t.title).kind;
    if (k === 'module') return [moduleOpt, caseOpt];
    if (k === 'case') return caseFields;
    const l = labelOf(t);
    if (both('steps').includes(l)) return [opt('step', kw.step, `${kw.step}:`)];
    if ((both('step').includes(l) || both('text').includes(l)) && t.children.length === 0) return [opt('expected', kw.expected, `${kw.expected}:`)];
    return [];
  };
  const siblings = (t: Topic): InsertOption[] => {
    if (t.id === UNPLANNED_TOPIC_ID) return [moduleOpt];
    const k = caseTopicKind(t.title).kind;
    if (k === 'module') return [moduleOpt, caseOpt];
    if (k === 'case') return [caseOpt, moduleOpt];
    const l = labelOf(t);
    if (both('step').includes(l)) return [opt('step', kw.step, `${kw.step}:`)];
    if (both('expected').includes(l) || /^id$/i.test(l)) return [];
    return caseFields;
  };
  return { children, siblings: (t: Topic) => siblings(t) };
};

/** Priority picker in the floating menu of a case topic. */
const PriorityMenu = ({ t, apply }: { t: Topic; apply: (fn: (t: Topic) => Topic) => void }) => {
  const translate = useTranslate();
  return (
    <Dropdown trigger="click" droplist={(
      <Menu onClickMenuItem={(p) => apply((x) => ({ ...x, title: x.title.replace(/^\s*case\s*(?:-\s*p\d)?\s*([:：])/i, `case-${p}$1`) }))}>
        <div className="ms-minder-menu-title">{translate('qa.case.priority')}</div>
        {['P0', 'P1', 'P2', 'P3'].map((p) => <Menu.Item key={p}>{p}</Menu.Item>)}
      </Menu>
    )}>
      <Tooltip content={translate('qa.case.priority')} mini>
        <Button size="small" type="text" aria-label="priority" className="ms-minder-icon-btn" disabled={!CASE_TITLE_RE.test(t.title)}
          icon={<span className="ms-minder-priority" style={{ background: 'rgb(var(--primary-5))', margin: 0 }}>P</span>} />
      </Tooltip>
    </Dropdown>
  );
};

const exportParams = (module: ModuleKey, extra: Record<string, any> = {}) => qs({
  moduleId: typeof module === 'number' ? module : undefined, unplanned: module === 'unplanned' || undefined, pageSize: 5000, ...extra,
});

/**
 * Builds the topic tree for a module (or all cases). Under "all", cases without a module are grouped under an
 * "Unplanned case" topic (as in the baseline); it is lifted back to the root before saving.
 */
export const buildCaseTopics = (cases: ExportCase[], module: ModuleKey, rootTitle: string, basePath: string, lang: 'zh' | 'en', modules: string[], unplannedTitle: string) => {
  const root = casesToTopic(cases, rootTitle, { basePath, kw: keywordsFor(lang), modules: module === 'unplanned' ? [] : modules });
  if (module === 'all') {
    const loose = root.children.filter((c) => CASE_TITLE_RE.test(c.title));
    root.children = [{ id: UNPLANNED_TOPIC_ID, title: unplannedTitle, children: loose, collapsed: true }, ...root.children.filter((c) => !CASE_TITLE_RE.test(c.title))];
  }
  return expandToLevel(root, 1);
};
/** Content of a topic tree without view state (collapse), to tell real edits from expanding / collapsing. */
const contentKey = (t: Topic): string => `${t.title}${t.children.map(contentKey).join('')}`;
const liftUnplanned = (root: Topic): Topic => {
  const u = root.children.find((c) => c.id === UNPLANNED_TOPIC_ID);
  if (!u) return root;
  return { ...root, children: [...u.children, ...root.children.filter((c) => c.id !== UNPLANNED_TOPIC_ID)] };
};

/**
 * Breadcrumb before the minder root (baseline: "All cases > parent > module"): "All cases" plus the ancestors of the module shown.
 * Clicking one selects that module in the tree.
 */
export const moduleCrumbs = (nodes: TreeNode[], module: ModuleKey, allLabel: string, onModule?: (k: ModuleKey) => void) => {
  if (module === 'all') return [];
  const chain: TreeNode[] = [];
  let cur = typeof module === 'number' ? nodes.find((n) => n.id === module) : undefined; let guard = 0;
  while (cur && cur.parentId != null && guard++ < 50) { const pid: number = cur.parentId; cur = nodes.find((n) => n.id === pid); if (cur) chain.unshift(cur); }
  return [{ label: allLabel, onClick: () => onModule?.('all') }, ...chain.map((n) => ({ label: n.name, onClick: () => onModule?.(n.id) }))];
};

/* ================= mind-map view of a module ================= */

export const CaseMinderView = ({ module, moduleName, onSaved, onModule }: { module: ModuleKey; moduleName: string; onSaved: () => void; onModule?: (k: ModuleKey) => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const lang = useLang();
  const { pathOf, nodes } = useModulePaths();
  const [data, setData] = useState<ExportData | null>(null);
  const [root, setRoot] = useState<Topic | null>(null);
  const [hidden, setHidden] = useState<HiddenCases>(new Map());
  const [savedKey, setSavedKey] = useState('');
  const [saving, setSaving] = useState(false);
  const basePath = typeof module === 'number' ? pathOf(module) : '';
  const canEdit = tenant.can('case:update');
  const moreLabel = useCallback((n: number) => translate('qa.minder.moreCases', { count: n }), [translate]);
  const fullTree = useCallback(() => (root ? revealAllMore(root, hidden, moreLabel) : null), [root, hidden, moreLabel]);
  const dirty = useMemo(() => { const f = fullTree(); return !!f && !!savedKey && contentKey(f) !== savedKey; }, [fullTree, savedKey]);
  const decorate = useMemo(() => caseDecorator(translate), [translate]);
  const inserts = useMemo(() => caseInsertOptions(translate, lang), [translate, lang]);

  const load = useCallback(async () => {
    try {
      const d = await projectFetch<ExportData>(`/functional-cases/export-data${exportParams(module)}`);
      setData(d);
      const tree = buildCaseTopics(d.cases, module, moduleName, basePath, lang, d.modules, translate('qa.minder.unplannedCase'));
      const paged = pageCaseTopics(tree, moreLabel);
      setRoot(paged.root); setHidden(paged.hidden); setSavedKey(contentKey(revealAllMore(paged.root, paged.hidden, moreLabel)));
    } catch (e: any) { Message.error(e.message); }
  }, [module, moduleName, basePath, lang, translate, moreLabel]);
  useEffect(() => { if (typeof module !== 'number' || basePath) load(); }, [load, module, basePath]);

  const save = async () => {
    const full = fullTree();
    if (!full || !data || saving) return;
    const tree = liftUnplanned(full);
    const { cases, errors } = topicToCases(tree, { rootIsModule: false, basePath, fieldNames: data.fields });
    if (errors.length) { Message.warning(translate('qa.import.topicErrorCount', { count: errors.length })); return; }
    const present = new Set(caseNums(tree));
    const removed = data.cases.filter((c) => c.num && !present.has(c.num)).map((c) => c.id);
    const go = async () => {
      setSaving(true);
      try {
        const r = await post('/functional-cases/minder', { cases: cases.map((c) => ((module === 'unplanned' || module === 'all') && !c.modulePath ? { ...c, modulePath: '' } : c)), removedIds: removed });
        Message.success(translate('qa.minder.saved', { created: r.result.created, updated: r.result.updated, removed: r.removed }));
        if (r.result.errors?.length) Message.warning(translate('qa.import.someFailed', { count: r.result.errors.length }));
        onSaved(); await load();
      } catch (e: any) { Message.error(e.message); } finally { setSaving(false); }
    };
    if (removed.length) confirmDanger(translate('qa.minder.removeConfirm', { count: removed.length }), translate('qa.minder.removeHint'), translate('common.save'), go);
    else await go();
  };

  if (!root || !data) return <Spin style={{ display: 'block', margin: 48 }} />;
  return (
    <MindMap root={root} readOnly={!canEdit} height="calc(100vh - 210px)" decorate={decorate} rootTitle={moduleName}
      crumbs={moduleCrumbs(nodes, module, translate('qa.case.all'), onModule)}
      onSelect={(id) => {
        if (!id?.startsWith(MORE_PREFIX)) return;
        const r = revealMore(root, hidden, id.slice(MORE_PREFIX.length), moreLabel);
        setRoot(r.root); setHidden(r.hidden);
      }}
      onChange={setRoot} onSave={save} saving={saving} dirty={dirty}
      childOptions={(t, depth) => inserts.children(t, depth)} siblingOptions={(t) => inserts.siblings(t)}
      nodeMenuExtra={(t, _d, h) => (canEdit && CASE_TITLE_RE.test(t.title) ? <PriorityMenu t={t} apply={h.apply} /> : null)} />
  );
};

/* ================= export ================= */

export const exportCases = async (kind: 'excel' | 'xmind', module: ModuleKey, moduleName: string, basePath: string, ids: number[], lang: 'zh' | 'en') => {
  const d = await projectFetch<ExportData>(`/functional-cases/export-data${exportParams(module, { ids: ids.length ? ids.join(',') : undefined })}`);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  if (kind === 'excel') downloadBlob(await exportCasesExcel(d.cases, d.fields, lang), `cases-${stamp}.xlsx`);
  else {
    // the root topic is the module, so the file can be imported again into the same place
    const root = casesToTopic(d.cases, moduleName, { basePath, kw: keywordsFor(lang), withIds: true, modules: ids.length ? [] : d.modules });
    root.children.forEach(function open(t) { t.collapsed = false; t.children.forEach(open); });
    downloadBlob(await writeXmind(root, moduleName), `cases-${stamp}.xmind`);
  }
  return d.cases.length;
};

/* ================= import ================= */

type ImportResult = { created: number; updated: number; skipped: number; errors: { index: number; name: string; code: string; field?: string }[] };

/** Custom fields of the default case template (columns / topics are matched by name; the template shows type, options and required). */
const templateFieldsPromise = () => projectFetch<any[]>('/qa-templates/case')
  .then((ts) => (ts.find((t) => t.isDefault)?.fields || []).map((f: any) => ({ name: f.name, type: f.type, required: f.required, options: f.options }) as TemplateFieldInfo))
  .catch(() => [] as TemplateFieldInfo[]);

const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

/**
 * Import dialog (baseline layout): "Import Excel" / "Import Xmind" tabs, template hint with a download link,
 * a drop area, an "overwrite" checkbox and "Check file". Files are parsed in the browser into one case
 * structure; "Check file" validates it on the server without saving (POST /functional-cases/import/check)
 * and only shows how many cases are valid; "Import" then saves (POST /functional-cases/import).
 */
export const CaseImportModal = ({ initialKind, onClose, onDone }: { initialKind: 'excel' | 'xmind'; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const lang = useLang();
  const tenant = useTenant();
  const [kind, setKind] = useState(initialKind);
  const [templateFields, setTemplateFields] = useState<TemplateFieldInfo[]>([]);
  const fields = useMemo(() => templateFields.map((f) => f.name), [templateFields]);
  const fieldsReady = useMemo(() => templateFieldsPromise(), []);
  const [fileName, setFileName] = useState('');
  const [excelCases, setExcelCases] = useState<ImportCase[] | null>(null);
  const [xmindRoot, setXmindRoot] = useState<Topic | null>(null);
  const [cover, setCover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [valid, setValid] = useState<number | null>(null);
  const [parseError, setParseError] = useState('');
  useEffect(() => { fieldsReady.then(setTemplateFields); }, [fieldsReady]);
  const reset = () => { setExcelCases(null); setXmindRoot(null); setFileName(''); setValid(null); setParseError(''); };

  const onFile = async (file: File) => {
    reset(); setFileName(file.name);
    const ext = file.name.toLowerCase().split('.').pop();
    if ((kind === 'excel' && ext !== 'xlsx') || (kind === 'xmind' && ext !== 'xmind')) { setParseError(translate('qa.import.wrongType', { ext: kind === 'excel' ? '.xlsx' : '.xmind' })); return; }
    if (file.size > MAX_IMPORT_BYTES) { setParseError(translate('qa.import.tooLarge')); return; }
    setParsing(true);
    try {
      // custom field columns can only be recognised once the template is known
      const names = (await fieldsReady).map((f) => f.name);
      if (kind === 'excel') setExcelCases(await parseCasesExcel(file, names));
      else setXmindRoot((await readXmind(file)).root);
    } catch (e: any) { setParseError(translate(e?.message === 'noNameColumn' ? 'qa.import.noNameColumn' : 'qa.import.parseFailed')); } finally { setParsing(false); }
  };

  const parsed: ImportCase[] = useMemo(() => {
    if (kind === 'excel') return excelCases || [];
    // the central topic is a module (same convention as the exported files)
    return xmindRoot ? topicToCases(xmindRoot, { rootIsModule: true, fieldNames: fields }).cases : [];
  }, [kind, excelCases, xmindRoot, fields]);

  const check = async () => {
    setBusy(true);
    try {
      const r: ImportResult = await post('/functional-cases/import/check', { cases: parsed, cover });
      setValid(r.created + r.updated);
    } catch (e: any) {
      // 404 = the running backend predates the check endpoint
      Message.error(e?.status === 404 ? translate('qa.import.checkUnavailable') : e.message);
    } finally { setBusy(false); }
  };
  const run = async () => {
    setBusy(true);
    try {
      const r: ImportResult = await post('/functional-cases/import', { cases: parsed, cover });
      Message.success(translate('qa.import.done', { created: r.created, updated: r.updated, skipped: r.skipped }));
      if (r.errors.length) Message.warning(translate('qa.import.someFailed', { count: r.errors.length }));
      onDone(); onClose();
    } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
  };

  const template = async () => {
    if (kind === 'excel') downloadBlob(await caseTemplateExcel(templateFields, lang), caseTemplateFileName(lang));
    else {
      const kw = keywordsFor(lang);
      const sample: ExportCase = {
        id: 0, name: lang === 'zh' ? '示例用例' : 'Example case', priority: 'P1', editMode: 'STEP', modulePath: lang === 'zh' ? '/示例模块' : '/Example module',
        precondition: lang === 'zh' ? '已登录' : 'Signed in', steps: [{ description: lang === 'zh' ? '点击按钮' : 'Click the button', expected: lang === 'zh' ? '弹出对话框' : 'A dialog opens' }],
        remark: '', tags: ['smoke'],
      };
      const root = casesToTopic([sample], lang === 'zh' ? '用例' : 'Cases', { kw, withIds: false });
      root.children.forEach(function open(t) { t.collapsed = false; t.children.forEach(open); });
      downloadBlob(await writeXmind(root, 'Cases'), 'case-template.xmind');
    }
  };

  const switchKind = (k: 'excel' | 'xmind') => { if (k !== kind) { setKind(k); reset(); } };
  const checked = valid !== null;
  const footer = checked ? (
    <Space>
      <Button onClick={() => setValid(null)}>{translate('qa.import.reselect')}</Button>
      <Button type="primary" loading={busy} disabled={!valid} onClick={run}>{translate('qa.import.confirmImport')}</Button>
    </Space>
  ) : (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <Space size={6}>
        <Checkbox checked={cover} disabled={!tenant.can('case:update')} onChange={setCover}>{translate('qa.import.cover')}</Checkbox>
        <Tooltip content={translate('qa.import.coverHelp')}><IconQuestionCircle style={{ color: 'var(--color-text-3)', cursor: 'help' }} /></Tooltip>
      </Space>
      <Button type="primary" loading={busy} disabled={!parsed.length || parsing} onClick={check}>{translate('qa.import.check')}</Button>
    </div>
  );

  return (
    <Modal visible title={translate('qa.import.title')} style={{ width: 680 }} onCancel={onClose} footer={footer} className="ms-import-modal">
      {checked ? (
        <Result status={valid ? 'success' : 'warning'} title={valid ? translate('qa.import.checkPassed', { count: valid }) : translate('qa.import.noValid')}
          subTitle={fileName} data-testid="import-check-result" />
      ) : (
        <>
          <div className="ms-import-tabs" role="tablist" aria-label={translate('qa.import.chooseType')}>
            {(['excel', 'xmind'] as const).map((k) => (
              <button type="button" key={k} role="tab" aria-selected={kind === k} className={`ms-import-tab${kind === k ? ' ms-import-tab-active' : ''}`} onClick={() => switchKind(k)}>
                {translate(k === 'excel' ? 'qa.import.tabExcel' : 'qa.import.tabXmind')}
              </button>
            ))}
          </div>
          <Alert type="info" showIcon className="ms-import-hint" content={(
            <span>
              {translate(kind === 'excel' ? 'qa.import.templateHintExcel' : 'qa.import.templateHintXmind')}
              <Button type="text" size="small" icon={kind === 'excel' ? <IconFile /> : <IconMindMapping />} onClick={template}>{translate('qa.import.download')}</Button>
            </span>
          )} />
          {/* customRequest: the file is read in the browser, nothing is uploaded; a new file can be chosen any time */}
          {/* non-strict accept: a wrong file still reaches onFile, which explains what is expected instead of ignoring it */}
          <Upload key={kind} drag accept={{ type: kind === 'excel' ? '.xlsx' : '.xmind', strict: false } as any} showUploadList={false} fileList={[]}
            customRequest={({ file, onSuccess }: any) => { onFile(file); onSuccess?.(); }}>
            <div className="ms-import-drop">
              <div className="ms-import-drop-icon">{kind === 'excel' ? <IconFile /> : <IconMindMapping />}</div>
              <div className="ms-import-drop-title">{parsing ? translate('qa.import.parsing') : fileName || translate('qa.import.dragText')}</div>
              <div className="ms-import-drop-sub">{translate(kind === 'excel' ? 'qa.import.excelLimit' : 'qa.import.xmindLimit')}</div>
            </div>
          </Upload>
          {parseError && <Alert type="error" content={parseError} style={{ marginTop: 12 }} />}
          {!parseError && fileName && !parsing && !parsed.length && <Alert type="warning" content={translate('qa.import.noCases')} style={{ marginTop: 12 }} />}
        </>
      )}
    </Modal>
  );
};

/** Opens an .xmind file read-only (attachments). */
export const XmindPreview = ({ blob }: { blob: Blob }) => {
  const translate = useTranslate();
  const [root, setRoot] = useState<Topic | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { readXmind(blob).then((r) => setRoot(r.root)).catch(() => setError(true)); }, [blob]);
  if (error) return <Alert type="error" content={translate('qa.import.parseFailed')} />;
  if (!root) return <Spin />;
  return <XmindReadOnly root={root} />;
};

const XmindReadOnly = ({ root }: { root: Topic }) => {
  const translate = useTranslate();
  const decorate = useMemo(() => caseDecorator(translate), [translate]);
  const tree = useMemo(() => expandToLevel(root, 2), [root]);
  return <MindMap root={tree} readOnly height={520} decorate={decorate} />;
};

