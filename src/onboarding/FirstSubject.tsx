import {useEffect, useId, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {ArrowUpIcon} from '@heroicons/react/24/outline';
import {Dictate} from '../ui/Dictate';
import {useReducedMotion} from '../ui/Popup';

export const EXAMPLES = ['Learn geometry', 'Learn world models', 'Learn the basics of LLMs', 'Learn how cells make energy'];

export type FirstSubjectProps = {
  /** The trigger is the chip or Send button, so the next popup can scale out of it. */
  onSubmit: (goal: string, trigger: HTMLElement | null) => void;
  name?: string;
  busy?: boolean;
  examples?: string[];
  /** Shown under the examples: something optional to set up on the way in. */
  extra?: ReactNode;
};

function useTyped(text: string, reduce: boolean) {
  const [n, setN] = useState(reduce ? text.length : 0);
  useEffect(() => {
    if (reduce) { setN(text.length); return; }
    setN(0);
    const t = setInterval(() => setN(k => (k >= text.length ? (clearInterval(t), k) : k + 1)), 32);
    return () => clearInterval(t);
  }, [text, reduce]);
  return n;
}

export function FirstSubject({onSubmit, name, busy, examples = EXAMPLES, extra}: FirstSubjectProps) {
  const reduce = useReducedMotion();
  const greeting = name ? `What do you want to learn, ${name}?` : 'What do you want to learn?';
  const n = useTyped(greeting, reduce);
  const typed = n >= greeting.length;
  const [goal, setGoal] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const send = useRef<HTMLButtonElement>(null);
  const id = useId();
  const submit = (e?: FormEvent) => { e?.preventDefault(); if (goal.trim() && !busy) onSubmit(goal.trim(), send.current); };

  return (
    <main className="u-onb u-first">
      <h1 className="u-type" aria-label={greeting}>
        <span aria-hidden="true" className="u-type-ghost">{greeting}</span>
        <span aria-hidden="true" className="u-type-live">{greeting.slice(0, n)}{!typed && !reduce && <i className="u-caret" />}</span>
      </h1>
      <form className="p-composer u-first-box" onSubmit={submit} data-ready={typed || undefined}>
        <label htmlFor={id} className="p-sr">Your goal</label>
        <textarea id={id} ref={box} rows={2} value={goal} onChange={e => setGoal(e.target.value)}
          placeholder="Describe what you want to be able to do"
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        <div className="u-first-tools">
          <Dictate target={box} />
          <button ref={send} type="submit" className="p-send" aria-label="Start this course" disabled={!goal.trim() || busy}><ArrowUpIcon /></button>
        </div>
      </form>
      <ul className="u-chips" data-ready={typed || undefined} aria-label="Examples">
        {examples.map(x => (
          <li key={x}><button type="button" className="u-chip" disabled={busy} onClick={e => onSubmit(x, e.currentTarget)}>{x}</button></li>
        ))}
      </ul>
      {extra}
    </main>
  );
}
