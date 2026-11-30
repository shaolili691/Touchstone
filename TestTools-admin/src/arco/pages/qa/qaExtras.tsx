import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import DOMPurify from 'dompurify';
import {
  Button, Checkbox, DatePicker, Empty, Form, Input, InputNumber, Message, Modal, Radio, Select, Space, Spin, Table, Tag, Upload,
} from '@arco-design/web-react';
import { IconDelete, IconDownload, IconEye, IconUpload } from '@arco-design/web-react/icon';
import { API_URL, authHeaders, projectFetch, projectPath } from '../../../services/api.ts';
import { formatDateTime } from '../../../i18n/index.ts';
import { fileSizeLimitBytes } from '../../../context/TenantContext.tsx';
import { confirmDanger, TagList, useRun } from '../common.tsx';
import { MemberOption, MemberSelect, del, useEnumLabel } from './qaCommon.tsx';
import { XmindPreview } from './caseMinder.tsx';

/* ================= templates & custom fields ================= */

export type FieldView = { id: number; name: string; type: string; options: { value: string; text: string }[]; required: boolean; defaultValue?: string | null; remark?: string };
export type TemplateView = { id: number; name: string; description?: string; isDefault: boolean; internal: boolean; fields: FieldView[] };

export const useTemplates = (scene: 'case' | 'bug') => {
  const [templates, setTemplates] = useState<TemplateView[]>([]);
  useEffect(() => { projectFetch<TemplateView[]>(`/qa-templates/${scene}`).then(setTemplates).catch(() => setTemplates([])); }, [scene]);
  return templates;
};

export const templateName = (t: TemplateView, translate: (k: string) => string) => (t.internal ? translate('qa.template.defaultName') : t.name);

const parseDefault = (f: FieldView) => { try { return f.defaultValue ? JSON.parse(f.defaultValue) : undefined; } catch { return undefined; } };

/** Default values of a template (for new items). */
export const templateDefaults = (t?: TemplateView) => Object.fromEntries((t?.fields || []).map((f) => [String(f.id), parseDefault(f)]).filter(([, v]) => v !== undefined));

export const FieldInput = ({ field, value, onChange, members }: { field: FieldView; value: any; onChange: (v: any) => void; members: MemberOption[] }) => {
  const opts = field.options.map((o) => <Select.Option key={o.value} value={o.value}>{o.text}</Select.Option>);
  switch (field.type) {
    case 'TEXTAREA': return <Input.TextArea value={value} onChange={onChange} autoSize={{ minRows: 2, maxRows: 6 }} maxLength={5000} />;
    case 'SELECT': return <Select allowClear value={value} onChange={onChange}>{opts}</Select>;
    case 'MULTIPLE_SELECT': return <Select mode="multiple" allowClear value={value || []} onChange={onChange}>{opts}</Select>;
    case 'RADIO': return <Radio.Group value={value} onChange={onChange}>{field.options.map((o) => <Radio key={o.value} value={o.value}>{o.text}</Radio>)}</Radio.Group>;
    case 'CHECKBOX': return <Checkbox.Group value={value || []} onChange={onChange} options={field.options.map((o) => ({ label: o.text, value: o.value }))} />;
    case 'MEMBER': return <MemberSelect members={members} value={value} onChange={onChange} />;
    case 'MULTIPLE_MEMBER': return <MemberSelect multiple members={members} value={value || []} onChange={onChange} />;
    case 'DATE': return <DatePicker style={{ width: '100%' }} value={value} onChange={(v) => onChange(v || null)} />;
    case 'DATETIME': return <DatePicker showTime style={{ width: '100%' }} value={value} onChange={(v) => onChange(v || null)} />;
    case 'INT': return <InputNumber precision={0} value={value} onChange={(v) => onChange(v ?? null)} style={{ width: '100%' }} />;
    case 'FLOAT': return <InputNumber value={value} onChange={(v) => onChange(v ?? null)} style={{ width: '100%' }} />;
    case 'MULTIPLE_INPUT': return <Select mode="multiple" allowCreate value={value || []} onChange={onChange} />;
    default: return <Input value={value} onChange={onChange} maxLength={1000} />;
  }
};

/** Template picker + the template's custom fields (used in the right column of case / bug drawers). */
export const TemplateFieldsForm = ({ templates, templateId, onTemplate, values, onChange, members }: {
  templates: TemplateView[]; templateId?: number; onTemplate: (id: number) => void; values: Record<string, any>; onChange: (v: Record<string, any>) => void; members: MemberOption[];
}) => {
  const translate = useTranslate();
  const current = templates.find((t) => t.id === templateId) || templates.find((t) => t.isDefault);
  return (
    <>
      {templates.length > 1 && (
        <Form.Item label={translate('qa.template.template')}>
          <Select value={current?.id} onChange={onTemplate}>
            {templates.map((t) => <Select.Option key={t.id} value={t.id}>{templateName(t, translate)}</Select.Option>)}
          </Select>
        </Form.Item>
      )}
      {(current?.fields || []).map((f) => (
        <Form.Item key={f.id} label={f.name} required={f.required} extra={f.remark}>
          <FieldInput field={f} members={members} value={values[String(f.id)]} onChange={(v) => onChange({ ...values, [String(f.id)]: v })} />
        </Form.Item>
      ))}
    </>
  );
};

/** First required field without a value, if any. */
export const missingRequired = (templates: TemplateView[], templateId: number | undefined, values: Record<string, any>) => {
  const t = templates.find((x) => x.id === templateId) || templates.find((x) => x.isDefault);
  return t?.fields.find((f) => f.required && (values[String(f.id)] == null || values[String(f.id)] === '' || (Array.isArray(values[String(f.id)]) && !values[String(f.id)].length)));
};

export const fieldText = (f: FieldView, v: any, members: MemberOption[]): React.ReactNode => {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return <span style={{ color: 'var(--color-text-4)' }}>-</span>;
  const opt = (x: string) => f.options.find((o) => o.value === x)?.text || x;
  const mem = (id: number) => { const m = members.find((x) => x.userId === id); return m ? m.name || m.username : String(id); };
  switch (f.type) {
    case 'SELECT': case 'RADIO': return opt(v);
    case 'MULTIPLE_SELECT': case 'CHECKBOX': return <TagList items={(v as string[]).map(opt)} max={5} />;
    case 'MEMBER': return mem(v);
    case 'MULTIPLE_MEMBER': return <TagList items={(v as number[]).map(mem)} max={5} />;
    case 'MULTIPLE_INPUT': return <TagList items={v} max={5} />;
    case 'DATETIME': return formatDateTime(v);
    case 'DATE': return String(v).slice(0, 10);
    default: return <span style={{ whiteSpace: 'pre-wrap' }}>{String(v)}</span>;
  }
};

/* ================= attachments ================= */

type Attachment = { id: number; fileName: string; size: number; contentType?: string; createdBy: string; createdAt: string };
const sizeText = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const fetchBlob = async (id: number) => {
  const r = await fetch(`${API_URL}${projectPath(`/attachments/${id}/download`)}`, { headers: authHeaders() });
  if (!r.ok) throw new Error(String(r.status));
  return r.blob();
};
const kindOf = (a: Attachment) => {
  const ext = a.fileName.toLowerCase().split('.').pop() || '';
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'xmind') return 'xmind';
  if (['txt', 'log', 'json', 'xml', 'csv', 'md', 'yaml', 'yml', 'har', 'sql'].includes(ext)) return 'text';
  return null;
};

const Preview = ({ a, onClose }: { a: Attachment; onClose: () => void }) => {
  const translate = useTranslate();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [text, setText] = useState('');
  const kind = kindOf(a);
  const url = useMemo(() => (blob && (kind === 'image' || kind === 'pdf') ? URL.createObjectURL(kind === 'pdf' ? new Blob([blob], { type: 'application/pdf' }) : blob) : ''), [blob, kind]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => {
    fetchBlob(a.id).then(async (b) => { setBlob(b); if (kind === 'text') setText((await b.text()).slice(0, 200000)); }).catch(() => Message.error(translate('common.requestFailed')));
  }, [a.id, kind, translate]);
  return (
    <Modal visible title={a.fileName} footer={null} onCancel={onClose} style={{ width: kind === 'xmind' || kind === 'pdf' ? 1100 : 800 }}>
      {!blob ? <Spin style={{ display: 'block', margin: 48 }} />
        : kind === 'image' ? <img src={url} alt={a.fileName} style={{ maxWidth: '100%' }} />
        : kind === 'pdf' ? <iframe title={a.fileName} src={url} style={{ width: '100%', height: 620, border: 'none' }} />
        : kind === 'xmind' ? <XmindPreview blob={blob} />
        : <pre style={{ maxHeight: 560, overflow: 'auto', background: 'var(--color-text-n9)', padding: 12, whiteSpace: 'pre-wrap' }}>{text}</pre>}
    </Modal>
  );
};

export const AttachmentsPanel = ({ resourceType, resourceId, canEdit, onChanged }: { resourceType: 'case' | 'bug'; resourceId: number; canEdit: boolean; onChanged?: () => void }) => {
  const translate = useTranslate();
  const [rows, setRows] = useState<Attachment[] | null>(null);
  const [preview, setPreview] = useState<Attachment | null>(null);
  const [uploading, setUploading] = useState(false);
  const load = useCallback(() => projectFetch<Attachment[]>(`/attachments?resourceType=${resourceType}&resourceId=${resourceId}`).then(setRows).catch(() => setRows([])), [resourceType, resourceId]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(() => { load(); onChanged?.(); });

  const upload = async (file: File) => {
    if (file.size > fileSizeLimitBytes()) { Message.error(translate('error.attachment.tooLarge')); return false; }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('resourceType', resourceType); form.append('resourceId', String(resourceId)); form.append('file', file);
      const r = await fetch(`${API_URL}${projectPath('/attachments')}`, { method: 'POST', headers: authHeaders(), body: form });
      if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error(b.code ? translate(`error.${b.code}`, { _: b.message }) : translate('common.requestFailed')); }
      Message.success(translate('qa.attachment.uploaded', { name: file.name })); load(); onChanged?.();
    } catch (e: any) { Message.error(e.message); } finally { setUploading(false); }
    return false;
  };
  const download = async (a: Attachment) => {
    try { const b = await fetchBlob(a.id); const url = URL.createObjectURL(b); const el = document.createElement('a'); el.href = url; el.download = a.fileName; el.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    catch { Message.error(translate('common.requestFailed')); }
  };

  return (
    <div>
      {canEdit && (
        <Upload drag multiple showUploadList={false} beforeUpload={upload} disabled={uploading} style={{ marginBottom: 12 }}
          tip={translate('qa.attachment.tip')}>
          <div style={{ padding: 16, textAlign: 'center', color: 'var(--color-text-3)' }}>{uploading ? <Spin /> : <><IconUpload /> {translate('qa.attachment.drop')}</>}</div>
        </Upload>
      )}
      <Table<Attachment> size="small" rowKey="id" loading={rows === null} data={rows || []} pagination={false} border={false} noDataElement={<Empty description={translate('qa.attachment.empty')} />}
        columns={[
          { title: translate('qa.attachment.name'), dataIndex: 'fileName', ellipsis: true },
          { title: translate('qa.attachment.size'), dataIndex: 'size', width: 100, render: (v) => sizeText(v) },
          { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120 },
          { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
          {
            title: translate('common.actions'), dataIndex: 'op', width: 150,
            render: (_: any, a) => (
              <Space size={0}>
                {kindOf(a) && <Button type="text" size="small" icon={<IconEye />} aria-label="preview" onClick={() => setPreview(a)} />}
                <Button type="text" size="small" icon={<IconDownload />} aria-label="download" onClick={() => download(a)} />
                {canEdit && <Button type="text" size="small" status="danger" icon={<IconDelete />} aria-label="delete"
                  onClick={() => confirmDanger(translate('qa.attachment.deleteConfirm', { name: a.fileName }), '', translate('common.delete'), () => run(() => del(`/attachments/${a.id}`), 'common.deleted'))} />}
              </Space>
            ),
          },
        ]} />
      {preview && <Preview a={preview} onClose={() => setPreview(null)} />}
    </div>
  );
};

/* ================= rich text ================= */

const ReactQuill = React.lazy(async () => {
  await import('react-quill/dist/quill.snow.css');
  return import('react-quill');
});

const TOOLBAR = [[{ header: [1, 2, 3, false] }], ['bold', 'italic', 'underline', 'strike'], [{ color: [] }, { background: [] }],
  [{ list: 'ordered' }, { list: 'bullet' }], ['blockquote', 'code-block', 'link', 'image'], ['clean']];

export const RichEditor = ({ value, onChange, placeholder, height = 280 }: { value: string; onChange: (v: string) => void; placeholder?: string; height?: number }) => (
  <Suspense fallback={<Spin />}>
    <div className="ms-rich-editor" style={{ ['--ms-rich-height' as any]: `${height}px` }}>
      <ReactQuill theme="snow" value={value} onChange={onChange} placeholder={placeholder} modules={{ toolbar: TOOLBAR }} />
    </div>
  </Suspense>
);

/** Older content is plain text: show it as such; HTML is sanitized before rendering. */
export const RichView = ({ html, empty }: { html?: string | null; empty?: React.ReactNode }) => {
  if (!html || (!html.replace(/<[^>]*>/g, '').trim() && !/<img/i.test(html))) return <>{empty}</>;
  if (!/<[a-z][\s\S]*>/i.test(html)) return <div style={{ whiteSpace: 'pre-wrap' }}>{html}</div>;
  return <div className="ms-rich-view" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;
};

/** Plain text → editor HTML (when editing content that was saved before rich text existed). */
export const toEditorHtml = (v?: string | null) => (!v ? '' : /<[a-z][\s\S]*>/i.test(v) ? v : v.split('\n').map((l) => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;') || '<br>'}</p>`).join(''));

/* ================= bug statuses (configured per organization) ================= */

export type BugStatus = { code: string; name?: string | null; internal: boolean; isEnd: boolean };
export const useBugStatuses = () => {
  const label = useEnumLabel();
  const [meta, setMeta] = useState<{ statuses: BugStatus[]; flow: Record<string, string[]> }>({ statuses: [], flow: {} });
  useEffect(() => { projectFetch<any>('/qa-templates/bug-statuses').then(setMeta).catch(() => {}); }, []);
  const labelOf = useCallback((code?: string | null) => {
    if (!code) return '-';
    const s = meta.statuses.find((x) => x.code === code);
    return s && !s.internal ? s.name || code : label('bug', code);
  }, [meta, label]);
  return { ...meta, labelOf };
};

const BUG_COLORS: Record<string, string> = { NEW: 'arcoblue', IN_PROCESS: 'orange', RESOLVED: 'green', REJECTED: 'gray', CLOSED: 'gray' };
export const BugStatusTag = ({ code, labelOf, statuses }: { code?: string | null; labelOf: (c?: string | null) => string; statuses?: BugStatus[] }) => {
  if (!code) return <span style={{ color: 'var(--color-text-4)' }}>-</span>;
  const s = statuses?.find((x) => x.code === code);
  return <Tag size="small" color={BUG_COLORS[code] || (s?.isEnd ? 'gray' : 'purple')}>{labelOf(code)}</Tag>;
};
