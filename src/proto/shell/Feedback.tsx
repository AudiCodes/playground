import {useEffect, useRef, useState} from 'react';
import {useMutation} from 'convex/react';
import {ChatBubbleLeftEllipsisIcon, CheckCircleIcon} from '@heroicons/react/24/outline';
import {toBlob} from 'html-to-image';
import {api} from '../../../convex/_generated/api';
import {useUpload} from '../../lib/upload';
import type {Id} from '../../../convex/_generated/dataModel';
import {Popup} from '../../ui/Popup';
import {Dictate} from '../../ui/Dictate';
import './settings.css';
import './feedback.css';

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export function Feedback({boardId}: {boardId?: string}) {
  const submit = useMutation(api.feedback.submit);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const upload = useUpload();
  const shot = useRef<Promise<Blob | null> | null>(null);  // the screen as it was when Feedback was pressed
  const [preview, setPreview] = useState<string | null>(null);
  const [withShot, setWithShot] = useState(true);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | {error: string}>('idle');
  const button = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (state !== 'sent') return;
    const t = setTimeout(() => { setOpen(false); setNote(''); setState('idle'); }, 1200);
    return () => clearTimeout(t);
  }, [state]);

  const send = async () => {
    if (!note.trim() || state === 'sending') return;
    setState('sending');
    try {
      // the note goes out even when the screenshot is slow or its upload fails
      const blob = withShot && await Promise.race([shot.current, new Promise<null>(r => setTimeout(() => r(null), 4000))]);
      const screenshot = blob ? await upload(blob).catch(() => undefined) : undefined;
      await submit({path: location.pathname + location.search, boardId: boardId as Id<'whiteboards'> | undefined, note: note.trim(), screenshot});
      setState('sent');
    } catch {
      setState({error: 'That did not send. Try again.'});
    }
  };

  return <>
    <button ref={button} type="button" className="p-btn pg-feedback-btn" onClick={() => {
      const el = document.documentElement;
      const taken = shot.current = toBlob(el, {width: innerWidth, height: innerHeight, pixelRatio: 1, style: {transform: `translate(${-scrollX}px, ${-scrollY}px)`},
        backgroundColor: getComputedStyle(document.body).backgroundColor, filter: n => !(n instanceof HTMLElement && n.classList.contains('u-scrim'))}).catch(() => null);
      setPreview(null);
      taken.then(b => { if (b && shot.current === taken) setPreview(URL.createObjectURL(b)); });
      setOpen(true);
    }}>
      <ChatBubbleLeftEllipsisIcon aria-hidden="true" />Feedback
    </button>
    <Popup open={open} onClose={() => setOpen(false)} trigger={button.current} title={state === 'sent' ? 'Thanks, we got it' : 'Send feedback'}
      actions={state === 'sent' ? undefined : <>
        <span className="pg-fb-hint" aria-hidden="true"><kbd>{MOD}</kbd><kbd>Enter</kbd> to send</span>
        <button type="button" className="p-btn pg-fb-cancel" onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" className="p-btn p-btn-primary" disabled={!note.trim() || state === 'sending'} onClick={send}>
          {state === 'sending' ? 'Sending…' : 'Send'}
        </button>
      </>}>
      {state === 'sent' ? <p className="pg-fb-sent" role="status"><CheckCircleIcon aria-hidden="true" />We read every note.</p> : (
        <div className="pg-fb">
          <p className="pg-fb-lede">What happened, or what would make this better?</p>
          <div className="u-area pg-fb-area">
            <textarea ref={area} data-autofocus className="u-input" aria-label="Your feedback" placeholder="Type or dictate…"
              value={note} onChange={e => setNote(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } }} />
            <div className="u-area-tools"><Dictate target={area} /></div>
          </div>
          <label className="pg-fb-shot" data-off={!withShot || undefined}>
            <span className="pg-fb-thumb">{preview && <img src={preview} alt="" />}</span>
            <span className="pg-fb-shot-text"><strong>Attach a screenshot</strong><span>Of this screen, as it was when you opened this</span></span>
            <input type="checkbox" role="switch" className="pg-fb-switch" checked={withShot} onChange={e => setWithShot(e.target.checked)} />
          </label>
          {typeof state === 'object' && <p className="u-error" role="alert">{state.error}</p>}
        </div>
      )}
    </Popup>
  </>;
}
