// Pure: what the learner did on a whiteboard besides chatting, read off its panels, and which of it the extractor has
// not read yet. Panels carry no time for most of this, so the cursor is a set of keys kept on the board
// (whiteboards.extractedKeys): a key names one thing and its words, so an edited note is read once more and nothing twice.

export type Activity = {key: string; kind: 'highlight' | 'note' | 'source'; text: string};
export type PanelLike = {id: string; type: string; state: unknown};

export const MAX_ACTIVITY = 40;  // per run; the rest waits for the next one
const QUOTE = 240, NOTE = 400, TITLE = 160, SRC = 200;

const one = (s: unknown, max: number) => {
  const t = typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
// stored content is not a source: a pasted picture or file would spend the budget on bytes
const link = (s: unknown) => (typeof s === 'string' && !/^(data|blob):/i.test(s) ? one(s, SRC) : '');
const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

const WHAT: Record<string, string> = {youtube: 'video', doc: 'document', web: 'web page'};

type State = {
  title?: unknown; src?: unknown; tabs?: unknown;
  marks?: {id?: unknown; quote?: unknown; note?: unknown}[];
  notes?: {id?: unknown; text?: unknown}[];
  typed?: {id?: unknown; text?: unknown}[];
};

export function activityOf(panels: PanelLike[]): Activity[] {
  const out = new Map<string, Activity>();
  const add = (a: Activity) => { if (!out.has(a.key)) out.set(a.key, a); };
  for (const p of panels) {
    const s = (p.state ?? {}) as State;
    const where = p.type === 'chat' ? 'the chat' : p.type === 'sketch' ? 'a sketch' : one(s.title, TITLE) || `a ${WHAT[p.type] ?? 'panel'}`;
    for (const m of Array.isArray(s.marks) ? s.marks : []) {
      const quote = one(m?.quote, QUOTE), note = one(m?.note, NOTE);
      if (!quote && !note) continue;
      const text = [quote && `highlighted "${quote}" in ${where}`, note && `wrote: ${note}`].filter(Boolean).join('; ');
      add({key: `h:${p.id}:${String(m.id)}:${hash(`${quote}\n${note}`)}`, kind: 'highlight', text});  // not the panel's title: a page that renames itself is not new work
    }
    for (const n of [...(Array.isArray(s.notes) ? s.notes : []), ...(Array.isArray(s.typed) ? s.typed : [])]) {  // typed: the text in a sketch on the new editor
      const text = one(n?.text, NOTE);
      if (text) add({key: `n:${p.id}:${String(n.id)}:${hash(text)}`, kind: 'note', text: `wrote on a sketch: ${text}`});
    }
    const what = WHAT[p.type];
    if (!what) continue;
    const tabs = Array.isArray(s.tabs) ? (s.tabs as {src?: unknown; title?: unknown}[]) : [];
    for (const t of [{src: s.src, title: s.title}, ...tabs]) {
      const title = one(t?.title, TITLE), src = link(t?.src);
      if (!title && !src) continue;
      const text = `opened a ${what}: ${[title && `"${title}"`, src && `(${src})`].filter(Boolean).join(' ')}`;
      // keyed by its address when it has one: a page that retitles itself (a loading title, an unread count) is still one source
      add({key: `s:${hash(src || text)}`, kind: 'source', text});
    }
  }
  return [...out.values()];
}

/** The next things to read, and the keys to store once they are read: what was read before and is still on the board,
 *  plus what this run takes. `more` says the cap left some for the next run. */
export function unread(all: Activity[], seen: string[], max = MAX_ACTIVITY): {taken: Activity[]; keys: string[]; more: boolean} {
  const had = new Set(seen);
  const fresh = all.filter((a) => !had.has(a.key));
  const taken = fresh.slice(0, max);
  return {taken, keys: [...all.filter((a) => had.has(a.key)), ...taken].map((a) => a.key), more: fresh.length > taken.length};
}
