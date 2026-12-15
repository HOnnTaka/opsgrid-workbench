import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ResolvedTheme = 'light' | 'dark';
export type ThemeSetting = ResolvedTheme | 'system';

export interface ThemeProviderProps {
  attribute?: string;
  defaultTheme?: string;
  enableSystem?: boolean;
  disableTransitionOnChange?: boolean;
  storageKey?: string;
  children?: ReactNode;
}

export interface UseThemeResult {
  theme: string | undefined;
  setTheme: (next: string) => void;
  resolvedTheme: ResolvedTheme;
  systemTheme: ResolvedTheme;
  themes: string[];
}

const DEFAULT_STORAGE_KEY = 'theme';
const AVAILABLE_THEMES = ['light', 'dark', 'system'];

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme(storageKey: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function resolveMode(
  theme: string,
  systemTheme: ResolvedTheme,
  enableSystem: boolean,
): ResolvedTheme {
  if (theme === 'dark') return 'dark';
  if (theme === 'system' && enableSystem) return systemTheme;
  return 'light';
}

function applyDocumentTheme(
  resolved: ResolvedTheme,
  attribute: string,
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (attribute === 'class') {
    root.classList.remove('light', 'dark');
    root.classList.add(resolved);
  } else {
    root.setAttribute(attribute, resolved);
  }
  root.style.colorScheme = resolved;
}

const ThemeContext = createContext<UseThemeResult>({
  theme: 'light',
  setTheme: () => undefined,
  resolvedTheme: 'light',
  systemTheme: 'light',
  themes: AVAILABLE_THEMES,
});

export function ThemeProvider({
  attribute = 'class',
  defaultTheme = 'light',
  enableSystem = true,
  storageKey = DEFAULT_STORAGE_KEY,
  children,
}: ThemeProviderProps) {
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());
  const [theme, setThemeState] = useState<string>(() =>
    readStoredTheme(storageKey, defaultTheme),
  );

  const resolvedTheme = useMemo(
    () => resolveMode(theme, systemTheme, enableSystem),
    [theme, systemTheme, enableSystem],
  );

  useEffect(() => {
    applyDocumentTheme(resolvedTheme, attribute);
  }, [resolvedTheme, attribute]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      setSystemTheme(media.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== storageKey) return;
      setThemeState(readStoredTheme(storageKey, defaultTheme));
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [storageKey, defaultTheme]);

  const setTheme = useCallback(
    (next: string) => {
      const normalized =
        next === 'light' || next === 'dark' || next === 'system' ? next : defaultTheme;
      setThemeState(normalized);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, normalized);
        } catch {
          // Ignore storage quota or private mode restrictions
        }
      }
    },
    [storageKey, defaultTheme],
  );

  const contextValue = useMemo<UseThemeResult>(
    () => ({
      theme,
      setTheme,
      resolvedTheme,
      systemTheme,
      themes: AVAILABLE_THEMES,
    }),
    [theme, setTheme, resolvedTheme, systemTheme],
  );

  return <ThemeContext.Provider value={contextValue}>{children}</ThemeContext.Provider>;
}

export function useTheme(): UseThemeResult {
  return useContext(ThemeContext);
}
