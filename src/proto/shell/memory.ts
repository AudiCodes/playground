// Memory runs while the app is open and on the user's key (convex/memory/README.md): extract on board leave and after each
// exchange settles, curate after an extract or a drill session. A board left by closing the app is caught by the sweep when
// the app next opens. No key, no memory run; nothing here blocks the UI.
import {useEffect, useRef, useState} from 'react';
import {useConvex, useQuery} from 'convex/react';
import {useAuthToken} from '@convex-dev/auth/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {credsFor} from '../../lib/keys';
import {keyed} from './keyed';

const quiet = (what: string) => (e: unknown) => console.info(`memory ${what} skipped: ${(e as Error).message}`);

const curate = (token: string | null) => credsFor() && keyed(token, '/memory/curate', {}).catch(quiet('curate'));
type Read = {messages: number; activity: number};
const extract = (token: string | null, boardId: string) => credsFor() &&
  keyed<Read>(token, '/memory/extract', {boardId}).then(r => { if (r.messages) curate(token); return r; }).catch(quiet('extract'));

const SWEEP_RUNS = 3;  // model runs per app start, on the learner's key; the rest waits for the next start

// Once per app start: read the whiteboards that hold something new but were never left the usual way (the app was closed
// or reloaded on them), most recently used first. A board that turns out to have nothing costs no model run and no count.
export function useMemorySweep() {
  const convex = useConvex();
  const token = useAuthToken();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !token || !credsFor()) return;
    done.current = true;
    (async () => {
      let runs = 0;
      for (const id of await convex.query(api.memory.graphView.pending, {})) {
        if (runs >= SWEEP_RUNS) break;
        const r = await extract(token, id);
        if (!r || r.messages || r.activity) runs++;  // a run that failed still spent one
      }
    })().catch(quiet('sweep'));
  }, [token]);
}

// Sorting ideas into subjects (convex/memory/sorter.ts): one call sorts a batch on the provider's small model and says
// where the next one starts, and this calls again until no unsorted idea lies past the last batch. Nothing is kept here but "running": what is left is read
// off the graph itself, so a run cut short by closing the app carries on from where it was the next time it is started.
// It lives in the app, not the Graph page, so leaving the page does not stop it.
export function useFieldSort(left: number, total: number) {
  const token = useAuthToken();
  const tokenRef = useRef(token); tokenRef.current = token;
  const busy = useRef(false), auto = useRef(false);
  const [running, setRunning] = useState(false), [error, setError] = useState<string>();
  const start = async () => {
    if (busy.current) return;
    busy.current = true; setRunning(true); setError(undefined);
    try {
      for (let after: string | undefined; ;) {
        const r = await keyed<{sorted: number; left: number; next?: string}>(tokenRef.current, '/memory/sort', {...(after && {after})});
        if (!r.next) break;
        after = r.next;
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Sorting stopped. Try again.'); }
    finally { busy.current = false; setRunning(false); }
  };
  // once per app start, the first time the Graph page is open with unsorted ideas and a key to sort them with
  const startOnce = () => { if (auto.current || !left || !tokenRef.current || !credsFor()) return; auto.current = true; void start(); };
  return {running, left, total, error, start, startOnce};
}

// A map's source lines that say nothing yet of what they teach are read and given their ideas (convex/lineIdeas.ts):
// once per app start for each set of such lines on a map, and once when a line's own channel is opened.
const askedIdeas = new Set<string>();
/** True while those lines are being read, so the map can say so in their place. */
export function useLineIdeas(boardId: string | undefined, want: string) {
  const token = useAuthToken(), [reading, setReading] = useState(0);
  useEffect(() => {
    if (!boardId || !want || !token || !credsFor() || askedIdeas.has(`${boardId}:${want}`)) return;
    askedIdeas.add(`${boardId}:${want}`);
    setReading(n => n + 1);
    keyed(token, '/map/ideas', {boardId}).catch(quiet('line ideas')).finally(() => setReading(n => n - 1));
  }, [boardId, want, token]);
  return reading > 0;
}

// A chat is read a short while after each exchange settles (two new messages, then a quiet spell), so what he said
// moves his marks while he is still on the whiteboard; and once more when he leaves it.
const SETTLE_MS = 12_000;
export function useBoardMemory(boardId: string, messages: number | undefined) {
  const token = useAuthToken();
  const tokenRef = useRef(token); tokenRef.current = token;
  const read = useRef<number | null>(null);
  useEffect(() => { read.current = null; return () => { extract(tokenRef.current, boardId); }; }, [boardId]);
  useEffect(() => {
    if (messages === undefined) return;
    if (read.current === null) { read.current = messages; return; }
    if (messages - read.current < 2) return;
    const t = setTimeout(() => { read.current = messages; extract(tokenRef.current, boardId); }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [messages, boardId]);
}

// a drill session is one visit to a subject's Tasks; leaving it after new evidence runs the curator once
export function useDrillMemory(subjectId: string) {
  const token = useAuthToken();
  const tokenRef = useRef(token); tokenRef.current = token;
  const rows = useQuery(api.drill.evidence, {subjectId: subjectId as Id<'subjects'>})?.length;
  const at = useRef<{subjectId: string; start?: number; now?: number}>({subjectId});
  if (at.current.subjectId !== subjectId) at.current = {subjectId};
  if (rows !== undefined) { at.current.start ??= rows; at.current.now = rows; }
  useEffect(() => { const visit = at.current; return () => { if (visit.start !== undefined && visit.now! > visit.start) curate(tokenRef.current); }; }, [subjectId]);
}
