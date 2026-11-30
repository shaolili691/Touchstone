import React, { useEffect, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Select } from '@arco-design/web-react';
import { projectFetch, tenant } from '../../../services/api.ts';

/*
 * The environment used when running requests in API Test (baseline: the environment select at the top right of the API pages).
 * Remembered per project in localStorage; every run call passes it as environmentId.
 */
const key = () => `ms.apiEnv.${tenant.projectId ?? 0}`;
const listeners = new Set<(v: number | undefined) => void>();

export const getApiEnvironment = (): number | undefined => {
  try { const v = Number(localStorage.getItem(key())); return v > 0 ? v : undefined; } catch { return undefined; }
};
const setApiEnvironment = (id: number | undefined) => {
  try { if (id) localStorage.setItem(key(), String(id)); else localStorage.removeItem(key()); } catch { /* ignore */ }
  listeners.forEach((l) => l(id));
};

/** Appends ?environmentId= (or &) to a run path when an environment is selected. */
export const withEnvironment = (path: string) => {
  const id = getApiEnvironment();
  return id ? `${path}${path.includes('?') ? '&' : '?'}environmentId=${id}` : path;
};

export const EnvironmentSelect = () => {
  const translate = useTranslate();
  const [value, setValue] = useState<number | undefined>(getApiEnvironment);
  const [options, setOptions] = useState<{ id: number; name: string }[] | null>(null);
  const projectId = tenant.projectId;
  useEffect(() => {
    setValue(getApiEnvironment());
    projectFetch<{ id: number; name: string }[]>('/environments/options').then((rows) => {
      setOptions(rows);
      // a remembered environment that no longer exists falls back to "no environment"
      if (getApiEnvironment() && !rows.some((r) => r.id === getApiEnvironment())) setApiEnvironment(undefined);
    }).catch(() => setOptions([]));
    const l = (v: number | undefined) => setValue(v);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, [projectId]);
  return (
    <Select size="small" className="ms-env-select" data-testid="env-select" value={value ?? 0} style={{ width: 200 }} prefix={translate('pm.env.environment')}
      onChange={(v) => { const id = v || undefined; setValue(id); setApiEnvironment(id); }} loading={options === null}
      triggerProps={{ autoAlignPopupWidth: false }}>
      <Select.Option value={0}>{translate('pm.env.noEnvironment')}</Select.Option>
      {(options || []).map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
    </Select>
  );
};
