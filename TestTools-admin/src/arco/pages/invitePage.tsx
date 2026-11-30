import React, { useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Empty, Form, Input, Result, Spin } from '@arco-design/web-react';
import { apiFetch } from '../../services/api.ts';
import { checkPasswordAgainstPolicy, getPasswordPolicyConfig, PasswordPolicyConfig, sha256Hex } from '../../services/account.ts';

/** Opened from the invitation mail (#/invite/:token): set name and password, then log in. No login needed. */
export const InviteAcceptPage = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const { token } = useParams();
  const [invite, setInvite] = useState<{ email: string; inviter?: string } | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', password: '', confirm: '' });
  const [policy, setPolicy] = useState<PasswordPolicyConfig | null>(null);
  useEffect(() => {
    apiFetch<any>(`/v1/invites/${encodeURIComponent(token || '')}`).then(setInvite).catch((e) => setError(e.message));
    getPasswordPolicyConfig().then(setPolicy).catch(() => {});
  }, [token]);
  const violation = form.password && policy ? checkPasswordAgainstPolicy(form.password, policy) : null;
  const mismatch = !!form.confirm && form.confirm !== form.password;
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const ok = !!form.name.trim() && !!form.password && !violation && form.confirm === form.password;

  const submit = async () => {
    setBusy(true);
    try {
      await apiFetch(`/v1/invites/${encodeURIComponent(token || '')}/accept`, {
        method: 'POST', body: JSON.stringify({ name: form.name.trim(), phone: form.phone.trim() || undefined, password: await sha256Hex(form.password) }),
      });
      setDone(true);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-bg-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, boxSizing: 'border-box' }}>
      <div className="ms-card" style={{ width: 440, maxWidth: '100%', padding: 32 }} data-testid="invite-page">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 24 }}>
          <div className="ms-navbar-brand-logo">T</div>
          <span className="ms-navbar-brand-name">{translate('app.name')}</span>
        </div>
        {done ? (
          <Result status="success" title={translate('sys.inviteAccept.done')}
            extra={<Button type="primary" onClick={() => navigate('/login')}>{translate('sys.inviteAccept.goLogin')}</Button>} />
        ) : error && !invite ? <Empty description={error} />
          : !invite ? <Spin style={{ display: 'block', margin: 48 }} /> : (
            <>
              <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 4 }}>{translate('sys.inviteAccept.title')}</div>
              <div style={{ color: 'var(--color-text-3)', marginBottom: 20 }}>{translate('sys.inviteAccept.welcome', { inviter: invite.inviter || '-' })}</div>
              <Form layout="vertical">
                <Form.Item label={translate('platform.users.email')}><Input value={invite.email} disabled /></Form.Item>
                <Form.Item label={translate('platform.users.name')} required><Input autoFocus maxLength={100} value={form.name} onChange={set('name')} /></Form.Item>
                <Form.Item label={translate('platform.users.phone')}><Input maxLength={30} value={form.phone} onChange={set('phone')} /></Form.Item>
                <Form.Item label={translate('sys.inviteAccept.password')} required extra={violation ? translate(violation.key, violation.args) : undefined} validateStatus={violation ? 'error' : undefined}>
                  <Input.Password value={form.password} onChange={set('password')} autoComplete="new-password" />
                </Form.Item>
                <Form.Item label={translate('sys.inviteAccept.confirm')} required extra={mismatch ? translate('sys.inviteAccept.mismatch') : undefined} validateStatus={mismatch ? 'error' : undefined}>
                  <Input.Password value={form.confirm} onChange={set('confirm')} autoComplete="new-password" onPressEnter={() => ok && submit()} />
                </Form.Item>
              </Form>
              {error && <div style={{ color: 'rgb(var(--danger-6))', marginBottom: 12 }}>{error}</div>}
              <Button type="primary" long loading={busy} disabled={!ok} onClick={submit} data-testid="invite-submit">{translate('sys.inviteAccept.submit')}</Button>
            </>
          )}
      </div>
    </div>
  );
};
