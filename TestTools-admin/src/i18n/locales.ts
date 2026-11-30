/**
 * The list of languages the product offers. To add a language:
 *   1. copy src/i18n/en-US/ to src/i18n/<code>/ and translate it (missing keys fall back to en-US);
 *   2. add one entry below.
 * Nothing else in the code base needs to change — the language menu is generated from this list.
 */
export interface LocaleDef {
  /** BCP 47 tag, e.g. en-US, zh-CN, ja-JP */
  code: string;
  /** Name written in the language itself, shown in the language menu */
  name: string;
  /** Loads the messages on demand, so only the current language is downloaded */
  load: () => Promise<Record<string, any>>;
  /** date-fns locale used by date pickers */
  dateLocale: () => Promise<any>;
}

export const BASE_LOCALE = 'en-US';

export const locales: LocaleDef[] = [
  {
    code: 'en-US',
    name: 'English',
    load: () => import('./en-US/index.ts').then((m) => m.default),
    dateLocale: () => import('date-fns/locale/en-US').then((m) => m.enUS),
  },
  {
    code: 'zh-CN',
    name: '简体中文',
    load: () => import('./zh-CN/index.ts').then((m) => m.default),
    dateLocale: () => import('date-fns/locale/zh-CN').then((m) => m.zhCN),
  },
];

/** Maps any language tag to a supported one: exact match first, then same language (zh-TW -> zh-CN). */
export const matchLocale = (tag?: string | null): string | null => {
  if (!tag) return null;
  const lower = tag.toLowerCase();
  const exact = locales.find((l) => l.code.toLowerCase() === lower);
  if (exact) return exact.code;
  const lang = lower.split('-')[0];
  const sameLanguage = locales.find((l) => l.code.toLowerCase().split('-')[0] === lang);
  return sameLanguage ? sameLanguage.code : null;
};
