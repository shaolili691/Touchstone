import React, { useEffect, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Button, Checkbox, Dropdown, Input, InputNumber, Menu, Radio, Select, Space, Switch, Table, TableColumnProps } from '@arco-design/web-react';
import { IconArrowDown, IconArrowUp, IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { API_URL, authHeaders, projectFetch, projectPath, toApiError } from '../../../services/api.ts';

/* ================= files ================= */

/** Fetches a project-scoped binary (download / preview / zip) as a Blob. */
export const projectBlob = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(`${API_URL}${projectPath(path)}`, { ...init, headers: { ...authHeaders(), ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) } });
  if (!r.ok) throw toApiError(r.status, await r.json().catch(() => ({})));
  return r.blob();
};

export const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** POSTs multipart form data to a project-scoped endpoint. */
export const projectUpload = async <T = any,>(path: string, form: FormData): Promise<T> => {
  const r = await fetch(`${API_URL}${projectPath(path)}`, { method: 'POST', headers: authHeaders(), body: form });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw toApiError(r.status, body);
  return body as T;
};

export const formatSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

/* ================= code editor ================= */

/**
 * A small code editor: monospace textarea with a line-number gutter, Tab / Shift+Tab indent and Ctrl+/ line comments.
 * `insert` lets callers push a snippet in at the caret.
 */
export const CodeArea = ({ value, onChange, height = 320, readOnly, placeholder, apiRef }: {
  value: string; onChange?: (v: string) => void; height?: number | string; readOnly?: boolean; placeholder?: string;
  apiRef?: React.MutableRefObject<{ insert: (text: string) => void } | null>;
}) => {
  const ta = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lines = Math.max(1, value.split('\n').length);
  const replace = (start: number, end: number, text: string, caret?: number) => {
    const next = value.slice(0, start) + text + value.slice(end);
    onChange?.(next);
    requestAnimationFrame(() => { const el = ta.current; if (el) { const c = caret ?? start + text.length; el.selectionStart = el.selectionEnd = c; el.focus(); } });
  };
  useEffect(() => {
    if (apiRef) apiRef.current = { insert: (text: string) => { const el = ta.current; const s = el?.selectionStart ?? value.length; const e = el?.selectionEnd ?? value.length; replace(s, e, text); } };
  });
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    const el = e.currentTarget; const { selectionStart: s, selectionEnd: en } = el;
    if (e.key === 'Tab') {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      if (e.shiftKey) {
        const block = value.slice(lineStart, en);
        const out = block.replace(/^ {1,2}/gm, '');
        replace(lineStart, en, out, Math.max(lineStart, s - (block.length - out.length > 0 ? Math.min(2, block.length - out.length) : 0)));
      } else if (s !== en && value.slice(s, en).includes('\n')) {
        const block = value.slice(lineStart, en);
        replace(lineStart, en, block.replace(/^/gm, '  '));
      } else replace(s, en, '  ');
    } else if ((e.ctrlKey || e.metaKey) && e.key === '/') {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const lineEndIdx = value.indexOf('\n', en); const lineEnd = lineEndIdx < 0 ? value.length : lineEndIdx;
      const block = value.slice(lineStart, lineEnd);
      const all = block.split('\n').every((l) => /^\s*\/\//.test(l) || !l.trim());
      replace(lineStart, lineEnd, all ? block.replace(/^(\s*)\/\/ ?/gm, '$1') : block.replace(/^/gm, '// '));
    } else if (e.key === 'Enter') {
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const indent = /^\s*/.exec(value.slice(lineStart, s))?.[0] ?? '';
      const extra = /[{([]\s*$/.test(value.slice(lineStart, s)) ? '  ' : '';
      if (indent || extra) { e.preventDefault(); replace(s, en, `\n${indent}${extra}`); }
    }
  };
  return (
    <div className="ms-code-area" style={{ height }}>
      <div ref={gutter} className="ms-code-gutter" aria-hidden>{Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}</div>
      <textarea ref={ta} value={value} spellCheck={false} readOnly={readOnly} placeholder={placeholder} data-testid="code-area"
        onChange={(e) => onChange?.(e.target.value)} onKeyDown={onKeyDown}
        onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }} />
    </div>
  );
};

/** Script snippets (baseline "代码片段"). */
export const SCRIPT_SNIPPETS: { key: string; code: string }[] = [
  { key: 'getVariable', code: "const value = vars.get('name');\n" },
  { key: 'setVariable', code: "vars.put('name', 'value');\n" },
  { key: 'getParam', code: 'const value = params.name;\n' },
  { key: 'getResponseCode', code: 'const status = response.status;\n' },
  { key: 'getResponseHeader', code: "const header = response.headers['Content-Type'];\n" },
  { key: 'getResponseBody', code: 'const body = response.json();\n' },
  { key: 'setRequestHeader', code: "request.headers['X-Token'] = vars.get('token');\n" },
  { key: 'assert', code: "assert(response.status === 200, 'status is 200');\n" },
  { key: 'log', code: "log.info('message');\n" },
  { key: 'stopTest', code: "stopTest('reason');\n" },
];

export const SnippetMenu = ({ onPick }: { onPick: (code: string) => void }) => {
  const translate = useTranslate();
  return (
    <Dropdown trigger="click" droplist={(
      <Menu onClickMenuItem={(k) => { const s = SCRIPT_SNIPPETS.find((x) => x.key === k); if (s) onPick(s.code); }}>
        {SCRIPT_SNIPPETS.map((s) => <Menu.Item key={s.key}>{translate(`pm.script.snippets.${s.key}`)}</Menu.Item>)}
      </Menu>
    )}>
      <Button size="small" type="outline" data-testid="snippet-menu">{translate('pm.script.codeSnippet')}</Button>
    </Dropdown>
  );
};

/* ================= key / value table ================= */

export type KvRow = { key: string; value?: string; enabled?: boolean; description?: string; [k: string]: any };

/** Editable key / value rows (variables, headers, params). The last empty row is the "add" row. */
export const KvTable = ({ value, onChange, readOnly, keyTitle, valueTitle, withEnabled = true, withDescription = true, extraColumns }: {
  value: KvRow[]; onChange: (v: KvRow[]) => void; readOnly?: boolean; keyTitle?: string; valueTitle?: string; withEnabled?: boolean; withDescription?: boolean;
  extraColumns?: (row: KvRow, set: (patch: Partial<KvRow>) => void) => TableColumnProps<KvRow>[];
}) => {
  const translate = useTranslate();
  const rows = readOnly ? value : [...value, { key: '', value: '', enabled: true, description: '', __new: true }];
  const set = (i: number, patch: Partial<KvRow>) => {
    if (i >= value.length) onChange([...value, { key: '', value: '', enabled: true, description: '', ...patch }]);
    else onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const columns: TableColumnProps<KvRow>[] = [
    ...(withEnabled ? [{
      title: '', dataIndex: 'enabled', width: 44,
      render: (_: any, r: KvRow, i: number) => (r.__new ? null : <Checkbox checked={r.enabled !== false} disabled={readOnly} onChange={(c) => set(i, { enabled: c })} />),
    }] : []),
    { title: keyTitle || translate('pm.kv.key'), dataIndex: 'key', render: (_: any, r: KvRow, i: number) => <Input size="small" value={r.key} readOnly={readOnly} placeholder={translate('pm.kv.keyPlaceholder')} onChange={(v) => set(i, { key: v })} /> },
    { title: valueTitle || translate('pm.kv.value'), dataIndex: 'value', render: (_: any, r: KvRow, i: number) => <Input size="small" value={r.value} readOnly={readOnly} onChange={(v) => set(i, { value: v })} /> },
    ...(extraColumns ? [] : []),
    ...(withDescription ? [{ title: translate('common.description'), dataIndex: 'description', render: (_: any, r: KvRow, i: number) => <Input size="small" value={r.description} readOnly={readOnly} onChange={(v) => set(i, { description: v })} /> }] : []),
    ...(!readOnly ? [{
      title: '', dataIndex: 'op', width: 48,
      render: (_: any, r: KvRow, i: number) => (r.__new ? null : <Button size="mini" type="text" status="danger" icon={<IconDelete />} aria-label="remove-row" onClick={() => onChange(value.filter((_x, j) => j !== i))} />),
    }] : []),
  ];
  return <Table<KvRow> size="small" rowKey={(r) => String(rows.indexOf(r))} columns={columns} data={rows} pagination={false} border={{ wrapper: true, cell: true }} className="ms-kv-table" />;
};

/* ================= pre / post processors ================= */

export type Processor = {
  id?: string; type: 'SCRIPT' | 'WAIT'; name?: string; enabled: boolean; source?: 'INLINE' | 'COMMON'; script?: string; commonScriptId?: number;
  params?: KvRow[]; waitMs?: number;
};
type ScriptOption = { id: number; name: string; params: { name: string; value?: string }[] };

export const useScriptOptions = () => {
  const [opts, setOpts] = useState<ScriptOption[]>([]);
  useEffect(() => { projectFetch<ScriptOption[]>('/common-scripts/options').then(setOpts).catch(() => setOpts([])); }, []);
  return opts;
};

/** Edits a list of pre / post processors (script — inline or a common script — or wait). */
export const ProcessorList = ({ value, onChange, readOnly }: { value: Processor[]; onChange: (v: Processor[]) => void; readOnly?: boolean }) => {
  const translate = useTranslate();
  const scripts = useScriptOptions();
  const [open, setOpen] = useState<number>(0);
  const set = (i: number, patch: Partial<Processor>) => onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (i: number, d: number) => { const n = [...value]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); onChange(n); setOpen(i + d); };
  const add = (type: 'SCRIPT' | 'WAIT') => { onChange([...value, type === 'SCRIPT' ? { type, enabled: true, source: 'INLINE', script: '', name: '' } : { type, enabled: true, waitMs: 1000, name: '' }]); setOpen(value.length); };
  const snippetApi = useRef<{ insert: (t: string) => void } | null>(null);
  return (
    <div className="ms-processors" data-testid="processor-list">
      {!readOnly && (
        <Dropdown trigger="click" droplist={<Menu onClickMenuItem={(k) => add(k as any)}><Menu.Item key="SCRIPT">{translate('pm.processor.script')}</Menu.Item><Menu.Item key="WAIT">{translate('pm.processor.wait')}</Menu.Item></Menu>}>
          <Button type="outline" size="small" icon={<IconPlus />} data-testid="add-processor">{translate('pm.processor.add')}</Button>
        </Dropdown>
      )}
      {value.length === 0 && <div className="ms-processor-empty">{translate('pm.processor.empty')}</div>}
      {value.map((p, i) => (
        <div key={p.id || i} className={`ms-processor${open === i ? ' ms-processor-open' : ''}`}>
          <div className="ms-processor-head" onClick={() => setOpen(open === i ? -1 : i)}>
            <Space>
              <Switch size="small" checked={p.enabled} disabled={readOnly} onChange={(c, e) => { e?.stopPropagation?.(); set(i, { enabled: c }); }} />
              <span className="ms-processor-type">{translate(p.type === 'SCRIPT' ? 'pm.processor.script' : 'pm.processor.wait')}</span>
              <span>{p.name || (p.type === 'WAIT' ? `${p.waitMs ?? 0} ms` : p.source === 'COMMON' ? scripts.find((s) => s.id === p.commonScriptId)?.name || '' : '')}</span>
            </Space>
            {!readOnly && (
              <Space size={2} onClick={(e) => e.stopPropagation()}>
                <Button size="mini" type="text" icon={<IconArrowUp />} disabled={i === 0} onClick={() => move(i, -1)} aria-label="up" />
                <Button size="mini" type="text" icon={<IconArrowDown />} disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label="down" />
                <Button size="mini" type="text" status="danger" icon={<IconDelete />} onClick={() => onChange(value.filter((_x, j) => j !== i))} aria-label="remove-processor" />
              </Space>
            )}
          </div>
          {open === i && (
            <div className="ms-processor-body">
              <Input size="small" value={p.name} readOnly={readOnly} placeholder={translate('pm.processor.namePlaceholder')} onChange={(v) => set(i, { name: v })} style={{ marginBottom: 8 }} />
              {p.type === 'WAIT' ? (
                <Space><span>{translate('pm.processor.waitMs')}</span><InputNumber size="small" min={0} max={60000} value={p.waitMs} disabled={readOnly} onChange={(v) => set(i, { waitMs: v })} style={{ width: 140 }} /></Space>
              ) : (
                <>
                  <Radio.Group type="button" size="small" value={p.source || 'INLINE'} disabled={readOnly} onChange={(v) => set(i, { source: v })} style={{ marginBottom: 8 }}>
                    <Radio value="INLINE">{translate('pm.processor.inline')}</Radio>
                    <Radio value="COMMON">{translate('pm.processor.common')}</Radio>
                  </Radio.Group>
                  {p.source === 'COMMON' ? (
                    <div>
                      <Select size="small" placeholder={translate('pm.processor.pickScript')} value={p.commonScriptId} disabled={readOnly} style={{ width: 320, marginBottom: 8 }}
                        onChange={(id) => { const s = scripts.find((x) => x.id === id); set(i, { commonScriptId: id, params: (s?.params || []).map((x) => ({ key: x.name, value: x.value, enabled: true })) }); }}>
                        {scripts.map((s) => <Select.Option key={s.id} value={s.id}>{s.name}</Select.Option>)}
                      </Select>
                      <div className="ms-form-hint">{translate('pm.processor.paramsHint')}</div>
                      <KvTable value={p.params || []} onChange={(v) => set(i, { params: v })} readOnly={readOnly} withDescription={false} keyTitle={translate('pm.script.paramName')} valueTitle={translate('pm.script.paramValue')} />
                    </div>
                  ) : (
                    <>
                      {!readOnly && <div style={{ marginBottom: 6 }}><SnippetMenu onPick={(c) => snippetApi.current?.insert(c)} /></div>}
                      <CodeArea value={p.script || ''} onChange={(v) => set(i, { script: v })} readOnly={readOnly} height={220} apiRef={snippetApi} />
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

/** Shows script logs returned by a run. */
export const ScriptLogs = ({ logs }: { logs?: { level: string; message: string; time?: string }[] }) => {
  const translate = useTranslate();
  if (!logs || logs.length === 0) return <div style={{ color: 'var(--color-text-4)' }}>{translate('pm.script.noLogs')}</div>;
  return (
    <div className="ms-script-logs" data-testid="script-logs">
      {logs.map((l, i) => <div key={i} className={`ms-log-${l.level.toLowerCase()}`}><span className="ms-log-level">{l.level}</span>{l.message}</div>)}
    </div>
  );
};

