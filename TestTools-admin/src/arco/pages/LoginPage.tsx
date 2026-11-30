import React, { useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Checkbox, Form, Input } from '@arco-design/web-react';
import { IconLock, IconUser } from '@arco-design/web-react/icon';
import authProvider from '../../authProvider';
import { LanguageButton } from '../layout/MsLayout.tsx';
import { brandingUrl, copyrightLine, useBranding } from '../../services/branding.ts';

const ERROR_KEYS: Record<string, string> = {
  INVALID_CREDENTIALS: 'login.invalidCredentials',
  ACCOUNT_DISABLED: 'login.accountDisabled',
  SERVER_ERROR: 'login.serverError',
};

/** Sign-in page laid out like the MeterSphere login: banner on the left, form card on the right. */
const LoginPage: React.FC = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const branding = useBranding();
  const loginImage = brandingUrl(branding.loginImage);
  const loginLogo = brandingUrl(branding.loginLogo);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [loading, setLoading] = useState(false);
  // 存错误的键而不是文字：切换语言后提示跟着变
  const [errorKey, setErrorKey] = useState('');

  const submit = async () => {
    if (!username || !password) { setErrorKey('login.required'); return; }
    setErrorKey(''); setLoading(true);
    try {
      await authProvider.login({ username, password });
      setPassword('');
      navigate('/', { replace: true });
    } catch (err: any) {
      setErrorKey(ERROR_KEYS[err?.message] || 'login.failed');
    } finally { setLoading(false); }
  };

  return (
    <div className="ms-login">
      {/* left picture: System parameter › Page settings › Login background (default: the built-in banner text) */}
      <div className={`ms-login-banner${loginImage ? ' has-image' : ''}`} style={loginImage ? { backgroundImage: `url("${loginImage}")` } : undefined} data-testid="login-banner">
        {!loginImage && (
          <>
            <div className="ms-login-banner-title">{translate('login.bannerTitle')}</div>
            <div className="ms-login-banner-sub">{translate('login.bannerSub')}</div>
          </>
        )}
      </div>
      <div className="ms-login-panel" style={{ position: 'relative' }}>
        <div className="ms-login-lang"><LanguageButton /></div>
        <div className="ms-login-form">
          <div className="ms-login-title" data-testid="login-title">
            {loginLogo ? <img className="ms-login-logo-img" src={loginLogo} alt="" /> : <div className="ms-navbar-brand-logo">T</div>}
            <span>{branding.platformName || translate('app.name')}</span>
          </div>
          <div className="ms-login-subtitle">{branding.slogan || translate('app.tagline')}</div>
          <Form layout="vertical" onSubmit={submit}>
            <Form.Item>
              <Input size="large" prefix={<IconUser />} value={username} onChange={setUsername} placeholder={translate('login.username')} aria-label={translate('login.username')} autoComplete="username" />
            </Form.Item>
            <Form.Item>
              <Input.Password size="large" prefix={<IconLock />} value={password} onChange={setPassword} placeholder={translate('login.password')} aria-label={translate('login.password')} autoComplete="current-password" />
            </Form.Item>
            <Form.Item style={{ marginBottom: 12 }}>
              <Checkbox checked={remember} onChange={setRemember}>{translate('login.remember')}</Checkbox>
            </Form.Item>
            {errorKey && <Alert type="error" content={translate(errorKey)} style={{ marginBottom: 16 }} />}
            <Button type="primary" size="large" long htmlType="submit" loading={loading} className="login-btn">{translate('login.submit')}</Button>
          </Form>
          <div style={{ marginTop: 24, textAlign: 'center', color: 'var(--color-text-4)', fontSize: 12 }} data-testid="login-copyright">{copyrightLine(branding.copyright, translate('app.copyright', { year: new Date().getFullYear() }))}</div>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
