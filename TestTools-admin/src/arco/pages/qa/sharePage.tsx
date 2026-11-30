import React, { useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useParams } from 'react-router-dom';
import { Empty, Spin } from '@arco-design/web-react';
import { apiFetch } from '../../../services/api.ts';
import { formatDateTime } from '../../../i18n/index.ts';
import { ReportView } from './plans.tsx';

/** Public, read-only view of a shared plan report (#/share/plan-report/:token). No sign-in needed. */
export const SharedReportPage = () => {
  const translate = useTranslate();
  const { token } = useParams();
  const [state, setState] = useState<{ data?: any; expiresAt?: string; error?: string }>({});
  useEffect(() => {
    apiFetch<any>(`/v1/share/${encodeURIComponent(token || '')}`)
      .then((r) => setState({ data: r.data, expiresAt: r.expiresAt }))
      .catch((e) => setState({ error: e.message }));
  }, [token]);
  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-bg-3)', padding: 16, boxSizing: 'border-box' }}>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <div className="ms-navbar-brand-logo">T</div>
          <span className="ms-navbar-brand-name">{translate('app.name')}</span>
          <span style={{ flex: 1 }} />
          {state.expiresAt && <span style={{ color: 'var(--color-text-3)' }}>{translate('qa.share.expiresAt', { date: formatDateTime(state.expiresAt) })}</span>}
        </div>
        {state.error ? <div className="ms-card"><Empty description={state.error} /></div>
          : !state.data ? <Spin style={{ display: 'block', margin: 64 }} />
          : <ReportView data={state.data} translate={translate} />}
      </div>
    </div>
  );
};
