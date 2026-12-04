// The Tests tab of a main session: every test made in it, newest first, with its score and date, and one way to make
// one. It is a list of records, not an outline: a row per test with its numbers in columns, so it never reads as the
// map. The tab sits beside Material and Ideas in the map's one row of tabs (MapPanel.tsx), kept for this device.
import {useEffect, useState} from 'react';
import {useAuthToken} from '@convex-dev/auth/react';
import {keyed} from './keyed';
import {useMutation, useQuery} from 'convex/react';
import {AcademicCapIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {dayOf, scoreLine} from './madeTest';
import {openTest} from './TestPage';
import './tests.css';

const TAB_KEY = (session: string) => `pg:session-tab:${session}`;
/** Puts a session on its Tests tab the next time it is shown (a test page's way back). */
const TAB_EVENT = 'pg:tests-tab';
export const showTestsTab = (session: string) => { try { sessionStorage.setItem(TAB_KEY(session), 'tests'); } catch { /* storage off: the map shows */ } dispatchEvent(new CustomEvent(TAB_EVENT)); };

/** Makes a test from a whiteboard (a channel: its source; a main session: what is finished on its map) and opens it.
 *  Returns the one line that says why there is nothing to make, or null when it opened. */
export function useMakeTest() {
  const make = useMutation(api.madeTests.make);
  // due: only the ideas that have come due on this map, five at most (the offer card's short test)
  return async (boardId: string, o: {due?: boolean} = {}): Promise<string | null> => {
    const r = await make({boardId: boardId as Id<'whiteboards'>, ...(o.due && {due: true})}).catch(() => ({empty: 'The test could not be made just now. Try again.'}));
    if ('empty' in r) return r.empty;
    openTest(r.id);
    return null;
  };
}

/** The map, or the session's tests, under two tabs. */
/** Whether the session's map pane shows its Tests tab (the third tab beside Material and Ideas, MapPanel.tsx), kept for
 *  this device per session. */
export function useTestsTab(session: string | undefined): [boolean, (on: boolean) => void] {
  const read = () => { try { return !!session && sessionStorage.getItem(TAB_KEY(session)) === 'tests'; } catch { return false; } };
  const [on, setOn] = useState(read);
  useEffect(() => { setOn(read()); const f = () => setOn(read()); addEventListener(TAB_EVENT, f); return () => removeEventListener(TAB_EVENT, f); }, [session]);
  const set = (v: boolean) => { if (!session) return; try { sessionStorage.setItem(TAB_KEY(session), v ? 'tests' : 'map'); } catch { /* kept for this page only */ } setOn(v); };
  return [on, set];
}
/** How many tests the session keeps, for the tab's label. */
export function useTestCount(session: string | undefined) {
  return useQuery(api.madeTests.list, session ? {session: session as Id<'whiteboards'>} : 'skip')?.length ?? 0;
}

export function TestsTab({session}: {session: string}) {
  const list = useQuery(api.madeTests.list, {session: session as Id<'whiteboards'>}), make = useMakeTest();
  // (the button only when a test made now has something to ask)
  const can = useQuery(api.madeTests.can, {boardId: session as Id<'whiteboards'>});
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setNote(''); const none = await make(session); setBusy(false); if (none) setNote(none); };
  // (while he looks at the tab, the questions of the test this button would make are written ahead)
  const token = useAuthToken();
  useEffect(() => { if (token) void keyed(token, '/check/write', {boardId: session, chamber: true, kept: true}).catch(() => undefined); }, [session, !!token]);
  const xp = (list ?? []).reduce((n, t) => n + (t.xp ?? 0), 0);
  return <section className="t-list-page" aria-label="Tests">
    <header className="t-list-head">
      <div>
        <h2 className="t-list-title">Tests</h2>
        <p className="t-quiet">{can === false && !list?.length ? 'A test shows up here once you have finished something. It covers only what you finished.' : <>A test covers only what you have finished. It is kept here to read again or take again.{xp > 0 && ` ${xp} XP so far.`}</>}</p>
      </div>
      {can && <button type="button" className="p-btn t-make" disabled={busy} onClick={() => void go()}><AcademicCapIcon aria-hidden="true" />{busy ? 'Making it…' : 'Test me on what I finished'}</button>}
    </header>
    {can === false && !!list?.length && <p className="t-quiet t-none">Nothing new to ask yet. A test shows up here once you finish more, or tomorrow for what you answered today.</p>}
    {note && <p className="t-note" role="status">{note}</p>}
    {list === undefined ? <p className="t-quiet" role="status">Loading…</p>
      : !list.length ? null
      : <table className="t-table">
        <thead><tr><th scope="col">Date</th><th scope="col">On</th><th scope="col">Score</th><th scope="col">XP</th></tr></thead>
        <tbody>{list.map(t => <tr key={t._id} onClick={() => openTest(t._id)}>
          <td className="t-date">{dayOf(t.at)}</td>
          <td><button type="button" className="t-row-open" title={t.title} onClick={e => { e.stopPropagation(); openTest(t._id); }}>{t.title}{t.kind === 'map' && <span className="t-meta"> · map</span>}</button></td>
          <td className="t-num">{t.score ? scoreLine(t.score) : t.startedAt ? `In progress, ${t.answered} of ${t.n}` : 'Not started'}</td>
          <td className="t-num">{t.finishedAt ? t.xp : ''}</td>
        </tr>)}</tbody>
      </table>}
  </section>;
}
