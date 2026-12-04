// New test: one centred chat. The first questions show at once, from the table (testSources.ts): what kind of test it is,
// then that kind's own. The chat box under them is the same one as everywhere else and stays live: typing there instead of
// answering starts the test's chat with that message. "From a whiteboard" asks only which one. Nothing here calls a model.
import {useEffect, useRef, useState} from 'react';
import {useAction} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import {ago, type Loose} from './data';
import {AskRecap, AskSet} from './AskFlow';
import {DockedPrompt} from './Docked';
import {ChatBox} from './ChatBox';
import {answerTo, openAsk, recap, withAnswer, type AskAnswer, type Asked} from './asks';
import {asksFor, kindOf, type Given, type TestStart} from './testSources';

/** The learner's connected sources that are on (Connections, "Your Claude connectors"), by name. None where no companion answers. */
function useConnected(): string[] {
  const list = useAction(api.localConnectors.list);
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let gone = false;
    list({}).then(a => { if (!gone && a && a !== 'failed') setNames(a.connectors.filter(c => c.state === 'connected' && c.on).map(c => c.name)); }, () => undefined);
    return () => { gone = true; };
  }, [list]);
  return names;
}

export function NewTest({school, boards, onStart}: {
  /** the saved school site, if there is one */
  school?: string;
  /** the whiteboards a test can be made from, in the order to list them: the pinned ones first */
  boards: (Loose & {pinned?: boolean})[];
  onStart: (s: TestStart) => void}) {
  const connected = useConnected();
  // two whiteboards with one name are told apart, so the one tapped is the one opened
  const named = boards.map((w, i) => { const twin = boards.slice(0, i).filter(x => x.title === w.title).length; return {id: w.id, title: twin ? `${w.title} (${twin + 1})` : w.title, ...((w.pinned || w.at) && {age: [w.pinned && 'Pinned', w.at && ago(w.at)].filter(Boolean).join(' · ')})}; });
  const given: Given = {school, connected, boards: named};
  const [answers, setAnswers] = useState<AskAnswer[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const first = answers.find(a => a.id === 'kind'), kind = first && !('skipped' in first) ? kindOf(first.picked[0]) : undefined;
  const asked: Asked = {asks: asksFor(kind, given), answers};
  const started = useRef(false);  // one start per visit: a second Enter or tap opens nothing more
  const start = (s: TestStart) => { if (started.current) return; started.current = true; onStart(s); };

  const answer = (a: AskAnswer) => {
    setEditing(null);
    if (a.id === 'kind') return setAnswers([a]);  // another kind asks other questions
    if (a.id === 'board') { const b = 'picked' in a && named.find(w => w.title === a.picked[0]); if (b) start({to: 'board', id: b.id}); return; }
    const next = withAnswer(asked, a);
    setAnswers(next.answers);
    if (!openAsk(next)) start({to: 'builder', asked: next});
  };
  const none = kind?.id === 'board' && !boards.length;
  const shown: Asked = none ? {asks: asked.asks.slice(0, 1), answers} : asked;
  // the question on the box: an answered one being changed from the recap line, or the open one
  const editQ = editing ? shown.asks.find(x => x.id === editing) : undefined, q = editQ ?? openAsk(shown), was = editQ && answerTo(shown, editQ.id);
  // "Something else" was pressed, or the question has no choices: the box is taking the answer
  const [own, setOwn] = useState<{id: string; picked: string[]} | null>(null);
  const ownOn = !!q && (q.kind === 'text' || own?.id === q.id);
  const send = () => {
    const typed = text.trim();
    if (!typed) return;
    if (q && ownOn) { setText(''); const picked = own?.id === q.id ? own.picked : []; setOwn(null); return answer({id: q.id, picked, other: typed.slice(0, 200)}); }
    start({to: 'builder', asked, typed});
  };
  const parts = [...(kind ? [{set: 0, id: 'kind', text: kind.label, skipped: false}] : []), ...recap([asked])];
  return (
    <div className="p-chat p-chat-empty p-newtest">
      <div className="p-chat-start">
        <h1 className="p-chat-hello">New test</h1>
        <AskRecap parts={parts} onPick={p => setEditing(p.id)} />
        <div className="p-newtest-thread">
          <AskSet asked={shown} live />
          {none && <p className="p-muted">Nothing studied yet. Open a whiteboard, study, then come back.</p>}
        </div>
        <ChatBox text={text} onText={setText} onSend={send} canSend={!!text.trim()} inputRef={inputRef}
          placeholder={ownOn ? q?.otherHint ?? 'Type your answer' : answerTo(asked, 'kind') ? 'Or just tell me' : 'Or just tell me what the test is'}
          above={q && <DockedPrompt key="new-test" docked={{id: 'new-test', need: 'question', from: 'app', asked: shown, no: was ? 'Keep it' : 'Skip'}} ask={q} was={was} at={shown.asks.indexOf(q) + 1} own={ownOn} grab={!text}
            onAnswer={answer} onAct={() => undefined} onNo={() => (was ? setEditing(null) : answer({id: q.id, skipped: true}))}
            onOwn={picked => { setOwn({id: q.id, picked}); inputRef.current?.focus(); }} toBox={() => inputRef.current?.focus()} />}
          input={{onKeyDown: e => {
            // with nothing typed, the arrows step into the open question's choices and Escape skips it
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !text) { const rows = document.querySelectorAll<HTMLElement>('.p-newtest .p-need [data-ask-row]'); const row = rows[e.key === 'ArrowUp' ? rows.length - 1 : 0]; if (row) { e.preventDefault(); row.focus(); } }
            if (e.key === 'Escape' && !text && q && !q.must) { e.preventDefault(); if (was) setEditing(null); else answer({id: q.id, skipped: true}); }
          }}} />
      </div>
    </div>
  );
}
