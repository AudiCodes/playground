// The chat box: where a message is written and sent. A chat panel fills its slots (Board.tsx Chat); a new panel's second
// step shows it under a tile's options (Board.tsx Empty). It holds no thread and sends nothing itself.
// One shell holds the plus, the words and Send; the options sit in a quiet row under it. It looks the same wherever it is.
import {ArrowUpIcon, ChartBarIcon, StopIcon} from '@heroicons/react/24/outline';
import {Dictate} from '../../ui/Dictate';

type Area = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export function ChatBox({text, onText, onSend, canSend, inputRef, placeholder, style, above, menu, within, attach, graph, tools, status, onStop, sendTour, input}: {
  text: string; onText: (s: string) => void;
  /** Enter, or the Send button. The owner decides what a send is; the box never clears itself. */
  onSend: () => void; canSend: boolean;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  placeholder: string; style?: React.CSSProperties;
  /** over the shell: a card that asks something (make a test, open a panel) */
  above?: React.ReactNode;
  /** floats off the shell's edge: the command list */
  menu?: React.ReactNode;
  /** in the shell, over the words: pictures waiting to go, a quoted passage */
  within?: React.ReactNode;
  /** the plus and its menu */
  attach?: React.ReactNode;
  /** Graph mode, when the owner can answer with plots */
  graph?: {on: boolean; set: (on: boolean) => void};
  /** beside Graph: the model, the thinking effort */
  tools?: React.ReactNode;
  /** before Send: what is queued */
  status?: React.ReactNode;
  /** an answer is streaming: Stop stands where Send was */
  onStop?: () => void;
  /** the tour's name for Send, where the tour points at this box */
  sendTour?: string;
  /** more for the field itself. Its onKeyDown runs first, and a key it calls preventDefault on is not also a send. */
  input?: Omit<Area, 'value' | 'onChange' | 'rows' | 'placeholder'>;
}) {
  return (
    <form className="p-chat-composer" style={style} onSubmit={e => { e.preventDefault(); onSend(); }}>
      {above}
      {/* a press on the shell's own padding lands in the field, the way it would in one big text box */}
      <div className="p-chat-shell" onMouseDown={e => { if ((e.target as HTMLElement).matches('.p-chat-shell, .p-chat-row')) { e.preventDefault(); inputRef.current?.focus(); } }}>
        {menu}
        {within}
        <div className="p-chat-row">
          {attach}
          <textarea aria-label="Message" {...input} ref={inputRef} rows={1} value={text} placeholder={placeholder} onChange={e => onText(e.target.value)}
            onKeyDown={e => {
              input?.onKeyDown?.(e);
              if (e.defaultPrevented) return;
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); }
            }} />
          {status}
          {onStop
            ? <button key="stop" type="button" className="p-send-btn" aria-label="Stop" data-tip="Stop (Esc)" onClick={onStop}><StopIcon aria-hidden="true" /></button>
            : <button key="send" type="submit" className="p-send-btn" aria-label="Send" data-tip="Send (Enter)" data-tour={sendTour} disabled={!canSend}><ArrowUpIcon aria-hidden="true" /></button>}
        </div>
      </div>
      <div className="p-chat-tools">
        {graph && <button type="button" className="p-toggle" aria-pressed={graph.on} data-tip="Answers come with a plot you can drag" onClick={() => graph.set(!graph.on)}><ChartBarIcon /><span>Graph</span></button>}
        {tools}
        <span className="p-tools-gap" />
        <Dictate target={inputRef} />
      </div>
    </form>
  );
}
