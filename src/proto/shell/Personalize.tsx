// The Personalize page (local app only): a real Claude Code session on this Mac that changes Playground itself.
// It talks to local/personalize.mjs through the dev server at /__personalize. Each message is one turn; a turn keeps running
// if the page reloads (the session's own edits reload it), so the page rebuilds every turn by replaying it from the server.
import {useEffect, useRef, useState} from 'react';
import {ArrowUpIcon, StopIcon, PlusIcon, VideoCameraIcon} from '@heroicons/react/24/outline';
import {Answer} from '../../desk/Answer';
import './personalize.css';

type Part = {t: string} | {tool: string; what: string};
type Turn = {id: string; ask: string; at: number; parts: Part[]; state: 'running' | 'done' | 'stopped' | 'error'; error?: string};
type Ev = {t?: string; tool?: string; what?: string; done?: boolean; error?: string; stopped?: boolean};

const api = (path: string, body?: unknown, signal?: AbortSignal) => fetch(`/__personalize${path}`, body === undefined ? {signal} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal});

/** One turn's events folded into what is shown: prose runs joined, each tool on its own line. */
export const fold = (parts: Part[], e: Ev): Part[] => {
  if (e.t) { const last = parts.at(-1); return last && 't' in last ? [...parts.slice(0, -1), {t: last.t + e.t}] : e.t.trim() ? [...parts, {t: e.t}] : parts; }
  if (e.tool) return [...parts, {tool: e.tool, what: e.what ?? ''}];
  return parts;
};

function Tools({run}: {run: {tool: string; what: string}[]}) {
  const row = (x: {tool: string; what: string}, i: number) => <li key={i}><span className="pz-tool-name">{x.tool}</span><span className="p-trunc">{x.what}</span></li>;
  if (run.length <= 4) return <ul className="pz-tools">{run.map(row)}</ul>;
  return <details className="pz-tools-more"><summary>{run.length - 3} earlier steps</summary><ul className="pz-tools">{run.slice(0, -3).map(row)}</ul></details>;
}

export function Personalize() {
  const [turns, setTurns] = useState<Turn[] | null>(null);  // null until the server has said what the session holds
  const [down, setDown] = useState<string | null>(null);
  const [text, setText] = useState('');
  const thread = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), pinned = useRef(true), following = useRef(new Set<string>()), sending = useRef(false);
  const gone = useRef(new AbortController());  // leaving the page ends every stream and every retry it started
  const busy = !!turns?.some(t => t.state === 'running');
  const patch = (id: string, f: (t: Turn) => Turn) => setTurns(ts => ts && ts.map(t => t.id === id ? f(t) : t));

  const follow = async (id: string): Promise<void> => {
    const signal = gone.current.signal;
    if (signal.aborted || following.current.has(id)) return;
    following.current.add(id);
    const again = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms)).then(() => { following.current.delete(id); return follow(id); });
    try {
      const r = await api(`/events?turn=${id}`, undefined, signal);
      // the turn is not there any more (a new session was started in another tab): nothing to wait for
      if (r.status >= 400 && r.status < 500) { following.current.delete(id); patch(id, t => ({...t, state: 'stopped'})); return; }
      if (!r.ok || !r.body) throw new Error(String(r.status));
      patch(id, t => ({...t, parts: []}));  // a replay starts from the top
      const reader = r.body.getReader(), dec = new TextDecoder();
      let rest = '', ended = false;
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        const lines = (rest + dec.decode(value, {stream: true})).split('\n'); rest = lines.pop() ?? '';
        const evs = lines.filter(Boolean).map(l => JSON.parse(l) as Ev);
        if (!evs.length) continue;
        patch(id, t => { let next = t; for (const e of evs) next = e.done ? {...next, state: e.error ? 'error' : e.stopped ? 'stopped' : 'done', error: e.error} : {...next, parts: fold(next.parts, e)}; return next; });
        ended ||= evs.some(e => e.done);
      }
      if (!ended) return again(1000);  // the stream was cut (the dev server restarted): pick the turn up again
    } catch { if (signal.aborted) return; return again(1500); }
    following.current.delete(id);
  };

  useEffect(() => {
    let on = true;
    const ctl = gone.current = new AbortController();
    api('/state', undefined, ctl.signal).then(async r => {
      if (!on) return;
      if (!r.ok) return setDown('Personalize runs only in the Playground app on your Mac.');
      const s = await r.json() as {turns: {id: string; ask: string; at: number}[]; busy: string | null; ready: boolean};
      if (!s.ready) setDown('Claude Code is not installed at ~/.local/bin/claude, so there is no session to talk to.');
      setTurns(s.turns.map(t => ({...t, parts: [], state: 'running' as const})));
      // the turn still running is followed at once; finished ones are replayed one after another, so they never crowd it out
      if (s.busy) void follow(s.busy);
      for (const t of s.turns) if (t.id !== s.busy) await follow(t.id);
    }).catch(() => on && setDown('Personalize runs only in the Playground app on your Mac.'));
    return () => { on = false; ctl.abort(); following.current.clear(); };
  }, []);
  useEffect(() => { const el = thread.current; if (el && pinned.current) el.scrollTop = el.scrollHeight; }, [turns]);

  const send = async () => {
    const t = text.trim();
    if (!t || busy || !turns || sending.current) return;
    sending.current = true;  // a second Enter before the first is recorded sends nothing
    const r = await api('/turn', {text: t}).catch(() => null).finally(() => { sending.current = false; });
    if (!r?.ok) return setDown(r?.status === 409 ? 'The session is still working on the last message.' : 'The message could not be sent. Is the dev server running?');
    const {id} = await r.json() as {id: string};
    setDown(null); setText(''); pinned.current = true;
    setTurns(ts => [...(ts ?? []), {id, ask: t, at: Date.now(), parts: [], state: 'running'}]);
    follow(id);
  };
  const stop = () => { api('/stop', {}); };

  // a Scrawl screen recording: one press starts it, the next stops it, and what Scrawl wrote lands in the message box.
  // Stopping it from Scrawl's own controls or its shortcut ends up in the same place, because the page watches Scrawl itself.
  const [rec, setRec] = useState<{phase: 'off' | 'starting' | 'on' | 'finishing'; since?: number; ready?: boolean}>({phase: 'off'});
  const [secs, setSecs] = useState(0);
  const KEY = 'pz-rec-since', delivered = useRef(0);  // the recording being waited for survives a reload; one capture lands once
  const landed = (t: string, since: number) => { if (delivered.current === since) return; delivered.current = since; sessionStorage.removeItem(KEY); setText(x => x.trim() ? `${x.trimEnd()}\n\n${t}` : t); setRec(r => ({...r, phase: 'off', since: undefined})); requestAnimationFrame(() => { const el = box.current; if (el) { el.focus(); el.scrollTop = el.scrollHeight; } }); };
  useEffect(() => {
    const signal = gone.current.signal;
    api('/scrawl', undefined, signal).then(r => r.ok ? r.json() : null).then((x: {ready: boolean; recording: boolean; since?: number} | null) => { if (!x) return; const held = Number(sessionStorage.getItem(KEY)) || 0; setRec(x.recording ? {phase: 'on', since: x.since, ready: x.ready} : held ? {phase: 'finishing', since: held, ready: x.ready} : {phase: 'off', ready: x.ready}); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (rec.phase !== 'on' && rec.phase !== 'finishing') return;
    const since = rec.since ?? Date.now(), t0 = Date.now();
    sessionStorage.setItem(KEY, String(since));
    const id = setInterval(async () => {
      setSecs(Math.max(0, Math.round((Date.now() - since) / 1000)));
      const x = await api(`/scrawl?since=${since}`, undefined, gone.current.signal).then(r => r.ok ? r.json() : null).catch(() => null) as {recording: boolean; text?: string} | null;
      if (!x) return;
      if (x.text) return landed(x.text, since);
      if (!x.recording && rec.phase === 'on') setRec(r => ({...r, phase: 'finishing'}));
      // Scrawl stopped and wrote nothing (a recording thrown away): stop waiting
      if (!x.recording && rec.phase === 'finishing' && Date.now() - t0 > 600_000) { sessionStorage.removeItem(KEY); setRec(r => ({...r, phase: 'off', since: undefined})); setDown('The recording ended, but Scrawl wrote no capture for it.'); }
    }, 1000);
    return () => clearInterval(id);
  }, [rec.phase, rec.since]);
  const record = async () => {
    if (rec.phase === 'starting' || rec.phase === 'finishing') return;
    if (rec.phase === 'on') { setRec(r => ({...r, phase: 'finishing'})); const r = await api('/scrawl/stop', {}).catch(() => null); if (!r?.ok) { setRec(x => ({...x, phase: 'on'})); setDown((await r?.json().catch(() => null))?.error ?? 'The recording could not be stopped.'); } return; }
    setRec(r => ({...r, phase: 'starting'})); setDown(null); setSecs(0);
    const r = await api('/scrawl/start', {}).catch(() => null), out = await r?.json().catch(() => null) as {since?: number; error?: string} | null;
    if (!r?.ok || !out?.since) { setRec(x => ({...x, phase: 'off'})); return setDown(out?.error ?? 'The recording could not be started.'); }
    setRec(x => ({...x, phase: 'on', since: out.since}));
  };
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const recBtn = rec.ready !== false && (
    <button type="button" className="pz-rec" data-phase={rec.phase} aria-pressed={rec.phase === 'on'} disabled={rec.phase === 'starting' || rec.phase === 'finishing'} onClick={record}
      aria-label={rec.phase === 'on' ? 'Stop recording and put it in the message' : 'Record your screen with Scrawl'}
      data-tip={rec.phase === 'on' ? 'Stop recording. What you said and showed goes into the message' : 'Record your screen and talk. Scrawl turns it into the message'}>
      {rec.phase === 'on' ? <><span className="pz-rec-dot" aria-hidden="true" />{clock}</> : rec.phase === 'finishing' ? 'Reading the recording…' : rec.phase === 'starting' ? 'Starting…' : <><VideoCameraIcon />Record</>}
    </button>
  );
  const fresh = async () => { const r = await api('/new', {}).catch(() => null); if (r?.ok) { setTurns([]); setDown(null); box.current?.focus(); } };

  const composer = (
    <form className="p-composer p-composer-page pz-composer" onSubmit={e => { e.preventDefault(); send(); }}>
      <label className="p-sr" htmlFor="pz-ask">Ask for a change</label>
      <textarea id="pz-ask" ref={box} rows={turns?.length ? 2 : 3} value={text} onChange={e => setText(e.target.value)} autoFocus
        placeholder={turns?.length ? 'Ask for another change' : 'Make me a theme with a synthwave sunset and neon pink accents'}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      {recBtn}
      {busy ? <button type="button" className="p-send pz-stop" aria-label="Stop" data-tip="Stop" onClick={stop}><StopIcon /></button>
        : <button type="submit" className="p-send" aria-label="Send" disabled={!text.trim() || !turns}><ArrowUpIcon /></button>}
    </form>
  );
  const note = down && <p className="p-err pz-note" role="alert">{down}</p>;

  if (!turns?.length) return (
    <div className="p-hero pz-hero"><h1>What do you want to change?</h1>
      <p className="p-muted">Describe a change and Playground rebuilds itself on this Mac.</p>
      {composer}{note}
    </div>
  );
  return (
    <div className="pz">
      <header className="pz-head"><span className="pz-title">Personalize</span><span className="p-muted pz-sub">Changes Playground on this Mac</span>
        <button type="button" className="p-btn p-btn-sm" disabled={busy} data-tip={busy ? 'Wait for it to finish, or stop it' : 'Start over. This one stays on your Mac'} onClick={fresh}><PlusIcon />Start over</button></header>
      <div className="pz-thread" ref={thread} onScroll={e => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {turns.map(t => {
          // prose and runs of tool steps, in the order they happened
          const blocks: ({t: string} | {run: {tool: string; what: string}[]})[] = [];
          for (const p of t.parts) { const last = blocks.at(-1); if ('t' in p) blocks.push(p); else if (last && 'run' in last) last.run.push(p); else blocks.push({run: [p]}); }
          return <section key={t.id} className="pz-turn" aria-busy={t.state === 'running'}>
            <p className="p-msg-me pz-ask">{t.ask}</p>
            {blocks.map((b, i) => 't' in b ? <div key={i} className="p-msg-ai"><Answer isStreaming={t.state === 'running' && i === blocks.length - 1}>{b.t}</Answer></div> : <Tools key={i} run={b.run} />)}
            {t.state === 'running' && <p className="pz-working" role="status"><span className="pz-dot" aria-hidden="true" />Working…</p>}
            {t.state === 'stopped' && <p className="p-when">Stopped</p>}
            {t.state === 'error' && <p className="p-err" role="alert">{t.error}</p>}
          </section>;
        })}
      </div>
      <div className="pz-foot">{note}{composer}</div>
    </div>
  );
}
