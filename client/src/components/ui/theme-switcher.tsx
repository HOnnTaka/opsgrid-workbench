import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { useEffect, useState } from 'react';
import { useLocale } from '@/i18n';

import './theme-switcher.css';

const THEME_OPTIONS = [
  { value: 'light', zh: '浅色', en: 'Light', icon: Sun },
  { value: 'dark', zh: '深色', en: 'Dark', icon: Moon },
  { value: 'system', zh: '跟随系统', en: 'System', icon: Monitor },
] as const;

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const { t } = useLocale();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const activeTheme = mounted ? theme || 'light' : 'light';

  return (
    <div className="theme-switcher" role="group" aria-label={t('界面主题', 'Theme')}>
      {THEME_OPTIONS.map(({ value, zh, en, icon: Icon }) => {
        const label = t(zh, en);
        return (
          <button
            key={value}
            type="button"
            className={activeTheme === value ? 'active' : undefined}
            aria-label={label}
            aria-pressed={activeTheme === value}
            title={label}
            onClick={() => setTheme(value)}
          >
            <Icon size={13} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
