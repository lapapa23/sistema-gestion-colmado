import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
export type MotionPreference = 'full' | 'reduced';

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  motion: MotionPreference;
  setTheme: (theme: ThemePreference) => void;
  setMotion: (motion: MotionPreference) => void;
}

const THEME_KEY = 'colmado.theme.v1';
const MOTION_KEY = 'colmado.motion.v1';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readTheme(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  } catch {
    // almacenamiento no disponible
  }
  return 'system';
}

function readMotion(): MotionPreference {
  try {
    return localStorage.getItem(MOTION_KEY) === 'reduced' ? 'reduced' : 'full';
  } catch {
    return 'full';
  }
}

function systemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme: ThemePreference): 'light' | 'dark' {
  const resolved = theme === 'system' ? systemTheme() : theme;
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#08100c' : '#0f7a5a');
  return resolved;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readTheme);
  const [motion, setMotionState] = useState<MotionPreference>(readMotion);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    theme === 'system' ? systemTheme() : theme,
  );

  useEffect(() => {
    setResolvedTheme(applyTheme(theme));
    document.documentElement.dataset.motion = motion === 'reduced' ? 'reduced' : 'full';
  }, [theme, motion]);

  useEffect(() => {
    if (theme !== 'system' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => setResolvedTheme(applyTheme('system'));
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [theme]);

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // sin almacenamiento, solo aplica en memoria
    }
  }, []);

  const setMotion = useCallback((next: MotionPreference) => {
    setMotionState(next);
    try {
      localStorage.setItem(MOTION_KEY, next);
    } catch {
      // sin almacenamiento, solo aplica en memoria
    }
  }, []);

  const value = useMemo(
    () => ({ theme, resolvedTheme, motion, setTheme, setMotion }),
    [theme, resolvedTheme, motion, setTheme, setMotion],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme debe usarse dentro de ThemeProvider.');
  return context;
}
