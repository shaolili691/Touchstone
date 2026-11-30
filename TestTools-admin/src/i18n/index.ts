import polyglotI18nProvider from 'ra-i18n-polyglot';
import type { I18nProvider } from 'react-admin';
import { BASE_LOCALE, locales, matchLocale } from './locales.ts';

/**
 * Multi-language support (design.md §8.1).
 * Which language is used: the user's saved choice -> browser language -> system default -> en-US.
 * A language that lacks a key falls back to the en-US text for that key.
 */

const RA_STORE_LOCALE_KEY = 'RaStore.locale'; // where react-admin remembers the last choice in this browser
/** Our own copy of the choice: react-admin clears its whole store (RaStore.*) when signing out, ours survives that. */
const LOCALE_KEY = 'tt.locale';
const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5180/api';

interface Loaded { messages: Record<string, any>; dateLocale: any }
const loaded: Record<string, Loaded> = {};
let current = BASE_LOCALE;
let provider: I18nProvider | null = null;
const listeners = new Set<(locale: string) => void>();

const isObject = (v: any) => v && typeof v === 'object' && !Array.isArray(v);
const deepMerge = (base: any, over: any): any => {
  const out: any = { ...base };
  Object.keys(over || {}).forEach((k) => { out[k] = isObject(base?.[k]) && isObject(over[k]) ? deepMerge(base[k], over[k]) : over[k]; });
  return out;
};

export const loadLocale = async (code: string): Promise<Loaded> => {
  if (loaded[code]) return loaded[code];
  const def = locales.find((l) => l.code === code) || locales.find((l) => l.code === BASE_LOCALE)!;
  const baseDef = locales.find((l) => l.code === BASE_LOCALE)!;
  const [base, own, dateLocale] = await Promise.all([baseDef.load(), def.load(), def.dateLocale()]);
  loaded[code] = { messages: def.code === BASE_LOCALE ? base : deepMerge(base, own), dateLocale };
  return loaded[code];
};

const rememberedLocale = (): string | null => {
  try {
    const own = matchLocale(localStorage.getItem(LOCALE_KEY));
    if (own) return own;
    return matchLocale(JSON.parse(localStorage.getItem(RA_STORE_LOCALE_KEY) || 'null'));
  } catch { return null; }
};

const rememberLocale = (locale: string) => { try { localStorage.setItem(LOCALE_KEY, locale); } catch { /* private mode */ } };

const browserLocale = (): string | null => {
  const tags = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
  for (const tag of tags) { const m = matchLocale(tag); if (m) return m; }
  return null;
};

const systemDefaultLocale = async (): Promise<string | null> => {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const r = await fetch(`${API_URL}/v1/system/locale`, { signal: ctrl.signal });
    clearTimeout(timer);
    return r.ok ? matchLocale((await r.json()).defaultLocale) : null;
  } catch { return null; }
};

/** Decides the starting language and loads it. Must finish before the app renders. */
export const initI18n = async (): Promise<I18nProvider> => {
  const remembered = rememberedLocale();
  if (remembered) rememberLocale(remembered); // carry over a choice made before this key existed
  current = remembered || browserLocale() || (await systemDefaultLocale()) || BASE_LOCALE;
  await loadLocale(current);

  const inner = polyglotI18nProvider(
    (locale: string) => (loaded[locale] ? loaded[locale].messages : loadLocale(locale).then((l) => l.messages)) as any,
    current,
    locales.map((l) => ({ locale: l.code, name: l.name })),
    { allowMissing: true },
  );

  provider = {
    ...inner,
    changeLocale: async (locale: string, ...rest: any[]) => {
      const target = matchLocale(locale) || BASE_LOCALE;
      await loadLocale(target);
      await (inner.changeLocale as any)(target, ...rest);
      current = target;
      rememberLocale(target);
      document.documentElement.lang = target;
      listeners.forEach((fn) => fn(target));
      savePreferredLocale(target);
    },
  };
  document.documentElement.lang = current;
  return provider;
};

/** The language picked in this browser (language button on the login page or in the top bar), if any. */
export const localLocaleChoice = (): string | null => rememberedLocale();

/** Stores the choice on the account so it follows the user to other devices. Best effort. */
export const savePreferredLocale = (locale: string) => {
  const token = localStorage.getItem('token');
  if (!token) return;
  fetch(`${API_URL}/v1/me/preference`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ locale }),
  }).catch(() => {});
};

export const getLocale = () => current;
export const getDateLocale = () => loaded[current]?.dateLocale;
export const onLocaleChange = (fn: (locale: string) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Translation for code that runs outside React (API error mapping). Returns `fallback` when the key is unknown. */
export const translateNow = (key: string, fallback?: string, options: Record<string, any> = {}): string =>
  provider ? provider.translate(key, { ...options, _: fallback ?? key }) : (fallback ?? key);

const pad2 = (n: number) => String(n).padStart(2, '0');
/** A Date as "YYYY-MM-DD HH:mm:ss" in the browser's time zone (the one format used everywhere, like the baseline). */
export const formatLocalDateTime = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

/** Date/time shown as "YYYY-MM-DD HH:mm:ss" in the user's time zone. Server times are UTC (without a zone suffix). */
export const formatDateTime = (value?: string | null): string => {
  if (!value) return '-';
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
  if (Number.isNaN(date.getTime())) return '-';
  return formatLocalDateTime(date);
};

export { locales, BASE_LOCALE };
