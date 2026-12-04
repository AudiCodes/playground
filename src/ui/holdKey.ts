// Hold-to-talk, Hex style: Option (Alt) held on its own for HOLD_MS starts dictation, its release stops it.
// Any other key or a click during the wait spoils the hold, so Option+letter characters and Option-click stay theirs.
export const HOLD_MS = 300;

export type HoldEvent =
  | {type: 'keydown'; key: string; repeat?: boolean; otherMods?: boolean}
  | {type: 'keyup'; key: string}
  | {type: 'pointerdown'}
  | {type: 'blur'};

export type HoldPhase = 'idle' | 'waiting' | 'held' | 'spoiled';

type Timers = {set: (f: () => void, ms: number) => unknown; clear: (t: unknown) => void};
const realTimers: Timers = {set: (f, ms) => setTimeout(f, ms), clear: t => clearTimeout(t as ReturnType<typeof setTimeout>)};

export function createHold(o: {
  /** Runs when the hold has lasted `delay`. Return false when nothing started (no dictation box focused). */
  onStart: () => boolean;
  onEnd: () => void;
  delay?: number;
  timers?: Timers;
}) {
  const {delay = HOLD_MS, timers = realTimers} = o;
  let phase: HoldPhase = 'idle';
  let timer: unknown = null;
  const clear = () => { if (timer !== null) timers.clear(timer); timer = null; };

  // true when the event belongs to a running hold, so the caller can keep it from the page
  function handle(e: HoldEvent): boolean {
    switch (e.type) {
      case 'keydown':
        if (e.key === 'Alt') {
          if (e.repeat || phase !== 'idle') return phase === 'held';
          if (e.otherMods) { phase = 'spoiled'; return false; }
          phase = 'waiting';
          timer = timers.set(() => {
            timer = null;
            if (phase !== 'waiting') return;
            phase = o.onStart() ? 'held' : 'spoiled';
          }, delay);
          return false;
        }
        if (phase === 'waiting') { clear(); phase = 'spoiled'; }
        return false;
      case 'keyup':
        if (e.key !== 'Alt') return false;
        clear();
        if (phase === 'held') { phase = 'idle'; o.onEnd(); return true; }
        phase = 'idle';
        return false;
      case 'pointerdown':
        if (phase === 'waiting') { clear(); phase = 'spoiled'; }
        return false;
      case 'blur':
        // the keyup will never arrive once the window loses focus
        clear();
        if (phase === 'held') { phase = 'idle'; o.onEnd(); return true; }
        phase = 'idle';
        return false;
    }
  }

  return {handle, get phase() { return phase; }, dispose: clear};
}

export const fromKey = (e: KeyboardEvent): HoldEvent => e.type === 'keydown'
  ? {type: 'keydown', key: e.key, repeat: e.repeat, otherMods: e.metaKey || e.ctrlKey || e.shiftKey}
  : {type: 'keyup', key: e.key};
