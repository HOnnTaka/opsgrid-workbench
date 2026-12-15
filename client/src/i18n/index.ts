export type { AppLocale, LocaleTemplateVars } from './types';
export { DEFAULT_LOCALE, LOCALE_CHANGE_EVENT, LOCALE_STORAGE_KEY } from './types';
export {
  applyDocumentLocale,
  getActiveLocale,
  getStoredLocale,
  normalizeAppLocale,
  setStoredLocale,
  subscribeLocale,
} from './store';
export {
  formatTemplate,
  td,
  translateCountryScope,
  translateDomainText,
  translateRoleLabel,
} from './domain';
export { getAgGridLocale } from './ag-grid-locale';
export { nfStatic, tdStatic, tfStatic, tStatic } from './translator';
export { LocaleProvider, useLocale, type LocaleContextValue } from './context';
