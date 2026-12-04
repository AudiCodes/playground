// Pure: curator line edits on the authored half of learner.md.
// A change is one line: before "" adds `after`, after "" removes `before`, both set replaces.
// Undo is the same operation with before and after swapped.

export const MAX_EDITS_PER_RUN = 3;

export type LineEdit =
  | {op: 'add'; text: string; reason: string; evidenceIds: string[]}
  | {op: 'replace'; target: string; text: string; reason: string; evidenceIds: string[]}
  | {op: 'remove'; target: string; reason: string; evidenceIds: string[]};

export type Change = {before: string; after: string; reason: string; evidenceIds: string[]; status: 'applied' | 'pending'};

import {isOneLine} from './markdown';

const lines = (md: string) => md.split('\n');

// Returns null when the line to change is no longer there.
export function applyLine(md: string, before: string, after: string): string | null {
  if (!before) return md.trim() ? `${md.trimEnd()}\n${after}` : after;
  const all = lines(md);
  const i = all.findIndex((l) => l.trim() === before.trim());
  if (i < 0) return null;
  if (after) all[i] = after;
  else all.splice(i, 1);
  return all.join('\n');
}

export const undoLine = (md: string, c: Pick<Change, 'before' | 'after'>) => applyLine(md, c.after, c.before);

type ChangeRow = Pick<Change, 'before' | 'after'> & {status?: string; at: number};

// The lines the curator wrote that are still its own: replay applied changes in order. A line the curator
// later rewrote or removed, or whose change was undone, is no longer curator-written even if the text returns.
export function curatorLinesOf(rows: ChangeRow[]): Set<string> {
  const mine = new Set<string>();
  for (const c of [...rows].filter((r) => (r.status ?? 'applied') === 'applied').sort((a, b) => a.at - b.at)) {
    if (c.before) mine.delete(c.before.trim());
    if (c.after) mine.add(c.after.trim());
  }
  return mine;
}

// Every line not in curatorLines is the user's. pending: changes still waiting for a Yes.
export function planEdits(
  authored: string,
  edits: LineEdit[],
  ctx: {knownEvidence: Set<string>; curatorLines: Set<string>; pending: Pick<Change, 'before' | 'after'>[]},
): {authored: string; changes: Change[]} {
  let md = authored;
  const changes: Change[] = [];
  for (const e of edits) {
    if (changes.length === MAX_EDITS_PER_RUN) break;
    if (!e.evidenceIds.length || !e.evidenceIds.every((id) => ctx.knownEvidence.has(id))) continue;
    const before = e.op === 'add' ? '' : e.target.trim();
    const after = e.op === 'remove' ? '' : e.text.trim();
    if ((e.op !== 'add' && !before) || (e.op !== 'remove' && !after)) continue;
    if (before === after || !isOneLine(before) || !isOneLine(after)) continue;
    if (ctx.pending.some((p) => p.before === before && p.after === after)) continue;
    if (e.op === 'add' && lines(md).some((l) => l.trim() === after)) continue;
    const next = applyLine(md, before, after);
    if (next === null) continue;
    const userLine = before !== '' && !ctx.curatorLines.has(before);
    const status = userLine ? 'pending' : 'applied';
    if (status === 'applied') md = next;
    changes.push({before, after, reason: e.reason, evidenceIds: e.evidenceIds, status});
  }
  return {authored: md, changes};
}
