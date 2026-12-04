// Modes in the shell: the switch at the foot of the sidebar, the manager in Settings, and the naming line in onboarding.
// The rules (names, the cap, deleting only when empty) are in modes.ts; the server checks them again in convex/modes.ts.
import {useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKey} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {CheckIcon, ChevronDownIcon, ChevronUpDownIcon, ChevronUpIcon, Cog6ToothIcon, PlusIcon, TrashIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import {MAX_MODES, MAX_MODE_NAME, addMode, cleanName, describeContents, modesOf, nameError, nextName, removeMode, type Mode} from './modes';

const NOT_SAVED = 'That did not save. Try again.';

/** The sidebar's mode control: shows the mode you are in; its menu switches, adds one, and opens the manager. */
export function ModeSwitch({modes, mode, set, manage}: {modes: Mode[]; mode: string; set: (id: string) => void; manage: () => void}) {
  const add = useMutation(api.modes.add);
  const [open, setOpen] = useState<'' | 'menu' | 'new'>('');
  const [pos, setPos] = useState<CSSProperties>();
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), busy = useRef(false);
  const current = modes.find(m => m.id === mode) ?? modes[0];
  const close = (refocus = true) => { setOpen(''); setName(''); setErr(null); if (refocus) btn.current?.focus(); };
  useLayoutEffect(() => {
    const r = btn.current?.getBoundingClientRect();
    setPos(open && r ? {position: 'fixed', bottom: innerHeight - r.top + 6, right: Math.max(8, innerWidth - r.right)} : undefined);
  }, [!!open]);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
      else if (!box.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', off, true);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', off, true); };
  }, [!!open]);
  const rove = (e: ReactKey) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]')], i = items.indexOf(document.activeElement as HTMLElement);
    const to = {ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1}[e.key];
    if (to === undefined || i < 0) return;
    e.preventDefault(); items[(to + items.length) % items.length]?.focus();
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    const n = cleanName(name) || nextName(modes);
    try { addMode(modes, 'new', n); } catch (x) { return setErr((x as Error).message); }
    busy.current = true;
    try { const id = await add({name: n}); close(); set(id); }
    catch (x) { console.error('adding a mode failed', x); setErr(NOT_SAVED); }
    finally { busy.current = false; }
  };
  return (
    <div className="p-mode" ref={box}>
      <button ref={btn} type="button" className="p-mode-btn" aria-haspopup="menu" aria-expanded={!!open} aria-label={`Mode: ${current.name}. Switch mode`} data-tip={open ? undefined : 'Switch mode'}
        onClick={() => (open ? close() : setOpen('menu'))}
        onKeyDown={e => { if (!open && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); setOpen('menu'); } }}>
        <span className="p-trunc">{current.name}</span><ChevronUpDownIcon aria-hidden="true" />
      </button>
      {open && pos && (
        <div className="p-pop p-menu p-mode-menu" style={pos} role="menu" aria-label="Modes" onKeyDown={rove}>
          <div className="p-menu-label">Whiteboards and tests per mode</div>
          {modes.map(m => <button key={m.id} type="button" role="menuitemradio" aria-checked={m.id === current.id} className="p-menu-item" autoFocus={open === 'menu' && m.id === current.id}
            onClick={() => { close(); set(m.id); }}><span className="p-trunc">{m.name}</span>{m.id === current.id && <CheckIcon aria-hidden="true" />}</button>)}
          <div className="p-mode-sep" role="separator" />
          {open === 'new'
            ? <form className="p-mode-new" onSubmit={create}>
                <input className="p-mode-input" autoFocus aria-label="Name of the new mode" placeholder={nextName(modes)} maxLength={MAX_MODE_NAME} value={name} onChange={e => { setName(e.target.value); setErr(null); }} />
                <button type="submit" className="p-btn">Add</button>
              </form>
            : modes.length < MAX_MODES && <button type="button" role="menuitem" className="p-menu-item" onClick={() => setOpen('new')}><PlusIcon aria-hidden="true" /><span>New mode</span></button>}
          {err && <p className="p-mode-err" role="alert">{err}</p>}
          <button type="button" role="menuitem" className="p-menu-item" onClick={() => { close(false); manage(); }}><Cog6ToothIcon aria-hidden="true" /><span>Manage modes</span></button>
        </div>
      )}
    </div>
  );
}

// a mode's name, edited in place: Enter or leaving the field saves it, Escape puts the old name back
function NameField({modes, m, onError}: {modes: Mode[]; m: Mode; onError: (e: string | null) => void}) {
  const rename = useMutation(api.modes.rename);
  const [draft, setDraft] = useState<string | null>(null);  // null: not edited, show the saved name
  const save = async () => {
    if (draft === null) return;
    const n = cleanName(draft);
    setDraft(null);
    if (n === m.name) return;
    const bad = nameError(modes, n, m.id);
    if (bad) return onError(bad);
    onError(null);
    try { await rename({id: m.id, name: n}); } catch (x) { console.error('renaming a mode failed', x); onError(NOT_SAVED); }
  };
  return <input className="u-input pg-mode-name" aria-label={`Name of ${m.name}`} maxLength={MAX_MODE_NAME} value={draft ?? m.name} onChange={e => setDraft(e.target.value)} onBlur={save}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void save(); } if (e.key === 'Escape' && draft !== null) { e.stopPropagation(); setDraft(null); } }} />;
}

/** Settings: every mode with what it holds; rename, reorder, add, and delete one that is empty. */
export function ModeManager({focus}: {focus?: boolean}) {
  const data = useQuery(api.modes.list);
  const add = useMutation(api.modes.add), move = useMutation(api.modes.move), remove = useMutation(api.modes.remove);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const loaded = !!data;
  useEffect(() => {  // opened from the sidebar's "Rename and manage": after the popup has taken focus, this section takes it
    if (!focus || !loaded) return;
    const t = setTimeout(() => { root.current?.scrollIntoView({block: 'center'}); root.current?.querySelector('input')?.focus(); }, 80);
    return () => clearTimeout(t);
  }, [focus, loaded]);
  if (!data) return <div className="pg-set-item"><span className="pg-set-hint">Loading…</span></div>;
  const modes = data.modes;
  const send = async (check: () => unknown, go: () => Promise<unknown>) => {
    try { check(); } catch (x) { return setErr((x as Error).message); }
    setErr(null);
    try { await go(); } catch (x) { console.error('editing modes failed', x); setErr(NOT_SAVED); }
  };
  const create = (e: FormEvent) => {
    e.preventDefault();
    const n = cleanName(fresh) || nextName(modes);
    void send(() => addMode(modes, 'new', n), async () => { await add({name: n}); setFresh(''); });
  };
  return (
    <div ref={root}>
      <div className="pg-set-item"><div className="pg-set-hint">Each mode has its own whiteboards, tests and notes.</div></div>
      {modes.map((m, i) => (
        <div className="pg-set-item pg-mode-row" key={m.id}>
          <div className="pg-set-text">
            <NameField modes={modes} m={m} onError={setErr} />
            <div className="pg-set-hint">{describeContents(m.contents) || 'Empty'}{m.id === data.current && <span className="pg-set-tag">Current</span>}</div>
          </div>
          <div className="pg-set-ctl">
            <button type="button" className="p-icon-btn" aria-label={`Move ${m.name} up`} data-tip="Move up" disabled={i === 0} onClick={() => send(() => {}, () => move({id: m.id, to: i - 1}))}><ChevronUpIcon /></button>
            <button type="button" className="p-icon-btn" aria-label={`Move ${m.name} down`} data-tip="Move down" disabled={i === modes.length - 1} onClick={() => send(() => {}, () => move({id: m.id, to: i + 1}))}><ChevronDownIcon /></button>
            <button type="button" className="p-icon-btn" aria-label={`Delete ${m.name}`} data-tip="Delete" onClick={() => send(() => removeMode(modes, m.id, m.contents), () => remove({id: m.id}))}><TrashIcon /></button>
          </div>
        </div>
      ))}
      {err && <div className="pg-set-item"><p className="pg-set-hint pg-mode-err" role="alert">{err}</p></div>}
      {modes.length < MAX_MODES
        ? <form className="pg-set-item pg-set-form" onSubmit={create}>
            <div className="pg-set-inline">
              <input className="u-input" aria-label="Name of a new mode" placeholder={nextName(modes)} maxLength={MAX_MODE_NAME} value={fresh} onChange={e => setFresh(e.target.value)} />
              <button type="submit" className="p-btn">Add mode</button>
            </div>
          </form>
        : <div className="pg-set-item"><div className="pg-set-hint">{MAX_MODES} modes is the most you can have.</div></div>}
    </div>
  );
}

/** Onboarding: the modes a new learner starts with, each name editable. Leaving it alone is fine. */
export function ModeNames() {
  const me = useQuery(api.profiles.get);
  const [err, setErr] = useState<string | null>(null);
  if (!me?.profile) return null;
  const modes = modesOf(me.profile.modes);
  return (
    <section className="p-onb-modes" aria-label="Your modes">
      <p className="p-muted">Keep school and personal work apart. Rename these any time.</p>
      <div className="p-onb-modes-row">{modes.map(m => <NameField key={m.id} modes={modes} m={m} onError={setErr} />)}</div>
      {err && <p className="p-mode-err" role="alert">{err}</p>}
    </section>
  );
}
