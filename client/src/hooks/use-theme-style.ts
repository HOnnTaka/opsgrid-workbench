import { useEffect, useState } from 'react';

export type ThemeStyle = 'modern' | 'arc' | 'classic';

const STORAGE_KEY = 'inventory-dashboard-theme-style';
const EVENT_NAME = 'inventory-theme-style-change';

let currentThemeStyle: ThemeStyle = (() => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'modern' || saved === 'arc' || saved === 'classic') {
      return saved as ThemeStyle;
    }
  }
  return 'modern';
})();

export function applyThemeClasses(style: ThemeStyle) {
  if (typeof window === 'undefined') return;
  document.documentElement.setAttribute('data-theme-style', style);
  document.documentElement.classList.remove('theme-modern', 'theme-arc', 'theme-classic');
  document.documentElement.classList.add(`theme-${style}`);
  if (document.body) {
    document.body.classList.remove('theme-modern', 'theme-arc', 'theme-classic');
    document.body.classList.add(`theme-${style}`);
  }
}

// 立即在模块加载时应用样式，防止首屏闪烁
if (typeof window !== 'undefined') {
  applyThemeClasses(currentThemeStyle);
}

export function useThemeStyle() {
  const [themeStyle, setThemeStyleState] = useState<ThemeStyle>(currentThemeStyle);

  useEffect(() => {
    // 挂载时确保 DOM 与当前状态一致
    applyThemeClasses(currentThemeStyle);
    setThemeStyleState(currentThemeStyle);

    const handleStyleChange = (e: CustomEvent<ThemeStyle> | Event) => {
      const detail = (e as CustomEvent<ThemeStyle>).detail;
      const newStyle = detail || currentThemeStyle;
      setThemeStyleState(newStyle);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'modern' || e.newValue === 'arc' || e.newValue === 'classic')) {
        currentThemeStyle = e.newValue as ThemeStyle;
        applyThemeClasses(currentThemeStyle);
        setThemeStyleState(currentThemeStyle);
      }
    };

    window.addEventListener(EVENT_NAME, handleStyleChange);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      window.removeEventListener(EVENT_NAME, handleStyleChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const setThemeStyle = (style: ThemeStyle) => {
    currentThemeStyle = style;
    setThemeStyleState(style);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, style);
      applyThemeClasses(style);
      window.dispatchEvent(new CustomEvent<ThemeStyle>(EVENT_NAME, { detail: style }));
    }
  };

  return { themeStyle, setThemeStyle };
}

const GLASS_STORAGE_KEY = 'inventory-dashboard-glass-mode';
const GLASS_EVENT_NAME = 'inventory-glass-mode-change';

let currentGlassMode: boolean = (() => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(GLASS_STORAGE_KEY);
    return saved !== 'off';
  }
  return true;
})();

export function applyGlassModeAttribute(enabled: boolean) {
  if (typeof window === 'undefined') return;
  if (enabled) {
    document.documentElement.setAttribute('data-glass-mode', 'on');
  } else {
    document.documentElement.removeAttribute('data-glass-mode');
  }
}

// 立即在模块加载时同步毛玻璃开关属性，防止开启态首屏闪烁
if (typeof window !== 'undefined') {
  applyGlassModeAttribute(currentGlassMode);
}

export function useGlassMode() {
  const [glassMode, setGlassModeState] = useState<boolean>(currentGlassMode);

  useEffect(() => {
    applyGlassModeAttribute(currentGlassMode);
    setGlassModeState(currentGlassMode);

    const handleGlassChange = (e: CustomEvent<boolean> | Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      const next = typeof detail === 'boolean' ? detail : currentGlassMode;
      setGlassModeState(next);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === GLASS_STORAGE_KEY) {
        currentGlassMode = e.newValue !== 'off';
        applyGlassModeAttribute(currentGlassMode);
        setGlassModeState(currentGlassMode);
      }
    };

    window.addEventListener(GLASS_EVENT_NAME, handleGlassChange);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      window.removeEventListener(GLASS_EVENT_NAME, handleGlassChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const setGlassMode = (enabled: boolean) => {
    currentGlassMode = enabled;
    setGlassModeState(enabled);
    if (typeof window !== 'undefined') {
      localStorage.setItem(GLASS_STORAGE_KEY, enabled ? 'on' : 'off');
      applyGlassModeAttribute(enabled);
      window.dispatchEvent(new CustomEvent<boolean>(GLASS_EVENT_NAME, { detail: enabled }));
    }
  };

  const toggleGlassMode = () => {
    setGlassMode(!currentGlassMode);
  };

  return { glassMode, setGlassMode, toggleGlassMode };
}
