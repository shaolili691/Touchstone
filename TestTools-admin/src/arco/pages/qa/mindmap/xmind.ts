import { Topic, topic } from './MindMap.tsx';

/**
 * XMind files and the case <-> topic mapping (same conventions as the MeterSphere XMind import):
 *   module topics (any title)                      → module path
 *     case-P1:Name   (or case:Name)                → a case (priority optional)
 *       id:100001                                  → update that case
 *       前置条件:… / Prerequisite:…
 *       步骤描述 / Step description                  → children are steps; a step's first child is its expected result
 *       文本描述:… / Text description:…             → text mode; its first child is the expected result
 *       备注:… / Remark:…
 *       标签:a|b / Tag:a|b
 *       <custom field name>:<value>
 */

export type ImportCase = {
  num?: number; name: string; modulePath?: string; priority?: string; editMode?: 'STEP' | 'TEXT'; precondition?: string;
  steps?: { description?: string; expected?: string }[]; textDescription?: string; textExpected?: string; remark?: string; tags?: string[];
  fields?: Record<string, string>;
};

export type ExportCase = ImportCase & { id: number; reviewStatus?: string; execResult?: string };

type Keywords = { pre: string; steps: string; step: string; expected: string; text: string; remark: string; tags: string };
export const KEYWORDS: Record<'zh' | 'en', Keywords> = {
  zh: { pre: '前置条件', steps: '步骤描述', step: '步骤', expected: '预期结果', text: '文本描述', remark: '备注', tags: '标签' },
  en: { pre: 'Prerequisite', steps: 'Step description', step: 'Step', expected: 'Expected result', text: 'Text description', remark: 'Remark', tags: 'Tag' },
};
export const keywordsFor = (locale: string) => (locale.startsWith('zh') ? KEYWORDS.zh : KEYWORDS.en);

const CASE_RE = /^\s*case\s*(?:-\s*(p\d))?\s*[:：]\s*(.*)$/i;
/** "label:value" with either colon; returns the value when the label matches one of the keywords. */
const valueOf = (title: string, labels: string[]): string | null => {
  const m = title.match(/^\s*([^:：]+?)\s*[:：]\s*([\s\S]*)$/);
  if (!m) return null;
  return labels.some((l) => l.toLowerCase() === m[1].toLowerCase()) ? m[2].trim() : null;
};
const isLabel = (title: string, labels: string[]) => labels.some((l) => l.toLowerCase() === title.trim().replace(/[:：]$/, '').toLowerCase());
const all = (k: keyof Keywords) => [KEYWORDS.zh[k], KEYWORDS.en[k]];

/** Visual role of a topic in the mind map. */
export const caseTopicKind = (title: string): { kind: 'case' | 'field' | 'module'; priority?: string } => {
  const m = title.match(CASE_RE);
  if (m) return { kind: 'case', priority: m[1]?.toUpperCase() };
  if (/^\s*id\s*[:：]/i.test(title)) return { kind: 'field' };
  const fieldLabels = (['pre', 'text', 'remark', 'tags', 'step', 'expected'] as (keyof Keywords)[]).flatMap(all);
  if (valueOf(title, fieldLabels) !== null || isLabel(title, all('steps'))) return { kind: 'field' };
  return { kind: 'module' };
};

/**
 * Topic tree → cases.
 * rootIsModule: the root topic is itself a module (XMind import, MeterSphere behaviour);
 * otherwise the root only stands for basePath (the mind-map view of a module).
 */
export const topicToCases = (root: Topic, opts: { rootIsModule: boolean; basePath?: string; fieldNames?: string[] }) => {
  const cases: ImportCase[] = [];
  const errors: { title: string; message: string }[] = [];
  const fieldNames = new Set((opts.fieldNames || []).map((f) => f.toLowerCase()));
  const base = (opts.basePath || '').replace(/\/+$/, '');

  const parseCase = (t: Topic, path: string) => {
    const m = t.title.match(CASE_RE)!;
    const name = (m[2] || '').trim();
    if (!name) { errors.push({ title: t.title, message: 'nameRequired' }); return; }
    const c: ImportCase = { name, modulePath: path || undefined, priority: m[1]?.toUpperCase() || 'P2', editMode: 'STEP', steps: [], tags: [], fields: {} };
    t.children.forEach((ch) => {
      const title = ch.title;
      let v: string | null;
      if ((v = valueOf(title, ['id'])) !== null) { const n = parseInt(v, 10); if (n > 0) c.num = n; }
      else if ((v = valueOf(title, all('pre'))) !== null) c.precondition = v;
      else if ((v = valueOf(title, all('text'))) !== null) {
        c.editMode = 'TEXT'; c.textDescription = v;
        if (ch.children[0]) c.textExpected = valueOf(ch.children[0].title, all('expected')) ?? ch.children[0].title;
      } else if ((v = valueOf(title, all('remark'))) !== null) c.remark = v;
      else if ((v = valueOf(title, all('tags'))) !== null) c.tags = v.split(/\s*[|｜,，]\s*/).filter(Boolean);
      else if (isLabel(title, all('steps'))) {
        c.editMode = 'STEP';
        c.steps = ch.children.map((s) => ({
          description: valueOf(s.title, all('step')) ?? s.title,
          expected: s.children[0] ? (valueOf(s.children[0].title, all('expected')) ?? s.children[0].title) : '',
        }));
      } else {
        const fm = title.match(/^\s*([^:：]+?)\s*[:：]\s*([\s\S]*)$/);
        if (fm && fieldNames.has(fm[1].toLowerCase())) c.fields![fm[1]] = fm[2].trim();
      }
    });
    cases.push(c);
  };

  const safe = (s: string) => s.trim().replace(/\//g, '／');
  const walk = (t: Topic, path: string) => {
    t.children.forEach((ch) => {
      if (CASE_RE.test(ch.title)) parseCase(ch, path);
      else if (ch.title.trim()) walk(ch, `${path}/${safe(ch.title)}`);
      // baseline v3.x: a topic without a title is reported instead of being skipped silently (with everything under it)
      else errors.push({ title: `${path || '/'} › ?`, message: 'blankTopic' });
    });
  };
  if (opts.rootIsModule && !root.title.trim()) errors.push({ title: '/', message: 'blankRoot' });
  walk(root, opts.rootIsModule && root.title.trim() ? `${base}/${safe(root.title)}` : base);
  return { cases, errors };
};

/**
 * Cases → topic tree. Modules are rebuilt from modulePath relative to basePath; cases directly in basePath sit under the root.
 * Existing cases get an "id:" topic so that saving updates them instead of creating copies.
 */
export const casesToTopic = (cases: ExportCase[], rootTitle: string, opts: { basePath?: string; kw: Keywords; withIds?: boolean; modules?: string[] }): Topic => {
  const root = topic(rootTitle);
  const base = (opts.basePath || '').replace(/\/+$/, '');
  const folders = new Map<string, Topic>([['', root]]);
  const folder = (rel: string): Topic => {
    if (folders.has(rel)) return folders.get(rel)!;
    const i = rel.lastIndexOf('/');
    const parent = folder(i <= 0 ? '' : rel.slice(0, i));
    const t = topic(rel.slice(i + 1));
    parent.children.push(t);
    folders.set(rel, t);
    return t;
  };
  const relOf = (p?: string | null) => {
    if (!p) return '';
    if (base && !(p === base || p.startsWith(`${base}/`))) return null;
    return p.slice(base.length).replace(/^\//, '');
  };
  // empty modules too, so the structure is visible and editable
  (opts.modules || []).forEach((m) => { const r = relOf(m); if (r) folder(r); });
  const { kw } = opts;
  cases.forEach((c) => {
    const rel = relOf(c.modulePath);
    if (rel === null) return;
    const t = topic(`case-${c.priority || 'P2'}:${c.name}`);
    if (opts.withIds !== false && c.num) t.children.push(topic(`id:${c.num}`));
    if (c.precondition) t.children.push(topic(`${kw.pre}:${c.precondition}`));
    if (c.editMode === 'TEXT') {
      const tx = topic(`${kw.text}:${c.textDescription || ''}`);
      if (c.textExpected) tx.children.push(topic(`${kw.expected}:${c.textExpected}`));
      t.children.push(tx);
    } else if (c.steps && c.steps.length) {
      t.children.push(topic(kw.steps, c.steps.map((s) => topic(`${kw.step}:${s.description || ''}`, s.expected ? [topic(`${kw.expected}:${s.expected}`)] : []))));
    }
    if (c.remark) t.children.push(topic(`${kw.remark}:${c.remark}`));
    if (c.tags && c.tags.length) t.children.push(topic(`${kw.tags}:${c.tags.join('|')}`));
    Object.entries(c.fields || {}).forEach(([k, v]) => { if (v) t.children.push(topic(`${k}:${v}`)); });
    t.collapsed = true;
    folder(rel).children.push(t);
  });
  return root;
};

/** Topics that hold an "id:" child (used to tell which loaded cases were removed in the mind map). */
export const caseNums = (root: Topic): number[] => {
  const out: number[] = [];
  const walk = (t: Topic) => {
    if (CASE_RE.test(t.title)) t.children.forEach((c) => { const v = valueOf(c.title, ['id']); if (v && parseInt(v, 10) > 0) out.push(parseInt(v, 10)); });
    t.children.forEach(walk);
  };
  walk(root);
  return out;
};

// ---------------- .xmind files ----------------

const loadZip = async () => (await import('jszip')).default;

type ZenTopic = { id?: string; title?: string; children?: { attached?: ZenTopic[] } };
const fromZen = (z: ZenTopic): Topic => ({ id: topic('').id, title: (z.title || '').trim(), children: (z.children?.attached || []).map(fromZen) });

const fromLegacy = (el: Element): Topic => {
  const title = Array.from(el.children).find((c) => c.tagName === 'title')?.textContent || '';
  const topicsEl = Array.from(el.children).find((c) => c.tagName === 'children');
  const attached = topicsEl ? Array.from(topicsEl.children).filter((c) => c.tagName === 'topics' && (c.getAttribute('type') || 'attached') === 'attached') : [];
  const kids = attached.flatMap((ts) => Array.from(ts.children).filter((c) => c.tagName === 'topic'));
  return { id: topic('').id, title: title.trim(), children: kids.map(fromLegacy) };
};

/** Reads the first sheet of an .xmind file (XMind 2020+ content.json, or XMind 8 content.xml). */
export const readXmind = async (file: Blob): Promise<{ root: Topic; sheets: string[] }> => {
  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(file);
  const json = zip.file('content.json');
  if (json) {
    const sheets = JSON.parse(await json.async('string')) as { title?: string; rootTopic: ZenTopic }[];
    if (!sheets.length) throw new Error('empty');
    return { root: fromZen(sheets[0].rootTopic), sheets: sheets.map((s) => s.title || '') };
  }
  const xml = zip.file('content.xml');
  if (!xml) throw new Error('invalid');
  const doc = new DOMParser().parseFromString(await xml.async('string'), 'application/xml');
  const sheets = Array.from(doc.getElementsByTagName('sheet'));
  const first = sheets[0] && Array.from(sheets[0].children).find((c) => c.tagName === 'topic');
  if (!first) throw new Error('empty');
  return { root: fromLegacy(first), sheets: sheets.map((s) => Array.from(s.children).find((c) => c.tagName === 'title')?.textContent || '') };
};

const toZen = (t: Topic, isRoot = false): any => ({
  id: t.id, class: 'topic', title: t.title,
  ...(isRoot ? { structureClass: 'org.xmind.ui.logic.right' } : {}),
  ...(t.children.length ? { children: { attached: t.children.map((c) => toZen(c)) } } : {}),
});

/** Writes an .xmind file (XMind 2020+ format) with one sheet. */
export const writeXmind = async (root: Topic, sheetTitle: string): Promise<Blob> => {
  const JSZip = await loadZip();
  const zip = new JSZip();
  zip.file('content.json', JSON.stringify([{ id: `sheet-${root.id}`, class: 'sheet', title: sheetTitle, rootTopic: toZen(root, true) }]));
  zip.file('metadata.json', JSON.stringify({ creator: { name: 'TestTools', version: '1.0' } }));
  zip.file('manifest.json', JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } }));
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.xmind.workbook' });
};

export const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
