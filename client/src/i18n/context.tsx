import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { getAgGridLocale } from './ag-grid-locale';
import {
  formatTemplate,
  translateCountryScope,
  translateDomainText,
  translateRoleLabel,
} from './domain';
import {
  applyDocumentLocale,
  getActiveLocale,
  setStoredLocale,
  subscribeLocale,
} from './store';
import type { AppLocale, LocaleTemplateVars } from './types';

export interface LocaleContextValue {
  locale: AppLocale;
  isEn: boolean;
  setLocale: (next: AppLocale) => void;
  toggleLocale: () => void;
  t: (zhText: string, enText: string) => string;
  tf: (zhTemplate: string, enTemplate: string, vars?: LocaleTemplateVars) => string;
  td: (text: string | null | undefined) => string;
  tc: (countryOrScope: string | null | undefined, compact?: boolean) => string;
  tr: (role: string | null | undefined) => string;
  nf: (value: number, options?: Intl.NumberFormatOptions) => string;
  agGridLocale: Record<string, string>;
}

const defaultLocaleValue: LocaleContextValue = {
  locale: 'zh-CN',
  isEn: false,
  setLocale: (next) => {
    setStoredLocale(next);
  },
  toggleLocale: () => {
    setStoredLocale(getActiveLocale() === 'en' ? 'zh-CN' : 'en');
  },
  t: (zhText, enText) => (getActiveLocale() === 'en' ? enText : zhText),
  tf: (zhTpl, enTpl, vars) =>
    formatTemplate(getActiveLocale() === 'en' ? enTpl : zhTpl, vars),
  td: (text) => translateDomainText(text, getActiveLocale()),
  tc: (val, compact) => translateCountryScope(val, getActiveLocale(), compact),
  tr: (role) => translateRoleLabel(role, getActiveLocale()),
  nf: (value, options) =>
    new Intl.NumberFormat(getActiveLocale() === 'en' ? 'en-US' : 'zh-CN', options).format(value),
  agGridLocale: getAgGridLocale('zh-CN'),
};

const LocaleContext = createContext<LocaleContextValue>(defaultLocaleValue);

/**
 * Top-level locale provider managing persistent language preference and translators.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, getActiveLocale, () => 'zh-CN' as AppLocale);

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const setLocale = useCallback((next: AppLocale) => {
    setStoredLocale(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setStoredLocale(locale === 'en' ? 'zh-CN' : 'en');
  }, [locale]);

  const value = useMemo<LocaleContextValue>(() => {
    const isEn = locale === 'en';
    const intlTag = isEn ? 'en-US' : 'zh-CN';
    return {
      locale,
      isEn,
      setLocale,
      toggleLocale,
      t: (zhText, enText) => (isEn ? enText : zhText),
      tf: (zhTpl, enTpl, vars) => formatTemplate(isEn ? enTpl : zhTpl, vars),
      td: (text) => translateDomainText(text, locale),
      tc: (val, compact = false) => translateCountryScope(val, locale, compact),
      tr: (role) => translateRoleLabel(role, locale),
      nf: (num, options) => new Intl.NumberFormat(intlTag, options).format(num),
      agGridLocale: getAgGridLocale(locale),
    };
  }, [locale, setLocale, toggleLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/**
 * Subscribe to the active locale and translation helpers inside React components.
 */
export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}
