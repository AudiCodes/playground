// Where in a video a named part starts: its chapters (the timestamp lines of its description) first, then its captions.
// Pure, so it runs the same in a Convex http action and in a test. It never invents a time: no confident match means no start.

export type Chapter = {t: number; title: string};
export type Cue = {t: number; text: string};
export type Part = {speaker?: string; topic?: string};
export type Start = {t: number; by: 'chapter' | 'captions'; chapter?: string};

const STAMP = String.raw`(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)`;

/** "12:34" or "1:02:03" in seconds; null when it is not a timestamp. */
export function parseTime(s: string): number | null {
  const m = s.trim().match(new RegExp(`^${STAMP}$`));
  return m ? (+(m[1] ?? 0)) * 3600 + +m[2] * 60 + +m[3] : null;
}

/** Seconds as YouTube writes them: 754 is "12:34", 3723 is "1:02:03". */
export function fmtTime(t: number) {
  const s = Math.max(0, Math.floor(t)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The chapters a description lists: lines that start (or end) with a timestamp, in rising order, at least two of them. */
export function chaptersOf(description: string, length = Infinity): Chapter[] {
  const out: Chapter[] = [];
  for (const raw of description.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim().slice(0, 300);  // a description is the uploader's text: bounded before any pattern runs on it
    const m = line.match(new RegExp(`^[\\[(]?(${STAMP})[\\])]?\\s*[-:|.–—]*\\s*(.+)$`)) ?? line.match(new RegExp(`^(.+?)\\s*[-:|–—]*\\s*[\\[(]?(${STAMP})[\\])]?$`));
    if (!m) continue;
    const head = /^[\[(]?\d/.test(line) && parseTime(m[1]) !== null;
    const t = parseTime(head ? m[1] : m[2]), title = (head ? m[5] : m[1]).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (t === null || !title || t >= length) continue;
    if (out.length && t <= out[out.length - 1].t) continue;  // a stray earlier time in prose is not a chapter
    out.push({t, title});
  }
  return out.length >= 2 ? out : [];
}

/** The cues of a json3 caption track, one per line of speech. */
export function cuesOf(json3: unknown): Cue[] {
  const events = (json3 as {events?: {tStartMs?: number; segs?: {utf8?: string}[]}[]} | null)?.events;
  if (!Array.isArray(events)) return [];
  return events.flatMap(e => {
    const text = (e.segs ?? []).map(s => s.utf8 ?? '').join('').replace(/\s+/g, ' ').trim();
    return text && typeof e.tStartMs === 'number' ? [{t: Math.floor(e.tStartMs / 1000), text}] : [];
  });
}

const STOP = new Set(['the', 'a', 'an', 'of', 'on', 'in', 'at', 'to', 'for', 'and', 'with', 'by', 'from', 'his', 'her', 'their', 'its', 'talk', 'video', 'section', 'segment', 'part', 'chapter', 'about', 'where', 'he', 'she', 'they', 'is', 'that', 'this', 's']);
const stem = (w: string) => w.length > 4 ? w.replace(/(ing|(?<!s)s)$/, '') : w;
const words = (s: string | undefined) => [...new Set((s ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter(w => !STOP.has(w));

// automatic captions misspell names ("andre" for Andrej, "karpathi" for Karpathy): a shared start of four letters or one letter off counts
function nameLike(heard: string, name: string) {
  if (heard === name) return true;
  if (heard.length < 4 || name.length < 4) return false;
  if (name.startsWith(heard) || heard.startsWith(name)) return true;
  if (Math.abs(heard.length - name.length) > 1 || heard.slice(0, 3) !== name.slice(0, 3)) return false;
  let i = 0, j = 0, off = 0;
  while (i < heard.length && j < name.length) {
    if (heard[i] === name[j]) { i++; j++; continue; }
    if (++off > 1) return false;
    if (heard.length > name.length) i++; else if (name.length > heard.length) j++; else { i++; j++; }
  }
  return true;
}

const BEFORE_S = 90, AFTER_S = 60;  // a cue this soon after a chapter starts, or this soon before the next one (an introduction), is that chapter's start
const INTRO = /\b(my name is|my name's|i'?m|i am|this is|welcome|introduc\w*|start off with|hand (it )?(over|off) to|over to|please welcome|next up( is)?|joined by|here'?s)\b/;

function chapterAt(chapters: Chapter[], t: number) {
  let hit: Chapter | undefined;
  for (const c of chapters) if (c.t <= t) hit = c;
  return hit;
}
const snap = (chapters: Chapter[], t: number): Start => {
  const next = chapters.find(c => c.t > t && c.t - t <= AFTER_S), c = chapterAt(chapters, t);
  if (next) return {t: next.t, by: 'captions', chapter: next.title};
  return c && t - c.t <= BEFORE_S ? {t: c.t, by: 'captions', chapter: c.title} : {t: Math.max(0, t - 3), by: 'captions', chapter: c?.title};
};

function byChapter(part: Part, chapters: Chapter[]): Start | null {
  const topic = words(part.topic).map(stem), names = words(part.speaker);
  let best: Chapter | null = null, top = 0, tie = false;
  for (const c of chapters) {
    const has = words(c.title), stems = new Set(has.map(stem));
    const t = topic.filter(w => stems.has(w)).length, n = names.filter(w => has.some(h => nameLike(h, w))).length;
    // a chapter is the part when it names the speaker, or holds every topic word (two of them when the topic is longer)
    const ok = n > 0 || (topic.length > 0 && t >= Math.min(topic.length, 2));
    const score = ok ? n * 2 + t : 0;
    if (score > top) { top = score; best = c; tie = false; } else if (score && score === top) tie = true;
  }
  return best && !tie ? {t: best.t, by: 'chapter', chapter: best.title} : null;
}

function speakerCue(names: string[], cues: Cue[]): number | null {
  // the speaker saying who they are, or being introduced: a bare mention of the name is not a start
  for (let i = 0; i < cues.length; i++) {
    const text = `${cues[i].text} ${cues[i + 1]?.text ?? ''}`.toLowerCase();
    const m = text.match(INTRO);
    if (!m) continue;
    const after = (text.slice(m.index! + m[0].length).match(/[a-z]+/g) ?? []).slice(0, 4);
    if (after.some(h => names.some(n => nameLike(h, n)))) return cues[i].t;
  }
  return null;
}

function topicCue(topic: string[], cues: Cue[], from: number): number | null {
  if (!topic.length) return null;
  const WINDOW_S = 45, need = topic.slice(0, 4), said = (c: Cue | undefined) => (c?.text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem);
  for (let i = 0; i < cues.length; i++) {
    if (cues[i].t < from) continue;
    if (need.length > 1) {
      // the topic said as a phrase, its words next to each other and in order (a line break in the captions may split it)
      const line = said(cues[i]), two = [...line, ...said(cues[i + 1])];
      if (two.some((_, k) => k < line.length && need.every((w, n) => two[k + n] === w))) return cues[i].t;
      continue;
    }
    // a one-word topic has to come up twice close together
    let n = 0;
    for (let j = i; j < cues.length && cues[j].t - cues[i].t <= WINDOW_S; j++) n += said(cues[j]).filter(w => w === need[0]).length;
    if (n >= 2 && said(cues[i]).includes(need[0])) return cues[i].t;
  }
  return null;
}

/** Where the wanted part starts, or null when neither the chapters nor the captions say so with confidence. */
export function pickStart(part: Part, chapters: Chapter[], cues: Cue[] = []): Start | null {
  const names = words(part.speaker), topic = words(part.topic).map(stem);
  if (!names.length && !topic.length) return null;
  const chapter = byChapter(part, chapters);
  if (chapter) return chapter;
  const spoke = names.length ? speakerCue(names, cues) : null;
  if (names.length && spoke === null) return null;  // the speaker was asked for and not found: a topic hit elsewhere could be someone else
  const about = topicCue(topic, cues, spoke ?? 0);
  if (about !== null) return snap(chapters, about);
  return spoke !== null ? snap(chapters, spoke) : null;
}

/** The last resort when neither the chapters nor the captions hold the whole topic: the one chapter that names any
 *  word of it ("qubits and amplitudes" in a video with a single "Qubits" chapter). Two chapters that each name a word
 *  is no answer, and a word under four letters is too little to go on. */
export function nearChapter(part: Part, chapters: Chapter[]): Start | null {
  const topic = words(part.topic).map(stem).filter(w => w.length >= 4);
  const hits = chapters.filter(c => { const has = new Set(words(c.title).map(stem)); return topic.some(w => has.has(w)); });
  return hits.length === 1 ? {t: hits[0].t, by: 'chapter', chapter: hits[0].title} : null;
}

/** The chapter a second falls in, and where it ends (the next chapter's start; none for the last one). */
export function chapterSpan(chapters: Chapter[], t: number): {title: string; from: number; to?: number} | null {
  const c = chapterAt(chapters, t);
  if (!c) return null;
  const next = chapters.find(x => x.t > c.t);
  return {title: c.title, from: c.t, ...(next && {to: next.t})};
}

/** The chapter lines the tutor is given for an open video. */
export const chapterLines = (chapters: Chapter[], max = 30) => chapters.slice(0, max).map(c => `${fmtTime(c.t)} ${c.title}`).join('; ');

/** The watch page's description and length. */
export function pageInfo(html: string): {description: string; length: number} {
  const m = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
  let description = '';
  try { description = m ? JSON.parse(`"${m[1]}"`) as string : ''; } catch { /* a description that does not parse has no chapters */ }
  return {description, length: +(html.match(/"lengthSeconds":"(\d+)"/)?.[1] ?? 0)};
}
