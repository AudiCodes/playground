// How a paper's bytes are asked for (PaperPdf.tsx): in ranges, each one tried again when the server is slow or busy.
// arXiv throttles a busy reader: a range can fail, stall, or come back 429 for a while and then work. One range that
// could not be had never drops the paper: it is kept as owed, and asked for again when the reader says so.

export const CHUNK = 262_144;  // bytes per range request

export type Net = {
  fetch: typeof fetch;
  /** resolves after `ms`, rejects when the signal aborts */
  wait: (ms: number, signal: AbortSignal) => Promise<void>;
  /** how long a request may go without a single byte arriving (arXiv slows a busy reader to a crawl) */
  stallMs: number;
  /** how many times one request is made before it is given up on */
  tries: number;
  /** the wait before the second try; it doubles each time */
  backoffMs: number;
};

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((done, fail) => {
  if (signal.aborted) return fail(signal.reason);
  const stop = () => { clearTimeout(t); fail(signal.reason); };
  const t = setTimeout(() => { signal.removeEventListener('abort', stop); done(); }, ms);
  signal.addEventListener('abort', stop, {once: true});
});
export const NET: Net = {fetch: (...a) => fetch(...a), wait, stallMs: 45_000, tries: 4, backoffMs: 1_000};

const MAX_WAIT = 60_000;
/** A status that will not change by asking again (a missing file, a server that does not do ranges). */
export class Refused extends Error { constructor(readonly status: number) { super(`The server answered ${status}`); } }
/** A busy server's answer; `after` is how long it said to wait, when it said. */
class Busy extends Error { constructor(readonly status: number, readonly after: number | null) { super(`The server answered ${status}`); } }
const busy = (status: number) => status === 408 || status === 425 || status === 429 || status >= 500;

/** How long a Retry-After header asks for, in ms: seconds, or a date. Null when it says nothing usable. */
export function retryAfter(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const s = header.trim(), ms = /^\d+$/.test(s) ? Number(s) * 1000 : Date.parse(s) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), MAX_WAIT) : null;
}

/** One request, made up to `net.tries` times. `use` reads the answer and may throw Refused; it is told when bytes arrive
 *  (`alive`), which is what the stall limit watches. The limit is on silence, not on the whole request: a page of
 *  photographs is megabytes, and on a slow line that takes longer than any fixed time while still arriving. */
export async function ask<T>(url: string, init: RequestInit, signal: AbortSignal, net: Net, use: (r: Response, alive: () => void) => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    const one = new AbortController(), stop = () => one.abort(signal.reason);
    let timer = setTimeout(() => one.abort(new Error('stalled')), net.stallMs);
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => one.abort(new Error('stalled')), net.stallMs); };
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, {once: true});
    let pause: number;
    try {
      const r = await net.fetch(url, {...init, signal: one.signal});
      if (busy(r.status)) { void r.body?.cancel().catch(() => undefined); throw new Busy(r.status, retryAfter(r.headers.get('retry-after'))); }
      alive();
      return await use(r, alive);
    } catch (e) {
      if (signal.aborted || e instanceof Refused || n >= net.tries) throw e;
      // a busy server that names no wait gets a longer one than a dropped connection does
      pause = e instanceof Busy ? e.after ?? net.backoffMs * 3 * 2 ** (n - 1) : net.backoffMs * 2 ** (n - 1);
    } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); }
    await net.wait(pause, signal);
  }
}

/** Bytes `begin` up to (not including) `end` of the file. */
export const getRange = (url: string, begin: number, end: number, signal: AbortSignal, net: Net = NET) =>
  ask(url, {headers: {Range: `bytes=${begin}-${end - 1}`}}, signal, net, async (r, alive) => {
    if (r.status !== 206 || !r.body) { void r.body?.cancel().catch(() => undefined); throw new Refused(r.status); }
    const out = new Uint8Array(end - begin), reader = r.body.getReader();
    let n = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      alive();
      if (n + value.length > out.length) { void reader.cancel().catch(() => undefined); throw new Refused(r.status); }
      out.set(value, n); n += value.length;
    }
    if (n < out.length) throw new Error('the range was cut short');
    return out;
  });

/** The file's length as the server gives it, or null when it will not say (then the file is read whole). */
export const getLength = (url: string, signal: AbortSignal, net: Net = NET) =>
  ask(url, {method: 'HEAD'}, signal, net, async r => { const n = Number(r.headers.get('content-length')); return r.ok && n > 0 ? n : null; });

/** The ranges a reader has asked for. One that fails every try is kept as owed instead of ending the read: what
 *  already arrived stays, `onOwed(true)` says some of the file is missing, and `again()` asks for exactly those ranges. */
export class RangeLoader {
  #ctl = new AbortController();
  #owed = new Map<number, number>();  // begin to end
  constructor(private url: string, private deliver: (begin: number, bytes: Uint8Array) => void, private onOwed: (owed: boolean) => void, private net: Net = NET) {}
  get owed() { return this.#owed.size > 0; }
  request(begin: number, end: number) {
    getRange(this.url, begin, end, this.#ctl.signal, this.net).then(b => this.deliver(begin, b), () => {
      if (this.#ctl.signal.aborted) return;
      this.#owed.set(begin, end);
      this.onOwed(true);
    });
  }
  again() {
    const owed = [...this.#owed];
    if (!owed.length) return;
    this.#owed.clear();
    this.onOwed(false);
    for (const [begin, end] of owed) this.request(begin, end);
  }
  abort() { this.#ctl.abort(); }
}
