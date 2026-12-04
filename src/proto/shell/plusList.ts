// The plus on the chat box ("Plus holds it", round 5): one short list of what he can add and do here, changing with
// where he is. Not on it: a short brief, and thinking longer (his words: "just remove a short brief. And think longer
// on the next answer"). No model, no slash: the app picks the model, and typed slash commands work without being named.
import type {Place, Seat} from './commands';

export type PlusId = 'file' | 'link' | 'draft-map' | 'tutor-mode' | 'test' | 'lesson' | 'change-map';
export type PlusItem = {id: PlusId; label: string};
export type PlusGroup = {label: string; items: PlusItem[]};

/** The list for this place. tutorOff: a video is open beside the chat and Tutor mode is off (the switch under the video
 *  turns it off again). hasThread:
 *  something was said here, so there is something to test or teach from. */
export function plusList(a: {place: Place; seat: Seat; hasThread: boolean; tutorOff?: boolean}): PlusGroup[] {
  const {place, seat} = a;
  const add: PlusGroup = {label: 'Add', items: [{id: 'file', label: 'A file or a picture'}, {id: 'link', label: 'A link to a video, a paper or a page'}]};
  const what = place.kind === 'source' ? `this ${place.what}` : null;
  const doLabel = place.kind === 'map' ? 'Do with your map' : what ? `Do with ${what}` : a.hasThread ? 'Do here' : 'Start';
  const items: PlusItem[] = [];
  if (seat.at === 'main' && !seat.mapped && !a.hasThread) items.push({id: 'draft-map', label: 'Draft a map for something I want to learn'});
  if (place.kind === 'source' && place.what === 'video' && a.tutorOff) items.push({id: 'tutor-mode', label: 'Tutor mode: pause and ask me questions'});
  const finished = place.kind === 'map' ? place.done.length > 0 : place.kind === 'source' || a.hasThread;
  if (finished) items.push({id: 'test', label: place.kind === 'map' ? 'Make a test on what I finished' : what ? `Make a test on ${what}${place.kind === 'source' && place.what === 'video' ? ' so far' : ''}` : 'Make a test on this chat'});
  if (place.kind === 'map' ? place.open > 0 : place.kind === 'source' || a.hasThread) items.push({id: 'lesson', label: place.kind === 'map' ? 'A short lesson on the next idea' : what ? `A short lesson on ${what}` : 'A short lesson on this'});
  if (seat.at === 'main' && seat.mapped) items.push({id: 'change-map', label: 'Change the map'});
  return items.length ? [add, {label: doLabel, items}] : [add];
}
