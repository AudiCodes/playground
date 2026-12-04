// The card a test-builder chat shows above its message box once something is saved: every source saved for this whiteboard, read from the stored
// rows (convex/gathered.ts), so it shows what was really saved whatever the tutor says. The learner removes a source or
// pastes one in here, and confirms the test here before it is written from these rows.
import {useEffect, useRef, useState} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {XMarkIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import type {SourceKind} from '../../../convex/gatherRules';
import {useAi} from '../../lib/ai';
import {DESKTOP} from './Web';
import {gatheredLine, madeFrom, mergeAsk, type BuildAsk} from './gather';
import {SetupCard} from './SetupCard';

type Build = BuildAsk & {state: 'ask' | 'writing' | 'done' | 'failed'; note?: string; made?: {id: string; title: string}};
const noSubmit = (e: React.KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); };  // the card sits inside the chat's own form

/** ask: the tutor's request to make the test (its make_test_from_sources), handed over once. start: what the card's own
 *  Make the test button opens on (the test's name and its parts, from what the learner answered). */
export function Gathered({boardId, ask, onAsked, start, offer, onNoSources}: {boardId: string; ask: BuildAsk | null; onAsked: () => void; start?: Pick<BuildAsk, 'title' | 'parts'>;
  /** rises when the app itself should offer the test (a tutor with no tools): the card opens on what is saved, and with nothing saved onNoSources is told */
  offer?: number; onNoSources?: () => void}) {
  const id = boardId as Id<'whiteboards'>;
  const sources = useQuery(api.gathered.list, {boardId: id});
  const remove = useMutation(api.gathered.remove), add = useMutation(api.gathered.add);
  const ai = useAi();
  const [build, setBuild] = useState<Build | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<{title: string; text: string; kind: SourceKind}>({title: '', text: '', kind: 'material'});
  const [err, setErr] = useState<string | null>(null);
  const touched = useRef(new Set<keyof BuildAsk>());  // what the learner changed on the card by hand: a new request from the tutor keeps it
  // a request that arrives while a test is being written is dropped: that one is left alone
  useEffect(() => {
    if (!ask) return;
    setBuild(b => (b?.state === 'writing' ? b : {...mergeAsk(b?.state === 'ask' ? b : null, ask, touched.current), state: 'ask'}));
    onAsked();
  }, [ask]);
  const close = () => { touched.current = new Set(); setBuild(null); };
  const fresh = (): Build => ({title: start?.title ?? '', goal: '', parts: start?.parts ?? 'both', mode: 'easy', state: 'ask'});
  const offered = useRef(0);
  useEffect(() => {
    if (!offer || offered.current === offer || sources === undefined) return;
    offered.current = offer;
    if (sources.length) setBuild(b => b ?? fresh()); else onNoSources?.();
  }, [offer, sources]);

  const paste = async () => {
    setErr(null);
    try { await add({boardId: id, title: draft.title, kind: draft.kind, text: draft.text}); setDraft({title: '', text: '', kind: 'material'}); setAdding(false); }
    catch (e) { setErr(e instanceof Error ? e.message.replace(/^.*Uncaught Error: /s, '').split('\n')[0] : 'That could not be saved.'); }
  };
  const go = async () => {
    if (!build || build.state !== 'ask' || !build.title.trim()) return;
    const {title, goal, parts, mode, count} = build;
    setBuild({...build, state: 'writing'});
    try {
      // the test is written from the sources this card lists now, by id: one removed elsewhere since is reported, not skipped
      const made = await ai.buildTest({boardId, title: title.trim(), ...(goal.trim() && {goal: goal.trim()}), mode, ...(parts !== 'both' && {make: parts}), ...(count && {count}), sources: list.map(s => s.id)});
      setBuild(b => b && {...b, state: 'done', made: {id: made.id, title: made.title}, note: madeFrom(made)});
    } catch (e) { setBuild(b => b && {...b, state: 'failed', note: e instanceof Error && e.message ? e.message : 'Couldn\'t make the test. Try again.'}); }
  };
  const set = (p: Partial<Build>) => setBuild(b => b && {...b, ...p});
  const edit = (p: Partial<BuildAsk>) => { for (const k of Object.keys(p)) touched.current.add(k as keyof BuildAsk); set(p); };
  const list = sources ?? [];
  // nothing saved and nothing being asked: no card. It appears with the first source the chat saves.
  // (outside the desktop app the chat has no tool to save with, so pasting is the only way in: one quiet button stays)
  if (!list.length && !build && !adding) return DESKTOP ? null : <button type="button" className="p-btn p-btn-quiet" onClick={() => setAdding(true)}>Paste material</button>;

  return (
    <div className="p-ask p-gathered">
      {/* while the test is being confirmed the list folds to its one line, so the card's choices and buttons are in view */}
      <details open={!build} key={build ? 'confirming' : 'listing'}>
        <summary><strong>Study material</strong> <span className="p-muted">{sources ? gatheredLine(list) : 'Loading'}</span></summary>
        {list.length > 0 && <ul className="p-sources">
          {list.map(s => <li key={s.id}>
            <div className="p-source">
              <span className="p-source-title">{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}{s.kind === 'paper' && <span className="p-source-mark">Old exam</span>}</span>
              <span className="p-muted" data-tip={s.cut ? 'Only the first part is used' : undefined}>{[s.site || 'Pasted text', `${s.words.toLocaleString('en-US')} words`, s.cut && 'shortened to fit'].filter(Boolean).join(' · ')}</span>
              {s.first && <span className="p-source-first">{s.first}</span>}
            </div>
            <button type="button" className="p-icon-btn" aria-label={`Remove ${s.title}`} data-tip="Remove this" onClick={() => remove({id: s.id as Id<'gathered'>})}><XMarkIcon /></button>
          </li>)}
        </ul>}
        {adding && <div className="p-source-add">
          <input value={draft.title} onChange={e => setDraft({...draft, title: e.target.value})} onKeyDown={noSubmit} placeholder="Name it, like Week 3 notes" aria-label="Name" maxLength={160} autoFocus />
          <textarea rows={4} value={draft.text} onChange={e => setDraft({...draft, text: e.target.value})} placeholder="Paste the text here" aria-label="Text" />
          <label className="p-source-kind"><input type="checkbox" checked={draft.kind === 'paper'} onChange={e => setDraft({...draft, kind: e.target.checked ? 'paper' : 'material'})} /> This is an old exam</label>
          {err && <p className="p-source-err" role="alert">{err}</p>}
          <div className="p-ask-row"><button type="button" className="p-btn p-btn-primary" disabled={!draft.title.trim() || !draft.text.trim()} onClick={paste}>Save</button><button type="button" className="p-btn" onClick={() => { setAdding(false); setErr(null); }}>Cancel</button></div>
        </div>}
        {!adding && !build && <div className="p-ask-row">
          <button type="button" className="p-btn" onClick={() => setAdding(true)}>Paste material</button>
          {list.length > 0 && <button type="button" className="p-btn" onClick={() => setBuild(fresh())}>Make the test</button>}
        </div>}
      </details>
      {build && <SetupCard id={`build-${boardId}`} state={build.state} on={build.title.trim() || 'this material'} note={build.goal || undefined}
        name={{value: build.title, set: title => edit({title}), placeholder: 'International Business midterm'}}
        parts={build.parts} mode={build.mode} onParts={parts => edit({parts})} onMode={mode => edit({mode})}
        can={!!build.title.trim() && list.length > 0} where="under this chat in the sidebar" onGo={go} onEnd={close} onBack={() => set({state: 'ask', note: undefined})} made={build.made}
        status={build.state === 'writing' ? <>Writing <strong>{build.title}</strong>. Keep working; it will show up in the sidebar.</>
          : build.state === 'done' ? <>Your test is ready: <strong>{build.made?.title}</strong>. {build.note}</> : build.note} />}
    </div>
  );
}

