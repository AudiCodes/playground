import {useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject} from 'react';
import {MicrophoneIcon} from '@heroicons/react/24/outline';
import {useAuthToken} from '@convex-dev/auth/react';
import {useReducedMotion} from './Popup';
import {createHold, fromKey} from './holdKey';
import {toWav} from './wav';
import {ensureTranscriber, transcribe} from '../lib/ai';

type Field = HTMLTextAreaElement | HTMLInputElement;
type SpeechResultEvent = {results: ArrayLike<ArrayLike<{transcript: string}>>};
type SpeechRec = {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: {error: string}) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type SpeechWindow = {SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec};

export type DictateState = 'idle' | 'starting' | 'recording' | 'transcribing' | 'error';

export type DictateOptions = {
  /** Text lands at this field's caret, replacing any selection. */
  target?: RefObject<Field | null>;
  /** The transcript of the current take, every time it grows. */
  onText?: (text: string) => void;
  /** Defaults to the microphone. Pass a fake stream to test the bars without mic permission. */
  getStream?: () => Promise<MediaStream>;
  /** Turn speech into text (default true); false runs the level meter alone. */
  speech?: boolean;
  /** Hold Option while the target is focused to dictate into it (default true; Settings can turn it off). */
  hotkey?: boolean;
};

const mic = () => navigator.mediaDevices.getUserMedia({audio: true});

// Two engines. The browser's SpeechRecognition is instant and free, but only Google Chrome (and Edge) ship the
// speech service behind it: Chromium builds without Google's API key (Aside, Brave, Arc, ...) answer every take with
// a 'network' error. So when a key can pay for it, the take is also recorded and, if the recognizer died or heard
// nothing, transcribed server-side at Stop (convex/ai/transcribe.ts).
const SPEECH_OFF = 'pg.dictate.speech-off';
const DEAD = new Set(['network', 'service-not-allowed', 'language-not-supported', 'not-allowed']);
const speechOff = () => sessionStorage.getItem(SPEECH_OFF) === '1';
const MAX_MS = 5 * 60_000;
// RMS of the loudest 50 ms; below this the take is room noise, and transcribers invent words for silence
const SILENT = 0.006;

const NEEDS_KEY = 'Dictation isn\'t available in this browser yet.';

function errorText(err: unknown) {
  const name = (err as {name?: string})?.name;
  if (name === 'NotAllowedError') return 'Mic blocked. Allow it in the address bar.';
  if (name === 'NotFoundError') return 'No microphone found.';
  if (name === 'audio-capture') return 'The mic stopped. Check it is connected.';
  if (name === 'speech-dead') return NEEDS_KEY;
  if (err instanceof Error && err.message) return err.message;
  return 'The mic did not start.';
}

// React reads controlled inputs through the native value setter plus an input event.
function setFieldValue(el: Field, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', {bubbles: true}));
}

type Anchor = {before: string; after: string};
const anchorOf = (el: Field | null | undefined): Anchor => {
  const s = el?.selectionStart ?? el?.value.length ?? 0, e = el?.selectionEnd ?? s;
  return {before: el?.value.slice(0, s) ?? '', after: el?.value.slice(e) ?? ''};
};

// Hold-to-talk preference, per browser
const HOLD_PREF = 'pg.dictate.hold';
const holdSubs = new Set<() => void>();
export const holdToTalkOn = () => localStorage.getItem(HOLD_PREF) !== '0';
export function setHoldToTalk(on: boolean) {
  localStorage.setItem(HOLD_PREF, on ? '1' : '0');
  holdSubs.forEach(f => f());
}
export const useHoldToTalk = () => useSyncExternalStore(f => { holdSubs.add(f); return () => { holdSubs.delete(f); }; }, holdToTalkOn);

export const HOLD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌥' : 'Alt';

// One window listener serves every Dictate on the page: the hold goes to the one whose box has focus.
type Entry = {field: () => Field | null; start: () => void; stop: () => void};
const entries = new Set<Entry>();
let holding: Entry | null = null;
let fallback: (() => Field | null) | null = null;
/** The box a hold dictates into when no text box has focus (null: none, the hold does nothing then). */
export function setHoldFallback(f: (() => Field | null) | null) { fallback = f; }
const hold = createHold({
  onStart: () => {
    if (!holdToTalkOn()) return false;
    let el = document.activeElement;
    // no text box in use, and the board holds a passage highlighted in a paper: the hold goes to the chat that will ask about it
    if (fallback && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable))) {
      const f = fallback();
      if (f) { f.focus(); el = document.activeElement; }
    }
    const e = [...entries].find(x => x.field() === el);
    if (!e) return false;
    holding = e;
    e.start();
    return true;
  },
  onEnd: () => { holding?.stop(); holding = null; },
});
let installed = false;
function installHold() {
  if (installed) return;
  installed = true;
  const key = (e: KeyboardEvent) => { if (hold.handle(fromKey(e))) e.preventDefault(); };
  addEventListener('keydown', key, true);
  addEventListener('keyup', key, true);
  addEventListener('pointerdown', () => hold.handle({type: 'pointerdown'}), true);
  addEventListener('blur', () => hold.handle({type: 'blur'}));
}

type Live = {
  stream: MediaStream; ctx: AudioContext; rec: SpeechRec | null; heard: string; speechDead: boolean;
  mr: MediaRecorder | null; chunks: Blob[]; timer: ReturnType<typeof setTimeout> | null;
};

// Resolves with the whole take once the recorder has flushed its last chunk.
const collect = (l: Live) => new Promise<Blob>(res => {
  const mr = l.mr!;
  const done = () => res(new Blob(l.chunks, {type: mr.mimeType}));
  if (mr.state === 'inactive') return done();
  mr.onstop = done;
  mr.stop();
});

export function useDictate({target, onText, getStream = mic, speech = true, hotkey = true}: DictateOptions = {}) {
  const token = useAuthToken();
  const [state, setStateRaw] = useState<DictateState>('idle');
  const stateRef = useRef<DictateState>('idle');
  const setState = (s: DictateState) => { stateRef.current = s; setStateRaw(s); };
  const [error, setError] = useState<string | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const take = useRef(0);
  const live = useRef<Live | null>(null);
  const lastRec = useRef<SpeechRec | null>(null);
  const inflight = useRef<AbortController | null>(null);
  const cb = useRef(onText);
  cb.current = onText;

  const write = (t: string, {before, after}: Anchor) => {
    cb.current?.(t);
    const el = target?.current;
    if (!el) return;
    const pre = before && t && !/\s$/.test(before) ? before + ' ' : before;
    const post = after && t && !/^\s/.test(after) ? ' ' + after : after;
    setFieldValue(el, pre + t + post);
    el.setSelectionRange(pre.length + t.length, pre.length + t.length);
  };

  const release = () => {
    const l = live.current;
    live.current = null;
    if (!l) return;
    if (l.timer) clearTimeout(l.timer);
    if (l.rec) { l.rec.onend = null; l.rec.onerror = null; l.rec.stop(); }
    if (l.mr && l.mr.state !== 'inactive') { l.mr.onstop = null; l.mr.stop(); }
    l.stream.getTracks().forEach(t => t.stop());
    l.ctx.close();
    setAnalyser(null);
  };

  const fail = (err: unknown) => { take.current++; release(); setError(errorText(err)); setState('error'); };

  const stop = async () => {
    const l = live.current;
    // a hold released while the last take is still transcribing must not cancel it
    if (!l && stateRef.current === 'transcribing') return;
    const mine = ++take.current;
    if (!l) { setState('idle'); return; }
    const useServer = l.mr && (l.speechDead || !l.heard.trim());
    // the recognizer can still deliver a final result after stop(); the server's text replaces it, so it must not land too
    if (useServer) l.speechDead = true;
    const recorded = useServer ? collect(l) : null;
    release();
    if (!recorded) { setState('idle'); return; }
    setState('transcribing');
    try {
      const wav = await toWav(await recorded);
      if (take.current !== mine) return;
      if (wav.peak < SILENT) throw new Error('Heard nothing. Check the mic and try again.');
      const ac = new AbortController();
      inflight.current = ac;
      const text = await transcribe(token, wav.base64, ac.signal);
      if (take.current !== mine) return;
      if (!text) throw new Error('Heard no words. Try again.');
      write(text, anchorOf(target?.current));
      setState('idle');
    } catch (err) {
      if (take.current !== mine) return;
      setError(err instanceof Error && err.name === 'EncodingError' ? 'That recording could not be read. Try again.' : errorText(err));
      setState('error');
    } finally {
      if (take.current === mine) inflight.current = null;
    }
  };

  const start = async () => {
    if (live.current || stateRef.current === 'starting' || stateRef.current === 'transcribing') return;
    const Rec = (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
    const useSpeech = speech && !!Rec && !speechOff();
    const mine = ++take.current;
    setError(null);
    setState('starting');
    let stream: MediaStream;
    try { stream = await getStream(); } catch (err) { if (take.current === mine) fail(err); return; }
    // the trial is claimed only once the mic is granted, so a denied prompt spends nothing
    const useServer = speech && typeof MediaRecorder !== 'undefined' && await ensureTranscriber();
    if (take.current !== mine) { stream.getTracks().forEach(t => t.stop()); return; }
    if (speech && !useSpeech && !useServer) { stream.getTracks().forEach(t => t.stop()); setError(NEEDS_KEY); setState('error'); return; }

    const ctx = new AudioContext();
    const l: Live = {stream, ctx, rec: null, heard: '', speechDead: false, mr: null, chunks: [], timer: null};
    live.current = l;
    try {
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.5;
      ctx.createMediaStreamSource(stream).connect(an);
      const anchor = anchorOf(target?.current);

      if (useServer) {
        const mr = new MediaRecorder(stream);
        mr.ondataavailable = e => { if (e.data.size) l.chunks.push(e.data); };
        mr.start(1000);
        l.mr = mr;
      }

      // A stopped take can still deliver a final result; it must not write over this one.
      if (lastRec.current) lastRec.current.onresult = null;
      if (useSpeech && Rec) {
        const rec = new Rec();
        lastRec.current = rec;
        l.rec = rec;
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = navigator.language;
        let base = '', text = '';
        rec.onresult = ev => {
          if (l.speechDead) return;
          text = base + Array.from(ev.results, r => r[0].transcript).join('');
          l.heard = text;
          write(text.trim(), anchor);
        };
        rec.onerror = ev => {
          if (ev.error === 'no-speech' || ev.error === 'aborted') return;
          if (DEAD.has(ev.error)) sessionStorage.setItem(SPEECH_OFF, '1');
          if (!l.mr) { fail({name: DEAD.has(ev.error) ? 'speech-dead' : ev.error}); return; }
          // the recording covers the whole take, so take back what the recognizer wrote and let Stop transcribe it
          l.speechDead = true;
          l.rec = null;
          rec.onend = null;
          if (l.heard) write('', anchor);
        };
        // Chrome ends a continuous session after a pause; keep the take going until Stop.
        rec.onend = () => {
          if (take.current !== mine || l.speechDead) return;
          base = text && !/\s$/.test(text) ? text + ' ' : text;
          try { rec.start(); } catch (err) { fail(err); }
        };
        rec.start();
      }
      l.timer = setTimeout(() => { if (take.current === mine) stop(); }, MAX_MS);
      setAnalyser(an);
      setState('recording');
    } catch (err) {
      fail(err);
    }
  };

  useEffect(() => () => { take.current++; release(); inflight.current?.abort(); }, []);

  const api = useRef({start, stop});
  api.current = {start, stop};
  useEffect(() => {
    if (!hotkey || !target) return;
    installHold();
    const e: Entry = {field: () => target.current, start: () => api.current.start(), stop: () => api.current.stop()};
    entries.add(e);
    return () => { entries.delete(e); if (holding === e) holding = null; };
  }, [hotkey, target]);

  return {state, error, analyser, start, stop, toggle: () => (live.current ? stop() : start())};
}

const BARS = 16;

// Each tick pushes the current RMS level in on the right, so the history flows right to left.
function Bars({analyser}: {analyser: AnalyserNode}) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bars = [...box.current!.children] as HTMLElement[];
    const buf = new Uint8Array(analyser.fftSize);
    const levels = new Array<number>(BARS).fill(0);
    let raf = 0, last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 45) return;
      last = now;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += ((v - 128) / 128) ** 2;
      levels.shift();
      levels.push(Math.min(1, Math.sqrt(sum / buf.length) * 5));
      bars.forEach((b, i) => { b.style.transform = `scaleY(${0.12 + 0.88 * levels[i]})`; });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [analyser]);
  return <span ref={box} className="u-bars" aria-hidden="true">{Array.from({length: BARS}, (_, i) => <i key={i} />)}</span>;
}

// true while the box has focus, so the hold hint shows only where the hold would act
function useFocused(target?: RefObject<Field | null>) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = target?.current;
    if (!el) return;
    const sync = () => setOn(document.activeElement === el);
    sync();
    el.addEventListener('focus', sync);
    el.addEventListener('blur', sync);
    return () => { el.removeEventListener('focus', sync); el.removeEventListener('blur', sync); };
  }, [target]);
  return on;
}

export type DictateProps = DictateOptions & {className?: string};

export function Dictate({className, ...opts}: DictateProps) {
  const d = useDictate(opts);
  const reduce = useReducedMotion();
  const errId = useId();
  const holdOn = useHoldToTalk() && opts.hotkey !== false && !!opts.target;
  const focused = useFocused(opts.target);
  const keep = (e: MouseEvent) => e.preventDefault();
  const rec = d.state === 'recording' || d.state === 'starting';
  return (
    <span className={['u-dictate-wrap', className].filter(Boolean).join(' ')}>
      {d.error && <span id={errId} className="u-dictate-err" role="alert">{d.error}</span>}
      {holdOn && focused && d.state === 'idle' && <span className="u-dictate-hint" aria-hidden="true">Hold <kbd>{HOLD_KEY}</kbd></span>}
      {rec ? (
        <button type="button" className="u-dictate" data-state="recording" onMouseDown={keep} onClick={d.stop} aria-label="Stop dictation">
          <span className="u-dot" data-pulse={reduce || undefined} />
          {!reduce && d.analyser && <Bars analyser={d.analyser} />}
          Stop
        </button>
      ) : d.state === 'transcribing' ? (
        <button type="button" className="u-dictate" data-state="transcribing" disabled aria-live="polite">
          <span className="u-dot" data-pulse />
          Writing
        </button>
      ) : (
        <button type="button" className="u-dictate" data-state={d.state} onMouseDown={keep} onClick={d.start}
          aria-keyshortcuts={holdOn ? 'Alt' : undefined} aria-describedby={d.error ? errId : undefined}
          title={holdOn ? `Dictate (or hold ${HOLD_KEY === 'Alt' ? 'Alt' : 'Option'} while typing here)` : 'Dictate'}>
          <MicrophoneIcon aria-hidden="true" />
          {d.state === 'error' ? 'Try again' : 'Dictate'}
        </button>
      )}
    </span>
  );
}
