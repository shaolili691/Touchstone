import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Button, Input, Message, Tag, Tooltip } from '@arco-design/web-react';
import { IconLock, IconUser } from '@arco-design/web-react/icon';
import { API_URL, authHeaders, toApiError } from '../../services/api.ts';
import { Branding, brandingUrl, copyrightLine, copyrightText, setBranding, useBranding } from '../../services/branding.ts';
import { MsCard } from './common.tsx';

/*
 * System › System parameter › Page settings (baseline pageConfig): login page (website icon, login logo, login background,
 * slogan, website name) and platform (logo, name), each with a live preview; "Restore defaults" and "Save and apply".
 */

type Kind = 'icon' | 'loginLogo' | 'loginImage' | 'platformLogo';
type ImageState = { file?: File; preview?: string; reset?: boolean };
const ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.ico';
const MAX = 5 * 1024 * 1024;

const ImageField = ({ kind, label, tip, url, onPick, onReset, changed }: {
  kind: Kind; label: string; tip: string; url: string | null; onPick: (f: File) => void; onReset: () => void; changed: boolean;
}) => {
  const translate = useTranslate();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="ms-ps-field" data-testid={`ps-${kind}`}>
      <div className="ms-ps-field-head">
        <span className="ms-ps-field-label">{label}</span>
        {changed && <Tag size="small" color="orangered">{translate('sys.page.unsaved')}</Tag>}
      </div>
      <div className="ms-ps-image-row">
        {/* click the picture to choose a local image (no separate button) */}
        <Tooltip content={translate('sys.page.clickToReplace')}>
          <div className={`ms-ps-thumb is-clickable${kind === 'loginImage' ? ' is-wide' : ''}`} role="button" tabIndex={0} aria-label={translate('sys.page.clickToReplace')}
            onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
            data-testid={`ps-${kind}-replace`}>
            {url ? <img src={url} alt="" /> : <span className="ms-ps-thumb-default">{translate('sys.page.default')}</span>}
            <span className="ms-ps-thumb-mask">{translate('sys.page.replace')}</span>
          </div>
        </Tooltip>
        <div className="ms-ps-image-actions">
          {url && <Button size="mini" type="text" onClick={onReset} data-testid={`ps-${kind}-reset`}>{translate('sys.page.reset')}</Button>}
          <input ref={input} type="file" accept={ACCEPT} hidden data-testid={`ps-${kind}-file`}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
        </div>
      </div>
      <div className="ms-ps-tip">{tip}</div>
    </div>
  );
};

export const PageSettingsTab = ({ editable }: { editable: boolean }) => {
  const translate = useTranslate();
  const saved = useBranding();
  const [text, setText] = useState({ platformName: saved.platformName, slogan: saved.slogan, title: saved.title, copyright: copyrightText(saved.copyright) });
  const [images, setImages] = useState<Record<Kind, ImageState>>({ icon: {}, loginLogo: {}, loginImage: {}, platformLogo: {} });
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText({ platformName: saved.platformName, slogan: saved.slogan, title: saved.title, copyright: copyrightText(saved.copyright) }); }, [saved]);
  useEffect(() => () => { Object.values(images).forEach((i) => i.preview && URL.revokeObjectURL(i.preview)); }, [images]);

  const urlOf = (k: Kind) => images[k].preview || (images[k].reset ? null : brandingUrl(saved[k]));
  const dirty = useMemo(() => text.platformName !== saved.platformName || text.slogan !== saved.slogan || text.title !== saved.title || text.copyright !== copyrightText(saved.copyright)
    || (Object.keys(images) as Kind[]).some((k) => images[k].file || (images[k].reset && saved[k])), [text, images, saved]);

  const pick = (k: Kind) => (f: File) => {
    if (!/\.(png|jpe?g|gif|webp|ico)$/i.test(f.name)) { Message.warning(translate('sys.page.imageType')); return; }
    if (f.size > MAX) { Message.warning(translate('sys.page.imageSize')); return; }
    setImages((m) => ({ ...m, [k]: { file: f, preview: URL.createObjectURL(f) } }));
  };
  const reset = (k: Kind) => () => setImages((m) => ({ ...m, [k]: { reset: true } }));
  const resetAll = () => {
    setText({ platformName: '', slogan: '', title: '', copyright: '' });
    setImages({ icon: { reset: true }, loginLogo: { reset: true }, loginImage: { reset: true }, platformLogo: { reset: true } });
  };
  const save = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('platformName', text.platformName.trim()); fd.append('slogan', text.slogan.trim()); fd.append('title', text.title.trim()); fd.append('copyright', copyrightText(text.copyright).trim());
      (Object.keys(images) as Kind[]).forEach((k) => { if (images[k].file) fd.append(k, images[k].file!); });
      fd.append('reset', (Object.keys(images) as Kind[]).filter((k) => images[k].reset).join(','));
      const r = await fetch(`${API_URL}/v1/system/branding`, { method: 'PUT', headers: authHeaders(), body: fd });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw toApiError(r.status, body);
      setBranding(body as Branding);
      setImages({ icon: {}, loginLogo: {}, loginImage: {}, platformLogo: {} });
      Message.success(translate('sys.page.saved'));
    } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
  };

  const name = text.platformName.trim() || translate('app.name');
  const loginImage = urlOf('loginImage'); const loginLogo = urlOf('loginLogo'); const icon = urlOf('icon'); const platformLogo = urlOf('platformLogo');
  const logoBox = (url: string | null, cls: string) => (url ? <img className={cls} src={url} alt="" /> : <span className="ms-navbar-brand-logo">T</span>);

  return (
    <>
      <MsCard title={translate('sys.page.loginTitle')} testId="ps-login">
        <div className="ms-ps-body">
          <div className="ms-ps-preview">
            <div className="ms-ps-preview-label">{translate('sys.page.preview')}</div>
            <div className="ms-ps-browser">
              <div className="ms-ps-browser-tab">
                {icon ? <img src={icon} alt="" /> : <span className="ms-ps-dot" />}
                <span>{text.title.trim() || 'TestTools'}</span>
              </div>
              <div className="ms-ps-login" data-testid="ps-login-preview">
                <div className="ms-ps-login-banner" style={loginImage ? { backgroundImage: `url("${loginImage}")` } : undefined}>
                  {!loginImage && <div className="ms-ps-login-banner-text">{translate('login.bannerTitle')}</div>}
                </div>
                <div className="ms-ps-login-panel">
                  <div className="ms-ps-login-title">{logoBox(loginLogo, 'ms-ps-login-logo')}<span>{name}</span></div>
                  <div className="ms-ps-login-slogan">{text.slogan.trim() || translate('app.tagline')}</div>
                  <div className="ms-ps-fake-input"><IconUser /></div>
                  <div className="ms-ps-fake-input"><IconLock /></div>
                  <div className="ms-ps-fake-btn">{translate('login.submit')}</div>
                  <div className="ms-ps-login-copyright" data-testid="ps-copyright-preview">{copyrightLine(text.copyright.trim(), translate('app.copyright', { year: new Date().getFullYear() }))}</div>
                </div>
              </div>
            </div>
            <div className="ms-ps-tip">{translate('sys.page.previewTip')}</div>
          </div>
          <div className="ms-ps-form">
            <ImageField kind="icon" label={translate('sys.page.icon')} tip={translate('sys.page.iconTip')} url={icon} onPick={pick('icon')} onReset={reset('icon')} changed={!!images.icon.file || !!images.icon.reset} />
            <ImageField kind="loginLogo" label={translate('sys.page.loginLogo')} tip={translate('sys.page.loginLogoTip')} url={loginLogo} onPick={pick('loginLogo')} onReset={reset('loginLogo')} changed={!!images.loginLogo.file || !!images.loginLogo.reset} />
            <ImageField kind="loginImage" label={translate('sys.page.loginImage')} tip={translate('sys.page.loginImageTip')} url={loginImage} onPick={pick('loginImage')} onReset={reset('loginImage')} changed={!!images.loginImage.file || !!images.loginImage.reset} />
            <div className="ms-ps-field">
              <div className="ms-ps-field-label">{translate('sys.page.slogan')}</div>
              <Input maxLength={100} showWordLimit value={text.slogan} placeholder={translate('sys.page.sloganPlaceholder')} onChange={(v) => setText((t) => ({ ...t, slogan: v }))} data-testid="ps-slogan" />
              <div className="ms-ps-tip">{translate('sys.page.sloganTip')}</div>
            </div>
            <div className="ms-ps-field">
              <div className="ms-ps-field-label">{translate('sys.page.title')}</div>
              <Input maxLength={50} showWordLimit value={text.title} placeholder={translate('sys.page.titlePlaceholder')} onChange={(v) => setText((t) => ({ ...t, title: v }))} data-testid="ps-title" />
              <div className="ms-ps-tip">{translate('sys.page.titleTip')}</div>
            </div>
            <div className="ms-ps-field">
              <div className="ms-ps-field-label">{translate('sys.page.copyright')}</div>
              {/* the "©" sign is fixed; only the text after it is edited */}
              <Input maxLength={100} showWordLimit addBefore="©" value={text.copyright} placeholder={translate('app.copyrightText', { year: new Date().getFullYear() })}
                onChange={(v) => setText((t) => ({ ...t, copyright: copyrightText(v) }))} data-testid="ps-copyright" />
              <div className="ms-ps-tip">{translate('sys.page.copyrightTip')}</div>
            </div>
          </div>
        </div>
      </MsCard>
      <MsCard title={translate('sys.page.platformTitle')} testId="ps-platform">
        <div className="ms-ps-body">
          <div className="ms-ps-preview">
            <div className="ms-ps-preview-label">{translate('sys.page.preview')}</div>
            <div className="ms-ps-browser">
              <div className="ms-ps-platform" data-testid="ps-platform-preview">
                <div className="ms-ps-platform-bar">
                  <div className="ms-ps-platform-brand">{logoBox(platformLogo, 'ms-ps-platform-logo')}<span>{name}</span></div>
                  <span className="ms-ps-skeleton" style={{ width: 48 }} /><span className="ms-ps-skeleton" style={{ width: 48 }} /><span className="ms-ps-skeleton" style={{ width: 48 }} />
                </div>
                <div className="ms-ps-platform-main">
                  <div className="ms-ps-platform-side">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="ms-ps-skeleton" />)}</div>
                  <div className="ms-ps-platform-content" />
                </div>
              </div>
            </div>
            <div className="ms-ps-tip">{translate('sys.page.platformPreviewTip')}</div>
          </div>
          <div className="ms-ps-form">
            <ImageField kind="platformLogo" label={translate('sys.page.platformLogo')} tip={translate('sys.page.platformLogoTip')} url={platformLogo} onPick={pick('platformLogo')} onReset={reset('platformLogo')} changed={!!images.platformLogo.file || !!images.platformLogo.reset} />
            <div className="ms-ps-field">
              <div className="ms-ps-field-label">{translate('sys.page.platformName')}</div>
              <Input maxLength={30} showWordLimit value={text.platformName} placeholder={translate('sys.page.platformNamePlaceholder')} onChange={(v) => setText((t) => ({ ...t, platformName: v }))} data-testid="ps-platform-name" />
              <div className="ms-ps-tip">{translate('sys.page.platformNameTip')}</div>
            </div>
          </div>
        </div>
      </MsCard>
      {editable && (
        <div className="ms-ps-footer">
          {dirty && <Tooltip content={translate('sys.page.unsavedTip')}><Tag color="orangered">{translate('sys.page.unsaved')}</Tag></Tooltip>}
          <Button type="secondary" onClick={resetAll} disabled={busy} data-testid="ps-reset-all">{translate('sys.page.resetAll')}</Button>
          <Button type="primary" onClick={save} loading={busy} disabled={!dirty} data-testid="ps-save">{translate('sys.page.save')}</Button>
        </div>
      )}
    </>
  );
};
