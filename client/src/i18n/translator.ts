import {
  formatTemplate,
  td as translateDomain,
  translateCountryScope,
  translateRoleLabel,
} from './domain';
import { getActiveLocale } from './store';
import type { AppLocale, LocaleTemplateVars } from './types';

/**
 * Translate a static bilingual pair using active locale.
 */
export function tStatic(zhText: string, enText: string, locale: AppLocale = getActiveLocale()): string {
  return locale === 'en' ? enText : zhText;
}

/**
 * Translate and interpolate a bilingual template string using active locale.
 */
export function tfStatic(
  zhTemplate: string,
  enTemplate: string,
  vars?: LocaleTemplateVars,
  locale: AppLocale = getActiveLocale(),
): string {
  const tpl = locale === 'en' ? enTemplate : zhTemplate;
  return formatTemplate(tpl, vars);
}

/**
 * Format numeric values consistently for active locale.
 */
export function nfStatic(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: AppLocale = getActiveLocale(),
): string {
  return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'zh-CN', options).format(value);
}

/**
 * Translate dynamic backend/shared domain strings using active locale.
 */
export function tdStatic(text: string | null | undefined, locale: AppLocale = getActiveLocale()): string {
  return translateDomain(text, locale);
}

export { translateCountryScope, translateRoleLabel };
