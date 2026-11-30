import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Drawer, Dropdown, Form, Input, Menu, Message, Modal, Radio, Select, Space, Spin, Table, TableColumnProps, Tabs,
} from '@arco-design/web-react';
import { IconDown, IconMore, IconPlus } from '@arco-design/web-react/icon';
import { API_URL, authHeaders, projectFetch, projectPath } from '../../../services/api.ts';
import { useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList, confirmDanger, useRun } from '../common.tsx';
import { FollowButton } from '../workbench/follow.tsx';
import {
  CasePickerModal, CommentsPanel, EnumSelect, EnumTag, HistoryPanel, InfoRow, MemberSelect, TagsInput, del, post, put, qs, useMembers, usePagedList,
} from './qaCommon.tsx';
import {
  AttachmentsPanel, BugStatus, BugStatusTag, RichEditor, RichView, TemplateFieldsForm, fieldText, missingRequired, templateDefaults, toEditorHtml, useBugStatuses, useTemplates,
} from './qaExtras.tsx';

type BugRow = {
  id: number; num: number; title: string; status: string; severity: string; handlerId?: number; handlerName?: string; tags: string[]; platform: string;
  caseCount: number; createdBy: string; createdAt: string; updatedBy?: string; updatedAt: string; deletedAt?: string; deletedBy?: string;
};
type BugDetail = { bug: BugRow; content?: string; nextStatuses: string[]; templateId?: number; fields: Record<string, any>; attachments: number; cases: { caseId: number; num: number; name: string; priority: string; execResult: string; deleted: boolean; planId?: number; planName?: string }[] };

/* ================= create / edit ================= */

export const BugEditDrawer = ({ id, initialCaseIds, initialTitle, planId, onClose, onSaved }: {
  id: number | null; initialCaseIds?: number[]; initialTitle?: string; planId?: number; onClose: () => void; onSaved: (id: number) => void;
}) => {
  const translate = useTranslate();
  const members = useMembers();
  const templates = useTemplates('bug');
  const bs = useBugStatuses();
  const [templateId, setTemplateId] = useState<number | undefined>();
  const [fields, setFields] = useState<Record<string, any>>({});
  useEffect(() => { if (!id && templates.length && templateId === undefined) { const t = templates.find((x) => x.isDefault); setTemplateId(t?.id); setFields(templateDefaults(t)); } }, [id, templates, templateId]);
  const [loading, setLoading] = useState(!!id);
  const [status, setStatus] = useState('NEW');
  const [next, setNext] = useState<string[]>([]);
  const [form, setForm] = useState({ title: initialTitle || '', content: '', severity: 'NORMAL', handlerId: undefined as number | undefined, tags: [] as string[] });
  const run = useRun();
  useEffect(() => {
    if (!id) return;
    projectFetch<BugDetail>(`/bugs/${id}`).then((d) => {
      setForm({ title: d.bug.title, content: toEditorHtml(d.content), severity: d.bug.severity, handlerId: d.bug.handlerId ?? undefined, tags: d.bug.tags });
      setTemplateId(d.templateId ?? undefined); setFields(d.fields || {});
      setStatus(d.bug.status); setNext(d.nextStatuses);
    }).catch((e) => Message.error(e.message)).finally(() => setLoading(false));
  }, [id]);
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    const missing = missingRequired(templates, templateId, fields);
    if (missing) { Message.warning(translate('qa.template.fieldRequired', { name: missing.name })); return; }
    let created: any;
    const body = { ...form, handlerId: form.handlerId ?? null, status: id ? status : undefined, caseIds: id ? undefined : initialCaseIds, planId, templateId, fields };
    if (await run(async () => { created = id ? await put(`/bugs/${id}`, body) : await post('/bugs', body); })) { onSaved(id || created?.id); onClose(); }
  };
  return (
    <Drawer visible width={900} title={translate(id ? 'qa.bug.edit' : 'qa.bug.create')} onCancel={onClose} unmountOnExit
      footer={<Space><Button onClick={onClose}>{translate('common.cancel')}</Button><Button type="primary" disabled={!form.title.trim()} onClick={save}>{translate('common.save')}</Button></Space>}>
      {loading ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <div style={{ display: 'flex', gap: 24 }}>
          <Form layout="vertical" style={{ flex: 1, minWidth: 0 }}>
            <Form.Item label={translate('qa.bug.title')} required><Input value={form.title} onChange={set('title')} maxLength={300} showWordLimit /></Form.Item>
            <Form.Item label={translate('qa.bug.content')}>
              <RichEditor value={form.content} onChange={set('content')} placeholder={translate('qa.bug.contentPlaceholder')} height={320} />
            </Form.Item>
            {!id && initialCaseIds?.length ? <div style={{ color: 'var(--color-text-3)' }}>{translate('qa.bug.willLinkCases', { count: initialCaseIds.length })}</div> : null}
          </Form>
          <Form layout="vertical" style={{ width: 260, flexShrink: 0, borderLeft: '1px solid var(--color-text-n8)', paddingLeft: 24 }}>
            <Form.Item label={translate('qa.bug.handler')}><MemberSelect members={members} value={form.handlerId} onChange={set('handlerId')} placeholder={translate('qa.bug.handlerPlaceholder')} /></Form.Item>
            {id && (
              <Form.Item label={translate('qa.bug.status')}>
                <Select value={status} onChange={setStatus}>{[status, ...next].map((c) => <Select.Option key={c} value={c}>{bs.labelOf(c)}</Select.Option>)}</Select>
              </Form.Item>
            )}
            <Form.Item label={translate('qa.bug.severity')} required><EnumSelect kind="severity" allowClear={false} value={form.severity} onChange={set('severity')} /></Form.Item>
            <Form.Item label={translate('common.tags')}><TagsInput value={form.tags} onChange={set('tags')} /></Form.Item>
            <TemplateFieldsForm templates={templates} templateId={templateId} members={members} values={fields} onChange={setFields}
              onTemplate={(tid) => { setTemplateId(tid); if (!id) setFields(templateDefaults(templates.find((t) => t.id === tid))); }} />
          </Form>
        </div>
      )}
    </Drawer>
  );
};

/* ================= status switch (flow-aware) ================= */

const StatusDropdown = ({ bug, flow, onChange, labelOf, statuses }: { bug: BugRow; flow: Record<string, string[]>; onChange: (s: string) => void; labelOf: (c?: string | null) => string; statuses: BugStatus[] }) => {
  const next = flow[bug.status] || [];
  if (!next.length) return <BugStatusTag code={bug.status} labelOf={labelOf} statuses={statuses} />;
  return (
    <Dropdown trigger="click" droplist={<Menu onClickMenuItem={onChange}>{next.map((s) => <Menu.Item key={s}>{labelOf(s)}</Menu.Item>)}</Menu>}>
      <span style={{ cursor: 'pointer' }}><BugStatusTag code={bug.status} labelOf={labelOf} statuses={statuses} /><IconDown style={{ fontSize: 10, color: 'var(--color-text-4)' }} /></span>
    </Dropdown>
  );
};

/* ================= detail ================= */

export const BugDetailDrawer = ({ id, onClose, onChanged, onEdit }: { id: number; onClose: () => void; onChanged: () => void; onEdit: (id: number) => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [d, setD] = useState<BugDetail | null>(null);
  const [picking, setPicking] = useState(false);
  const templates = useTemplates('bug');
  const members = useMembers();
  const bs = useBugStatuses();
  const load = useCallback(() => projectFetch<BugDetail>(`/bugs/${id}`).then(setD).catch((e) => Message.error(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(() => { load(); onChanged(); });
  const canEdit = tenant.can('bug:update') && !!d && !d.bug.deletedAt;
  return (
    <Drawer visible width={1000} footer={null} onCancel={onClose} unmountOnExit
      title={d ? <span><span style={{ color: 'rgb(var(--primary-5))', marginRight: 8 }}>[{d.bug.num}]</span>{d.bug.title}</span> : ''}>
      {!d ? <Spin style={{ display: 'block', margin: 48 }} /> : (
        <>
          <Space style={{ marginBottom: 8 }}>
            {canEdit && <Button type="outline" onClick={() => onEdit(id)}>{translate('common.edit')}</Button>}
            {!d.bug.deletedAt && <FollowButton type="bug" id={id} size="default" />}
          </Space>
          <Tabs defaultActiveTab="detail">
            <Tabs.TabPane key="detail" title={translate('qa.case.tabDetail')}>
              <div style={{ display: 'flex', gap: 24 }}>
                <div style={{ flex: 1, minWidth: 0 }}><RichView html={d.content} empty={<span style={{ color: 'var(--color-text-4)' }}>{translate('qa.bug.noContent')}</span>} /></div>
                <div style={{ width: 260, flexShrink: 0, borderLeft: '1px solid var(--color-text-n8)', paddingLeft: 24 }}>
                  <InfoRow label={translate('qa.bug.status')}>
                    {canEdit ? <StatusDropdown bug={d.bug} flow={{ [d.bug.status]: d.nextStatuses }} labelOf={bs.labelOf} statuses={bs.statuses} onChange={(s) => run(() => put(`/bugs/${id}/status`, { status: s }))} /> : <BugStatusTag code={d.bug.status} labelOf={bs.labelOf} statuses={bs.statuses} />}
                  </InfoRow>
                  <InfoRow label={translate('qa.bug.severity')}><EnumTag kind="severity" code={d.bug.severity} /></InfoRow>
                  <InfoRow label={translate('qa.bug.handler')}>{d.bug.handlerName || '-'}</InfoRow>
                  <InfoRow label={translate('common.tags')}><TagList items={d.bug.tags} max={5} /></InfoRow>
                  {(templates.find((t) => t.id === d.templateId) || templates.find((t) => t.isDefault))?.fields.map((f) => (
                    <InfoRow key={f.id} label={f.name}>{fieldText(f, d.fields?.[String(f.id)], members)}</InfoRow>
                  ))}
                  <InfoRow label={translate('qa.bug.platform')}>{d.bug.platform}</InfoRow>
                  <InfoRow label={translate('common.createdBy')}>{d.bug.createdBy}</InfoRow>
                  <InfoRow label={translate('common.createdAt')}>{formatDateTime(d.bug.createdAt)}</InfoRow>
                  <InfoRow label={translate('common.updatedAt')}>{formatDateTime(d.bug.updatedAt)}</InfoRow>
                </div>
              </div>
            </Tabs.TabPane>
            <Tabs.TabPane key="cases" title={`${translate('qa.bug.tabCases')} ${d.cases.length}`}>
              {canEdit && <Button type="primary" icon={<IconPlus />} style={{ marginBottom: 12 }} onClick={() => setPicking(true)}>{translate('qa.bug.linkCases')}</Button>}
              <Table size="small" rowKey="caseId" data={d.cases} pagination={false} border={false} noDataElement={translate('common.empty')}
                columns={[
                  { title: 'ID', dataIndex: 'num', width: 100 },
                  { title: translate('qa.case.name'), dataIndex: 'name', ellipsis: true },
                  { title: translate('qa.case.priority'), dataIndex: 'priority', width: 90, render: (v) => <EnumTag kind="priority" code={v} /> },
                  { title: translate('qa.case.execResult'), dataIndex: 'execResult', width: 100, render: (v) => <EnumTag kind="exec" code={v} /> },
                  { title: translate('qa.plan.name'), dataIndex: 'planName', width: 160, ellipsis: true, render: (v) => v || '-' },
                  {
                    title: translate('common.actions'), dataIndex: 'op', width: 100,
                    render: (_: any, r: any) => canEdit && <Button type="text" size="small" onClick={() => run(() => del(`/bugs/${id}/cases/${r.caseId}`))}>{translate('qa.disassociate')}</Button>,
                  },
                ]} />
            </Tabs.TabPane>
            <Tabs.TabPane key="attachments" title={`${translate('qa.attachment.title')} ${d.attachments}`}>
              <AttachmentsPanel resourceType="bug" resourceId={id} canEdit={canEdit} onChanged={load} />
            </Tabs.TabPane>
            <Tabs.TabPane key="comments" title={translate('qa.comment.title')}>
              <CommentsPanel base={`/bugs/${id}`} canComment={tenant.can('bug:comment')} />
            </Tabs.TabPane>
            <Tabs.TabPane key="history" title={translate('qa.history.title')}>
              <HistoryPanel path={`/bugs/${id}/history`} />
            </Tabs.TabPane>
          </Tabs>
          {picking && (
            <CasePickerModal title={translate('qa.bug.linkCases')} onClose={() => setPicking(false)}
              onOk={(ids) => run(() => post(`/bugs/${id}/cases`, { caseIds: ids }))} />
          )}
        </>
      )}
    </Drawer>
  );
};

/* ================= list ================= */

/** Bug list. `recycle` = the recycle bin view (restore / delete permanently). */
export const BugListPage = ({ recycle }: { recycle?: boolean }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const members = useMembers();
  const bs = useBugStatuses();
  const flow = bs.flow;
  const [filters, setFilters] = useState({ keyword: '', status: undefined as string | undefined, severity: undefined as string | undefined, handlerId: undefined as number | undefined, mine: '' });
  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<number | null | 'new'>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [batchEdit, setBatchEdit] = useState(false);
  const [batchForm, setBatchForm] = useState<{ field: 'handler' | 'status'; handlerId?: number; status?: string }>({ field: 'handler' });
  const params = useMemo(() => ({ ...filters, deleted: recycle || undefined }), [filters, recycle]);
  const list = usePagedList<BugRow>('/bugs', params);
  const refresh = useCallback(() => { list.reload(); setSelected([]); }, [list]);
  const run = useRun(refresh);
  const canEdit = tenant.can('bug:update');

  const exportCsv = async () => {
    try {
      const r = await fetch(`${API_URL}${projectPath('/bugs/export')}${qs(params)}`, { headers: authHeaders() });
      if (!r.ok) throw new Error(translate('common.requestFailed'));
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = `bugs-${Date.now()}.csv`; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { Message.error(e.message); }
  };

  const columns: TableColumnProps<BugRow>[] = [
    { title: 'ID', dataIndex: 'num', width: 100, render: (v, r) => <Button type="text" size="mini" onClick={() => setViewing(r.id)}>{v}</Button> },
    { title: translate('qa.bug.title'), dataIndex: 'title', width: 280, ellipsis: true, render: (v, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => setViewing(r.id)}>{v}</span> },
    {
      title: translate('qa.bug.status'), dataIndex: 'status', width: 120,
      render: (_: any, r) => (canEdit && !recycle ? <StatusDropdown bug={r} flow={flow} labelOf={bs.labelOf} statuses={bs.statuses} onChange={(s) => run(() => put(`/bugs/${r.id}/status`, { status: s }))} /> : <BugStatusTag code={r.status} labelOf={bs.labelOf} statuses={bs.statuses} />),
    },
    { title: translate('qa.bug.severity'), dataIndex: 'severity', width: 100, render: (v) => <EnumTag kind="severity" code={v} /> },
    { title: translate('qa.bug.handler'), dataIndex: 'handlerName', width: 130, render: (v) => v || '-' },
    { title: translate('common.tags'), dataIndex: 'tags', width: 180, render: (_: any, r) => <TagList items={r.tags} /> },
    { title: translate('qa.bug.caseCount'), dataIndex: 'caseCount', width: 90 },
    ...(recycle ? [
      { title: translate('qa.deletedBy'), dataIndex: 'deletedBy', width: 120 },
      { title: translate('qa.deletedAt'), dataIndex: 'deletedAt', width: 170, render: (v: string) => formatDateTime(v) },
    ] : [
      { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120 },
      { title: translate('common.createdAt'), dataIndex: 'createdAt', width: 170, render: (v: string) => formatDateTime(v) },
      { title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 170, render: (v: string) => formatDateTime(v) },
    ]),
    {
      title: translate('common.actions'), dataIndex: 'op', width: 150, fixed: 'right',
      render: (_: any, r) => (recycle ? tenant.can('bug:delete') && (
        <Space size={0}>
          <Button type="text" size="small" onClick={() => run(() => post('/bugs/batch-restore', { ids: [r.id] }), 'common.restored')}>{translate('common.restore')}</Button>
          <Button type="text" size="small" status="danger" onClick={() => confirmDanger(translate('qa.deleteForeverConfirm', { count: 1 }), translate('qa.deleteForeverHint'), translate('qa.deleteForever'),
            () => run(() => post('/bugs/batch-delete-permanently', { ids: [r.id] }), 'common.deleted'))}>{translate('qa.deleteForever')}</Button>
        </Space>
      ) : (
        <Space size={0}>
          {canEdit && <Button type="text" size="small" onClick={() => setEditing(r.id)}>{translate('common.edit')}</Button>}
          {tenant.can('bug:delete') && (
            <Dropdown trigger="click" position="br" droplist={(
              <Menu onClickMenuItem={() => confirmDanger(translate('qa.bug.deleteConfirm', { name: r.title }), translate('qa.bug.deleteHint'), translate('common.delete'), () => run(() => del(`/bugs/${r.id}`), 'common.deleted'))}>
                <Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item>
              </Menu>
            )}><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown>
          )}
        </Space>
      )),
    },
  ];

  return (
    <MsCard full>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, gap: 8, flexWrap: 'wrap' }}>
        <Space>
          {!recycle && tenant.can('bug:add') && <Button type="primary" icon={<IconPlus />} onClick={() => setEditing('new')}>{translate('qa.bug.create')}</Button>}
          {!recycle && tenant.can('bug:export') && <Button onClick={exportCsv}>{translate('qa.export.button')}</Button>}
          {!recycle && (
            <Radio.Group type="button" value={filters.mine} onChange={(v) => setFilters((f) => ({ ...f, mine: v }))}>
              <Radio value="">{translate('qa.bug.all')}</Radio>
              <Radio value="assigned">{translate('qa.bug.assignedToMe')}</Radio>
              <Radio value="created">{translate('qa.bug.createdByMe')}</Radio>
            </Radio.Group>
          )}
        </Space>
        <Space wrap>
          <Select allowClear placeholder={translate('qa.bug.status')} value={filters.status} onChange={(v) => setFilters((f) => ({ ...f, status: v }))} style={{ width: 120 }}>
            {bs.statuses.map((x) => <Select.Option key={x.code} value={x.code}>{bs.labelOf(x.code)}</Select.Option>)}
          </Select>
          <EnumSelect kind="severity" placeholder={translate('qa.bug.severity')} value={filters.severity} onChange={(v) => setFilters((f) => ({ ...f, severity: v }))} style={{ width: 120 }} />
          <MemberSelect members={members} value={filters.handlerId} onChange={(v) => setFilters((f) => ({ ...f, handlerId: v }))} placeholder={translate('qa.bug.handler')} style={{ width: 150 }} />
          <Input.Search allowClear style={{ width: 240 }} placeholder={translate('qa.bug.searchHint')} onSearch={(v) => setFilters((f) => ({ ...f, keyword: v }))} onClear={() => setFilters((f) => ({ ...f, keyword: '' }))} />
        </Space>
      </div>
      <Table<BugRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} pagination={list.pagination} scroll={{ x: 1600 }} border={false}
        rowSelection={{ type: 'checkbox', selectedRowKeys: selected, onChange: (keys) => setSelected(keys as number[]) }} noDataElement={translate('common.empty')} />
      {selected.length > 0 && (
        <div className="ms-batch-bar">
          <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
          {!recycle && canEdit && <Button size="small" onClick={() => { setBatchForm({ field: 'handler' }); setBatchEdit(true); }}>{translate('qa.batchEdit')}</Button>}
          {!recycle && tenant.can('bug:delete') && (
            <Button size="small" status="danger" onClick={() => confirmDanger(translate('qa.bug.batchDeleteConfirm', { count: selected.length }), translate('qa.bug.deleteHint'), translate('common.delete'),
              () => run(() => post('/bugs/batch-delete', { ids: selected }), 'common.deleted'))}>{translate('common.delete')}</Button>
          )}
          {recycle && tenant.can('bug:delete') && (
            <>
              <Button size="small" onClick={() => run(() => post('/bugs/batch-restore', { ids: selected }), 'common.restored')}>{translate('common.restore')}</Button>
              <Button size="small" status="danger" onClick={() => confirmDanger(translate('qa.deleteForeverConfirm', { count: selected.length }), translate('qa.deleteForeverHint'), translate('qa.deleteForever'),
                () => run(() => post('/bugs/batch-delete-permanently', { ids: selected }), 'common.deleted'))}>{translate('qa.deleteForever')}</Button>
            </>
          )}
          <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
        </div>
      )}
      {batchEdit && (
        <Modal visible title={translate('qa.batchEdit')} onCancel={() => setBatchEdit(false)}
          okButtonProps={{ disabled: batchForm.field === 'status' ? !batchForm.status : false }}
          onOk={async () => {
            const body = batchForm.field === 'handler' ? { ids: selected, handlerId: batchForm.handlerId ?? null, clearHandler: !batchForm.handlerId } : { ids: selected, status: batchForm.status };
            let skipped = 0;
            const ok = await run(async () => { const r = await post('/bugs/batch-edit', body); skipped = r.skipped; });
            if (ok) { if (skipped) Message.warning(translate('qa.bug.batchSkipped', { count: skipped })); setBatchEdit(false); }
          }}>
          <Form layout="vertical">
            <Form.Item label={translate('qa.batchField')}>
              <Radio.Group value={batchForm.field} onChange={(v) => setBatchForm({ field: v })}>
                <Radio value="handler">{translate('qa.bug.handler')}</Radio>
                <Radio value="status">{translate('qa.bug.status')}</Radio>
              </Radio.Group>
            </Form.Item>
            <Form.Item label={translate('qa.batchValue')}>
              {batchForm.field === 'handler'
                ? <MemberSelect members={members} value={batchForm.handlerId} onChange={(v) => setBatchForm((f) => ({ ...f, handlerId: v }))} placeholder={translate('qa.bug.handlerPlaceholder')} />
                : <Select value={batchForm.status} onChange={(v) => setBatchForm((f) => ({ ...f, status: v }))}>{bs.statuses.map((x) => <Select.Option key={x.code} value={x.code}>{bs.labelOf(x.code)}</Select.Option>)}</Select>}
            </Form.Item>
          </Form>
        </Modal>
      )}
      {editing !== null && <BugEditDrawer id={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {viewing !== null && <BugDetailDrawer id={viewing} onClose={() => setViewing(null)} onChanged={refresh} onEdit={(id) => { setViewing(null); setEditing(id); }} />}
    </MsCard>
  );
};

export const BugRecyclePage = () => <BugListPage recycle />;
