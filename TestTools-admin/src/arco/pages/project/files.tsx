import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslate } from 'react-admin';
import {
  Button, Descriptions, Divider, Drawer, Dropdown, Empty, Form, Input, Menu, Message, Modal, Radio, Select, Space, Spin, Switch, Table, TableColumnProps, Tabs,
  Tag, Tooltip, TreeSelect, Upload,
} from '@arco-design/web-react';
import { IconDelete, IconDownload, IconEdit, IconFile, IconMore, IconPlus, IconRefresh, IconStorage } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';
import { fileSizeLimitBytes, useTenant } from '../../../context/TenantContext.tsx';
import { formatDateTime } from '../../../i18n/index.ts';
import { MsCard, TagList, useRun } from '../common.tsx';
import { ModuleKey, ModuleTree, TagsInput, del, post, put, usePagedList } from '../qa/qaCommon.tsx';
import { useModuleOptions } from '../qa/cases.tsx';
import { formatSize, projectBlob, projectUpload, saveBlob } from './pmCommon.tsx';

type FileRow = {
  id: number; name: string; originalName: string; ext: string; size: number; description?: string; tags: string[]; enabled: boolean; version: number;
  moduleId?: number | null; modulePath?: string | null; repositoryId?: number | null; repositoryName?: string | null; branch?: string | null; repositoryPath?: string | null;
  commitId?: string | null; previewable: boolean; createdBy: string; createdAt: string; updatedBy?: string; updatedAt: string;
};
type Version = { id: number; version: number; originalName: string; size: number; commitId?: string; createdBy: string; createdAt: string };
type Repo = { id: number; name: string; platform: string; url: string; userName?: string; hasToken: boolean; count: number };
type Source = { kind: 'module'; key: ModuleKey } | { kind: 'repo'; id: number };

const fileName = (f: FileRow) => `${f.name}${f.ext ? `.${f.ext}` : ''}`;

/** Image preview through an authenticated blob URL. */
const Preview = ({ id }: { id: number }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    projectBlob(`/files/${id}/preview`).then((b) => { u = URL.createObjectURL(b); setUrl(u); }).catch(() => setUrl(null));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [id]);
  return url ? <img src={url} alt="" className="ms-file-preview" data-testid="file-preview" /> : <Spin />;
};

const FileDrawer = ({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [data, setData] = useState<{ file: FileRow; versions: Version[] } | null>(null);
  const [form, setForm] = useState<{ name: string; description: string; tags: string[] } | null>(null);
  const load = useCallback(() => projectFetch<{ file: FileRow; versions: Version[] }>(`/files/${id}`).then((d) => { setData(d); setForm({ name: d.file.name, description: d.file.description || '', tags: d.file.tags }); }).catch((e) => Message.error(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const run = useRun(() => { load(); onChanged(); });
  const canEdit = tenant.can('project.file:update');
  if (!data || !form) return <Drawer visible width={760} onCancel={onClose} footer={null}><Spin /></Drawer>;
  const f = data.file;
  const download = async (version?: number) => {
    try { saveBlob(await projectBlob(`/files/${id}/download${version ? `?version=${version}` : ''}`), version ? data.versions.find((v) => v.version === version)?.originalName || fileName(f) : fileName(f)); }
    catch (e: any) { Message.error(e.message); }
  };
  return (
    <Drawer visible width={820} title={translate('pm.file.detail')} onCancel={onClose} footer={null} unmountOnExit>
      <div data-testid="file-drawer">
        {f.previewable ? <div className="ms-file-preview-box"><Preview id={id} /></div> : <div className="ms-file-preview-box ms-file-icon"><IconFile /><span>{f.ext.toUpperCase() || 'FILE'}</span></div>}
        <Space style={{ margin: '12px 0' }}>
          {tenant.can('project.file:download') && <Button size="small" icon={<IconDownload />} onClick={() => download()}>{translate('pm.file.download')}</Button>}
          {canEdit && !f.repositoryId && (
            <Upload showUploadList={false} autoUpload={false} onChange={async (files) => {
              const file = files[files.length - 1]?.originFile; if (!file) return;
              if (file.size > fileSizeLimitBytes()) { Message.error(translate('error.file.tooLarge')); return; }
              const fd = new FormData(); fd.append('file', file);
              await run(() => projectUpload(`/files/${id}/replace`, fd), 'pm.file.replaced');
            }}><Button size="small" icon={<IconRefresh />} data-testid="file-replace">{translate('pm.file.replace')}</Button></Upload>
          )}
          {canEdit && f.repositoryId && <Button size="small" icon={<IconRefresh />} onClick={() => run(async () => { const r: any = await post(`/files/${id}/pull`); if (!r.updated) Message.info(translate('pm.file.upToDate')); }, null)}>{translate('pm.file.pull')}</Button>}
        </Space>
        <Tabs defaultActiveTab="info">
          <Tabs.TabPane key="info" title={translate('pm.file.info')}>
            <Form layout="vertical">
              <Form.Item label={translate('pm.file.name')}>
                <Input value={form.name} onChange={(v) => setForm({ ...form, name: v })} readOnly={!canEdit} maxLength={255} addAfter={f.ext ? `.${f.ext}` : undefined} />
              </Form.Item>
              <Form.Item label={translate('common.description')}><Input.TextArea value={form.description} onChange={(v) => setForm({ ...form, description: v })} readOnly={!canEdit} maxLength={1000} /></Form.Item>
              <Form.Item label={translate('common.tags')}><TagsInput value={form.tags} onChange={(v) => setForm({ ...form, tags: v })} /></Form.Item>
              {canEdit && <Button type="primary" size="small" onClick={() => run(() => put(`/files/${id}`, { name: form.name, description: form.description, tags: form.tags }))} data-testid="file-save">{translate('common.save')}</Button>}
            </Form>
            <Descriptions column={2} style={{ marginTop: 16 }} labelStyle={{ color: 'var(--color-text-4)' }} data={[
              { label: translate('pm.file.originalName'), value: f.originalName },
              { label: translate('pm.file.type'), value: f.ext || '-' },
              { label: translate('pm.file.size'), value: formatSize(f.size) },
              { label: translate('pm.file.version'), value: `V${f.version}` },
              ...(f.repositoryId ? [
                { label: translate('pm.file.storage'), value: f.repositoryName || '-' }, { label: translate('pm.file.branch'), value: f.branch || '-' },
                { label: translate('pm.file.repoPath'), value: f.repositoryPath || '-' }, { label: translate('pm.file.commit'), value: (f.commitId || '-').slice(0, 12) },
              ] : [{ label: translate('pm.file.module'), value: f.modulePath || translate('pm.file.unplanned') }]),
              { label: translate('common.createdBy'), value: f.createdBy }, { label: translate('common.createdAt'), value: formatDateTime(f.createdAt) },
              { label: translate('qa.updatedBy'), value: f.updatedBy || '-' }, { label: translate('common.updatedAt'), value: formatDateTime(f.updatedAt) },
            ]} />
          </Tabs.TabPane>
          <Tabs.TabPane key="versions" title={`${translate('pm.file.versions')} (${data.versions.length})`}>
            <Table<Version> rowKey="id" size="small" pagination={false} border={false} data={data.versions}
              columns={[
                { title: translate('pm.file.version'), dataIndex: 'version', width: 80, render: (v) => `V${v}` },
                { title: translate('pm.file.originalName'), dataIndex: 'originalName', ellipsis: true },
                { title: translate('pm.file.size'), dataIndex: 'size', width: 100, render: (v) => formatSize(v) },
                ...(f.repositoryId ? [{ title: translate('pm.file.commit'), dataIndex: 'commitId', width: 110, render: (v: string) => (v || '-').slice(0, 10) }] : []),
                { title: translate('pm.file.operator'), dataIndex: 'createdBy', width: 120 },
                { title: translate('pm.file.operateTime'), dataIndex: 'createdAt', width: 170, render: (v) => formatDateTime(v) },
                { title: '', dataIndex: 'op', width: 60, render: (_: any, v) => (tenant.can('project.file:download') ? <Button size="mini" type="text" icon={<IconDownload />} onClick={() => download(v.version)} aria-label="download-version" /> : null) },
              ]} />
          </Tabs.TabPane>
        </Tabs>
      </div>
    </Drawer>
  );
};

const RepoModal = ({ repo, onClose, onSaved }: { repo: Repo | null; onClose: () => void; onSaved: () => void }) => {
  const translate = useTranslate();
  const [form, setForm] = useState({ name: repo?.name || '', platform: repo?.platform || 'GITHUB', url: repo?.url || '', userName: repo?.userName || '', token: '' });
  const [testing, setTesting] = useState(false);
  const set = (k: keyof typeof form) => (v: any) => setForm((f) => ({ ...f, [k]: v }));
  const run = useRun(onSaved);
  const example = { GITHUB: 'https://github.com/owner/repo.git', GITEE: 'https://gitee.com/owner/repo.git', GITLAB: 'https://gitlab.example.com/group/project.git' }[form.platform];
  return (
    <Modal visible title={translate(repo ? 'pm.file.editStorage' : 'pm.file.addStorage')} onCancel={onClose}
      footer={(
        <Space>
          <Button loading={testing} onClick={async () => { setTesting(true); try { await post(`/file-repositories/test${repo ? `?id=${repo.id}` : ''}`, form); Message.success(translate('pm.file.testSuccess')); } catch (e: any) { Message.error(e.message); } finally { setTesting(false); } }}>{translate('pm.file.testLink')}</Button>
          <Button onClick={onClose}>{translate('common.cancel')}</Button>
          <Button type="primary" onClick={async () => { if (await run(() => (repo ? put(`/file-repositories/${repo.id}`, form) : post('/file-repositories', form)))) onClose(); }}>{translate('common.save')}</Button>
        </Space>
      )}>
      <Form layout="vertical">
        <Form.Item label={translate('pm.file.storageName')} required><Input value={form.name} onChange={set('name')} maxLength={255} /></Form.Item>
        <Form.Item label={translate('pm.file.platform')}>
          <Radio.Group type="button" value={form.platform} onChange={set('platform')}>
            <Radio value="GITHUB">GitHub</Radio><Radio value="GITEE">Gitee</Radio><Radio value="GITLAB">GitLab</Radio>
          </Radio.Group>
        </Form.Item>
        <Form.Item label={translate('pm.file.storageUrl')} required extra={`${translate('pm.file.example')}${example}`}><Input value={form.url} onChange={set('url')} /></Form.Item>
        <Form.Item label="Token" extra={repo?.hasToken ? translate('pm.file.tokenKept') : undefined}><Input.Password value={form.token} onChange={set('token')} autoComplete="new-password" /></Form.Item>
        {form.platform === 'GITLAB' && <Form.Item label={translate('pm.file.userName')}><Input value={form.userName} onChange={set('userName')} /></Form.Item>}
      </Form>
    </Modal>
  );
};

/** Project management › File (baseline fileManagement). */
export const FileManagementPage = () => {
  const translate = useTranslate();
  const tenant = useTenant();
  const [leftTab, setLeftTab] = useState<'module' | 'repo'>('module');
  const [source, setSource] = useState<Source>({ kind: 'module', key: 'all' });
  const [keyword, setKeyword] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const [allTypes, setAllTypes] = useState<string[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [viewing, setViewing] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [repoFile, setRepoFile] = useState(false);
  const [repoForm, setRepoForm] = useState({ branch: 'master', filePath: '' });
  const [repos, setRepos] = useState<Repo[]>([]);
  const [repoEdit, setRepoEdit] = useState<Repo | null | 'new'>(null);
  const [moving, setMoving] = useState(false);
  const [moveTo, setMoveTo] = useState<number | undefined>();
  const [treeKey, setTreeKey] = useState(0);
  const moduleOptions = useModuleOptions('/file-modules');
  const loadRepos = useCallback(() => projectFetch<Repo[]>('/file-repositories').then(setRepos).catch(() => setRepos([])), []);
  useEffect(() => { loadRepos(); projectFetch<string[]>('/files/types').then(setAllTypes).catch(() => {}); }, [loadRepos, treeKey]);

  const params = useMemo(() => ({
    keyword: keyword || undefined, types: types.length ? types.join(',') : undefined,
    ...(source.kind === 'repo' ? { repositoryId: source.id } : { moduleId: typeof source.key === 'number' ? source.key : undefined, unplanned: source.key === 'unplanned' || undefined }),
  }), [keyword, types, source]);
  const list = usePagedList<FileRow>('/files', params);
  const refresh = useCallback(() => { list.reload(); setTreeKey((k) => k + 1); setSelected([]); }, [list]);
  const run = useRun(refresh);
  const canAdd = tenant.can('project.file:add');
  const canEdit = tenant.can('project.file:update');
  const canDelete = tenant.can('project.file:delete');

  const upload = async (files: File[], enabled: boolean) => {
    if (files.some((f) => f.size > fileSizeLimitBytes())) { Message.error(translate('error.file.tooLarge')); return; }
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    if (source.kind === 'module' && typeof source.key === 'number') fd.append('moduleId', String(source.key));
    fd.append('enabled', String(enabled));
    if (await run(() => projectUpload('/files/upload', fd), 'pm.file.uploaded')) setUploading(false);
  };
  const confirmDelete = (ids: number[], name?: string) => Modal.confirm({
    title: name ? translate('pm.file.deleteTitle', { name }) : translate('pm.file.batchDeleteTitle', { count: ids.length }), content: translate('pm.file.deleteContent'), okButtonProps: { status: 'danger' },
    onOk: () => run(() => (ids.length === 1 ? del(`/files/${ids[0]}`) : post('/files/batch-delete', { ids })), 'common.deleted'),
  });

  const columns: TableColumnProps<FileRow>[] = [
    {
      title: translate('pm.file.name'), dataIndex: 'name', width: 260, ellipsis: true,
      render: (_: any, r) => <span className="ms-link" role="link" tabIndex={0} onClick={() => setViewing(r.id)}>{fileName(r)}</span>,
    },
    { title: translate('pm.file.type'), dataIndex: 'ext', width: 90, render: (v) => (v ? <Tag size="small">{v}</Tag> : '-') },
    { title: translate('common.tags'), dataIndex: 'tags', width: 160, render: (_: any, r) => <TagList items={r.tags} /> },
    { title: translate('pm.file.size'), dataIndex: 'size', width: 100, render: (v) => formatSize(v) },
    ...(source.kind === 'repo' ? [
      { title: translate('pm.file.branch'), dataIndex: 'branch', width: 110 },
      { title: translate('pm.file.repoPath'), dataIndex: 'repositoryPath', width: 200, ellipsis: true },
    ] : [{ title: translate('pm.file.module'), dataIndex: 'modulePath', width: 150, ellipsis: true, render: (v: string) => v || translate('pm.file.unplanned') }]),
    { title: translate('pm.file.version'), dataIndex: 'version', width: 80, render: (v) => `V${v}` },
    { title: translate('common.createdBy'), dataIndex: 'createdBy', width: 120, ellipsis: true },
    { title: translate('common.updatedAt'), dataIndex: 'updatedAt', width: 170, render: (v) => formatDateTime(v) },
    {
      title: translate('common.actions'), dataIndex: 'op', width: 140, fixed: 'right',
      render: (_: any, r) => (
        <span className="ms-row-ops">
          {tenant.can('project.file:download') && <Button type="text" size="small" onClick={async () => { try { saveBlob(await projectBlob(`/files/${r.id}/download`), fileName(r)); } catch (e: any) { Message.error(e.message); } }}>{translate('pm.file.download')}</Button>}
          {canDelete && <><Divider type="vertical" /><Dropdown trigger="click" droplist={<Menu onClickMenuItem={() => confirmDelete([r.id], fileName(r))}><Menu.Item key="delete"><span style={{ color: 'rgb(var(--danger-6))' }}>{translate('common.delete')}</span></Menu.Item></Menu>}><Button type="text" size="small" icon={<IconMore />} aria-label="more" /></Dropdown></>}
        </span>
      ),
    },
  ];

  const title = source.kind === 'repo' ? repos.find((r) => r.id === source.id)?.name || '' : '';
  return (
    <MsCard className="ms-split-card">
      <div className="ms-split">
        <div className="ms-split-left" style={{ display: 'flex', flexDirection: 'column' }}>
          <Radio.Group type="button" value={leftTab} onChange={(v) => { setLeftTab(v); setSource(v === 'module' ? { kind: 'module', key: 'all' } : repos[0] ? { kind: 'repo', id: repos[0].id } : { kind: 'module', key: 'all' }); }} style={{ marginBottom: 12 }}>
            <Radio value="module">{translate('pm.file.moduleTab')}</Radio>
            <Radio value="repo">{translate('pm.file.storageTab')}</Radio>
          </Radio.Group>
          {leftTab === 'module' ? (
            <ModuleTree api="/file-modules" selected={source.kind === 'module' ? source.key : -1} onSelect={(k) => { setSource({ kind: 'module', key: k }); setSelected([]); }}
              editable={canEdit && canAdd} refreshKey={treeKey} onChanged={refresh} allLabel={translate('pm.file.allFiles')} unplannedLabel={translate('pm.file.unplanned')}
              searchPlaceholder={translate('pm.file.moduleSearch')} deleteHint={translate('pm.file.deleteModuleHint')} />
          ) : (
            <div data-testid="repo-list">
              {canAdd && <Button long type="outline" icon={<IconPlus />} onClick={() => setRepoEdit('new')} style={{ marginBottom: 8 }} data-testid="repo-add">{translate('pm.file.addStorage')}</Button>}
              {repos.length === 0 && <div className="ms-processor-empty">{translate('pm.file.noStorage')}</div>}
              {repos.map((r) => (
                <div key={r.id} className={`ms-group-item${source.kind === 'repo' && source.id === r.id ? ' ms-group-item-active' : ''}`} onClick={() => setSource({ kind: 'repo', id: r.id })}>
                  <span className="ms-group-item-name"><IconStorage style={{ marginRight: 6 }} />{r.name}</span>
                  <span onClick={(e) => e.stopPropagation()}>
                    <span style={{ color: 'var(--color-text-4)', marginRight: 4 }}>{r.count}</span>
                    {canEdit && <Button size="mini" type="text" icon={<IconEdit />} onClick={() => setRepoEdit(r)} aria-label="repo-edit" />}
                    {canDelete && <Button size="mini" type="text" icon={<IconDelete />} aria-label="repo-delete" onClick={() => Modal.confirm({
                      title: translate('pm.file.deleteStorageTitle', { name: r.name }), content: translate('pm.file.deleteStorageContent'), okButtonProps: { status: 'danger' },
                      onOk: () => run(async () => { await del(`/file-repositories/${r.id}`); setSource({ kind: 'module', key: 'all' }); setLeftTab('module'); }, 'common.deleted'),
                    })} />}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="ms-split-right">
          <div className="ms-case-toolbar">
            <Space>
              {canAdd && source.kind === 'module' && <Button type="primary" icon={<IconPlus />} onClick={() => setUploading(true)} data-testid="file-add">{translate('pm.file.addFile')}</Button>}
              {canAdd && source.kind === 'repo' && <Button type="primary" icon={<IconPlus />} onClick={() => { setRepoForm({ branch: 'master', filePath: '' }); setRepoFile(true); }}>{translate('pm.file.addRepoFile')}</Button>}
              {title && <span style={{ fontWeight: 500 }}>{title}</span>}
            </Space>
            <Space wrap>
              <Select mode="multiple" allowClear placeholder={translate('pm.file.type')} value={types} onChange={setTypes} style={{ width: 200 }} maxTagCount={2}>
                {allTypes.filter(Boolean).map((t) => <Select.Option key={t} value={t}>{t}</Select.Option>)}
              </Select>
              <Input.Search allowClear style={{ width: 240 }} placeholder={translate('pm.file.searchHint')} onSearch={(v) => setKeyword(v.trim())} onClear={() => setKeyword('')} />
              <Tooltip content={translate('qa.caseList.refresh')} mini><Button icon={<IconRefresh />} onClick={refresh} aria-label="refresh" /></Tooltip>
            </Space>
          </div>
          <Table<FileRow> rowKey="id" loading={list.loading} columns={columns} data={list.data} border={false} scroll={{ x: 1350 }}
            pagination={{ ...list.pagination, showJumper: true }}
            rowSelection={{ type: 'checkbox', selectedRowKeys: selected, checkCrossPage: true, preserveSelectedRowKeys: true, onChange: (k) => setSelected(k as number[]) }}
            noDataElement={!keyword && canAdd && source.kind === 'module' ? (
              <div className="ms-table-empty">{translate('pm.file.empty')}<Button type="text" size="small" onClick={() => setUploading(true)}>{translate('pm.file.addFile')}</Button></div>
            ) : <Empty />} />
          {selected.length > 0 && (
            <div className="ms-batch-bar" data-testid="file-batch-bar">
              <span>{translate('platform.users.selectedCount', { count: selected.length })}</span>
              {tenant.can('project.file:download') && <Button size="small" onClick={async () => { try { saveBlob(await projectBlob('/files/batch-download', { method: 'POST', body: JSON.stringify({ ids: selected }) }), 'files.zip'); } catch (e: any) { Message.error(e.message); } }}>{translate('pm.file.download')}</Button>}
              {canEdit && source.kind === 'module' && <Button size="small" onClick={() => { setMoveTo(undefined); setMoving(true); }}>{translate('qa.moveTo')}</Button>}
              {canDelete && <Button size="small" status="danger" onClick={() => confirmDelete(selected)}>{translate('common.delete')}</Button>}
              <Button size="small" type="text" onClick={() => setSelected([])}>{translate('common.clearSelection')}</Button>
            </div>
          )}
        </div>
      </div>
      {uploading && <UploadModal onClose={() => setUploading(false)} onUpload={upload} />}
      {repoFile && source.kind === 'repo' && (
        <Modal visible title={translate('pm.file.addRepoFile')} onCancel={() => setRepoFile(false)}
          onOk={async () => { if (await run(() => post('/files/repository', { repositoryId: source.id, branch: repoForm.branch, filePath: repoForm.filePath }), 'pm.file.uploaded')) setRepoFile(false); }}>
          <Form layout="vertical">
            <Form.Item label={translate('pm.file.branch')} required><Input value={repoForm.branch} onChange={(v) => setRepoForm({ ...repoForm, branch: v })} placeholder="master" /></Form.Item>
            <Form.Item label={translate('pm.file.repoPath')} required extra={translate('pm.file.repoPathHint')}><Input value={repoForm.filePath} onChange={(v) => setRepoForm({ ...repoForm, filePath: v })} placeholder="data/users.csv" /></Form.Item>
          </Form>
        </Modal>
      )}
      {moving && (
        <Modal visible title={translate('qa.moveTo')} onCancel={() => setMoving(false)}
          onOk={async () => { if (await run(() => post('/files/batch-move', { ids: selected, moduleId: moveTo ?? null }))) setMoving(false); }}>
          <TreeSelect allowClear treeData={moduleOptions} value={moveTo} onChange={setMoveTo} placeholder={translate('pm.file.unplanned')} style={{ width: '100%' }} />
        </Modal>
      )}
      {repoEdit && <RepoModal repo={repoEdit === 'new' ? null : repoEdit} onClose={() => setRepoEdit(null)} onSaved={loadRepos} />}
      {viewing !== null && <FileDrawer id={viewing} onClose={() => setViewing(null)} onChanged={refresh} />}
    </MsCard>
  );
};

/** Upload modal: drag files in (any type, ≤ 500 MB each), then "start upload". */
const UploadModal = ({ onClose, onUpload }: { onClose: () => void; onUpload: (files: File[], enabled: boolean) => Promise<void> }) => {
  const translate = useTranslate();
  const [files, setFiles] = useState<File[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <Modal visible title={translate('pm.file.addFile')} style={{ width: 640 }} onCancel={onClose} confirmLoading={busy} okButtonProps={{ disabled: !files.length }}
      okText={translate('pm.file.startUpload')} onOk={async () => { setBusy(true); try { await onUpload(files, enabled); } finally { setBusy(false); } }}>
      <Upload drag multiple autoUpload={false} showUploadList={false} tip={translate('pm.file.uploadTip')}
        onChange={(list) => setFiles(list.map((x) => x.originFile!).filter(Boolean))} />
      {files.length > 0 && (
        <div className="ms-upload-list" data-testid="upload-list">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="ms-upload-item">
              <span><IconFile style={{ marginRight: 6 }} />{f.name}</span>
              <Space><span style={{ color: 'var(--color-text-4)' }}>{formatSize(f.size)}</span><Button size="mini" type="text" icon={<IconDelete />} onClick={() => setFiles(files.filter((_x, j) => j !== i))} aria-label="remove-file" /></Space>
            </div>
          ))}
        </div>
      )}
      <Space style={{ marginTop: 12 }}><Switch size="small" checked={enabled} onChange={setEnabled} />{translate('pm.file.enableForScripts')}</Space>
    </Modal>
  );
};

