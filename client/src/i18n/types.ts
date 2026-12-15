/**
 * Supported application UI locales.
 */
export type AppLocale = 'zh-CN' | 'en';

export const DEFAULT_LOCALE: AppLocale = 'zh-CN';
export const LOCALE_STORAGE_KEY = 'opsgrid-locale';
export const LOCALE_CHANGE_EVENT = 'opsgrid-locale-change';

export type LocaleTemplateVars = Record<string, string | number | null | undefined>;
