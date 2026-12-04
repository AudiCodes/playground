import {stayOut} from '../../desktop/autoSignIn';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {useAction, useMutation, useQuery} from 'convex/react';
import {useAuthActions} from '@convex-dev/auth/react';
import {ChevronRightIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {Popup} from '../../ui/Popup';
import {HoldToTalkSetting} from '../../ui/HoldToTalkSetting';
import {useUpdateProfile} from '../../lib/convex';
import {claimTrial} from '../../lib/trial';
import {setTheme, useTheme} from '../../lib/theme';
import {onTrial, forgetKeys, LOCAL_PROVIDER, offered, PROVIDERS, PROVIDER_IDS, removeKey, selectProvider, setDefaultModel, setKey, startOpenRouterSignIn, useKeys, type KeyStore, type ProviderId} from '../../lib/keys';
import {ModeManager} from './ModeUI';
import {profile, setProfile} from './stubs';
import type {Profile} from './triggers';
import {BANK, quiet, type Mode, type Shown} from './autoSkills';
import './settings.css';
import {WALK_AGAIN} from './walk/Walkthrough';

const errText = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*Uncaught Error: /s, '').split('\n')[0] : 'Something went wrong.');

function Section({title, children, tone}: {title?: string; children: ReactNode; tone?: 'danger'}) {
  return (
    <section className="pg-set-section" data-tone={tone} aria-label={title ? undefined : 'Delete account'}>
      {title && <h3 className="pg-set-h">{title}</h3>}
      <div className="pg-set-card">{children}</div>
    </section>
  );
}

function Row({label, hint, children}: {label: ReactNode; hint?: ReactNode; children?: ReactNode}) {
  return (
    <div className="pg-set-item">
      <div className="pg-set-text"><div className="pg-set-label">{label}</div>{hint && <div className="pg-set-hint">{hint}</div>}</div>
      {children && <div className="pg-set-ctl">{children}</div>}
    </div>
  );
}

function More({summary, children}: {summary: string; children: ReactNode}) {
  return (
    <details className="pg-set-more">
      <summary><span>{summary}</span><ChevronRightIcon aria-hidden="true" /></summary>
      <div className="pg-set-more-body">{children}</div>
    </details>
  );
}

// ---- Account

function Account() {
  const me = useQuery(api.profiles.get);
  const update = useUpdateProfile();
  const {signOut} = useAuthActions();
  const saved = me?.profile?.name ?? '';
  const [name, setName] = useState<string | null>(null);  // null: not edited, show the saved name
  const shown = name ?? saved;
  const dirty = name !== null && name.trim() !== saved && !!name.trim();
  const initial = (saved || me?.email || '?')[0].toUpperCase();
  return (
    <Section title="Account">
      <div className="pg-set-item pg-set-who">
        <span className="p-avatar pg-set-avatar" aria-hidden="true">{initial}</span>
        <div className="pg-set-text">
          <div className="pg-set-label p-trunc">{saved || 'No name yet'}</div>
          <div className="pg-set-hint p-trunc">{me?.email ?? ''}</div>
        </div>
        <div className="pg-set-ctl"><button type="button" className="p-btn" onClick={() => { stayOut(); void signOut(); }}>Sign out</button></div>
      </div>
      <form className="pg-set-item pg-set-form" onSubmit={e => { e.preventDefault(); if (dirty) { update({name: shown.trim()}); setName(null); } }}>
        <label className="pg-set-label" htmlFor="pg-set-name">Name</label>
        <div className="pg-set-inline">
          <input id="pg-set-name" className="u-input" autoComplete="name" value={shown} onChange={e => setName(e.target.value)} placeholder="What should we call you?" />
          {dirty && <button type="submit" className="p-btn p-btn-primary">Save</button>}
        </div>
      </form>
    </Section>
  );
}

// ---- Access: the free trial, or the user's own key

// what is left of the trial key's credit, asked of OpenRouter with that key (it never leaves this browser for our server)
function useTrialLeft(key: string | undefined) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch('https://openrouter.ai/api/v1/key', {headers: {Authorization: `Bearer ${key}`}})
      .then(r => (r.ok ? r.json() : null))
      .then((d: {data?: {limit?: number | null; limit_remaining?: number | null}} | null) => {
        const {limit, limit_remaining: rest} = d?.data ?? {};
        if (live && limit && rest != null) setLeft(Math.max(0, Math.min(1, rest / limit)));
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [key]);
  return left;
}

function TrialMeter({left}: {left: number}) {
  const pct = Math.round(left * 100);
  return (
    <div className="pg-set-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Free trial left">
      <span style={{width: `${pct}%`}} />
    </div>
  );
}

function Status({s}: {s: KeyStore}) {
  const trial = useQuery(api.trial.status);
  const trialKey = onTrial(s) ? s.keys[s.provider!] : undefined;
  const left = useTrialLeft(trialKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setError(null);
    try { await claimTrial(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const signIn = (primary: boolean) => (
    <button type="button" className={primary ? 'p-btn p-btn-primary' : 'p-btn'} onClick={() => startOpenRouterSignIn()}>Sign in with OpenRouter</button>
  );

  if (trialKey) return (
    <Row label={<><span className="pg-trial-pill">Free trial</span>{left !== null && <span className="pg-set-left">{left > 0 ? `${Math.max(1, Math.round(left * 100))}% left` : 'Used up'}</span>}</>}
      hint="When it runs out, sign in with OpenRouter (a pay-as-you-go AI account) to keep learning.">
      {left !== null && <TrialMeter left={left} />}
      {signIn(left === 0)}
    </Row>
  );
  const own = s.provider && s.keys[s.provider] ? s.provider : null;
  if (own) return <Row label="Tutor is on" hint={`The tutor runs on your own ${PROVIDERS[own].label} account.`} />;
  if (trial?.available) return <>
    <Row label="Start your free trial" hint="Try chat and lessons on us. No card needed.">
      <button type="button" className="p-btn p-btn-primary" disabled={busy} onClick={start}>{busy ? 'Starting…' : 'Start free trial'}</button>
    </Row>
    {error && <p className="u-error pg-set-pad" role="alert">{error}</p>}
  </>;
  return (
    <Row label={trial?.claimed ? 'Your free trial is over' : 'The tutor is off'} hint="The tutor needs an account to run on. Sign in with OpenRouter (a pay-as-you-go AI account), or use your own API key.">
      {signIn(true)}
    </Row>
  );
}

function KeyRow({id, s}: {id: ProviderId; s: KeyStore}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  // a trial key cannot be minted again, so a bad paste must not replace it: OpenRouter keys are checked first
  const save = async () => {
    const k = draft.trim();
    if (k.length < 12) return setError('That API key looks too short.');
    if (id === 'openrouter') {
      setChecking(true);
      const ok = await fetch('https://openrouter.ai/api/v1/key', {headers: {Authorization: `Bearer ${k}`}}).then(r => r.ok).catch(() => false);
      setChecking(false);
      if (!ok) return setError('OpenRouter did not accept that API key.');
    }
    setError(null); setKey(id, k); setDraft('');
  };
  const p = PROVIDERS[id];
  const key = s.keys[id];
  const trial = s.trial === id;
  const inUse = s.provider === id;
  const several = PROVIDER_IDS.filter(i => s.keys[i]).length > 1;
  // the Claude subscription has no key to paste or remove
  if (id === LOCAL_PROVIDER) return (
    <div className="pg-set-key">
      <div className="pg-set-text">
        <div className="pg-set-label">{p.label}{inUse && several && <span className="pg-set-tag">In use</span>}</div>
        <div className="pg-set-hint">Uses the Claude account on this Mac.</div>
      </div>
      <div className="pg-set-ctl">
        {!inUse && <button type="button" className="p-btn p-btn-sm" onClick={() => selectProvider(id)}>Use this</button>}
      </div>
    </div>
  );
  if (key && !trial) return (
    <div className="pg-set-key">
      <div className="pg-set-text">
        <div className="pg-set-label">{p.label}{inUse && several && <span className="pg-set-tag">In use</span>}</div>
        <div className="pg-set-hint pg-set-mask">Key ending {key.slice(-4)}</div>
      </div>
      <div className="pg-set-ctl">
        {!inUse && <button type="button" className="p-btn p-btn-sm" onClick={() => selectProvider(id)}>Use this</button>}
        <button type="button" className="p-btn p-btn-sm" onClick={() => removeKey(id)}>Remove</button>
      </div>
    </div>
  );
  return (
    <form className="pg-set-key pg-set-form" onSubmit={e => { e.preventDefault(); save(); }}>
      <div className="pg-set-text">
        <label className="pg-set-label" htmlFor={`pg-key-${id}`}>{p.label}</label>
        {trial && <div className="pg-set-hint">On the free trial now. Paste your own API key to replace it.</div>}
      </div>
      <div className="pg-set-inline">
        <input id={`pg-key-${id}`} className="u-input u-mono" type="password" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true"
          placeholder={`${p.keyHint}…`} value={draft} onChange={e => setDraft(e.target.value)} />
        <button type="submit" className="p-btn" disabled={!draft.trim() || checking}>{checking ? 'Checking…' : 'Save'}</button>
      </div>
      {error && <p className="u-error" role="alert">{error}</p>}
    </form>
  );
}

function Access() {
  const s = useKeys();
  return (
    <Section title="Tutor account">
      <Status s={s} />
      <More summary="Use my own API key">
        <p className="pg-set-hint">Paste an API key from one of these. It stays in this browser and is never saved on our servers.</p>
        {PROVIDER_IDS.filter(offered).map(id => <KeyRow key={id} id={id} s={s} />)}
      </More>
    </Section>
  );
}

// ---- Preferences

function Appearance() {
  const theme = useTheme();
  return (
    <fieldset className="u-choice pg-set-item" data-size="sm">
      <legend className="pg-set-label">Appearance</legend>
      <div className="u-choice-row">
        {(['light', 'dark'] as const).map(t => (
          <label key={t} className="u-choice-opt">
            <input type="radio" name="pg-theme" value={t} checked={theme === t} onChange={() => setTheme(t)} />
            <span>{t === 'light' ? 'Light' : 'Dark'}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// How you like to learn (research/round6/01-triggers.md, the profile): briefs offered or not (off until he says so),
// how often the app offers a lesson or a test unasked, and whether a test is recommended as he works. The kinds he
// keeps declining are listed, each with a way to wake it.
const OFTEN: {id: Mode; label: string; hint: string}[] = [
  {id: 'on', label: 'Normal', hint: 'A lesson or a test when it fits, a few a day at most. A "Not now" is remembered.'},
  {id: 'fewer', label: 'Fewer', hint: 'Half as many.'},
  {id: 'off', label: 'When I ask', hint: 'Nothing is offered. Ask in the chat or press + any time.'}];
function HowYouLearn() {
  const [p, setP] = useState(profile);
  useEffect(() => { const on = () => setP(profile()); addEventListener('pg:profile', on); return () => removeEventListener('pg:profile', on); }, []);
  const change = (x: Partial<Profile>) => { setProfile(x); setP(profile()); };
  const rows = useQuery(api.offers.list, {}) as Shown[] | undefined, wake = useMutation(api.offers.wake);
  const asleep = rows ? quiet(rows, Date.now()) : [];
  const yesNo = (name: string, label: string, hint: string, on: boolean, set: (v: boolean) => void) => (
    <fieldset className="u-choice pg-set-item" data-size="sm">
      <legend className="pg-set-label">{label}</legend>
      <div className="u-choice-row">
        {([[true, 'Yes'], [false, 'No']] as const).map(([v, l]) => (
          <label key={l} className="u-choice-opt"><input type="radio" name={name} checked={on === v} onChange={() => set(v)} /><span>{l}</span></label>
        ))}
      </div>
      <p className="pg-set-hint">{hint}</p>
    </fieldset>);
  return (
    <>
      <fieldset className="u-choice pg-set-item" data-size="sm">
        <legend className="pg-set-label">Offer me lessons and tests</legend>
        <div className="u-choice-row">
          {OFTEN.map(s => (
            <label key={s.id} className="u-choice-opt">
              <input type="radio" name="pg-often" value={s.id} checked={p.often === s.id} onChange={() => change({often: s.id})} />
              <span>{s.label}</span>
            </label>
          ))}
        </div>
        <p className="pg-set-hint">{OFTEN.find(s => s.id === p.often)!.hint}</p>
        {p.often !== 'off' && asleep.map(id => (
          <p key={id} className="pg-set-hint">"{BANK.find(b => b.id === id)?.header}" is resting: you said "Not now" a few times in a row. <button type="button" className="p-btn p-btn-sm p-btn-quiet" onClick={() => void wake({skill: id})}>Offer it again</button></p>
        ))}
      </fieldset>
      {yesNo('pg-rectest', 'Recommend a test as I work', p.recommendTest ? 'When you finish a line, and once you have done enough since your last test.' : 'No test is offered unasked. Press + to make one.', p.recommendTest, v => change({recommendTest: v}))}
      {yesNo('pg-briefs', 'Offer a short brief before a video or a paper', p.briefs ? 'A brief is offered when you open one.' : 'No brief is offered. Ask for one in the chat any time.', p.briefs, v => change({briefs: v}))}
    </>
  );
}

// the model new chats start on, in plain sight (it used to sit folded away under "Advanced")
function Advanced() {
  const s = useKeys();
  const own = PROVIDER_IDS.filter(id => s.keys[id] && s.trial !== id);
  if (!own.length) return <div className="pg-set-item"><p className="pg-set-hint">{onTrial(s) ? 'The free trial uses one model. Add your own API key to choose another.' : 'Add your own API key to choose the model the tutor uses.'}</p></div>;
  return (
    <>
      {own.map(id => (
        <label key={id} className="pg-set-item">
          <span className="pg-set-text">
            <span className="pg-set-label">{own.length > 1 ? `Tutor model, ${PROVIDERS[id].label}` : 'Tutor model'}</span>
            <span className="pg-set-hint">{s.models[id] ? 'Used for everything the tutor does on your key.' : 'Playground picks: an everyday model for chat, its strongest for tests and lessons.'}</span>
          </span>
          <select className="u-input u-select pg-set-ctl" style={{width: 'auto', flex: 'none'}} value={s.models[id] ?? ''} onChange={e => setDefaultModel(id, e.target.value)}>
            <option value="">Playground picks</option>
            {PROVIDERS[id].models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
      ))}
    </>
  );
}

// ---- What I learned about you

function Learned() {
  const changes = useQuery(api.memory.curator.changes, {file: 'learner'});
  const undo = useMutation(api.memory.curator.undoChange);
  const approve = useMutation(api.memory.curator.approveChange);
  const reject = useMutation(api.memory.curator.rejectChange);
  const [error, setError] = useState<string | null>(null);
  const run = (f: (a: {id: Id<'changelog'>}) => Promise<unknown>, id: Id<'changelog'>) => {
    setError(null);
    f({id}).catch(e => setError(errText(e)));
  };
  if (changes === undefined) return <p className="pg-set-hint pg-set-pad">Loading…</p>;
  if (!changes.length) return <p className="pg-set-hint pg-set-pad">Nothing yet. Notes about how you learn show up here, and you can undo any of them.</p>;
  return (
    <div className="pg-set-pad u-stack-sm">
      {error && <p className="u-error" role="alert">{error}</p>}
      <ul className="pg-set-changes">
        {changes.map(c => (
          <li key={c._id} className="pg-set-change" data-status={c.status}>
            {c.before && <p className="pg-set-before">{c.before}</p>}
            {c.after && <p className="pg-set-after">{c.after}</p>}
            <p className="u-hint">{c.reason}</p>
            <div className="pg-set-row">
              <span className="pg-set-status">{c.status === 'pending' ? 'Needs your OK' : c.status === 'applied' ? 'Saved' : c.status === 'rejected' ? 'Removed' : c.status[0].toUpperCase() + c.status.slice(1)}</span>
              {c.status === 'applied' && <button type="button" className="p-btn p-btn-sm" onClick={() => run(undo, c._id)}>Undo</button>}
              {c.status === 'pending' && <>
                <button type="button" className="p-btn p-btn-sm" onClick={() => run(reject, c._id)}>No</button>
                <button type="button" className="p-btn p-btn-sm p-btn-primary" onClick={() => run(approve, c._id)}>Yes</button>
              </>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- Your data

const slugify = (title: string, used: Set<string>) => {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
  let slug = base;
  for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
  used.add(slug);
  return slug;
};

type Doc = {title?: string; planMd?: string; digestMd?: string; learnerMd?: string};

async function download(data: {tables: Record<string, unknown[]>}) {
  const t = data.tables as Record<string, Doc[] | undefined>;
  const of = (name: string) => t[name] ?? [];
  const {default: JSZip} = await import('jszip');  // (only an export needs it)
  const zip = new JSZip();
  zip.file('learner.md', of('profiles')[0]?.learnerMd ?? '');
  const subjects = new Set<string>(), boards = new Set<string>();
  for (const s of of('subjects')) zip.file(`subjects/${slugify(s.title ?? '', subjects)}/plan.md`, s.planMd ?? '');
  for (const b of of('whiteboards')) zip.file(`boards/${slugify(b.title ?? '', boards)}.md`, b.digestMd ?? '');
  zip.file('evidence.json', JSON.stringify(of('evidence'), null, 2));
  zip.file('data.json', JSON.stringify(data, null, 2));
  const url = URL.createObjectURL(await zip.generateAsync({type: 'blob'}));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'playground-export.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function YourData() {
  const exportAllData = useAction(api.account.exportAll);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const exportAll = async () => {
    setBusy(true); setError(null);
    try { await download(await exportAllData({})); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  return (
    <Section title="Your data">
      <Row label="Download everything" hint={<>Your tests, whiteboards and progress as a zip. <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy</a></>}>
        <button type="button" className="p-btn" disabled={busy} onClick={exportAll}>{busy ? 'Preparing…' : 'Download'}</button>
      </Row>
      {error && <p className="u-error pg-set-pad" role="alert">{error}</p>}
    </Section>
  );
}

function DeleteAccount({open}: {open: boolean}) {
  const {signOut} = useAuthActions();
  const deleteAccount = useMutation(api.account.deleteAccount);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!open) setConfirming(false); }, [open]);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirming) cancel.current?.focus(); }, [confirming]);
  const destroy = async () => {
    setBusy(true); setError(null);
    try { await deleteAccount({}); forgetKeys(); await signOut(); }
    catch (e) { setError(errText(e)); setBusy(false); }
  };
  return (
    <Section tone="danger">
      {confirming ? (
        <div className="pg-set-pad u-stack-sm" role="group" aria-label="Delete account">
          <p className="pg-set-label">Delete your account and everything in it?</p>
          <p className="pg-set-hint">Every test, whiteboard and note is deleted for good. Download your data first if you want a copy.</p>
          {error && <p className="u-error" role="alert">{error}</p>}
          <div className="pg-set-row pg-set-confirm">
            <button type="button" className="p-btn" disabled={busy} onClick={() => setConfirming(false)} ref={cancel}>Cancel</button>
            <button type="button" className="p-btn p-btn-danger" disabled={busy} onClick={destroy}>{busy ? 'Deleting…' : 'Delete everything'}</button>
          </div>
        </div>
      ) : (
        <Row label="Delete account" hint="Deletes every test, whiteboard and note for good.">
          <button type="button" className="p-btn pg-set-danger-btn" onClick={() => setConfirming(true)}>Delete account</button>
        </Row>
      )}
    </Section>
  );
}

export function Settings({open, onClose, trigger, at}: {open: boolean; onClose: () => void; trigger?: HTMLElement | null; at?: 'modes'}) {
  return (
    <Popup open={open} onClose={onClose} trigger={trigger} title="Settings"
      actions={<button type="button" className="p-btn" onClick={onClose}>Done</button>}>
      {/* focus lands on the page itself, so opening neither scrolls to Done nor arms Sign out */}
      <div className="pg-settings" tabIndex={-1} data-autofocus>
        <Account />
        <Section title="Modes">{open && <ModeManager focus={at === 'modes'} />}</Section>
        <Access />
        <Section title="Preferences">
          <Appearance />
          <HoldToTalkSetting />
          <Advanced />
        </Section>
        <Section title="How you like to learn">
          <Row label="See how lessons and tests work" hint="A short lesson and a short test to click through. Nothing in it is saved.">
            <button type="button" className="p-btn" onClick={() => { onClose(); dispatchEvent(new Event(WALK_AGAIN)); }}>Show me</button>
          </Row>
          {open && <HowYouLearn />}
        </Section>
        <Section title="What the tutor knows about you">{open && <Learned />}</Section>
        <YourData />
        <DeleteAccount open={open} />
      </div>
    </Popup>
  );
}
