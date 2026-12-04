// The topic box a new whiteboard opens on: what is typed starts the whiteboard's main chat, and the tutor takes it from
// there (prompts/reading.md). With the tutor off nothing is sent: the box says so and gives the way to turn it on.
// Below it, the reading list panel of whiteboards made before that: a topic's papers and videos, each opening beside
// the list. Nothing makes a new one.
import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {useAuthToken} from '@convex-dev/auth/react';
import {ArrowPathIcon, ArrowUpIcon, MagnifyingGlassIcon} from '@heroicons/react/24/outline';
import {asTopic, PAPERS, TOPIC_MAX, VIDEOS, type Paper, type ReadingList, type Source, type Video} from '../../../convex/ai/reading';
import {credsFor, useKeys} from '../../lib/keys';

export const TOPIC_ASK = 'What do you want to get up to speed on?';

const SITE = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)
  ?? (import.meta.env.VITE_CONVEX_URL as string).replace(/\.cloud$/, '.site').replace(/:3210$/, ':3211');

type Found<T> = {items: T[]} | {failed: string};
const ROUTES: Record<Source, {path: string; body: (topic: string) => object; keep: number; down: string}> = {
  papers: {path: '/papers/search', body: q => ({q}), keep: PAPERS, down: 'Could not reach arXiv. Check your connection and try again.'},
  videos: {path: '/yt/search', body: q => ({q, good: true}), keep: VIDEOS, down: 'Could not reach YouTube. Check your connection and try again.'},
};
// one source of a topic: its rows, or one plain line saying why there are none
async function find<S extends Source>(token: string | null, source: S, topic: string): Promise<Found<S extends 'papers' ? Paper : Video>> {
  const route = ROUTES[source];
  try {
    const r = await fetch(`${SITE}${route.path}`, {method: 'POST', headers: {'Content-Type': 'application/json', ...(token && {Authorization: `Bearer ${token}`})}, body: JSON.stringify(route.body(topic))});
    const j = (await r.json().catch(() => ({}))) as {results?: (S extends 'papers' ? Paper : Video)[]; error?: string};
    if (!r.ok || !Array.isArray(j.results)) return {failed: j.error ?? route.down};
    return {items: j.results.slice(0, route.keep)};
  } catch { return {failed: route.down}; }
}

const DAY = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
const day = (iso: string) => { const t = Date.parse(iso); return Number.isNaN(t) ? '' : DAY.format(t); };
const people = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
const dotted = (parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

/** The one input a whiteboard starts from. tutor: what is typed goes to the tutor, so with the tutor off it is held back. */
export function TopicBox({value = '', onTopic, autoFocus, heading, tutor, hint}: {value?: string; onTopic: (topic: string) => void; autoFocus?: boolean; heading?: boolean; tutor?: boolean;
  /** the placeholder, when the question itself is shown elsewhere on the page */
  hint?: string}) {
  useKeys();  // drawn again when the tutor is turned on
  const off = !!tutor && !credsFor();
  const [held, setHeld] = useState(false);
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const id = useId();
  // what goes to the tutor is kept whole; only a reading list's search topic has a length limit
  const topic = tutor ? text.replace(/\s+/g, ' ').trim() : asTopic(text);
  const submit = (e: FormEvent) => { e.preventDefault(); if (!topic || topic === value) return; if (off) return setHeld(true); onTopic(topic); };
  return (
    <form className="p-topic" onSubmit={submit}>
      <label htmlFor={id} className={heading ? 'p-topic-ask' : 'p-sr'}>{TOPIC_ASK}</label>
      <div className="p-composer">
        <span className="p-composer-ic" aria-hidden="true"><MagnifyingGlassIcon /></span>
        {tutor
          // (it grows with what is typed; Enter sends, Shift+Enter starts a new line)
          ? <textarea id={id} rows={1} value={text} onChange={e => setText(e.target.value)} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) submit(e); }}
              placeholder={hint ?? (heading ? 'A field or a technology, like world models' : TOPIC_ASK)} />
          : <input id={id} value={text} onChange={e => setText(e.target.value)} maxLength={TOPIC_MAX} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
              placeholder={hint ?? (heading ? 'A field or a technology, like world models' : TOPIC_ASK)} />}
        <button type="submit" className="p-send" aria-label={tutor ? 'Ask the tutor' : 'Find papers and videos'} disabled={!topic || topic === value}><ArrowUpIcon /></button>
      </div>
      {held && off && <p className="p-topic-off" role="alert"><span>The tutor is off, so this has not been sent. Your words stay here.</span>
        <button type="button" className="p-btn p-btn-sm p-btn-primary" onClick={() => dispatchEvent(new Event('pg:settings'))}>Turn on the tutor</button></p>}
    </form>
  );
}

/** What a row opens: the reader for a paper, the player for a video. */
export type ReadingOpen = {kind: 'doc' | 'video' | 'post'; src: string; title: string};

export function ReadingPanel({list, set, onOpen, isOpen}: {list: ReadingList; set: (list: ReadingList) => void; onOpen: (o: ReadingOpen) => void;
  /** whether this paper or video is on the whiteboard already, by what its panel holds */
  isOpen: (o: ReadingOpen) => boolean}) {
  const token = useAuthToken();
  const [why, setWhy] = useState<Partial<Record<Source, string>>>({});
  // What this panel was told since it mounted, kept apart from what is stored: the stored list arrives a moment after
  // each save, so an answer merged into it alone could drop the other source's answer that landed just before.
  const got = useRef<ReadingList>({topic: list.topic});
  if (got.current.topic !== list.topic) got.current = {topic: list.topic};
  const shown: ReadingList = {topic: list.topic, papers: list.papers ?? got.current.papers, videos: list.videos ?? got.current.videos};
  const stored = useRef(list); stored.current = list;
  const asking = useRef(new Set<string>());
  // an answer that lands after this panel was hidden or left is dropped: the source stays unanswered and is asked again
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const ask = (source: Source) => {
    const topic = stored.current.topic, key = `${source}:${topic}`;
    if (asking.current.has(key)) return;
    asking.current.add(key);
    setWhy(w => ({...w, [source]: undefined}));
    void find(token, source, topic).then(found => {
      asking.current.delete(key);
      if (!here.current || got.current.topic !== topic) return;  // (or another topic was asked for meanwhile)
      if ('failed' in found) return setWhy(w => ({...w, [source]: found.failed}));
      got.current = {...got.current, [source]: found.items};
      const now = stored.current.topic === topic ? stored.current : {topic};
      set({topic, papers: now.papers ?? got.current.papers, videos: now.videos ?? got.current.videos});
    });
  };
  // whatever has not answered for this topic is asked: both on a new topic, and a source that failed last visit
  useEffect(() => { setWhy({}); for (const s of ['papers', 'videos'] as const) if (!list[s]) ask(s); }, [list.topic]);

  const section = <T,>(source: Source, name: string, from: string, items: T[] | undefined, row: (x: T, i: number) => React.ReactNode) => (
    <section className="p-reading-part" aria-label={name}>
      <h3 className="p-reading-head">{name}<span className="p-reading-from">{from}</span></h3>
      {items === undefined
        ? why[source]
          ? <p className="p-reading-why" role="alert"><span>{why[source]}</span><button type="button" className="p-btn p-btn-sm" onClick={() => ask(source)}><ArrowPathIcon aria-hidden="true" />Try again</button></p>
          : <p className="p-muted p-wait" role="status">Searching {from}…</p>
        : items.length ? <ul className="p-results">{items.map(row)}</ul>
        : <p className="p-reading-why"><span>Nothing found on {from} for “{list.topic}”. Try other words.</span><button type="button" className="p-btn p-btn-sm" onClick={() => ask(source)}><ArrowPathIcon aria-hidden="true" />Search again</button></p>}
    </section>
  );
  const open = (o: ReadingOpen) => ({onClick: () => onOpen(o), 'aria-current': isOpen(o) || undefined, 'data-tip': isOpen(o) ? 'Open on this whiteboard' : undefined});
  return (
    <div className="p-reading">
      <TopicBox value={list.topic} onTopic={topic => set({topic})} />
      <div className="p-reading-list">
        {section<Paper>('papers', 'Papers', 'arXiv', shown.papers, (p, i) => (
          <li key={p.arxivId} style={{'--i': i} as React.CSSProperties}><button type="button" className="p-result p-reading-row" {...open({kind: 'doc', src: `https://arxiv.org/abs/${p.arxivId}`, title: p.title})}>
            <span className="p-result-text"><span className="p-clamp2">{p.title}</span>
              <span className="p-result-meta">{dotted([people(p.authors), day(p.published)])}</span>
              {p.summary && <span className="p-reading-sum">{p.summary}</span>}</span>
          </button></li>
        ))}
        {section<Video>('videos', 'Videos', 'YouTube', shown.videos, (v, i) => (
          <li key={v.id} style={{'--i': i} as React.CSSProperties}><button type="button" className="p-result p-reading-row" {...open({kind: 'video', src: v.id, title: v.title})}>
            <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" width="128" height="72" loading="lazy" />
            <span className="p-result-text"><span className="p-clamp2">{v.title}</span>
              <span className="p-result-meta">{dotted([v.channel, v.length, v.published])}</span></span>
          </button></li>
        ))}
      </div>
    </div>
  );
}
