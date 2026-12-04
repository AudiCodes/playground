// "Asked when you finish": a line he just finished offers a test on it, through the docked card, once. A no is one
// press and is remembered for that line (declines). Taking it makes the test and opens it. Nothing is offered for a
// line with no channel (nothing of his to ask from), for one finished a while ago, or once a test on it exists.
import {useEffect, useRef} from 'react';
import {useQuery} from 'convex/react';
import {useAuthToken} from '@convex-dev/auth/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {offerOf, type Docked} from './asks';
import type {MapNode} from './map';
import {justFinished, offerKey} from './madeTest';
import type {Seat} from './commands';
import {keyed} from './keyed';

export function testOfferFor(n: MapNode): Docked {
  return offerOf({id: `test:${n.id}`, header: 'Test', prompt: `You finished “${n.text.length > 60 ? `${n.text.slice(0, 59).trimEnd()}…` : n.text}”. Want a test on it?`,
    note: 'A few questions, marked at the end. It is kept under Tests.', key: offerKey(n.id, n.boardId!),
    options: [{label: 'Test me on it', act: {do: 'make-test', boardId: n.boardId!}}]});
}

/** The card for this chat, if any. While it is up, the questions of that test are written ahead (in the chamber,
 *  checkWrite.ts), so taking it opens with them ready. */
export function useTestOffer(boardId: string | undefined, seat: Seat, declined: (key: string) => boolean): Docked | null {
  const session = seat.at === 'main' ? boardId : seat.at === 'channel' ? seat.head.id : undefined;
  const map = useQuery(api.maps.get, session ? {boardId: session as Id<'whiteboards'>} : 'skip'), tests = useQuery(api.madeTests.list, session ? {session: session as Id<'whiteboards'>} : 'skip');
  const token = useAuthToken(), primed = useRef(new Set<string>());
  const n = tests && boardId && session ? justFinished(map, seat.at === 'main' ? {main: true} : {channel: boardId}, Date.now(), (b, since) => tests.some(t => t.on === b && t.at >= since)) : null;
  const card = n && !declined(offerKey(n.id, n.boardId!)) ? testOfferFor(n) : null;
  const on = card ? n!.boardId! : '';
  useEffect(() => {
    if (!on || primed.current.has(on)) return;
    primed.current.add(on);
    void keyed(token, '/check/write', {boardId: on, chamber: true, kept: true}).catch(() => undefined);
  }, [on]);
  return card;
}
