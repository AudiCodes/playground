// The skill bank in a chat (autoSkills.ts): reads the ledger when a moment comes, asks the pure rules for the one offer,
// and keeps the record of what was shown and how it ended (convex/offers.ts). Presentation is the docked prompt's.
import {useRef} from 'react';
import {useConvex, useMutation, useQuery} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {nextOffer, standing, type Later, type Ledger, type Mode, type Moment, type Offer, type Shown} from './autoSkills';
import {profile, setProfile, type Scope} from './stubs';
import {levelAfter, triggerOf} from './triggers';
import {sitting} from './sitting';

/** The key a bank offer is docked under: told apart from the app's other offers, whose no is remembered differently. */
export const BANK_KEY = 'bank:';
/** His setting for offers (the profile's "how often"): on, fewer or off. */
export const suggestMode = (): Mode => profile().often;
export const setSuggestMode = (m: Mode) => setProfile({often: m});
// The line tests he put off with "Tomorrow", kept on this device until offered.
const LATER = 'pg.testLater';
const laters = (): (Later & {map: string})[] => { try { return JSON.parse(localStorage.getItem(LATER) ?? '[]'); } catch { return []; } };
const keepLaters = (xs: (Later & {map: string})[]) => { try { localStorage.setItem(LATER, JSON.stringify(xs.slice(-20))); } catch { /* this page only */ } };
const dayOf = (t: number) => new Date(midnight(t)).toISOString().slice(0, 10);
// (dev builds only: a proof run moves the bank's clock forward by whole days, to see what the next day offers)
const shiftMs = () => { try { return import.meta.env.DEV ? Number(localStorage.getItem('pg.bankShiftDays') ?? 0) * 86_400_000 || 0 : 0; } catch { return 0; } };
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// What ended on this page, by key. The record on the server hears of it a moment later, and the chat can be mounted
// again in that moment (a redraw of the board): without this the offer
// he just answered was read as still standing and put back on the box.
const endedHere = new Map<string, NonNullable<Shown['end']>>();
const settled = <S extends Shown>(rows: S[]): S[] => rows.map(r => (!r.end && endedHere.has(r.key) ? {...r, end: endedHere.get(r.key)} : r));

export type Line = {id: string; text: string; state: 'open' | 'done' | 'cut'; learn: string[]; boardId?: string; next?: string; source?: true};

export function useBank(boardId: string | undefined, on: boolean) {
  const convex = useConvex(), id = boardId as Id<'whiteboards'> | undefined;
  const rows = useQuery(api.offers.list, on && id ? {} : 'skip'), lines = useQuery(api.offers.lines, on && id ? {boardId: id} : 'skip') as Line[] | undefined;
  const markShown = useMutation(api.offers.shown), markEnded = useMutation(api.offers.ended);
  const here = useRef<Shown[]>([]), mapOf = useRef<string | null>(null);  // shown from this page, before the query catches up: two moments in one second make one offer
  const change = useMutation(api.maps.change);
  /** Moves the map's offer number one step (map.ts offer-by): it is the map's, kept with it, never shown. */
  const move = (map: string, by: 1 | -1) => { void change({boardId: map as Id<'whiteboards'>, edit: {op: 'offer-by', by}}).catch(() => undefined); };
  return {
    lines,
    /** his ledger for the map this chat belongs to, read when a moment needs it */
    ledger: async (): Promise<Ledger | null> => (id ? convex.query(api.offers.ledger, {boardId: id}) : null),
    /** A suggestion that was on this whiteboard's box when the page went away (a reload, a closed tab), and still has
     *  no answer: it goes back up as it was. After a day it is let go. */
    standing: (): Offer | null => {
      if (!on || !id || !rows) return null;
      const row = standing(settled(rows as (Shown & {card?: Omit<Offer, 'key' | 'skill'>; boardId?: string})[])).find(r => r.boardId === id && r.card && Date.now() - r.at < 86_400_000 && !here.current.some(h => h.key === r.key));
      if (!row) return null;
      here.current.push({key: row.key, skill: row.skill, at: row.at, ...(id && {boardId: id})});
      return {...row.card!, key: row.key, skill: row.skill as Offer['skill']};
    },
    /** both reads are in: a moment asked before that would find no record of what was shown and be lost */
    ready: lines !== undefined && rows !== undefined,
    /** The one offer for this moment, or null. sitting-start's days away are filled in from the ledger. */
    offerFor: async (m: Moment): Promise<Offer | null> => {
      if (!on || !id || rows === undefined || suggestMode() === 'off') return null;
      const l = await convex.query(api.offers.ledger, {boardId: id}), now = Date.now() + shiftMs();
      const shown = [...here.current.filter(h => !rows.some(r => r.key === h.key)), ...settled(rows as Shown[])];
      const s = sitting(), p = profile(), was = l.offer ?? 1;
      // (lessons started since his last "Not now" on this map: one started before it would undo the no at once)
      const nos = [...here.current, ...settled(rows as Shown[])].filter(x => x.end === 'declined' && !!x.boardId && !!l.boards?.includes(x.boardId)).map(x => x.endedAt ?? x.at);
      const since = Math.max(0, ...nos), level = levelAfter(was, {lessonPresses: (l.lessons ?? []).filter(t => t > since).length});
      mapOf.current = l.map;
      if (level > was) move(l.map, 1);
      return nextOffer(m.kind === 'sitting-start' ? {...m, awayDays: l.away} : m, l, shown, now, midnight(now), {
        level, profile: p, sessionStart: s.start, xp: l.xp ?? 0,
        later: laters().filter(x => x.map === l.map), ...(import.meta.env.DEV && {why: (id, b) => console.info(`[offers] ${m.kind}: ${id} held back (${b})`)})});
    },
    /** "Tomorrow" on a line's test: offered at the first sitting of a later day, then forgotten */
    later: (mapId: string, scope: Scope) => { if (scope.kind === 'line') keepLaters([...laters().filter(x => x.nodeId !== scope.nodeId), {map: mapId, nodeId: scope.nodeId, text: scope.text, ...(scope.boardId && {boardId: scope.boardId}), day: dayOf(Date.now() + shiftMs())}]); },
    shown: (o: Offer) => { here.current.push({key: o.key, skill: o.skill, at: Date.now(), words: o.prompt, ...(id && {boardId: id})}); void markShown({key: o.key, skill: o.skill, ...(id && {boardId: id, card: {header: o.header, prompt: o.prompt, yes: o.yes, act: o.act, ...(o.also && {also: o.also})}})}).catch(() => undefined); },
    ended: (dockKey: string | undefined, end: NonNullable<Shown['end']>) => {
      if (!dockKey?.startsWith(BANK_KEY)) return;
      const key = dockKey.slice(BANK_KEY.length), h = here.current.find(x => x.key === key);
      endedHere.set(key, end);
      if (h && !h.end) { h.end = end; h.endedAt = Date.now(); }
      if (key.startsWith('test-later:')) keepLaters(laters().filter(x => `test-later:${x.nodeId}` !== key));
      // the map's offer number moves with what he does: a lesson taken raises it, any "Not now" lowers it
      const map = mapOf.current, skill = h?.skill ?? rows?.find(r => r.key === key)?.skill;
      // (the map holds the bounds, map.ts offer-by: a stale read here cannot push it past them)
      if (map && end === 'declined') move(map, -1);
      if (map && end === 'answered' && triggerOf(skill ?? '')?.kind === 'lesson') move(map, 1);
      void markEnded({key, end}).catch(() => undefined);
    },
  };
}
