// "Asked when you finish", for a lesson: its finished screen offers a test on the source in one quiet line. It is an offer
// like the docked card's, under the same caps (triggers.ts blocked, the "Line done" row), recorded as shown and as taken or
// declined, and it never stands beside another: with a suggestion up on this source's chat, it stays away. "Not now" is
// one press and is remembered for this lesson. It is offered only when a test made now would have something to ask.
import {useEffect, useState} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {api} from '../../../../convex/_generated/api';
import type {Id} from '../../../../convex/_generated/dataModel';
import type {Raised} from '../triggers';
import {profile} from '../stubs';
import {sitting} from '../sitting';
import {useMakeTest} from '../TestsTab';
import {testAfterLesson, WORDS} from './afterLesson';

export function TestAfter({lesson, boardId}: {lesson: string; boardId: Id<'whiteboards'>}) {
  const session = useQuery(api.madeTests.sessionOf, {boardId}), map = useQuery(api.maps.get, session ? {boardId: session} : 'skip');
  const shown = useQuery(api.offers.list, {}) as Raised[] | undefined, declines = useQuery(api.declines.list, {}), can = useQuery(api.madeTests.can, {boardId});
  const markShown = useMutation(api.offers.shown), markEnded = useMutation(api.offers.ended), decline = useMutation(api.declines.add), make = useMakeTest();
  const key = `test-lesson:${lesson}`;
  // (decided once, when everything it reads is in: recording it as shown must not take it away again)
  const [on, setOn] = useState<boolean | null>(null), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const ready = session !== undefined && (session === null || map !== undefined) && shown !== undefined && declines !== undefined && can !== undefined;
  useEffect(() => {
    if (!ready || on !== null) return;
    const ok = !!session && can && testAfterLesson({key, level: map?.offer ?? 1, shown, declined: declines.map(d => d.key), boardId, now: Date.now(), sessionStart: sitting().start, profile: profile()});
    setOn(ok);
    if (ok) void markShown({key, skill: 'test-line', boardId}).catch(() => undefined);
  }, [ready]);
  if (!on) return null;
  const take = async () => { setBusy(true); void markEnded({key, end: 'answered'}).catch(() => undefined); const none = await make(boardId); setBusy(false); if (none) setNote(none); };
  const no = () => { setOn(false); void markEnded({key, end: 'declined'}).catch(() => undefined); void decline({key}).catch(() => undefined); };
  return <div className="l-test-after">
    <p className="l-p">{WORDS} A few questions, marked at the end.</p>
    <div className="l-test-after-acts">
      <button type="button" className="p-btn p-btn-sm" disabled={busy} onClick={() => void take()}>{busy ? 'Making your test…' : 'Test me'}</button>
      <button type="button" className="p-btn p-btn-quiet p-btn-sm" onClick={no}>Not now</button>
    </div>
    {note && <p className="l-p l-quiet" role="status">{note}</p>}
  </div>;
}
