import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Checkbox, Divider, Drawer, Empty, Form, Input, Message, Modal, Radio, Space, Spin, Table, TableColumnProps, Tabs, Tag,
} from '@arco-design/web-react';
import { IconDelete, IconPlayArrow, IconPlus } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList, useRun } from '../common.tsx';
import { TagsInput, del, post, put, usePagedList } from '../qa/qaCommon.tsx';
import { CodeArea, ScriptLogs, SnippetMenu } from './pmCommon.tsx';

type Param = { name: string; value?: string; required: boolean; description?: string };
type ScriptRow = {
  id: number; name: string; description?: string; status: 'DRAFT' | 'PASSED'; type: string; tags: string[]; params: Param[]; script: string;
  createdBy: string; createdAt: string; updatedBy?: string; updatedAt: string;
};
type TestResult = { success: boolean; error?: string; stopped: boolean; stopMessage?: string; durationMs: number; logs: { level: string; message: string }[]; assertions: { passed: boolean; message?: string }[]; vars: Record<string, string> };
type HistoryRow = { id: number; version: number; action: string; createdBy: string; createdAt: string; snapshot: any };

const blank = (): Omit<ScriptRow, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'type'> => ({ name: '', description: '', status: 'DRAFT', tags: [], params: [], script: '' });

export const StatusTag = ({ status }: { status: string }) => {
  const translate = useTranslate();
  return status === 'PASSED'
    ? <Tag size="small" color="green">{translate('pm.script.passed')}</Tag>
    : <Tag size="small" color="gray">{translate('pm.script.draft')}</Tag>;
};

/** Params of a script: name, value, required, description. */
const ParamsTable = ({ value, onChange }: { value: Param[]; onChange: (v: Param[]) => void }) => {
  const translate = useTranslate();
  const rows = [...value, { name: '', value: '', required: false, description: '', __new: true } as any];
  const set = (i: number, patch: Partial<Param>) => (i >= value.length ? onChange([...value, { name: '', value: '', required: false, description: '', ...patch }]) : onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p))));
  const columns: TableColumnProps<any>[] = [
    { title: translate('pm.script.paramName'), dataIndex: 'name', render: (_: any, r: Param, i) => <Input size="small" value={r.name} onChange={(v) => set(i, { name: v })} placeholder={translate('pm.kv.keyPlaceholder')} /> },
    { title: translate('pm.script.required'), dataIndex: 'required', width: 70, render: (_: any, r: any, i) => (r.__new ? null : <Checkbox checked={r.required} onChange={(c) => set(i, { required: c })} />) },
    { title: translate('pm.script.paramValue'), dataIndex: 'value', render: (_: any, r: Param, i) => <Input size="small" value={r.value} onChange={(v) => set(i, { value: v })} /> },
    { title: translate('common.description'), dataIndex: 'description', render: (_: any, r: Param, i) => <Input size="small" value={r.description} onChange={(v) => set(i, { description: v })} /> },
    { title: '', dataIndex: 'op', width: 44, render: (_: any, r: any, i) => (r.__new ? null : <Button size="mini" type="text" status="danger" icon={<IconDelete />} onClick={() => onChange(value.filter((_x, j) => j !== i))} aria-label="remove-param" />) },
  ];
  return <Table size="small" rowKey={(r) => String(rows.indexOf(r))} columns={columns} data={rows} pagination={false} border={{ wrapper: true, cell: true }} className="ms-kv-table" />;
};

const ScriptDrawer = ({ row, onClose, onSaved }: { row: ScriptRow | null; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [form, setForm] = useState(() => (row ? { name: row.name, description: row.description || '', status: row.status, tags: row.tags, params: row.params, script: row.script } : blank()));
  const [tab, setTab] = useState('detail');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [saving, setSaving] = useState(false);
  const snippet = useRef<{ insert: (t: string) => void } | null>(null);
  const canEdit = tenant.can(row ? 'project.script:update' : 'project.script:add');
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const loadHistory = useCallback(() => { if (row) projectFetch<HistoryRow[]>(`/common-scripts/${row.id}/history`).then(setHistory).catch(() => setHistory([])); }, [row]);
  useEffect(() => { if (tab === 'history') loadHistory(); }, [tab, loadHistory]);
  const run = useRun(() => { loadHistory(); onSaved(); });

  const test = async () => {
    setTesting(true);
    try { setResult(await post('/common-scripts/test', { script: form.script, params: form.params })); } catch (e: any) { Message.error(e.message); } finally { setTesting(false); }
  };
  const save = async () => {
    if (!form.name.trim()) { Message.warning(translate('pm.script.nameRequired')); return; }
    setSaving(true);
    try {
      const body = { ...form, name: form.name.trim(), params: form.params.filter((p) => p.name.trim()) };
      if (row) await put(`/common-scripts/${row.id}`, body); else await post('/common-scripts', body);
      Message.success(translate('common.saved')); onSaved(); onClose();
    } catch (e: any) { Message.error(e.message); } finally { setSaving(false); }
  };

  return (
    <Drawer visible width={1000} title={translate(row ? 'pm.script.edit' : 'pm.script.add')} onCancel={onClose} unmountOnExit
      footer={canEdit ? (
        <Space>
          <Button onClick={onClose}>{translate('common.cancel')}</Button>
          <Button type="primary" loading={saving} onClick={save} data-testid="script-save">{translate('common.save')}</Button>
        </Space>
      ) : null}>
      <Tabs activeTab={tab} onChange={setTab}>
        <Tabs.TabPane key="detail" title={translate('pm.script.detail')}>
          <Form layout="vertical">
            <Form.Item label={translate('pm.script.name')} required>
              <Input value={form.name} onChange={set('name')} maxLength={255} placeholder={translate('pm.script.namePlaceholder')} readOnly={!canEdit} />
            </Form.Item>
            <Form.Item label={translate('pm.script.status')}>
              <Radio.Group value={form.status} onChange={set('status')} disabled={!canEdit}>
                <Radio value="DRAFT">{translate('pm.script.draft')}</Radio>
                <Radio value="PASSED">{translate('pm.script.passed')}</Radio>
              </Radio.Group>
              <div className="ms-form-hint">{translate('pm.script.statusHint')}</div>
            </Form.Item>
            <Form.Item label={translate('common.tags')}><TagsInput value={form.tags} onChange={set('tags')} /></Form.Item>
            <Form.Item label={translate('common.description')}><Input.TextArea value={form.description} onChange={set('description')} maxLength={1000} readOnly={!canEdit} autoSize={{ minRows: 2 }} /></Form.Item>
            <Form.Item label={translate('pm.script.inputParams')}><ParamsTable value={form.params} onChange={set('params')} /></Form.Item>
            <Form.Item label={(
              <Space>
                <span>{translate('pm.script.script')}</span>
                <span className="ms-form-hint" style={{ margin: 0 }}>JavaScript</span>
              </Space>
            )}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Space>{canEdit && <SnippetMenu onPick={(c) => snippet.current?.insert(c)} />}</Space>
                <Button size="small" type="primary" icon={<IconPlayArrow />} loading={testing} onClick={test} data-testid="script-test">{translate('pm.script.test')}</Button>
              </div>
              <CodeArea value={form.script} onChange={set('script')} readOnly={!canEdit} height={320} apiRef={snippet} placeholder={translate('pm.script.scriptPlaceholder')} />
              <div className="ms-form-hint">{translate('pm.script.apiHint')}</div>
            </Form.Item>
            {result && (
              <div className="ms-script-result" data-testid="script-result">
                <Space style={{ marginBottom: 8 }}>
                  <span style={{ fontWeight: 500 }}>{translate('pm.script.result')}</span>
                  <Tag color={result.success && result.assertions.every((a) => a.passed) ? 'green' : 'red'}>
                    {translate(result.success && result.assertions.every((a) => a.passed) ? 'pm.script.testSuccess' : 'pm.script.testFailed')}
                  </Tag>
                  <span style={{ color: 'var(--color-text-4)' }}>{result.durationMs} ms</span>
                  {result.stopped && <Tag color="orange">stopTest {result.stopMessage}</Tag>}
                </Space>
                {result.error && <div className="ms-log-error" style={{ marginBottom: 8 }}>{result.error}</div>}
                <ScriptLogs logs={result.logs} />
                {result.assertions.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    {result.assertions.map((a, i) => <div key={i}><Tag size="small" color={a.passed ? 'green' : 'red'}>{a.passed ? 'PASS' : 'FAIL'}</Tag> {a.message}</div>)}
                  </div>
                )}
                {Object.keys(result.vars).length > 0 && <pre className="ms-script-vars">{JSON.stringify(result.vars, null, 2)}</pre>}
              </div>
            )}
          </Form>
        </Tabs.TabPane>
        {row && (
          <Tabs.TabPane key="history" title={translate('pm.script.history')}>
            {history === null ? <Spin /> : history.length === 0 ? <Empty /> : (
              <Table<HistoryRow> rowKey="id" size="small" pagination={false} data={history} border={false}
                columns={[
                  { title: translate('pm.script.version'), dataIndex: 'version', width: 90 },
                  { title: translate('pm.script.actionType'), dataIndex: 'action', width: 110, render: (v) => translate(`pm.script.actions.${v}`) },
                  { title: translate('pm.script.actionUser'), dataIndex: 'createdBy', width: 140 },
                  { title: translate('common.updatedAt'), dataIndex: 'createdAt', width: 180, render: (v) => formatDateTime(v) },
                  {
                    title: translate('common.actions'), dataIndex: 'op',
                    render: (_: any, h) => (
                      <Space size={0}>
                        <Button type="text" size="small" onClick={() => Modal.info({ title: `${translate('pm.script.version')} ${h.version}`, style: { width: 720 }, content: <CodeArea value={h.snapshot?.script || ''} readOnly height={360} /> })}>{translate('pm.script.view')}</Button>
                        {tenant.can('project.script:update') && h.version !== history[0].version && (
                          <Button type="text" size="small" onClick={() => run(async () => {
                            await post(`/common-scripts/${row.id}/history/${h.id}/recover`);
                            const s = h.snapshot;
                            setForm({ name: s.name, description: s.description || '', status: s.status, tags: s.tags || [], params: s.params || [], script: s.script || '' });
                          }, 'pm.script.recovered')}>{translate('pm.script.recover')}</Button>
                        )}
                      </Space>
                    ),
                  },
                ]} />
            )}
          </Tabs.TabPane>
        )}
      </Tabs>
    </Drawer>
  );
};

/** Project management › Common script (baseline commonScript). */
export const CommonScriptPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [keyword, setKeyword] = useState('');
  const [editing, setEditing] = useState<ScriptRow | null | 'new'>(null);
  const params = useMemo(() => ({ keyword: keyword || undefined }), [keyword]);
  const list = usePagedList<ScriptRow>('/common-scripts', params);
  const run = useRun(list.reload);
  const canAdd = tenant.can('project.script:add');

  const columns: TableColumnProps<ScriptRow>[] = [
    { title: translate('pm.script.name'), dataIndex: 'name', width: 220, ellipsis: true, render: (v, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => setEditing(r)}>{v}</span> },
    { title: translate('common.description'), dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
    { title: translate('pm.script.status'), dataIndex: 'status', width: 110, render: (v) => <StatusTag status={v} /> },
    { title: translate('common.tags'), dataIndex: 'tags', width: 180, render: (_: any, r) => <TagList items={r.tags} /> },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, ellipsis: true },
    { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 180, render: (v) => formatDateTime(v) },
    { title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 180, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 140, fixed: 'right',
      render: (_: any, r) => (
        <span className="ms-row-ops">
          <Button type="text" size="small" onClick={() => setEditing(r)}>{translate(tenant.can('project.script:update') ? 'common.edit' : 'pm.script.view')}</Button>
          {tenant.can('project.script:delete') && (
            <>
              <Divider type="vertical" />
              <Button type="text" size="small" status="danger" onClick={() => Modal.confirm({
                title: translate('pm.script.deleteTitle', { name: r.name }), content: translate('pm.script.deleteContent'), okButtonProps: { status: 'danger' },
                onOk: () => run(() => del(`/common-scripts/${r.id}`), 'common.deleted'),
              })}>{translate('common.delete')}</Button>
            </>
          )}
        </span>
      ),
    },
  ];

  return (
    <MsCard full>
      <div className="ms-case-toolbar">
        {canAdd ? <Button type="primary" icon={<IconPlus />} onClick={() => setEditing('new')} data-testid="script-add">{translate('pm.script.add')}</Button> : <span />}
        <Input.Search allowClear style={{ width: 240 }} placeholder={translate('pm.script.searchHint')} onSearch={(v) => setKeyword(v.trim())} onClear={() => setKeyword('')} />
      </div>
      <Table<ScriptRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} border={false} scroll={{ x: 1300 }}
        pagination={{ ...list.pagination, showJumper: true }}
        noDataElement={!keyword && canAdd ? (
          <div className="ms-table-empty">{translate('pm.script.empty')}<Button type="text" size="small" onClick={() => setEditing('new')}>{translate('pm.script.add')}</Button></div>
        ) : <Empty />} />
      {editing && <ScriptDrawer row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={list.reload} />}
    </MsCard>
  );
};

