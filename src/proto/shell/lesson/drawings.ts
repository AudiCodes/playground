// Which drawing a lesson step shows, in the card and on the sketch board: the one place that decides it.
import type {Pic} from '../../../../convex/memory/figures';

type Drawn = {draw?: {intro?: Pic; example?: Pic}};

export const cut = (s: string, n = 78) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** The drawing for one step, or none: only what the writer drew for it. Where the step comes from is said in words
 *  under the introduction, never drawn, and a step's sentences are never redrawn as boxes. */
export function drawingFor(p: Drawn, step: 'intro' | 'example'): Pic | undefined {
  return p.draw?.[step];
}
