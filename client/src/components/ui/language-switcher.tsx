import { useLocale, type AppLocale } from '@/i18n';

import './theme-switcher.css';

const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: AppLocale;
  label: string;
  title: string;
}> = [
  { value: 'zh-CN', label: '中文', title: '切换为简体中文' },
  { value: 'en', label: 'EN', title: 'Switch to English' },
];

/**
 * Segmented language switcher for switching between Simplified Chinese and English.
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useLocale();

  return (
    <div
      className={className ? `lang-switcher ${className}` : 'lang-switcher'}
      role="group"
      aria-label={t('界面语言', 'Interface Language')}
    >
      {LANGUAGE_OPTIONS.map(({ value, label, title }) => {
        const isActive = locale === value;
        return (
          <button
            key={value}
            type="button"
            className={isActive ? 'active' : undefined}
            aria-label={title}
            aria-pressed={isActive}
            title={title}
            onClick={() => setLocale(value)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
