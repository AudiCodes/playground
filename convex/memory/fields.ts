// Pure: an idea's fields of knowledge ("World models", "Robotics"), which the Graph page calls Subjects. A field cuts
// across whiteboards and tests, and comes from the learner's own growing list: a name a model gives is matched against
// that list first, so one field keeps one name however it was spelled this time.
import {inline} from './markdown';
import {normalize} from './graph';

export const MAX_FIELDS = 2;        // an idea carries at most two
export const MAX_FIELD_NAME = 40;
export const SORT_BATCH = 40;       // ideas one backfill call sorts

export type FieldRow<F extends string = string> = {id: F; name: string};

/** What makes two names the same field: case, punctuation and a plural do not ("World model" is "World models"). */
export const fieldKey = (name: string) => normalize(name).split(' ').map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ');

/** A name as it is stored: one line, no markers, cut at a word when long. Empty when nothing is left. */
export function cleanField(name: string): string {
  const s = inline(name).replace(/^["'“”]+|["'“”.]+$/g, '').trim();
  if (s.length <= MAX_FIELD_NAME) return s;
  const head = s.slice(0, MAX_FIELD_NAME), cut = head.lastIndexOf(' ');
  return (cut > 12 ? head.slice(0, cut) : head).trim();
}

/** What a set of answers ("this idea belongs to these names") comes to, against the fields and ideas as they stand.
 *  create: the names no field has yet, each once, in the order they came up. set: per idea, its fields, each an
 *  existing id or an index into `create`.
 *  An idea that is already sorted, that is not there, or that got no usable name is left out, so running the same
 *  answers twice changes nothing the second time. */
export function planSort<F extends string>(
  fields: FieldRow<F>[],
  nodes: {id: string; fieldIds?: F[]}[],
  wants: {id: string; names: string[]}[],
): {create: string[]; set: {id: string; fields: (F | number)[]}[]} {
  const have = new Map<string, F | number>(fields.map((f) => [fieldKey(f.name), f.id]));
  const open = new Set(nodes.filter((n) => n.fieldIds === undefined).map((n) => n.id));
  const create: string[] = [];
  const set: {id: string; fields: (F | number)[]}[] = [];
  for (const w of wants) {
    if (!open.has(w.id)) continue;
    const mine: (F | number)[] = [];
    for (const raw of w.names) {
      if (mine.length === MAX_FIELDS) break;
      const name = cleanField(raw), key = fieldKey(name);
      if (!key) continue;
      let f = have.get(key);
      if (f === undefined) {
        f = create.push(name) - 1;
        have.set(key, f);
      }
      if (!mine.includes(f)) mine.push(f);
    }
    if (!mine.length) continue;
    open.delete(w.id);
    set.push({id: w.id, fields: mine});
  }
  return {create, set};
}

/** The ideas one backfill call takes: the oldest SORT_BATCH unsorted ones after `after` (the last idea the call before
 *  took, in the order ideas were made), and whether unsorted ideas remain past them. A run walks forward by this
 *  cursor, so ideas the model could not place are passed over and do not hold up the ones behind them. */
export function nextBatch<N extends {id: string; fieldIds?: unknown[]}>(nodes: N[], after?: string): {ideas: N[]; more: boolean} {
  const from = after === undefined ? 0 : nodes.findIndex((n) => n.id === after) + 1;
  const open = nodes.slice(from).filter((n) => n.fieldIds === undefined);
  return {ideas: open.slice(0, SORT_BATCH), more: open.length > SORT_BATCH};
}

/** An idea's fields once `from` is folded into `into`: `into` takes its place, once. Null when the idea never had `from`. */
export function foldField<F extends string>(fieldIds: F[] | undefined, from: F, into: F): F[] | null {
  if (!fieldIds?.includes(from)) return null;
  return [...new Set(fieldIds.map((f) => (f === from ? into : f)))];
}

/** The field a new name would collide with: renaming onto another field's name is a merge into it. */
export const sameField = <F extends string>(fields: FieldRow<F>[], name: string, but?: F) =>
  fields.find((f) => f.id !== but && fieldKey(f.name) === fieldKey(name));
