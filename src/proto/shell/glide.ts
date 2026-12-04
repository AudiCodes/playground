// The chat box glides from the middle of an empty chat to the bottom on the first send (a view transition).
import {flushSync} from 'react-dom';

export type Glider = {startViewTransition?: (f: () => void) => unknown};

/** Runs f inside a view transition when the browser has them and motion is wanted; otherwise at once. The browser runs a
 *  transition's change at its next frame, so this resolves only once f has run: what follows a send (the request, and its
 *  failure) must never land before the message it belongs to is on screen. */
export async function glide(f: () => void, doc: Glider, still: boolean): Promise<void> {
  const vt = doc.startViewTransition;
  if (!vt || still) return f();
  let ran = false;
  const run = () => { if (!ran) { ran = true; f(); } };
  try { await (vt.call(doc, () => flushSync(run)) as {updateCallbackDone?: Promise<void>} | undefined)?.updateCallbackDone; } catch { /* a transition the browser gave up on */ }
  run();
}
