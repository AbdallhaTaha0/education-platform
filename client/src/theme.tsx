import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Theme = 'dark' | 'light';

/** Namespaced, non-sensitive theme preference only. Never auth material. */
const STORAGE_KEY = 'edu-platform-theme';

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readTheme(): Theme {
  if (typeof document !== 'undefined') {
    const applied = document.documentElement.dataset['theme'];
    if (applied === 'light' || applied === 'dark') return applied;
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage may be unavailable; fall back to the dark default.
  }
  return 'dark';
}

export function ThemeProvider({ children, initialTheme }: { children: ReactNode; initialTheme?: Theme }): JSX.Element {
  const [theme, setThemeState] = useState<Theme>(() => initialTheme ?? readTheme());
  const [restored, setRestored] = useState(initialTheme === undefined);
  useEffect(() => {
    if (initialTheme !== undefined) { setThemeState(readTheme()); setRestored(true); }
  }, [initialTheme]);

  useEffect(() => {
    if (!restored) return;
    document.documentElement.dataset['theme'] = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'light' ? '#f7fafb' : '#070a0d');
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Non-fatal: preference simply won't persist.
    }
  }, [theme, restored]);

  const setTheme = useCallback((next: Theme) => setThemeState(next), []);
  const toggleTheme = useCallback(() => {
    setThemeState((current) => (current === 'dark' ? 'light' : 'dark'));
  }, []);

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx === null) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
