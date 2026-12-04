// What a chat thread keeps of the questions asked in it (asks.ts): each answered question with its answer as the
// learner's bubble, and one quiet line for a question he typed past. The open question itself is never drawn here:
// it sits on the chat box (Docked.tsx).
import {answerTo, said, type Asked, type Chose, type RecapPart} from './asks';

/** One set of questions as the thread shows it: every answered question with its answer as a bubble. */
export function AskSet({asked, live, onReopen}: {asked: Asked;
  /** this set is the newest in the thread, no answer is streaming and the tutor has not answered since: the question
   *  typed past can still be answered. Once the tutor has answered what he typed instead, only the question is kept. */
  live: boolean;
  /** answer the question that was typed past: it goes back on the box */
  onReopen?: () => void}) {
  const left = asked.left ? asked.asks.find(q => q.id === asked.left) : undefined;
  if (!left && !asked.answers.length) return null;
  return (
    <div className="p-ask-set">
      {asked.asks.map(q => {
        const a = answerTo(asked, q.id);
        return a ? <div key={q.id} className="p-ask-pair" data-ask={q.id}><p className="p-askq">{q.prompt}</p><p className="p-msg-me p-ask-said" data-skipped={'skipped' in a || undefined}>{said(q, a)}</p></div> : null;
      })}
      {left && <p className="p-ask-left"><span>{left.prompt}</span> {live && onReopen && <><span className="p-muted">Not answered.</span><button type="button" className="p-btn p-btn-sm p-btn-quiet" onClick={onReopen}>Answer it</button></>}</p>}
    </div>
  );
}

/** An offer he took, as the one quiet line it leaves in the thread. */
export function ChoseLine({chose}: {chose: Chose}) {
  return <p className="p-chose"><span>{chose.prompt}</span> <span className="p-chose-said">{chose.label}</span></p>;
}

/** The answers so far as one line at the top of the chat. A part is pressed to change that answer. */
export function AskRecap({parts, onPick, disabled}: {parts: RecapPart[]; onPick: (p: RecapPart) => void; disabled?: boolean}) {
  if (!parts.length) return null;
  return (
    <div className="p-recap" role="group" aria-label="Your answers. Press one to change it.">
      {parts.map((p, i) => <span key={`${p.set}:${p.id}`} className="p-recap-part">{i > 0 && <span className="p-recap-dot" aria-hidden="true">·</span>}
        <button type="button" data-skipped={p.skipped || undefined} data-tip="Change this answer" disabled={disabled} onClick={() => onPick(p)}>{p.text}</button></span>)}
    </div>
  );
}
