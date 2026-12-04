// The docked prompt: the one card that draws everything the app or the tutor needs from the learner (asks.ts Docked),
// sitting on top of the chat box. A question's choices, an offer's actions, and always a one-press no. It never locks
// the box: typing there instead is an answer, and whoever owns the box decides what that answer means.
import {useEffect, useRef, useState} from 'react';
import {CheckIcon} from '@heroicons/react/24/outline';
import type {Ask, AskAnswer, AskOption, Docked} from './asks';

/** How long a picked row stays lit before the card goes, so he sees what he chose; then the card's own exit. */
const HOLD_MS = 120, LEAVE_MS = 150;
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function DockedPrompt({docked, ask, was, at, own, grab, onAnswer, onAct, onNo, onOwn, toBox}: {docked: Docked;
  /** the question showing: the set's open one, or an answered one being changed */
  ask: Ask;
  /** the answer being changed, when the question was reopened */
  was?: AskAnswer;
  /** where this question is in its set, counted from 1 */
  at: number;
  /** "Something else" is on: the chat box is taking the answer */
  own: boolean;
  /** the card takes focus as it appears (a question, with nothing typed in the box) */
  grab: boolean;
  /** a question answered by its choices */
  onAnswer: (a: AskAnswer) => void;
  /** an offer's option taken */
  onAct: (o: AskOption) => void;
  /** esc: he pressed Escape, which closes the card (on a quiz question too, where the button says "I don't know") */
  onNo: (esc?: boolean) => void;
  /** "Something else": the owner puts the cursor in the chat box, where the answer is typed. picked: what is ticked so far (pick any) */
  onOwn: (picked: string[]) => void;
  /** a letter typed on a choice, or an arrow past the last one, belongs to the chat box */
  toBox: () => void}) {
  const options = ask.options ?? [], had = was && !('skipped' in was) ? was : undefined, offer = docked.need === 'offer', of = docked.asked.asks.length;
  const [picked, setPicked] = useState<string[]>(() => had ? had.picked : ask.multi ? options.filter(o => o.preset).map(o => o.label) : []);
  const [out, setOut] = useState(false);
  const root = useRef<HTMLDivElement>(null), busy = useRef(false);
  // which card this is now: a wait that ends after the question changed or the card went (he typed a message meanwhile) tells no one
  const now = useRef(''); now.current = `${docked.id}:${ask.id}`;
  useEffect(() => () => { now.current = ''; }, []);
  const rows = () => [...(root.current?.querySelectorAll<HTMLElement>('[data-ask-row]:not(:disabled)') ?? [])];
  useEffect(() => {
    busy.current = false; setOut(false);
    setPicked(had ? had.picked : ask.multi ? options.filter(o => o.preset).map(o => o.label) : []);
    // a question with no choices is answered in the box, so the cursor goes there
    if (ask.kind === 'text') toBox();
    else if (grab) (root.current?.querySelector<HTMLElement>('[data-ask-row][aria-checked=true]') ?? root.current?.querySelector<HTMLElement>('[data-preset]') ?? rows()[0])?.focus({preventScroll: true});
  }, [docked.id, ask.id]);
  // The choice is shown for a moment, then the card leaves, then the owner hears of it. A second press in that time does nothing.
  const leave = (then: () => void, hold: boolean, stays = false) => {
    if (busy.current) return;
    busy.current = true;
    const mine = now.current, done = () => { if (now.current === mine) then(); };
    const go = () => { if (stays || still()) return done(); setOut(true); setTimeout(done, LEAVE_MS); };
    if (hold && !still()) setTimeout(go, HOLD_MS); else go();
  };
  const last = docked.asked.asks.filter(q => !docked.asked.answers.some(a => a.id === q.id)).length <= 1 || !!was;
  const pick = (o: AskOption) => {
    if (o.off || busy.current) return;
    if (offer) { setPicked([o.label]); return leave(() => onAct(o), true); }
    if (!ask.multi) { setPicked([o.label]); return leave(() => onAnswer({id: ask.id, picked: [o.label]}), true, !last); }
    setPicked(p => p.includes(o.label) ? p.filter(x => x !== o.label) : options.map(x => x.label).filter(x => x === o.label || p.includes(x)));
  };
  const next = () => { if (picked.length) leave(() => onAnswer({id: ask.id, picked}), false, !last); };
  const no = (esc = false) => leave(() => onNo(esc), false, !last && !docked.noEnds);
  const onKey = (e: React.KeyboardEvent) => {
    const on = e.target as HTMLElement, row = on.closest<HTMLElement>('[data-ask-row]');
    if (e.key === 'Escape' && !ask.must) { e.preventDefault(); e.stopPropagation(); return no(true); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const all = rows(), i = row ? all.indexOf(row) : -1, to = i + (e.key === 'ArrowDown' ? 1 : -1);
      e.preventDefault();
      if (to >= all.length || (i < 0 && e.key === 'ArrowDown')) return toBox();
      return void all[Math.max(0, to)]?.focus();
    }
    if (e.metaKey || e.ctrlKey || e.altKey || !row) return;
    if (ask.multi && e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); return next(); }
    if (/^[1-9]$/.test(e.key)) { const all = rows(); if (all[+e.key - 1]) { e.preventDefault(); all[+e.key - 1].click(); } else toBox(); return; }
    if (e.key.length === 1 && e.key !== ' ') toBox();
  };
  const mark = (on: boolean) => <span className="p-ask-mark" data-box={ask.multi || undefined} data-on={on || undefined} aria-hidden="true">{ask.multi && on && <CheckIcon />}</span>;
  const role = offer ? undefined : ask.multi ? 'checkbox' : 'radio';
  return (
    <div className="p-need" ref={root} role="group" aria-labelledby={`dock-q-${docked.id}`} data-need={docked.need} data-out={out || undefined} onKeyDown={onKey}>
      <div className="p-need-in" key={ask.id}>
        <div className="p-need-head">
          <span className="p-need-chip">{ask.header}</span>
          {of > 1 && !was && <span className="p-need-count">{at} of {of}</span>}
        </div>
        <p className="p-need-q" id={`dock-q-${docked.id}`}>{ask.prompt}{ask.multi && <span className="p-ask-any"> Pick any.</span>}</p>
        {ask.kind === 'choice' && <div className="p-ask-opts" role={offer ? 'group' : ask.multi ? 'group' : 'radiogroup'} aria-labelledby={`dock-q-${docked.id}`}>
          {options.map((o, k) => { const on = picked.includes(o.label); return (
            <button key={k} type="button" className="p-ask-opt" data-ask-row role={role} aria-checked={role ? on : undefined} data-on={offer && on || undefined} data-preset={o.preset || undefined} data-tour={o.tour} disabled={!!o.off} onClick={() => pick(o)}>
              {offer ? <span className="p-need-n" aria-hidden="true">{k + 1}</span> : mark(on)}
              <span className="p-ask-text"><span className="p-ask-label">{o.label}{o.preset && !ask.multi && <span className="p-need-pick">Suggested</span>}</span>{(o.off ?? o.hint) && <span className="p-ask-hint">{o.off ?? o.hint}</span>}</span>
            </button>); })}
          {ask.allowOther && <button type="button" className="p-ask-opt" data-ask-row role={role} aria-checked={role ? own : undefined} onClick={() => onOwn(picked)}>
            {mark(own)}<span className="p-ask-text"><span className="p-ask-label">Something else</span><span className="p-ask-hint">Type it in the box below</span></span></button>}
        </div>}
        {ask.note && <p className="p-need-note">{ask.note}</p>}
        {ask.kind === 'text' && <p className="p-need-typed">Type your answer in the box below.</p>}
        {(!ask.must || ask.multi) && <div className="p-ask-foot">
          {!ask.must && <button type="button" className="p-btn p-btn-quiet p-ask-skip" onClick={() => no()}>{docked.no}{!ask.quiz && <> <kbd>Esc</kbd></>}</button>}
          {ask.multi && <button type="button" className="p-btn p-btn-primary p-ask-next" disabled={!picked.length} onClick={next}>Next <kbd>Enter</kbd></button>}
        </div>}
      </div>
    </div>
  );
}
