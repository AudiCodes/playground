// The page's side of py.worker.ts: one Python for the page, started when a code step opens.
import type {Check} from '../codeStep';

export type CheckResult = {label: string; ok: boolean; got: string | null};
export type PyError = {type: string; text: string; where: 'earlier' | 'given' | 'code'};
export type Result = {error: PyError | null; figs: string[]; checks: CheckResult[]; out: {s: string; err: boolean}[]; ms: number; wall: number};
/** What Python is doing. stage: which part of starting up, so the first wait says what it is waiting on. */
export type Status = {state: 'off' | 'loading' | 'ready' | 'running' | 'failed'; stage?: 'download' | 'start' | 'numpy'; bootMs?: number; why?: string};

const BASE = `${location.origin}/pyodide/`;
let worker: Worker | null = null, status: Status = {state: 'off'}, seq = 0, bootAt = 0;
const subs = new Set<() => void>();
const waiting = new Map<number, {resolve: (r: Result) => void; out: Result['out']; onOut?: (o: Result['out']) => void; at: number}>();
let ready: Promise<void> | null = null, readyDone: (() => void) | null = null;
/** Every start and run, timed, for the report (window.__pgPy). */
export const timings: {boot: {wall: number; fetch: number; core: number; numpy: number}[]; runs: {wall: number; ms: number}[]} = {boot: [], runs: []};
(window as unknown as {__pgPy: unknown}).__pgPy = timings;

const set = (s: Status) => { status = s; subs.forEach(f => f()); };
export const getStatus = () => status;
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function boot() {
  if (ready) return ready;
  ready = new Promise<void>(r => { readyDone = r; });
  bootAt = performance.now();
  set({state: 'loading', stage: 'download'});
  worker = new Worker(new URL('./py.worker.ts', import.meta.url), {type: 'module'});
  worker.onmessage = e => {
    const m = e.data;
    if (m.t === 'stage') set({state: 'loading', stage: m.stage});
    else if (m.t === 'ready') { const wall = Math.round(performance.now() - bootAt); timings.boot.push({wall, ...m.ms}); set({state: waiting.size ? 'running' : 'ready', bootMs: wall}); readyDone?.(); }
    else if (m.t === 'failed') { worker?.terminate(); worker = null; ended('Error', `Python could not start: ${m.why}`); set({state: 'failed', why: m.why}); }
    else if (m.t === 'out') { const w = waiting.get(m.id); if (w) { w.out.push({s: m.s, err: m.err}); w.onOut?.([...w.out]); } }
    else if (m.t === 'done') {
      const w = waiting.get(m.id); if (!w) return;
      waiting.delete(m.id);
      const wall = Math.round(performance.now() - w.at);
      timings.runs.push({wall, ms: m.ms});
      if (!waiting.size) set({...status, state: 'ready'});
      w.resolve({error: m.error, figs: m.figs, checks: m.checks, out: w.out, ms: m.ms, wall});
    }
  };
  worker.onerror = e => { worker?.terminate(); worker = null; ended('Error', e.message || 'Python could not start.'); set({state: 'failed', why: e.message || 'Python could not start.'}); };
  worker.postMessage({t: 'boot', base: BASE});
  return ready;
}

/** One Run: the earlier steps' code and the given code silently, then his, then the checks on what it made. */
export function run(a: {prelude: string; given: string; code: string; checks: Check[]}, onOut?: (o: Result['out']) => void): Promise<Result> {
  const at = performance.now(), id = ++seq;
  const done = new Promise<Result>(resolve => { waiting.set(id, {resolve, out: [], onOut, at}); });
  void boot().then(() => { if (!waiting.has(id)) return; set({...status, state: 'running'}); worker!.postMessage({t: 'run', id, ...a, checks: JSON.stringify(a.checks)}); });
  if (status.state === 'ready') set({...status, state: 'running'});
  return done;
}

const ended = (type: string, text: string) => {
  for (const [, w] of waiting) w.resolve({error: {type, text, where: 'code'}, figs: [], checks: [], out: w.out, ms: 0, wall: 0});
  waiting.clear(); readyDone?.(); ready = null;
};

/** Stop a run that will not end: Python is ended and starts again. His code is untouched; what Python held is gone. */
export function stop() {
  worker?.terminate(); worker = null;
  ended('Stopped', 'Stopped');
  set({state: 'off'});
  void boot();
}

/** A Python error as he reads it: which line of his, one plain sentence, and the raw text for the fold. */
export type Read = {type: string; line: number | null; plain: string; codeLine: string | null; full: string; where: PyError['where']};
const PLAIN: Record<string, (msg: string, line: string | null) => string> = {
  NameError: (m, l) => { const n = /name '(.+?)'/.exec(m)?.[1]; return n === '____' ? 'The highlighted blank on this line is still empty, so Python stopped here.' : `Python does not know the name ${n ?? 'on this line'}. It is not made above this line, or it is spelled differently.`; },
  SyntaxError: () => 'Python could not read this line. Look for a bracket, a quote or a colon that is missing.',
  IndentationError: () => 'The spaces at the start of this line do not match the lines around it.',
  ZeroDivisionError: () => 'Something on this line is divided by zero.',
  TypeError: m => /NoneType/.test(m) ? 'Something on this line is empty (None), so Python cannot work with it.' : 'Two things on this line do not fit together, for example a number and a piece of text.',
  IndexError: () => 'This line asks for a position past the end of the list or array.',
  ValueError: m => /shape|broadcast|align/.test(m) ? 'The shapes on this line do not fit together: one array has a different size from the other.' : 'A value on this line has the right kind but the wrong size or shape.',
  KeyError: () => 'This line asks for a key the dictionary does not have.',
  AttributeError: m => { const n = /attribute '(.+?)'/.exec(m)?.[1]; return `This line asks for ${n ? `.${n}` : 'something'} on a thing that does not have it.`; },
  ModuleNotFoundError: m => { const n = /named '(.+?)'/.exec(m)?.[1] ?? 'that package'; return `${n} cannot be loaded here. Python in this page has NumPy, Matplotlib, pandas and SciPy.`; },
  Stopped: () => 'You stopped this run.',
};
export function readError(error: PyError, code: string): Read {
  const lines = error.text.trimEnd().split('\n');
  const last = lines[lines.length - 1] ?? error.type;
  const msg = last.replace(/^[\w.]+:\s*/, '') || last;
  const type = (/^([\w.]+)(?::|$)/.exec(last)?.[1] ?? error.type).split('.').pop()!;
  const file = `<${error.where}>`;
  const at = [...error.text.matchAll(/File "([^"]+)", line (\d+)/g)].filter(m => m[1] === file).pop();
  const line = error.where === 'code' && at ? Number(at[2]) : null;
  const first = lines.findIndex(l => l.includes(`File "${file}"`));
  const full = first > 0 ? ['Traceback (most recent call last):', ...lines.slice(first)].join('\n') : error.text.trimEnd();
  const codeLine = line ? code.split('\n')[line - 1]?.trim() ?? null : null;
  const plain = error.where === 'earlier' ? 'The code from an earlier step stops with an error, so this step cannot run yet. Open that step and Run it.'
    : error.where === 'given' ? 'The code written for you stops with an error. That is the tutor\'s mistake: tell the tutor in the chat.'
    : (PLAIN[type] ?? (() => 'Python stopped on this line.'))(msg, codeLine);
  return {type, line, plain, codeLine, full, where: error.where};
}
