// A whiteboard's field brief (convex/ai/brief.ts): the /brief command that writes it (commands.ts), and the panel that
// shows it. The brief is stored with the whiteboard (convex/briefs.ts), so the panel only reads it.
import {useEffect, useRef, useState} from 'react';
import {useQuery} from 'convex/react';
import {ArrowPathIcon, CheckIcon, ClipboardDocumentIcon, DocumentCheckIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {useAi} from '../../lib/ai';
import {NO_BEAR, toMarkdown, type Brief, type Quoted, type Source} from '../../../convex/ai/brief';
import type {ReadingOpen} from './ReadingList';
import './brief.css';

const WRITING = 'Writing a brief from what is on this whiteboard. This takes about a minute.';
const FAILED = 'The brief could not be written. Try again.';

/** Asks for a brief once at a time. `said` is the one line that came back in place of a brief: what is missing on the
 *  whiteboard, that the tutor is not turned on, or what went wrong. */
function useWrite(boardId: string) {
  const ai = useAi();
  const [busy, setBusy] = useState(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const write = async (): Promise<{written: true} | {said: string}> => {
    setBusy(true);
    try { const r = await ai.brief(boardId); return 'lacking' in r ? {said: r.lacking} : r; }
    catch (e) { return {said: e instanceof Error ? e.message : FAILED}; }
    finally { if (here.current) setBusy(false); }
  };
  return {busy, write, here};
}

/** /brief in a chat (commands.ts): the whiteboard's brief, written first when it has none. Resolves to null when there
 *  is a brief to show, or to the one line that came back in place of one. Undefined while there is no whiteboard to
 *  write from. */
export function useBriefCommand(boardId: string | undefined): (() => Promise<string | null>) | undefined {
  const stored = useQuery(api.briefs.get, boardId ? {boardId: boardId as Id<'whiteboards'>} : 'skip');
  const ai = useAi();
  if (!boardId) return undefined;
  return async () => {
    if (stored === undefined) return 'Still opening this whiteboard. Try /brief again in a moment.';  // (not known yet whether it has one: never written twice)
    if (stored) return null;
    try { const r = await ai.brief(boardId); return 'lacking' in r ? r.lacking : null; }
    catch (e) { return e instanceof Error && e.message ? e.message : FAILED; }
  };
}

const DAY = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'});

export function BriefPanel({boardId, onOpen}: {boardId: string;
  /** opens a source beside the brief, or shows it when it is on the whiteboard already */
  onOpen: (o: ReadingOpen) => void}) {
  const brief = useQuery(api.briefs.get, {boardId: boardId as Id<'whiteboards'>});
  const {busy, write, here} = useWrite(boardId);
  const [said, setSaid] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const again = async () => { setSaid(null); const r = await write(); if ('said' in r && here.current) setSaid(r.said); };
  const copy = async (b: Brief) => {
    try { await navigator.clipboard.writeText(toMarkdown(b)); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setSaid('Copying is blocked in this browser. Select the text and copy it instead.'); }
  };
  const status = (busy || said) && <p className={busy ? 'p-muted p-brief-said' : 'p-brief-said'} role="status">{busy ? WRITING : said}</p>;

  if (brief === undefined) return <div className="p-brief"><p className="p-muted p-brief-said" role="status">Opening the brief…</p></div>;
  if (brief === null) return (
    <div className="p-brief">
      <p className="p-muted p-brief-said">This whiteboard has no brief yet.</p>
      <div><button type="button" className="p-btn" disabled={busy} onClick={again}><DocumentCheckIcon aria-hidden="true" />Write the brief</button></div>
      {status}
    </div>
  );

  const by = new Map(brief.sources.map(s => [s.id, s]));
  const numbered = new Map(brief.sources.map((s, i) => [s.id, i + 1]));
  const open = (s: Source) => s.open && onOpen({...s.open, title: s.title});
  const src = (id: string, short = false) => {
    const s = by.get(id);
    if (!s) return null;
    const label = short ? String(numbered.get(id)) : s.title;
    return s.open
      ? <button type="button" className={short ? 'p-brief-ref' : 'p-brief-src'} data-tip={short ? s.title : `Open this ${s.kind} on the whiteboard`} aria-label={short ? `Source ${label}: ${s.title}` : undefined} onClick={() => open(s)}>{label}</button>
      : <span className={short ? 'p-brief-ref' : 'p-brief-src'} data-plain="" data-tip={short ? s.title : undefined}>{label}</span>;
  };
  const cases = (points: Quoted[]) => <ul className="p-brief-cases">{points.map((p, i) => (
    <li key={i}><p>{p.text}</p><blockquote>{p.quote}</blockquote>{src(p.source)}</li>
  ))}</ul>;
  const unread = new Set(brief.next.map(n => n.source));
  const cited = brief.sources.filter(s => s.kind !== 'chat' && !unread.has(s.id)).length;

  return (
    <article className="p-brief" aria-label={`Field brief: ${brief.topic}`}>
      <header className="p-brief-head">
        <div>
          <h2>{brief.topic}</h2>
          <p className="p-result-meta">Field brief · written {DAY.format(brief.at)} from {cited} {cited === 1 ? 'source' : 'sources'} you opened here</p>
        </div>
        <div className="p-brief-tools">
          <button type="button" className="p-btn p-btn-sm" onClick={() => copy(brief)}>{copied ? <CheckIcon aria-hidden="true" /> : <ClipboardDocumentIcon aria-hidden="true" />}{copied ? 'Copied' : 'Copy as Markdown'}</button>
          <button type="button" className="p-btn p-btn-sm" disabled={busy} aria-busy={busy || undefined} onClick={again} data-tip="Replaces this brief with one written from the whiteboard as it is now">
            <ArrowPathIcon className={busy ? 'p-brief-spin' : undefined} aria-hidden="true" />Write it again</button>
        </div>
      </header>
      {status}
      <section aria-label="What it is"><h3>What it is</h3>
        <p className="p-brief-what">{brief.what.map((p, i) => <span key={i}>{p.text}{src(p.source, true)}{' '}</span>)}</p>
      </section>
      <section aria-label="Key ideas"><h3>Key ideas</h3>
        <ul className="p-brief-ideas">{brief.ideas.map((p, i) => <li key={i}><p>{p.text}</p>{src(p.source)}</li>)}</ul>
      </section>
      <section aria-label="Bull case"><h3>Bull case</h3>
        {brief.bull.length ? cases(brief.bull) : <p className="p-muted">No line in what you opened makes the case for it yet.</p>}
      </section>
      <section aria-label="Bear case"><h3>Bear case</h3>
        {brief.bear.length ? cases(brief.bear) : <p className="p-muted">{brief.bearGap ?? NO_BEAR}</p>}
      </section>
      <section aria-label="Open questions"><h3>Open questions</h3>
        {brief.questions.length ? <ul className="p-brief-plain">{brief.questions.map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="p-muted">None found.</p>}
      </section>
      <section aria-label="Read next"><h3>Read next</h3>
        {brief.next.length
          ? <ul className="p-brief-ideas">{brief.next.map(n => <li key={n.source}>{src(n.source)}{n.why && <p className="p-muted">{n.why}</p>}</li>)}</ul>
          : <p className="p-muted">Nothing on the reading list is left unopened.</p>}
      </section>
      {brief.dropped > 0 && <p className="p-result-meta p-brief-foot">{brief.dropped} {brief.dropped === 1 ? 'point was' : 'points were'} left out: {brief.dropped === 1 ? 'it' : 'they'} named no source on this whiteboard, or quoted words the source does not hold.</p>}
    </article>
  );
}
