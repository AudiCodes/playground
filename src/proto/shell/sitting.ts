// When this sitting began, and when he last typed or scrolled: read by the offer caps (triggers.ts). A sitting ends
// after CAPS.sessionIdleMin with no input; the next input starts a new one.
import {CAPS} from './triggers';

const IDLE = CAPS.sessionIdleMin * 60_000;
let start = Date.now(), last = start, typed: number | undefined, scrolled: number | undefined;
const input = () => { const now = Date.now(); if (now - last > IDLE) start = now; last = now; };
if (typeof addEventListener === 'function') {
  addEventListener('keydown', () => { input(); typed = Date.now(); }, {capture: true, passive: true});
  addEventListener('pointerdown', input, {capture: true, passive: true});
  addEventListener('scroll', () => { input(); scrolled = Date.now(); }, {capture: true, passive: true});
}
/** dev builds only: a proof run can start a new sitting without waiting half an hour */
if (import.meta.env?.DEV && typeof addEventListener === 'function') addEventListener('pg:new-sitting', () => { start = Date.now(); });

export const sitting = () => ({start: Date.now() - last > IDLE ? Date.now() : start, typed, scrolled});

// Row 7 of the trigger table: how often he asked about one idea this sitting, and in how many sittings (this device).
const askedHere = new Map<string, number>();
let askedIn = start;
export function askedAbout(ideaId: string): {times: number; sittings: number} {
  const s = sitting().start;
  if (s !== askedIn) { askedHere.clear(); askedIn = s; }
  askedHere.set(ideaId, (askedHere.get(ideaId) ?? 0) + 1);
  let seen: Record<string, number[]> = {};
  try { seen = JSON.parse(localStorage.getItem('pg.askedIdeas') ?? '{}'); } catch { /* start over */ }
  const at = [...new Set([...(seen[ideaId] ?? []), s])].slice(-5);
  try { localStorage.setItem('pg.askedIdeas', JSON.stringify({...seen, [ideaId]: at})); } catch { /* this page only */ }
  return {times: askedHere.get(ideaId)!, sittings: at.length};
}
