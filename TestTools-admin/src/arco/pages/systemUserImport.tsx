import React, { useState } from 'react';
import { useLocaleState, useTranslate } from 'react-admin';
import { Alert, Button, Form, InputTag, Link, Message, Modal, Popover, Select, Upload } from '@arco-design/web-react';
import { IconCheckCircleFill, IconDelete } from '@arco-design/web-react/icon';
import { apiFetch } from '../../services/api.ts';
import { fileSizeLimitBytes } from '../../context/TenantContext.tsx';
import { GroupRef, useGroupName } from './common.tsx';
import { downloadBlob } from './qa/mindmap/xmind.ts';

/*
 * System › User: "Email invite" and "Import user" (baseline user page header).
 * Import parses the Excel template in the browser (exceljs) and posts the rows; the server validates each row.
 */

const loadExcel = async () => (await import('exceljs')).default;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const GroupSelect = ({ groups, value, onChange }: { groups: GroupRef[]; value: number[]; onChange: (v: number[]) => void }) => {
  const groupName = useGroupName();
  return (
    <Select mode="multiple" value={value} onChange={onChange}>
      {groups.map((g) => <Select.Option key={g.id} value={g.id}>{groupName(g)}</Select.Option>)}
    </Select>
  );
};

const memberGroup = (groups: GroupRef[]) => groups.filter((g) => g.code === 'system_member').map((g) => g.id);

export const InviteModal = ({ groups, onClose, onDone }: { groups: GroupRef[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const [emails, setEmails] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<number[]>(memberGroup(groups));
  const [busy, setBusy] = useState(false);
  const invalid = emails.filter((e) => !EMAIL.test(e));
  return (
    <Modal visible title={translate('sys.invite.title')} onCancel={onClose} style={{ width: 560 }} confirmLoading={busy}
      okText={translate('sys.invite.send')} okButtonProps={{ disabled: emails.length === 0 || invalid.length > 0 || groupIds.length === 0 }}
      onOk={async () => {
        setBusy(true);
        try {
          const r = await apiFetch<{ sent: string[]; skipped: { email: string; reason: string; message?: string }[] }>('/v1/system/users/invite', {
            method: 'POST', body: JSON.stringify({ emails, groupIds }),
          });
          if (r.sent.length) Message.success(translate('sys.invite.sent', { count: r.sent.length }));
          r.skipped.forEach((s) => Message.warning(translate(`sys.invite.skipped.${s.reason}`, { email: s.email, message: s.message || '' })));
          onDone();
          if (r.skipped.length === 0) onClose();
        } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
      }}>
      <Form layout="vertical">
        <Form.Item label={translate('sys.invite.emails')} required extra={invalid.length ? translate('sys.invite.invalid', { email: invalid[0] }) : translate('sys.invite.emailsHint')}
          validateStatus={invalid.length ? 'error' : undefined}>
          <InputTag allowClear saveOnBlur tokenSeparators={[',', ';', ' ']} value={emails} placeholder={translate('sys.invite.emailsPlaceholder')}
            onChange={(v) => setEmails(Array.from(new Set((v as string[]).map((x) => x.trim()).filter(Boolean))))} data-testid="invite-emails" />
        </Form.Item>
        <Form.Item label={translate('platform.users.systemGroups')} required>
          <GroupSelect groups={groups} value={groupIds} onChange={setGroupIds} />
        </Form.Item>
      </Form>
      <div style={{ color: 'var(--color-text-4)' }}>{translate('sys.invite.validity')}</div>
    </Modal>
  );
};

type ImportRow = { name?: string; email?: string; phone?: string; username?: string; groups?: string };
type SendRow = Omit<ImportRow, 'groups'> & { groupIds?: number[]; unknownGroup?: string };
const HEADERS: Record<keyof ImportRow, string[]> = {
  name: ['姓名', 'name'], email: ['邮箱', 'email'], phone: ['手机号', '手机', 'phone'], username: ['用户名', 'username'],
  groups: ['用户组', 'user group', 'user groups', 'group', 'groups'],
};

const cellText = (v: any): string => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if ('text' in v) return String(v.text);
    if ('richText' in v) return v.richText.map((t: any) => t.text).join('');
    if ('result' in v) return String(v.result ?? '');
    if ('hyperlink' in v) return String(v.text ?? v.hyperlink);
  }
  return String(v).trim();
};

/** Template: name, email, phone, user group (names of existing system user groups, separated by ";"). */
export const downloadUserTemplate = async (zh: boolean, groupNames: string[] = []) => {
  const Excel = await loadExcel();
  const wb = new Excel.Workbook();
  const ws = wb.addWorksheet(zh ? '用户' : 'Users');
  ws.columns = (zh ? ['姓名', '邮箱', '手机号', '用户组'] : ['Name', 'Email', 'Phone', 'User group']).map((h) => ({ header: h, width: 30 }));
  ws.addRow(zh ? ['张三', 'zhangsan@example.com', '13800000000', groupNames[0] || ''] : ['Jane Doe', 'jane@example.com', '13800000000', groupNames[0] || '']);
  ws.getRow(1).font = { bold: true };
  ws.getCell('B1').note = zh ? '必填；初始密码为邮箱，首次登录须修改' : 'Required; the initial password is the email and must be changed at the first login';
  ws.getCell('D1').note = zh
    ? `只能填写系统中已有的用户组，多个用英文分号 ; 分隔；不填 = 成员。\n可选：${groupNames.join('; ')}`
    : `Only user groups that exist in the system; separate several with ";". Empty = member.\nAvailable: ${groupNames.join('; ')}`;
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), zh ? '用户导入模板.xlsx' : 'user-import-template.xlsx');
};

export const parseUsersExcel = async (file: File): Promise<ImportRow[]> => {
  const Excel = await loadExcel();
  const wb = new Excel.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const header = (ws.getRow(1).values as any[]).map((v) => cellText(v).toLowerCase());
  const col: Partial<Record<keyof ImportRow, number>> = {};
  (Object.keys(HEADERS) as (keyof ImportRow)[]).forEach((k) => {
    const i = header.findIndex((h) => HEADERS[k].includes(h));
    if (i > 0) col[k] = i;
  });
  if (!col.name || !col.email) throw new Error('header');
  const rows: ImportRow[] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const r: ImportRow = {};
    (Object.keys(col) as (keyof ImportRow)[]).forEach((k) => { r[k] = cellText(row.getCell(col[k]!).value) || undefined; });
    if (Object.values(r).some(Boolean)) rows.push(r);
  });
  return rows;
};

/** Excel file glyph (drawn here; the drag area shows it in a white circle like the baseline). */
const ExcelGlyph = () => (
  <svg width="1em" height="1em" viewBox="0 0 30 30" fill="none" aria-hidden>
    <rect x="1.5" y="3.5" width="15" height="23" rx="2" stroke="currentColor" strokeWidth="2.4" fill="var(--color-bg-2)" />
    <path d="M5.5 10.5l6 9m0-9l-6 9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M16.5 7.5h9a2 2 0 012 2v11a2 2 0 01-2 2h-9" stroke="currentColor" strokeWidth="2.4" />
    <path d="M19.5 12h5m-5 3h5m-5 3h5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

type ImportResult = { created: number; errors: { row: number; username: string; reason: string; detail?: string }[] };

/**
 * Baseline "Import user": tip + template link, one-file drag area, Cancel / Import; then a result dialog
 * (succeeded count, failed count with error details, "Return list" / "Continue importing").
 * User groups come from the template's "User group" column (names of existing system groups); the initial password is the email.
 */
export const ImportUsersModal = ({ groups, onClose, onDone }: { groups: GroupRef[]; onClose: () => void; onDone: () => void }) => {
  const translate = useTranslate();
  const [locale] = useLocaleState();
  const zh = locale.startsWith('zh');
  const groupName = useGroupName();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const limitMb = Math.round(fileSizeLimitBytes() / 1048576);

  /** "User group" cell → ids: matched against the shown name, the stored name and the code (case-insensitive). */
  const resolveGroups = (cell?: string): Pick<SendRow, 'groupIds' | 'unknownGroup'> => {
    const parts = (cell || '').split(/[;；,，\n]/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return {};
    const ids: number[] = [];
    for (const p of parts) {
      const k = p.toLowerCase();
      const g = groups.find((x) => [groupName(x), x.name, x.code || ''].some((n) => n.toLowerCase() === k));
      if (!g) return { unknownGroup: p };
      ids.push(g.id);
    }
    return { groupIds: ids };
  };

  const pick = (f?: File) => {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { Message.warning(translate('sys.import.wrongType')); return; }
    if (f.size > fileSizeLimitBytes()) { Message.warning(translate('sys.import.tooLarge', { size: limitMb })); return; }
    setFile(f);
  };

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    try {
      let rows: ImportRow[];
      try { rows = await parseUsersExcel(file); } catch (e: any) { Message.error(translate(e.message === 'header' ? 'sys.import.badHeader' : 'sys.import.unreadable')); return; }
      if (!rows.length) { Message.error(translate('sys.import.noRows')); return; }
      const users: SendRow[] = rows.map(({ groups: cell, ...r }) => ({ ...r, ...resolveGroups(cell) }));
      const r = await apiFetch<ImportResult>('/v1/system/users/import', { method: 'POST', body: JSON.stringify({ users }) });
      setResult(r);
      if (r.created) onDone();
    } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
  };

  if (result) {
    const failed = result.errors.length;
    const allFailed = failed > 0 && result.created === 0;
    const reason = (e: ImportResult['errors'][number]) => translate(`sys.import.reason.${e.reason}`, { group: e.detail || '' });
    return (
      <Modal visible closable={false} maskClosable={false} style={{ width: 480 }} className="ms-uimp-result"
        title={translate(failed === 0 ? 'sys.import.title' : allFailed ? 'sys.import.allFailTitle' : 'sys.import.failTitle')}
        footer={(
          <>
            <Button type="text" className="ms-uimp-return" onClick={onClose} data-testid="import-return">{translate('sys.import.returnList')}</Button>
            <Button type="text" onClick={() => { setResult(null); setFile(null); }} data-testid="import-continue">{translate('sys.import.continue')}</Button>
          </>
        )}>
        <div data-testid="import-result">
          {failed === 0 ? (
            <div className="ms-uimp-success">
              <IconCheckCircleFill />
              <div className="ms-uimp-success-title">{translate('sys.import.success')}</div>
              <div className="ms-uimp-sub">{translate('sys.import.successContent', { count: result.created })}</div>
              <div className="ms-uimp-sub">{translate('sys.import.passwordNote')}</div>
            </div>
          ) : (
            <div className="ms-uimp-partial">
              {translate('sys.import.resultContent', { count: result.created })}
              <span className="ms-uimp-fail-num">{failed}</span>
              {translate('sys.import.resultContentEnd')}
              <Popover position="bottom" trigger="click" content={(
                <div className="ms-uimp-errors">
                  <div className="ms-uimp-errors-head">{translate('sys.import.errorListTitle')}<span>({failed})</span></div>
                  <div className="ms-uimp-errors-list" data-testid="import-errors">
                    {result.errors.map((e) => (
                      <div key={e.row}>{translate('sys.import.rowError', { row: e.row, username: e.username || '-', reason: reason(e) })}</div>
                    ))}
                  </div>
                </div>
              )}>
                <Button type="text" size="mini" data-testid="import-error-detail">{translate('sys.import.errorDetail')}</Button>
              </Popover>
              {result.created > 0 && <div className="ms-uimp-sub" style={{ marginTop: 8 }}>{translate('sys.import.passwordNote')}</div>}
            </div>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal visible title={translate('sys.import.title')} onCancel={onClose} style={{ width: 600 }} maskClosable={!busy} className="ms-uimp-modal"
      footer={(
        <>
          <Button type="secondary" disabled={busy} onClick={onClose}>{translate('sys.import.cancel')}</Button>
          <Button type="primary" loading={busy} disabled={!file} onClick={submit} data-testid="import-submit">{translate('sys.import.submit')}</Button>
        </>
      )}>
      <Alert type="info" className="ms-uimp-tip" content={(
        <span>
          {translate('sys.import.tip')}
          <Link className="ms-uimp-template" onClick={() => downloadUserTemplate(zh, groups.map(groupName))} data-testid="import-template">{translate('sys.import.template')}</Link>
        </span>
      )} />
      {file ? (
        <div className="ms-uimp-file" data-testid="import-file">
          <span className="ms-uimp-file-icon"><ExcelGlyph /></span>
          <div className="ms-uimp-file-info">
            <div className="ms-uimp-file-name">{file.name}</div>
            <div className="ms-uimp-sub">{file.size < 1048576 ? `${(file.size / 1024).toFixed(1)} KB` : `${(file.size / 1048576).toFixed(2)} MB`}</div>
          </div>
          {!busy && <Button type="text" size="mini" icon={<IconDelete />} onClick={() => setFile(null)} aria-label={translate('sys.import.remove')} />}
        </div>
      ) : (
        <Upload drag accept=".xlsx" showUploadList={false} fileList={[]} autoUpload={false} className="ms-uimp-drop"
          onChange={(_list, f) => pick(f?.originFile)}>
          <div className="ms-uimp-drop-inner">
            <span className="ms-uimp-drop-icon"><ExcelGlyph /></span>
            <div className="ms-uimp-drop-text">{translate('sys.import.dragText')}</div>
            <div className="ms-uimp-sub">{translate('sys.import.fileTip', { size: limitMb })}</div>
          </div>
        </Upload>
      )}
    </Modal>
  );
};
