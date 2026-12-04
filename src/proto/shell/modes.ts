// Modes: the learner's own list of separate places, each with its own projects, whiteboards, chats, tests and notes.
// The rules here are pure and run on both sides: the shell checks an edit before sending it, convex/modes.ts checks it again.

export type Mode = {id: string; name: string};

// The first two modes keep the ids every row made before modes had names already carries, so old rows need no migration.
export const DEFAULT_MODES: Mode[] = [{id: 'work', name: 'Mode 1'}, {id: 'school', name: 'Mode 2'}];
export const MAX_MODES = 8;
export const MAX_MODE_NAME = 24;

/** The learner's modes in display order. A profile that never edited them has none stored and gets the two defaults. */
export const modesOf = (stored?: Mode[] | null): Mode[] => (stored?.length ? stored : DEFAULT_MODES);

/** The mode a stored id means: itself when that mode exists, else the first mode, so nothing is ever in no mode.
 *  No id at all is a row from before boards recorded one, which was the first default. */
export const resolveMode = (modes: Mode[], id?: string | null): string => {
  const want = id ?? DEFAULT_MODES[0].id;
  return modes.some(m => m.id === want) ? want : modes[0].id;
};

export const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim();

/** Why this name cannot be used for a mode (its own current name is fine), or null when it can. */
export function nameError(modes: Mode[], name: string, selfId?: string): string | null {
  const n = cleanName(name);
  if (!n) return 'Give the mode a name.';
  if (n.length > MAX_MODE_NAME) return `Keep the name to ${MAX_MODE_NAME} characters.`;
  if (modes.some(m => m.id !== selfId && m.name.toLowerCase() === n.toLowerCase())) return 'Another mode already has that name.';
  return null;
}

/** "Mode 3": the lowest number no mode is already called. */
export function nextName(modes: Mode[]): string {
  const taken = new Set(modes.map(m => m.name.toLowerCase()));
  for (let n = modes.length + 1; ; n++) if (!taken.has(`mode ${n}`)) return `Mode ${n}`;
}

const has = (modes: Mode[], id: string) => { if (!modes.some(m => m.id === id)) throw new Error('That mode no longer exists.'); };

// Each edit returns the new list or throws the sentence to show the learner.
export function addMode(modes: Mode[], id: string, name: string): Mode[] {
  if (modes.length >= MAX_MODES) throw new Error(`You can have up to ${MAX_MODES} modes.`);
  const bad = nameError(modes, name);
  if (bad) throw new Error(bad);
  if (!id || modes.some(m => m.id === id)) throw new Error('That mode already exists.');
  return [...modes, {id, name: cleanName(name)}];
}

export function renameMode(modes: Mode[], id: string, name: string): Mode[] {
  has(modes, id);
  const bad = nameError(modes, name, id);
  if (bad) throw new Error(bad);
  return modes.map(m => (m.id === id ? {id, name: cleanName(name)} : m));
}

/** Moves a mode to position `to` in the list (clamped to the ends). */
export function moveMode(modes: Mode[], id: string, to: number): Mode[] {
  has(modes, id);
  const rest = modes.filter(m => m.id !== id);
  const at = Math.max(0, Math.min(rest.length, Math.trunc(to)));
  return [...rest.slice(0, at), modes.find(m => m.id === id)!, ...rest.slice(at)];
}

export type Contents = {pins: number; whiteboards: number; tests: number};
export const isEmpty = (c: Contents) => c.pins + c.whiteboards + c.tests === 0;

/** "2 pins, 1 whiteboard and 3 tests"; empty string for an empty mode. */
export function describeContents(c: Contents): string {
  const parts = ([['pin', c.pins], ['whiteboard', c.whiteboards], ['test', c.tests]] as const)
    .filter(([, n]) => n > 0).map(([word, n]) => `${n} ${word}${n === 1 ? '' : 's'}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '';
}

/** A mode can go only when nothing is in it, and never the last one. */
export function removeMode(modes: Mode[], id: string, contents: Contents): Mode[] {
  has(modes, id);
  if (modes.length === 1) throw new Error('Keep at least one mode.');
  if (!isEmpty(contents)) throw new Error(`${modes.find(m => m.id === id)!.name} still holds ${describeContents(contents)}. Delete those first.`);
  return modes.filter(m => m.id !== id);
}

export type ModeSubject = {id: string; category?: string; forBoard?: string};
export type ModeBoard = {id: string; category?: string; subjectId?: string; tier?: 'chat' | 'project' | 'done'; groupId?: string};
export type ModeGroup = {id: string; category: string};

/** What each mode holds. A whiteboard inside a test is in its test's mode, and a test made on a whiteboard is in that
 *  whiteboard's mode, whatever its own row says; whiteboards inside a test are part of the test and not counted again.
 *  A group is one pin in its own mode: its whiteboards are in that mode too, and are part of it, not counted again. */
export function contentsByMode(modes: Mode[], subjects: ModeSubject[], boards: ModeBoard[], groups: ModeGroup[] = []): Record<string, Contents> {
  const out: Record<string, Contents> = Object.fromEntries(modes.map(m => [m.id, {pins: 0, whiteboards: 0, tests: 0}]));
  const subjectById = new Map(subjects.map(s => [s.id, s])), boardById = new Map(boards.map(b => [b.id, b])), groupById = new Map(groups.map(g => [g.id, g]));
  // depth: a test on a board made from a test on a board is a real chain; the cap only stops a loop in bad data
  const ofSubject = (s: ModeSubject, depth = 0): string => {
    const b = s.forBoard && depth < 8 ? boardById.get(s.forBoard) : undefined;
    return b ? ofBoard(b, depth + 1) : resolveMode(modes, s.category);
  };
  const ofBoard = (b: ModeBoard, depth = 0): string => {
    const s = b.subjectId && depth < 8 ? subjectById.get(b.subjectId) : undefined;
    return s ? ofSubject(s, depth + 1) : resolveMode(modes, (b.groupId && groupById.get(b.groupId)?.category) || b.category);
  };
  for (const s of subjects) out[ofSubject(s)].tests++;
  // a pin marked complete is still a pin (it is listed under Pins, in Past); a chat from before chats went is a whiteboard
  for (const b of boards) if (!b.subjectId && !(b.groupId && groupById.has(b.groupId))) out[ofBoard(b)][b.tier === 'project' || b.tier === 'done' ? 'pins' : 'whiteboards']++;
  for (const g of groups) out[resolveMode(modes, g.category)].pins++;
  return out;
}
