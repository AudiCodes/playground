// "Your browser": the learner's own browser (Chrome, or any Chromium browser they use), connected through the Playground
// extension. Two views of the same state, which the companion on their Mac holds (convex/localBrowser.ts asks it):
// - RealBrowserRow, on the Connections page: not connected, connected with which browser, not open, or paused, with the
//   steps to add the extension and the one-time code to type into it.
// - Remote, in the Browser panel once a browser is paired: what Playground is doing there (its tabs, the latest page,
//   the action log) and Stop. The real pages stay in the real browser; this is its remote, not a copy of it.
import {useCallback, useEffect, useRef, useState} from 'react';
import {useAction} from 'convex/react';
import {ExclamationCircleIcon, GlobeAltIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import {browserName, loadSteps, logLine, realRow, realStatus, siteOfTab, waitingLine, type RealAct, type RealAnswer, type RealState} from './yourBrowser';

const POLL_MS = 2500;      // while a browser is paired, or a pairing code is out
const IDLE_POLL_MS = 15_000;  // while nothing is paired: only a pairing made elsewhere could change the answer

/** The companion's state of the learner's browser, asked again every few seconds while `on`; undefined until first answered. */
export function useRealBrowser(on = true): {answer: RealAnswer | undefined; act: (what: RealAct) => Promise<void>; busy: RealAct | null} {
  const ask = useAction(api.localBrowser.state), run = useAction(api.localBrowser.act);
  const [answer, setAnswer] = useState<RealAnswer | undefined>(undefined);
  const [busy, setBusy] = useState<RealAct | null>(null);
  const codeOut = useRef(0);  // when the pairing code on the page stops working
  const [round, setRound] = useState(0);  // raised to ask again at once
  useEffect(() => {
    if (!on) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    const tick = () => ask({}).then(a => a, () => 'failed' as const).then(a => {
      if (!live) return;
      // a pairing code rides only in the answer that made it: a later answer without one must not wipe it off the page
      setAnswer(was => (a && a !== 'failed' && !a.paired && was && was !== 'failed' && was.code && (was.expires ?? 0) > Date.now() ? {...a, code: was.code, expires: was.expires} : a));
      // where there is no companion nothing will change: the page is not asked again
      if (a !== null) timer = setTimeout(tick, a !== 'failed' && (a.paired || codeOut.current > Date.now()) ? POLL_MS : IDLE_POLL_MS);
    });
    tick();
    return () => { live = false; clearTimeout(timer); };
  }, [ask, on, round]);
  const act = useCallback(async (what: RealAct) => {
    setBusy(what);
    const got = await run({do: what}).catch(() => 'failed' as const);
    setBusy(null);
    setAnswer(got);
    codeOut.current = got && got !== 'failed' && got.expires ? got.expires : 0;
    setRound(n => n + 1);
  }, [run]);
  return {answer, act, busy};
}

const BUSY: Record<RealAct, string> = {pair: 'Getting a code…', unpair: 'Disconnecting…', stop: 'Stopping…', resume: 'Resuming…'};

/** The Connections row for the learner's own browser. */
export function RealBrowserRow() {
  const {answer, act, busy} = useRealBrowser();
  const row = realRow(answer), status = realStatus(answer), s = answer && answer !== 'failed' ? answer : null;
  return (
    <ul className="p-conn-list">
      <li className="p-conn-row">
        <span className="p-conn-tile" aria-hidden="true"><GlobeAltIcon /></span>
        <div className="p-conn-body">
          <h3>Connect your browser{row.tag && <span className="p-conn-tag" data-on={row.live || undefined}>{row.tag}</span>}</h3>
          <p className="p-conn-line" data-tone={row.tone} role={row.tone === 'bad' ? 'alert' : 'status'}>
            {row.tone === 'bad' && <ExclamationCircleIcon aria-hidden="true" />}{row.line}
          </p>
          {row.waiting && <p className="p-conn-line rb-waiting" role="status">{row.waiting}</p>}
          {status === 'unpaired' && s?.code && (
            <div className="rb-code" role="status">
              <span className="rb-code-digits">{s.code}</span>
              <span className="p-conn-line">Type this into the Playground extension in your browser. It works once, for 5 minutes.</span>
            </div>
          )}
          {status === 'unpaired' && (
            <details className="rb-steps" open={!s?.code}>
              <summary>Add the extension to your browser</summary>
              <ol>{loadSteps(s?.extensionDir ?? null).map(step => <li key={step}>{step}</li>)}</ol>
              <p className="p-conn-line">It is not in the Chrome Web Store yet, so it is loaded from this Mac for now.</p>
            </details>
          )}
          {row.actions.length > 0 && (
            <div className="p-conn-acts">
              {row.actions.map(a => (
                <button key={a.do} type="button" className={`p-btn${a.primary ? ' p-btn-primary' : ''}${a.quiet ? ' p-conn-quiet' : ''}`} disabled={busy !== null} onClick={() => act(a.do)}>
                  {busy === a.do ? BUSY[a.do] : a.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </li>
    </ul>
  );
}

const WORDS: Record<'ready' | 'paused' | 'offline', (s: RealState) => string> = {
  ready: s => (s.tabs.length ? `Reading in ${s.tabs.length} background ${s.tabs.length === 1 ? 'tab' : 'tabs'}` : 'Connected. Nothing open right now'),
  paused: s => (s.pausedBy === 'browser' ? 'Paused in your browser. Resume it from the Playground extension there' : 'Stopped. Nothing is opened or read until you resume'),
  offline: () => 'Not open right now, or its Playground extension is off',
};

/** The Browser panel when a browser is paired: a remote view of what Playground is doing in it. */
export function Remote({state: s, act, busy, onBuiltIn}: {state: RealState; act: (what: RealAct) => void; busy: RealAct | null; onBuiltIn: () => void}) {
  const status = realStatus(s) as 'ready' | 'paused' | 'offline', waiting = waitingLine(s);
  const log = s.log.slice().reverse();
  return (
    <div className="wb rb" data-state={status}>
      <header className="rb-head">
        <span className="rb-dot" aria-hidden="true" />
        <div className="rb-title">
          <strong>{browserName(s)}</strong>
          <span role="status">{WORDS[status](s)}</span>
        </div>
        {status === 'ready' && <button type="button" className="p-btn rb-stop" disabled={busy !== null} onClick={() => act('stop')}>{busy === 'stop' ? 'Stopping…' : 'Stop'}</button>}
        {status === 'paused' && s.pausedBy !== 'browser' && <button type="button" className="p-btn p-btn-primary" disabled={busy !== null} onClick={() => act('resume')}>{busy === 'resume' ? 'Resuming…' : 'Resume'}</button>}
      </header>
      {waiting && <p className="rb-notice" role="status">{waiting}</p>}
      <div className="rb-body">
        <section aria-labelledby="rb-latest">
          <h3 id="rb-latest">Latest page</h3>
          {s.last
            ? <div className="rb-page">
              <strong>{s.last.title || 'Untitled page'}</strong>
              <span>{siteOfTab(s.last.url)}</span>
              <span className="rb-faint">No picture: Chrome does not give Playground an image of a background tab.</span>
            </div>
            : <p className="rb-none">Nothing read yet. Ask the tutor to get something from your class site.</p>}
        </section>
        <section aria-labelledby="rb-tabs">
          <h3 id="rb-tabs">Playground’s tabs in your browser</h3>
          {s.tabs.length
            ? <ul className="rb-list">{s.tabs.map(t => (
              <li key={t.id}><span className="wb-tab-dot" data-busy={t.busy || undefined} aria-hidden="true" /><span className="rb-grow">{t.title || 'Untitled page'}</span><span className="rb-faint">{siteOfTab(t.url)}</span></li>
            ))}</ul>
            : <p className="rb-none">None open. They sit in a collapsed “Playground” tab group and never take your window.</p>}
        </section>
        <section aria-labelledby="rb-log">
          <h3 id="rb-log">What it did</h3>
          {log.length
            ? <ol className="rb-log">{log.map((e, i) => { const l = logLine(e); return <li key={`${e.at}.${i}`} data-bad={l.bad || undefined}><time>{l.time}</time><span>{l.text}</span></li>; })}</ol>
            : <p className="rb-none">Nothing yet.</p>}
        </section>
      </div>
      <footer className="rb-foot">
        <span>Reads only. Never graded work, banking or payment pages.</span>
        <button type="button" className="rb-link" onClick={onBuiltIn}>Use the built-in browser</button>
      </footer>
    </div>
  );
}
