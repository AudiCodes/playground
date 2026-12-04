// What the learner said no to, by offer key (convex/declines.ts). A no counts from the press: the page does not wait
// for the server to hide the offer.
import {useRef} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {api} from '../../../convex/_generated/api';

export type Declines = {
  /** he said no to this offer before */
  has: (key: string) => boolean;
  /** when, if he did */
  at: (key: string) => number | undefined;
  decline: (key: string) => void;
};

export function useDeclines(): Declines {
  const rows = useQuery(api.declines.list), add = useMutation(api.declines.add);
  const here = useRef(new Map<string, number>());
  // (a key is kept to the length the table stores, so a long address is found again after a reload)
  const cut = (key: string) => key.slice(0, 400);
  const at = (key: string) => here.current.get(cut(key)) ?? rows?.find(r => r.key === cut(key))?.at;
  return {at, has: key => at(key) !== undefined, decline: key => { here.current.set(cut(key), Date.now()); void add({key: cut(key)}).catch(() => undefined); }};
}
