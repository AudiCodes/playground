// Light or dark, kept in localStorage pg.theme. The sidebar button and Settings both change it.
import {useSyncExternalStore} from 'react';

export type Theme = 'dark' | 'light';

const listeners = new Set<() => void>();
/** What was stored, as a theme there is: anything but light (nothing yet, or a theme since removed) is dark. */
export const themeOf = (stored: string | null): Theme => (stored === 'light' ? 'light' : 'dark');
export const readTheme = (): Theme => themeOf(localStorage.getItem('pg.theme'));
const read = readTheme;

export function setTheme(t: Theme) {
  localStorage.setItem('pg.theme', t);
  // every component has its own transition timing, so a switch with them on is a ragged cascade
  const r = document.documentElement;
  r.classList.add('no-transitions');
  r.dataset.theme = t;
  requestAnimationFrame(() => requestAnimationFrame(() => r.classList.remove('no-transitions')));
  listeners.forEach(l => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === 'pg.theme') { document.documentElement.dataset.theme = read(); l(); } };
  addEventListener('storage', onStorage);
  return () => { listeners.delete(l); removeEventListener('storage', onStorage); };
};

export const useTheme = () => useSyncExternalStore(subscribe, read);
