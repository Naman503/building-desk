import { useCallback, useEffect, useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'bd-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

/** The choice in memory too, for when storage is blocked and cannot hold it. */
let current: ThemeChoice | null = null;

function readChoice(): ThemeChoice {
  if (current) return current;
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

/** Applies a choice to <html>, the same way public/theme.js does before first paint. */
function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && media().matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** The theme choice (system, light or dark), shared by every component that shows it. */
export function useTheme() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => 'system' as const);

  // While following the system, follow it live too.
  useEffect(() => {
    if (choice !== 'system') return;
    const m = media();
    const onChange = () => apply('system');
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, [choice]);

  const setChoice = useCallback((next: ThemeChoice) => {
    current = next;
    try {
      if (next === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      // Storage can be blocked; the choice then lasts until the page reloads.
    }
    apply(next);
    for (const fn of listeners) fn();
  }, []);

  const isDark = () => document.documentElement.dataset.theme === 'dark';
  return { choice, setChoice, isDark };
}
