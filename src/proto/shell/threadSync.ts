// A chat's thread lives in two places: the chat's own state (what he sees and changes at once) and the whiteboard's
// stored copy (what a reload, another tab and the server see). The chat writes each change up, and takes what comes
// down. This is the rule for what comes down, so the two never trade places forever:
// a copy that is only an older write of this chat's own, arriving late, is not taken over what the chat holds now.
// (live: a check's answer makes two changes a moment apart, the mark and then its ledger row's id. The echo of the first
// landed in the same render as the second, each side took the other's value, and the panel died of "Maximum update depth".)

const sig = (x: unknown) => JSON.stringify(x ?? null, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
const KEPT = 16;

export type ThreadSync<T> = {
  /** the chat wrote this thread up */
  wrote: (thread: T[]) => void;
  /** whether a thread that came down replaces the one the chat holds */
  takes: (down: T[], held: T[]) => boolean;
};

export function threadSync<T>(): ThreadSync<T> {
  let writes: string[] = [];
  return {
    wrote: thread => { const s = sig(thread); writes = [...writes.filter(w => w !== s), s].slice(-KEPT); },
    takes: (down, held) => {
      if (down === held) return false;
      const d = sig(down);
      if (d === sig(held)) return false;
      // the chat's newest write, come back while the chat holds something else: the stored copy is ahead, take it.
      // An older write of its own is an echo that arrived late: what the chat holds is newer, keep it.
      return d === writes.at(-1) || !writes.includes(d);
    },
  };
}
