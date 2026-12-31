import { useSyncExternalStore } from 'react';

const KEY = 'theme';
const system = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

function isDark(): boolean {
  let chosen: string | null = null;
  try { chosen = localStorage.getItem(KEY); } catch { /* private browsing */ }
  return chosen ? chosen === 'dark' : system.matches;
}
function apply() {
  document.documentElement.classList.toggle('dark', isDark());
  listeners.forEach((listener) => listener());
}
apply();
system.addEventListener('change', apply);

/** Follows the device until the visitor chooses. */
export function useTheme() {
  const dark = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, isDark);
  const toggle = () => {
    try { localStorage.setItem(KEY, dark ? 'light' : 'dark'); } catch { /* applies to this visit only */ }
    apply();
  };
  return { dark, toggle };
}
