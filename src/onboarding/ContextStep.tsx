import {useId, useRef, useState, type FormEvent} from 'react';
import {Dictate} from '../ui/Dictate';
import {Choice} from './Choice';

export type ChipLevel = 'know' | 'shaky' | 'new';
const LEVELS = [{value: 'know', label: 'Know it'}, {value: 'shaky', label: 'Shaky'}, {value: 'new', label: 'New'}] as const;

export type ContextResult = {background: string; levels: Record<string, ChipLevel>};
export type ContextStepProps = {
  /** 3 to 5 prerequisites generated from the goal. */
  chips: string[];
  onDone: (r: ContextResult) => void;
  goal?: string;
  busy?: boolean;
};

export function ContextStep({chips, onDone, goal, busy}: ContextStepProps) {
  const [background, setBackground] = useState('');
  const [levels, setLevels] = useState<Record<string, ChipLevel>>({});
  const box = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onDone({background: background.trim(), levels: Object.fromEntries(chips.map(c => [c, levels[c] ?? 'new']))});
  };

  return (
    <main className="u-onb">
      <div className="u-onb-head">
        <h1>Your background</h1>
        {goal && <p className="p-muted">For “{goal}”. A few lines is plenty; I skip what you already know.</p>}
      </div>
      <form className="u-card u-stack u-card-wide" onSubmit={submit}>
        <div className="u-field">
          <label htmlFor={id}>What do you already know?</label>
          <div className="u-area">
            <textarea id={id} ref={box} className="u-input" rows={4} value={background} onChange={e => setBackground(e.target.value)}
              placeholder="I did algebra in school but never proofs. I've watched a few videos on this."
              onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') e.currentTarget.form?.requestSubmit(); }} />
            <div className="u-area-tools"><Dictate target={box} /></div>
          </div>
        </div>
        {chips.length > 0 && (
          <div className="u-stack-sm">
            <p className="u-label">How well do you know these?</p>
            <ul className="u-prereqs">
              {chips.map(c => (
                <li key={c}>
                  <Choice legend={c} size="sm" options={LEVELS} value={levels[c] ?? 'new'} onChange={v => setLevels(l => ({...l, [c]: v}))} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="u-actions">
          <button type="submit" className="p-btn p-btn-primary u-btn-lg" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
        </div>
      </form>
    </main>
  );
}
