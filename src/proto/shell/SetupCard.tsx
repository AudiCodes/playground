// The setup card: the one place a test is confirmed before it is written, wherever it was asked for. The New test chat
// shows it over its Study material (Gathered.tsx); a whiteboard shows it over the board, as its own card and never
// inside one chat, for the tutor's offer, a paper's button, its row's Test and "From a whiteboard" (Board.tsx). It asks what to make and how it is graded, every choice with its one line showing,
// then says what is happening, then gives the way in.
import type {TestParts} from './data';
import {GRADING, PARTS} from './gather';

export type SetupState = 'ask' | 'reading' | 'writing' | 'done' | 'failed';
const noSubmit = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); };  // the card sits inside the chat's own form

function Choice<K extends string>({label, name, value, rows, onPick}: {label: string; name: string; value: K; rows: readonly (readonly [K, string, string])[]; onPick: (k: K) => void}) {
  return (
    <fieldset className="p-setup-group">
      <legend>{label}</legend>
      {rows.map(([k, title, line]) => (
        <label key={k} className="p-setup-opt" data-on={value === k || undefined}>
          <input type="radio" name={name} checked={value === k} onChange={() => onPick(k)} />
          <span className="p-ask-mark" data-on={value === k || undefined} aria-hidden="true" />
          <span className="p-ask-text"><span className="p-ask-label">{title}</span><span className="p-ask-hint">{line}</span></span>
        </label>))}
    </fieldset>
  );
}

export function SetupCard({id, state, on, name, note, pages, parts, mode, onParts, onMode, can = true, where, onGo, onEnd, onHide, onBack, made, status}: {
  /** keeps this card's radio groups apart from another card's on the same page */
  id: string;
  state: SetupState;
  /** what the test is on, for the heading: "Make a test on <on>?". A whiteboard's is "this whiteboard", never a chat */
  on: string;
  /** the test's own name, when the learner sets it here */
  name?: {value: string; set: (s: string) => void; placeholder: string};
  /** one quiet line under the heading: what it concentrates on, or what it is for */
  note?: string;
  /** a paper: which pages */
  pages?: {first: string; last: string; of?: number; setFirst: (s: string) => void; setLast: (s: string) => void};
  parts: TestParts; mode: 'easy' | 'normal'; onParts: (p: TestParts) => void; onMode: (m: 'easy' | 'normal') => void;
  can?: boolean;
  /** where the finished test is found: "under Tests in the sidebar" */
  where: string;
  onGo: () => void; onEnd: () => void;
  /** while it is read or written the card can be put away: the test is still written and shows up in the sidebar (a card over the whiteboard would otherwise sit on the chats for minutes) */
  onHide?: () => void;
  /** from a failure, back to the choices */
  onBack?: () => void;
  made?: {id: string; title: string};
  /** what to say while it is read or written, when it is done, or why it failed */
  status?: React.ReactNode}) {
  if (state === 'ask') return (
    <div className="p-ask p-test-card p-setup" role="group" aria-label="Make a test" onKeyDown={noSubmit}>
      <p className="p-setup-title">Make a test on <strong>{on}</strong>?</p>
      {note && <p className="p-muted">{note}</p>}
      {name && <label className="p-build-name">Test name <input value={name.value} onChange={e => name.set(e.target.value)} maxLength={120} placeholder={name.placeholder} /></label>}
      {pages && <p className="p-test-pages">
        <label>Pages <input type="number" inputMode="numeric" min={1} max={pages.of ?? 5000} value={pages.first} aria-label="First page" onChange={e => pages.setFirst(e.target.value)} /></label>
        <label>to <input type="number" inputMode="numeric" min={1} max={pages.of ?? 5000} value={pages.last} aria-label="Last page" onChange={e => pages.setLast(e.target.value)} /></label>
        {pages.of && <span className="p-muted">of {pages.of}</span>}
      </p>}
      <Choice label="What do you want?" name={`${id}-parts`} value={parts} rows={PARTS} onPick={onParts} />
      <Choice label="Grading" name={`${id}-mode`} value={mode} rows={GRADING} onPick={onMode} />
      <div className="p-setup-foot">
        <p className="p-muted">Takes {parts === 'test' ? 'about a minute' : 'a few minutes'}. You will find it {where}.</p>
        <button type="button" className="p-btn" onClick={onEnd}>Not now</button>
        <button type="button" className="p-btn p-btn-primary" disabled={!can} onClick={onGo}>Make the test</button>
      </div>
    </div>
  );
  return (
    <div className="p-ask p-test-card p-setup" role="status">
      <p>{status}</p>
      <div className="p-ask-row">
        {state === 'done' && made && <button type="button" className="p-btn p-btn-primary" onClick={() => { dispatchEvent(new CustomEvent('pg:open-test', {detail: made.id})); onEnd(); }}>Open the test</button>}
        {(state === 'reading' || state === 'writing') && onHide && <button type="button" className="p-btn" onClick={onHide}>Hide</button>}
        {state === 'failed' && onBack && <button type="button" className="p-btn" onClick={onBack}>Back</button>}
        {(state === 'done' || state === 'failed') && <button type="button" className="p-btn" onClick={onEnd}>Close</button>}
      </div>
    </div>
  );
}
