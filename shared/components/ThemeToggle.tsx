import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@core/theme/ThemeProvider';

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const next = resolvedTheme === 'dark' ? 'light' : 'dark';

  return (
    <button
      type="button"
      className="icon-btn"
      onClick={() => setTheme(next)}
      title={next === 'dark' ? 'Activar modo oscuro' : 'Activar modo claro'}
      aria-label={next === 'dark' ? 'Activar modo oscuro' : 'Activar modo claro'}
    >
      {resolvedTheme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
    </button>
  );
}
