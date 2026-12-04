// The Notes page: a list of maps by name; a map opens to its channels; a channel opens to its notes (noteShelves.ts).
// One page that drills down, each level with its own address (?at=notes/<map>/<channel>), so Back goes up a level.
import {useDeferredValue, useMemo, useState} from 'react';
import {ArrowUpRightIcon, ChevronRightIcon, DocumentTextIcon, MagnifyingGlassIcon, MapIcon, PlayCircleIcon, Squares2X2Icon, XMarkIcon} from '@heroicons/react/24/outline';
import {ago} from './data';
import {fmtTime} from '../../../convex/ai/videoAt';
import {colorOf} from './markdata';
import {countOf, noteShelves, searchNotes, whereOf, OTHER, type NoteLike, type Place, type Shelf} from './noteShelves';
import './notesPage.css';

type Note = NoteLike & {on: 'chat' | 'doc' | 'other'; page?: number; color?: string; video?: {src: string; t: number}};
export type NotesAt = {map?: string; place?: string};
type Nav = (to: NotesAt) => {href: string; onClick: (e: React.MouseEvent) => void};
type Lists = Parameters<typeof noteShelves>;

/** What a note was taken on, in a few words: the chat, or a paper and its page. */
const takenOn = (n: Note) => n.on === 'doc' ? `${n.panel}${n.page ? `, page ${n.page}` : ''}` : n.on === 'chat' ? (n.video ? `In the chat, ${fmtTime(n.video.t)} into the video` : 'In the chat') : n.panel;
const SOURCE = {video: 'Video', paper: 'Paper', post: 'Post', page: 'Page'} as const;
const placeIcon = (p: Place<Note>) => p.source === 'video' ? <PlayCircleIcon /> : p.source ? <DocumentTextIcon /> : <Squares2X2Icon />;

function NoteCard<N extends Note>({n, where, open}: {n: N; where?: string; open: (n: N) => void}) {
  return (
    <li>
      <button className="n-note" data-color={colorOf(n)} onClick={() => open(n)}>
        <span className="n-note-text">{n.note}</span>
        {n.quote && <span className="n-note-quote">{n.quote}</span>}
        <span className="n-note-foot">
          <span className="p-trunc">{takenOn(n)} · {ago(n.at)}{where ? ` · ${where}` : ''}</span>
          <span className="n-jump">Go to it<ArrowUpRightIcon aria-hidden="true" /></span>
        </span>
      </button>
    </li>
  );
}

function Row({nav, to, icon, title, meta}: {nav: Nav; to: NotesAt; icon: React.ReactNode; title: string; meta: string}) {
  return (
    <li>
      <a className="n-row" {...nav(to)}>
        {icon}
        <span className="n-row-text"><span className="n-row-title p-trunc">{title}</span><span className="n-row-meta">{meta}</span></span>
        <ChevronRightIcon className="n-chev" aria-hidden="true" />
      </a>
    </li>
  );
}

export default function NotesPage<N extends Note>({notes, boards, groups, ways, at, nav, open, toBoard}: {notes: N[] | undefined; boards: Lists[1]; groups: Lists[2]; ways: Lists[3] | undefined;
  at: NotesAt; nav: Nav; open: (n: N) => void; toBoard: (id: string) => void}) {
  const [q, setQ] = useState('');
  const asked = useDeferredValue(q.trim());
  const shelves = useMemo(() => noteShelves(notes ?? [], boards, groups, ways ?? []), [notes, boards, groups, ways]);
  const found = useMemo(() => searchNotes(notes ?? [], asked), [notes, asked]);
  // (the maps load beside the notes: until both are here, nothing is shelved under the wrong name)
  const ready = !!notes && !!ways;
  const shelf = shelves.find(s => s.id === at.map), place = shelf?.places.find(p => p.id === at.place);
  const cards = (list: N[], where?: (n: N) => string | undefined) => <ul className="n-notes">{list.map(n => <NoteCard key={n.id} n={n} where={where?.(n)} open={open} />)}</ul>;
  const whereName = (n: N) => { const w = whereOf(shelves, n); return w && [w.shelf.title, w.place?.title].filter(Boolean).join(' › '); };
  const rowMeta = (x: Shelf<N> | Place<N>, n: number) => `${countOf(n)} · last added ${ago(x.last)}`;
  const title = place?.title ?? shelf?.title ?? 'Notes';

  return (
    <div className="p-page n-page">
      {shelf && <nav className="n-crumbs" aria-label="Breadcrumb"><ol>
        <li className="n-crumb-root"><a {...nav({})}>Notes</a></li>
        <li aria-current={place ? undefined : 'page'}>{place ? <a className="p-trunc" {...nav({map: shelf.id})}>{shelf.title}</a> : <span className="p-trunc">{shelf.title}</span>}</li>
        {place && <li aria-current="page"><span className="p-trunc">{place.title}</span></li>}
      </ol></nav>}
      <div className="p-page-head n-head">
        <h1>{title}</h1>
        {shelf && shelf.id !== OTHER && !place && <button className="p-btn" onClick={() => toBoard(shelf.id)}><MapIcon />Open the map</button>}
        {place && <button className="p-btn" onClick={() => open({...place.notes[0], quote: ''})}>{placeIcon(place)}{shelf!.id === OTHER ? 'Open the whiteboard' : 'Open the channel'}</button>}
      </div>
      {ready && !!notes.length && !shelf && <label className="n-search">
        <MagnifyingGlassIcon aria-hidden="true" />
        <span className="p-sr">Search all notes</span>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search all notes" autoComplete="off" spellCheck={false} onKeyDown={e => { if (e.key === 'Escape' && q) { e.preventDefault(); setQ(''); } }} />
        {q && <button type="button" className="n-clear" aria-label="Clear the search" onClick={() => setQ('')}><XMarkIcon /></button>}
      </label>}

      {!ready && <ul className="n-list" aria-busy="true" aria-label="Loading notes">{[0, 1, 2].map(i => <li key={i} className="n-row n-ghost" />)}</ul>}
      {ready && !notes.length && <div className="n-empty">
        <h2>No notes yet</h2>
        <p>Select any words in an answer or a paper and press Add note. Each note is kept here, under the map and the channel it was taken in.</p>
      </div>}

      {ready && asked && !shelf ? <>
        <p className="n-count" role="status">{found.length ? `${countOf(found.length)} found` : `No note has “${asked}”. Search looks in what you wrote, the words it is on, and the name of the whiteboard.`}</p>
        {cards(found, whereName)}
      </> : ready && !shelf ? <ul className="n-list">
        {shelves.map(s => <Row key={s.id} nav={nav} to={{map: s.id}} icon={s.id === OTHER ? <Squares2X2Icon /> : <MapIcon />} title={s.title} meta={rowMeta(s, s.count)} />)}
      </ul> : ready && shelf && !place ? <>
        {shelf.own.length > 0 && <section className="n-section">
          <h2 className="p-section">On the map and its planning chat<span className="n-num">{shelf.own.length}</span></h2>
          {cards(shelf.own)}
        </section>}
        {shelf.places.length > 0 && <section className="n-section">
          <h2 className="p-section">{shelf.id === OTHER ? 'Whiteboards' : 'Channels'}<span className="n-num">{shelf.places.length}</span></h2>
          <ul className="n-list">{shelf.places.map(p => <Row key={p.id} nav={nav} to={{map: shelf.id, place: p.id}} icon={placeIcon(p)} title={p.title}
            meta={`${p.source ? `${SOURCE[p.source]} · ` : ''}${rowMeta(p, p.notes.length)}`} />)}</ul>
        </section>}
      </> : ready && place ? <>
        <p className="n-count">{place.source ? `${SOURCE[place.source]} · ` : ''}{countOf(place.notes.length)}, newest first</p>
        {cards(place.notes)}
      </> : null}
    </div>
  );
}
