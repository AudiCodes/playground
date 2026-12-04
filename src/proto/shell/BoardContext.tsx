import {useEffect, useRef, useState} from 'react';
import {useAction} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import {Popup} from '../../ui/Popup';
import {Dictate} from '../../ui/Dictate';

const MAX = 6000;  // convex/ai/boardContext.ts caps the saved note at the same length
export type BoardSession = {id: string; title: string};
type Listed = BoardSession & {at: number};
const ago = (at: number) => { const m = Math.round((Date.now() - at) / 60000); return m < 60 ? `${Math.max(m, 1)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

// A whiteboard's own note: what it is for, a plan, constraints. The tutor reads it with every answer on this board.
// On the owner's Mac a board can also continue a Claude Code session, so a plan worked out there comes with its whole conversation.
// Nothing in the title bar asks for it: what the learner does on the board is saved as context by itself (memory.ts). The
// popup opens from the chat's /context command, or with a plan that arrived in a link.
export function BoardContext({value, session, onSave, ask, seed, seedSession, onAsked}: {
  value: string; session?: BoardSession; onSave: (patch: {contextMd?: string; claudeSession?: BoardSession | null}) => void;
  ask?: boolean; seed?: string; seedSession?: string; onAsked?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [pick, setPick] = useState(session?.id ?? '');
  const [found, setFound] = useState<Listed[]>([]);
  const listSessions = useAction(api.localSessions.list);
  const area = useRef<HTMLTextAreaElement>(null);
  const show = (text = value, sid = session?.id ?? '') => {
    setDraft(text); setPick(sid); setOpen(true);
    listSessions({}).then(setFound).catch(() => setFound([]));  // empty anywhere but the owner's Mac
  };
  // the chat's /context command asks for it by event, like the other things a chat tells the shell (pg:sent, pg:opened)
  useEffect(() => { const on = () => show(); addEventListener('pg:context', on); return () => removeEventListener('pg:context', on); }, [value, session?.id]);
  // opened with a plan that arrived in a link: shown for review, saved only on Save
  useEffect(() => { if (ask) { show(seed ?? value, seedSession ?? session?.id ?? ''); onAsked?.(); } }, [ask]);
  const options: BoardSession[] = [...found, ...(session && !found.some(f => f.id === session.id) ? [session] : []),
    ...(pick && pick !== session?.id && !found.some(f => f.id === pick) ? [{id: pick, title: 'Claude Code session'}] : [])];
  const canContinue = found.length > 0;  // the bridge answered, so this is the owner's Mac; elsewhere a session in a link is ignored
  const noteDirty = draft.trim() !== value.trim(), sessionDirty = canContinue && pick !== (session?.id ?? '');
  const save = () => {
    if (noteDirty || sessionDirty) onSave({
      ...(noteDirty && {contextMd: draft}),
      ...(sessionDirty && {claudeSession: pick ? {id: pick, title: options.find(o => o.id === pick)?.title ?? 'Claude Code session'} : null}),
    });
    setOpen(false);
  };
  return (
    <Popup open={open} onClose={() => setOpen(false)} title="What is this whiteboard for?"
      actions={<>
        <button type="button" className="p-btn" onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" className="p-btn p-btn-primary" disabled={!noteDirty && !sessionDirty} onClick={save}>Save</button>
      </>}>
      <div className="p-ctx">
        <p className="p-ctx-lede">Optional. Tell the tutor your goal or plan for this whiteboard.</p>
        <div className="u-area">
          <textarea ref={area} data-autofocus className="u-input p-ctx-area" aria-label="Your goal or plan for this whiteboard" maxLength={MAX}
            placeholder={'I am working out a plan to...\n1. First\n2. Then'} value={draft} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } }} />
          <div className="u-area-tools"><Dictate target={area} /></div>
        </div>
        {canContinue && <div className="u-field">
          <label htmlFor="p-ctx-session">Developer: continue a Claude Code session</label>
          <select id="p-ctx-session" className="u-input u-select" value={pick} onChange={e => setPick(e.target.value)}>
            <option value="">None</option>
            {options.map(o => <option key={o.id} value={o.id}>{o.title}{'at' in o ? ` · ${ago((o as Listed).at)}` : ''}</option>)}
          </select>
          <p className="u-hint">The chat here picks up where that session left off, with everything said in it. This Mac only, on your Claude subscription.</p>
        </div>}
      </div>
    </Popup>
  );
}
