// Reads /ai/chat's NDJSON. The server sends {wait} every few seconds while it holds a plot or the model thinks,
// so a request or a stream that stays silent longer than `stallMs` is stuck: it ends in an error the chat can retry.
export type ChatLine = {delta?: string; done?: true; id?: string; error?: string; code?: string; wait?: true};

export const STALL_MS = 45_000;
export const STALLED = 'The answer stopped coming. Try again.';

export async function readChat(o: {
  open: (signal: AbortSignal) => Promise<Response>;
  onPiece: (s: string) => void;
  onError: (l: ChatLine) => void;  // sees an {error} line before it is thrown
  signal: AbortSignal;  // Stop
  stallMs?: number;
}): Promise<{id?: string}> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  o.signal.addEventListener('abort', stop, {once: true});
  let stalled = false, timer: ReturnType<typeof setTimeout> | undefined, reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { stalled = true; ctl.abort(); reader?.cancel().catch(() => {}); }, o.stallMs ?? STALL_MS);
  };
  try {
    arm();
    reader = (await o.open(ctl.signal)).body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      arm();
      const {value, done} = await reader.read();
      if (done) throw new Error('The answer was cut off. Ask again.');
      buf += dec.decode(value, {stream: true});
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = JSON.parse(buf.slice(0, i)) as ChatLine;
        buf = buf.slice(i + 1);
        if (line.done) return {id: line.id};
        if (line.error) { o.onError(line); throw new Error(line.error); }
        if (line.delta) o.onPiece(line.delta);
      }
    }
  } catch (e) {
    if (stalled && !o.signal.aborted) throw new Error(STALLED);
    throw e;
  } finally {
    clearTimeout(timer);
    o.signal.removeEventListener('abort', stop);
  }
}
