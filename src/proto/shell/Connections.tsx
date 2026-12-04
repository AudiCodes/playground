// Connections: a directory of the places a chat can pull the learner's material from, one row each, one action each.
// They belong to the account, not to a mode (connect.ts connectionOf), so every mode and device sees the same ones.
// - Your browser: the browser they already use, connected through the Playground extension so a chat can read their
//   school site in it, signed in as them (RealBrowser.tsx; the companion on their Mac holds the pairing). Below it, the
//   older way: the desktop app copies a browser's sign-ins into Playground's own browser. That copy stays on this Mac;
//   only when it last ran is remembered, here.
// - School: the address of their school's site. A chat that makes a test is told it (convex/ai/store.ts chatContext).
// - Your Claude connectors: the accounts they connected in Claude (Google Drive, Google Calendar, Notion, Gmail), which a
//   chat on their Mac may read and never change. The rows are what the companion detects there (convex/localConnectors.ts
//   asks it; local/connectors.mjs decides): nothing about them is fixed in this file.
import {useCallback, useEffect, useId, useState, type ReactNode} from 'react';
import {useAction, useMutation} from 'convex/react';
import {AcademicCapIcon, ExclamationCircleIcon, GlobeAltIcon, PlusIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import {schoolAddress, siteOf} from '../../../convex/gatherRules';
import type {Pane} from './Board';
import {Web, DESKTOP} from './Web';
import {RealBrowserRow} from './RealBrowser';
import {LAST_KEY, SERVICES, addressError, connectionOf, connectorRow, connectorsNote, lastOf, listBrowsers, othersLine, signInRow, signInsOf, type BrowserInfo, type Connected, type Connector, type ConnectorsAnswer, type Last, type Run, type ServiceId} from './connect';

type Service = typeof SERVICES[number];

function Group({title, note, children}: {title: string; note?: string; children: ReactNode}) {
  const id = useId();
  return (
    <section className="p-conn-group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {note && <p className="p-muted">{note}</p>}
      {children}
    </section>
  );
}

/** Your browser: one row per browser the desktop app found, the default first. */
function SignInRows() {
  const [bridge] = useState(() => signInsOf());
  const [browsers, setBrowsers] = useState<BrowserInfo[] | 'failed' | null>(null);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [last, setLast] = useState<Record<string, Last>>(() => lastOf(localStorage.getItem(LAST_KEY)));
  // "just now" turns into "1 minute ago" while the page stays open
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!bridge) return;
    let live = true;
    bridge.browsers().then(got => { if (live) setBrowsers(listBrowsers(got)); }, () => { if (live) setBrowsers('failed'); });
    return () => { live = false; };
  }, [bridge]);

  if (!bridge) return <p className="p-conn-none">Mac app only.</p>;
  if (browsers === null) return <p className="p-conn-none" aria-live="polite">Looking for your browsers…</p>;
  if (browsers === 'failed') return <p className="p-conn-none" role="alert">Couldn’t read your browsers. Restart Playground.</p>;
  if (!browsers.length) return <p className="p-conn-none">No browser Playground can copy from was found on this Mac.</p>;

  const copy = async (b: BrowserInfo) => {
    setRuns(r => ({...r, [b.id]: {state: 'working'}}));
    const got = await bridge.import(b.id).catch(() => ({ok: false as const, error: ''}));
    if (!got.ok) return setRuns(r => ({...r, [b.id]: {state: 'failed', error: got.error}}));
    const at = Date.now();
    setNow(at);
    setRuns(r => ({...r, [b.id]: undefined}));
    setLast(l => {
      const next = {...l, [b.id]: {at, sites: got.sites}};
      localStorage.setItem(LAST_KEY, JSON.stringify(next));
      return next;
    });
  };
  // the one filled button on the page is the first thing to do: the default browser, until any browser has been copied
  const fresh = !Object.keys(last).length;
  return (
    <ul className="p-conn-list">
      {browsers.map((b, i) => {
        const row = signInRow(b, runs[b.id], last[b.id], now);
        return (
          <li key={b.id} className="p-conn-row">
            <span className="p-conn-tile" aria-hidden="true">{b.name.trim()[0]?.toUpperCase() ?? <GlobeAltIcon />}</span>
            <div className="p-conn-body">
              <h3>{b.name}</h3>
              <p className="p-conn-line" data-tone={row.tone} role={row.tone === 'bad' ? 'alert' : 'status'}>
                {row.tone === 'bad' && <ExclamationCircleIcon aria-hidden="true" />}{row.line}
              </p>
            </div>
            <button type="button" className={`p-btn${fresh && i === 0 ? ' p-btn-primary' : ''}`} disabled={row.busy} aria-label={`${row.action}: ${b.name}`} onClick={() => copy(b)}>{row.action}</button>
          </li>
        );
      })}
    </ul>
  );
}

/** Your Claude connectors: one row per connector the companion knows, as it stands in Claude right now. */
function ConnectorRows() {
  const list = useAction(api.localConnectors.list), set = useAction(api.localConnectors.set);
  // undefined while Claude is being asked
  const [answer, setAnswer] = useState<ConnectorsAnswer | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const check = useCallback(() => {
    setAnswer(undefined); setErr(null);
    return list({}).then(setAnswer, () => setAnswer('failed'));
  }, [list]);
  useEffect(() => { check(); }, [check]);

  const turn = async (c: Connector, on: boolean) => {
    setBusy(c.id); setErr(null);
    const got = await set({id: c.id, on}).catch(() => 'failed' as const);
    setBusy(null);
    if (got && got !== 'failed') setAnswer(got); else setErr(`${c.name} could not be turned ${on ? 'on' : 'off'}. Check again, then try once more.`);
  };
  const note = connectorsNote(answer), page = answer && answer !== 'failed' ? answer : null, others = page && othersLine(page.others);
  return (
    <>
      {note
        ? <p className="p-conn-none" role={note.tone === 'bad' ? 'alert' : 'status'}>{note.text}</p>
        : <ul className="p-conn-list">
          {page!.connectors.map(c => {
            const row = connectorRow(c);
            return (
              <li key={c.id} className="p-conn-row">
                <span className="p-conn-tile" aria-hidden="true">{c.name.trim()[0]?.toUpperCase()}</span>
                <div className="p-conn-body">
                  <h3>{c.name}<span className="p-conn-tag" data-on={row.live ? true : undefined}>{row.tag}</span></h3>
                  <p className="p-conn-line">{row.line}</p>
                  {row.how && <p className="p-conn-line">{row.how}</p>}
                </div>
                {row.action && <button type="button" className="p-btn" disabled={busy !== null} aria-label={`${row.action.label}: ${c.name}`} onClick={() => turn(c, row.action!.on)}>{busy === c.id ? 'Saving…' : row.action.label}</button>}
              </li>
            );
          })}
        </ul>}
      {err && <p className="p-conn-line" data-tone="bad" role="alert"><ExclamationCircleIcon aria-hidden="true" />{err}</p>}
      {others && <p className="p-conn-line p-conn-others">{others}</p>}
      {answer !== undefined && answer !== null && <div className="p-conn-acts"><button type="button" className="p-btn" disabled={busy !== null} onClick={check}>Check again</button></div>}
    </>
  );
}

/** The address field of one school service, shown in its row while it is being added or changed. */
function AddressForm({service, start, replaces, save, cancel}: {service: Service; start: string; replaces?: string; save: (address: string) => Promise<void>; cancel: () => void}) {
  const id = useId();
  const [typed, setTyped] = useState(start);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const address = schoolAddress(typed), bad = addressError(typed, address, service.hint);
    if (!address || bad) return setErr(bad);
    setBusy(true);
    try { await save(address); } catch { setErr('The address could not be saved. Check your connection and try again.'); setBusy(false); }
  };
  return (
    <form className="p-conn-form" noValidate onSubmit={e => { e.preventDefault(); if (!busy) submit(); }} onKeyDown={e => { if (e.key === 'Escape') cancel(); }}>
      <label htmlFor={id}>{service.id === 'other' ? 'The site’s address' : `Your school’s ${service.name} address`}</label>
      <div className="p-connection-form">
        {/* typed without https:// on purpose, so not type=url: the browser would refuse canvas.school.edu */}
        <input id={id} type="text" inputMode="url" value={typed} placeholder={service.hint} autoFocus={!('ontouchstart' in window)} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" data-1p-ignore
          aria-invalid={!!err} aria-describedby={err ? `${id}-err` : undefined}
          onChange={e => { setTyped(e.target.value); if (err) setErr(addressError(e.target.value, schoolAddress(e.target.value), service.hint)); }} />
        <button type="submit" className="p-btn p-btn-primary" disabled={busy}>{busy ? 'Saving…' : replaces ? 'Save' : 'Connect'}</button>
        <button type="button" className="p-btn" onClick={cancel}>Cancel</button>
      </div>
      {err && <p id={`${id}-err`} className="p-conn-line" data-tone="bad" role="alert"><ExclamationCircleIcon aria-hidden="true" />{err}</p>}
      {replaces && !err && <p className="p-conn-line">This replaces {replaces}. One school site is connected at a time.</p>}
    </form>
  );
}

export function Connections({profile}: {profile?: Connected | null}) {
  const connect = useMutation(api.profiles.connectSchool);
  const at = connectionOf(profile);
  // the row whose address field is open
  const [editing, setEditing] = useState<ServiceId | null>(null);
  // the browser shown under the list once Open is pressed: the same browser, and sign-ins, the Browser panel uses
  const [pane, setPane] = useState<Pane | null>(null);
  useEffect(() => { setPane(null); }, [at?.school]);

  return (
    <div className="p-page p-connections">
      <div className="p-page-head"><h1>Connections</h1></div>
      <p className="p-muted p-conn-lede">Sites the tutor can open for you.</p>

      <Group title="Your browser" note="Connect the browser you already use, so the tutor can read your class site signed in as you. Nothing leaves this Mac.">
        <RealBrowserRow />
        <p className="p-conn-line p-conn-others">Or copy your logins into Playground’s built-in browser:</p>
        <SignInRows />
      </Group>

      <Group title="School" note={DESKTOP ? undefined : 'The address is saved for the tutor. Opening the site logged in needs the Playground Mac app.'}>
        <ul className="p-conn-list">
          {SERVICES.map(s => {
            const on = at?.service === s.id, open = editing === s.id;
            return (
              <li key={s.id} className="p-conn-row">
                <span className="p-conn-tile" aria-hidden="true">{s.mark || <AcademicCapIcon />}</span>
                <div className="p-conn-body">
                  <h3>{s.name}{on && <span className="p-conn-tag" data-on>Connected</span>}</h3>
                  {on && !open
                    ? <p className="p-conn-line"><a href={at.school} target="_blank" rel="noreferrer">{siteOf(at.school)}</a></p>
                    : <p className="p-conn-line">{s.does}</p>}
                  {open && <AddressForm service={s} start={on ? at.school.replace(/^https:\/\//, '').replace(/\/$/, '') : ''} replaces={at && !on ? siteOf(at.school) : undefined} cancel={() => setEditing(null)}
                    save={async address => { await connect({address, service: s.id}); setEditing(null); }} />}
                  {on && !open && <div className="p-conn-acts">
                    {DESKTOP && <button type="button" className="p-btn" onClick={() => setPane(p => p ? null : {id: 1, kind: 'web', src: at.school})}>{pane ? 'Close' : 'Open'}</button>}
                    <button type="button" className="p-btn" onClick={() => setEditing(s.id)}>Change</button>
                    <button type="button" className="p-btn p-conn-quiet" onClick={() => connect({address: null})}>Disconnect</button>
                  </div>}
                </div>
                {!on && !open && <button type="button" className="p-btn" aria-label={`Add ${s.name}`} onClick={() => setEditing(s.id)}><PlusIcon aria-hidden="true" />Add</button>}
              </li>
            );
          })}
        </ul>
        {pane && <div className="p-connection-browser"><Web embedded pane={pane} set={p => setPane(x => x && {...x, ...p})} /></div>}
      </Group>

      <Group title="Your Claude connectors" note="Accounts you already connected in Claude. A chat on this Mac can read from the ones that are on. It can never create, change, share, send or delete anything there.">
        <ConnectorRows />
      </Group>
    </div>
  );
}
