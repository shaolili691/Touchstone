import { useSyncExternalStore } from 'react';
import { API_URL } from './api.ts';

/*
 * Page settings (System parameter › Page settings, baseline pageConfig): platform name / logo, login logo / background /
 * slogan, website icon and name. Read without signing in (the login page needs them); kept here so every page sees updates.
 */

export type Branding = {
  platformName: string; slogan: string; title: string; copyright: string;
  icon: string | null; loginLogo: string | null; loginImage: string | null; platformLogo: string | null;
};
export const EMPTY_BRANDING: Branding = { platformName: '', slogan: '', title: '', copyright: '', icon: null, loginLogo: null, loginImage: null, platformLogo: null };

let current: Branding = EMPTY_BRANDING;
const listeners = new Set<() => void>();

/** Image path from the server ("/api/v1/branding/…") → absolute URL on the API host. */
export const brandingUrl = (path?: string | null) => (path ? API_URL.replace(/\/api\/?$/, '') + path : null);

let defaultTitle = '';
let defaultIcon: string | null = null;
/** Browser tab: website name and icon (defaults restored when the settings are cleared). */
const applyToDocument = (b: Branding) => {
  if (!defaultTitle) defaultTitle = document.title && document.title !== 'React App' ? document.title : 'TestTools';
  document.title = b.title || defaultTitle;
  let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  if (defaultIcon === null) defaultIcon = link.href || '';
  link.href = brandingUrl(b.icon) || defaultIcon;
};

export const setBranding = (b: Branding) => {
  current = { ...EMPTY_BRANDING, ...b };
  applyToDocument(current);
  listeners.forEach((l) => l());
};

export const loadBranding = async () => {
  try {
    const r = await fetch(`${API_URL}/v1/branding`);
    if (r.ok) setBranding(await r.json());
  } catch { /* keep the defaults when the server cannot be reached */ }
};

/** The copyright text is stored without the "©" sign, which is fixed in front of it (a stored leading © is dropped). */
export const copyrightText = (v?: string | null) => (v || '').replace(/^\s*(©|\(c\))\s*/i, '');
/** Copyright line shown on the login page: "© <text>", or the default line when no text is set. */
export const copyrightLine = (text: string | null | undefined, fallback: string) => (copyrightText(text) ? `© ${copyrightText(text)}` : fallback);

export const useBranding = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current);
