// Deleting a panel: what the board asks first, and how a deleted chat is put back.
import type {Tree} from './dock';

type Row = {text?: string; images?: unknown[]; file?: unknown; asked?: unknown};
export type Deletable = {id: number; kind: string | null; msgs?: Row[]; under?: number; panelId?: string};

const n = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** How many messages go with a panel: its own, not its side chats'. A set of questions is one; a row with nothing in it is not. */
export const lostMessages = (p: Deletable) => p.kind === 'chat' ? (p.msgs ?? []).filter(m => m.text || m.images?.length || m.file || m.asked).length : 0;

/** The question a panel's Delete asks. A chat that holds a conversation is told what goes with it; anything else gets the
 *  short question. sides: the side chats under it. name: what this kind of panel is called ("Chat", "Browser"). */
export function deleteQuestion(p: Deletable, sides: Deletable[], name: string | null): string {
  const msgs = lostMessages(p);
  if (!msgs) return `Delete this ${name ?? 'empty'} panel?`;
  return sides.length ? `Delete this chat, its ${n(msgs, 'message')} and ${n(sides.length, 'side chat')}?` : `Delete this chat and its ${n(msgs, 'message')}?`;
}

type State<P> = {panes: P[]; tree: Tree};
/** A chat that was just deleted, kept for Undo: the board before and after, the chat and its side chats. */
export type Gone<P> = {before: State<P>; after: State<P>; pane: P; sides: P[]};

const shape = (b: State<Deletable>) => JSON.stringify([b.tree, b.panes.map(p => p.id)]);
// the stored panel went with the delete, so a chat that comes back is saved as a new one
const fresh = <P extends Deletable>({panelId: _, ...p}: P) => p as P;

/** The board with a deleted chat back. If nothing moved since, it returns to where it was; otherwise it comes back
 *  minimized (a panel that is on the board and not in the layout), so the layout made since is left alone. */
export function putBack<P extends Deletable>(now: State<P>, g: Gone<P>): State<P> {
  const back = new Set([g.pane.id, ...g.sides.map(s => s.id)]);
  if (now.panes.some(p => back.has(p.id))) return now;
  if (shape(now) === shape(g.after)) return {tree: g.before.tree, panes: g.before.panes.map(p => back.has(p.id) ? fresh(p) : now.panes.find(x => x.id === p.id) ?? p)};
  return {...now, panes: [...now.panes, fresh(g.pane), ...g.sides.map(fresh)]};
}
