// A video the tutor makes for the chat (the session's make_video tool): a short run of beats, each a spoken line and one
// picture on screen. The tutor writes the beats; the owner's Mac speaks them (local/speech.mjs); the chat plays them as a
// motion-graphics player (src/proto/shell/Made.tsx). This file is the shape both sides agree on.

export const MAX_BEATS = 14, MAX_SAY = 320;

export type Show =
  | {kind: 'title'; text: string; sub?: string}
  | {kind: 'line'; text: string; mark?: string}                       // one big sentence; mark is the word or phrase to colour
  | {kind: 'number'; value: string; label: string}                    // one figure, large
  | {kind: 'versus'; left: {head: string; text: string}; right: {head: string; text: string}; pick?: 'left' | 'right'}
  | {kind: 'steps'; items: string[]; at: number}                      // a short list, with the one being talked about lit
  | {kind: 'bars'; items: {label: string; value: number}[]; unit?: string};
export type Beat = {say: string; show: Show};

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);

/** What goes on screen for a beat, with only known fields kept; a picture that is not usable becomes the spoken line itself. */
export function asShow(raw: unknown, say: string): Show {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const plain: Show = {kind: 'line', text: say.slice(0, 140)};
  if (a.kind === 'title') { const text = str(a.text, 90), sub = str(a.sub, 120); return text ? {kind: 'title', text, ...(sub && {sub})} : plain; }
  if (a.kind === 'line') { const text = str(a.text, 160), mark = str(a.mark, 60); return text ? {kind: 'line', text, ...(mark && text.toLowerCase().includes(mark.toLowerCase()) && {mark})} : plain; }
  if (a.kind === 'number') { const value = str(a.value, 16), label = str(a.label, 90); return value && label ? {kind: 'number', value, label} : plain; }
  if (a.kind === 'versus') {
    const side = (v: unknown) => { const s = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>, head = str(s.head, 40), text = str(s.text, 140); return head && text ? {head, text} : null; };
    const left = side(a.left), right = side(a.right);
    return left && right ? {kind: 'versus', left, right, ...((a.pick === 'left' || a.pick === 'right') && {pick: a.pick})} : plain;
  }
  if (a.kind === 'steps') {
    const items = (Array.isArray(a.items) ? a.items : []).flatMap(i => { const s = str(i, 80); return s ? [s] : []; }).slice(0, 4);
    return items.length >= 2 ? {kind: 'steps', items, at: Math.min(items.length - 1, Math.max(0, Math.floor(Number(a.at)) || 0))} : plain;
  }
  if (a.kind === 'bars') {
    const items = (Array.isArray(a.items) ? a.items : []).flatMap(i => { const o = (i && typeof i === 'object' ? i : {}) as Record<string, unknown>, label = str(o.label, 28), value = Number(o.value); return label && Number.isFinite(value) && value >= 0 ? [{label, value}] : []; }).slice(0, 5);
    const unit = str(a.unit, 16);
    return items.length >= 2 && items.some(i => i.value > 0) ? {kind: 'bars', items, ...(unit && {unit})} : plain;
  }
  return plain;
}

/** The beats of a video as they will be spoken and shown, or why there is nothing to make. */
export function asBeats(raw: unknown): {beats: Beat[]} | {error: string} {
  if (!Array.isArray(raw)) return {error: 'A video needs its beats.'};
  const beats = raw.slice(0, MAX_BEATS).flatMap(b => { const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>, say = str(o.say, MAX_SAY); return say ? [{say, show: asShow(o.show, say)}] : []; });
  return beats.length >= 3 ? {beats} : {error: 'A video needs at least 3 beats, each with a line to say.'};
}
