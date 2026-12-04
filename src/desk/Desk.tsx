import './desk.css';
import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Layout, LayoutHeader, VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Banner} from '@astryxdesign/core/Banner';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {ChatLayout, ChatMessageList, ChatMessage, ChatMessageBubble, ChatComposer} from '@astryxdesign/core/Chat';
import {ResizeHandle, useResizable} from '@astryxdesign/core/Resizable';
import {Answer, PlotAskContext} from './Answer';
import {VIEWERS} from './viewers';
import {T} from '../App';
import {RecordButton} from '../RecordButton';
import type {DeskDoc, DeskProblem, DeskState, DeskTurn, PlotAsk, ThreadItem} from './types';

type Pending = {
  question: string; selection: string | null; plot: PlotAsk | null; where: string | null; source: DeskDoc['source']; answer: string; fixing: boolean;
};

const atKey = (k: string) => `desk.at.${k}`;

// desk.py FORMATS, plus PDF.
const ACCEPT = '.pdf,.docx,.doc,.odt,.rtf,.epub,.html,.htm,.md,.markdown,.txt';

const reason = (e: unknown) =>
  e instanceof TypeError ? 'Could not reach the study server. Is it running?' : e instanceof Error ? e.message : String(e);

// /desk/ask answers in NDJSON lines: {delta} pieces as Claude writes, {fixing} when a plot or formula would not render
// and is being redone, then {turn} or {error}.
async function readAnswer(body: ReadableStream<Uint8Array>, onPiece: (piece: string) => void, onFixing: () => void): Promise<DeskTurn> {
  const reader = body.getReader();
  const text = new TextDecoder();
  let buf = '';
  for (;;) {
    const {value, done} = await reader.read();
    if (done) throw new Error('The answer was cut off. Ask again.');
    buf += text.decode(value, {stream: true});
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if ('turn' in line) return line.turn;
      if ('error' in line) throw new Error(line.error);
      if ('fixing' in line) onFixing();
      else onPiece(line.delta);
    }
  }
}

async function post(path: string, body: unknown) {
  const r = await fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({t: T, ...(body as object)})});
  const out = r.headers.get('Content-Type') === 'application/json' ? await r.json() : null;
  if (!r.ok) throw new Error(out?.error ?? `Server said ${r.status}.`);
  return out;
}

export function Desk({modeSwitch, isActive}: {modeSwitch: ReactNode; isActive: boolean}) {
  const [st, setSt] = useState<DeskState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [turns, setTurns] = useState<ThreadItem[]>([]);
  const [posing, setPosing] = useState(false);
  const [doc, setDoc] = useState<DeskDoc | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const [jump, setJump] = useState<{at: number} | null>(null);
  const [draft, setDraft] = useState('');
  const [quote, setQuote] = useState<string | null>(null);
  const [plotAsk, setPlotAsk] = useState<PlotAsk | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const split = useRef<HTMLDivElement>(null);
  const chatPane = useRef<HTMLDivElement>(null);
  const chat = useResizable({defaultSize: 440, minSize: 320, maxSize: '60%', autoSaveId: 'desk.chat', containerRef: split});

  const show = useCallback((d: DeskDoc) => {
    const saved = Number(localStorage.getItem(atKey(d.source.key)));
    setDoc(d);
    setPicking(false);
    setOpenError(null);
    setAt(saved || (d.source.kind === 'video' ? 0 : 1));
    setJump(saved ? {at: saved} : null);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/desk/state?t=${T}`, {cache: 'no-store'});
        if (!r.ok) throw new Error(`Server said ${r.status}.`);
        const s: DeskState = await r.json();
        setSt(s);
        setTurns(s.turns);
        if (s.open) post('/desk/open', {k: s.open.key}).then(show, () => undefined);  // a vanished cache just leaves the picker
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [show]);

  const onAt = useCallback((n: number) => {
    setAt(n);
    if (doc) localStorage.setItem(atKey(doc.source.key), String(n));
  }, [doc]);

  async function open(body: {ref?: string; k?: string}) {
    setOpening(true);
    setOpenError(null);
    try {
      show(await post('/desk/open', body));
    } catch (e) {
      setOpenError(reason(e));
    }
    setOpening(false);
  }

  async function upload(file: File) {
    setOpening(true);
    setOpenError(null);
    try {
      const r = await fetch(`/desk/upload?t=${T}&name=${encodeURIComponent(file.name)}`, {method: 'POST', body: file});
      const out = await r.json().catch(() => null);
      if (!r.ok) throw new Error(out?.error ?? `Server said ${r.status}.`);
      show(out);
    } catch (e) {
      setOpenError(reason(e));
    }
    setOpening(false);
  }

  async function ask(text: string) {
    const question = text.trim();
    if (!question || !doc || pending) return;
    const where = at != null ? VIEWERS[doc.source.kind].where(at, doc.segments.length) : null;
    setPending({question, selection: quote, plot: plotAsk, where, source: doc.source, answer: '', fixing: false});
    setDraft('');
    setQuote(null);
    setPlotAsk(null);
    setAskError(null);
    try {
      const r = await fetch('/desk/ask', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({t: T, k: doc.source.key, at, selection: quote, question, plot: plotAsk ?? undefined})});
      if (!r.ok || !r.body) throw new Error((await r.json().catch(() => null))?.error ?? `Server said ${r.status}.`);
      const turn = await readAnswer(r.body, piece => setPending(p => p && {...p, answer: p.answer + piece}),
        () => setPending(p => p && {...p, fixing: true}));
      setTurns(t => [...t, turn]);
    } catch (e) {
      setDraft(d => d || question);
      setQuote(q => q ?? quote);
      setPlotAsk(p => p ?? plotAsk);
      setAskError(reason(e));
    }
    setPending(null);
  }

  function goTo(turn: ThreadItem) {
    if (turn.at == null) return;
    if (doc?.source.key === turn.source.key) setJump({at: turn.at});
    else {
      localStorage.setItem(atKey(turn.source.key), String(turn.at));
      open({k: turn.source.key});
    }
  }

  async function tryOne() {
    if (!doc || posing) return;
    setPosing(true);
    setAskError(null);
    try {
      const item: DeskProblem = await post('/desk/problem', {k: doc.source.key, at});
      setTurns(t => [...t, item]);
    } catch (e) {
      setAskError(reason(e));
    }
    setPosing(false);
  }

  const focusComposer = () => chatPane.current?.querySelector<HTMLElement>('[contenteditable="true"], textarea')?.focus();

  function askAbout(text: string) {
    setQuote(text.slice(0, 4000));
    focusComposer();
  }

  const askAboutPlot = useCallback((p: PlotAsk) => {
    setPlotAsk(p);
    focusComposer();
  }, []);

  const docKey = doc?.source.key;
  // A playing video moves `at` every second; the answers (Markdown, plots) only change with the thread.
  const thread = useMemo(() => turns.map((t, i) => t.kind === 'problem'
    ? <Problem key={`${t.ts}-${i}`} item={t} current={docKey} onGo={() => goTo(t)} />
    : <Turn key={`${t.ts}-${i}`} turn={t} current={docKey} onGo={() => goTo(t)} />),
    [turns, docKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const Viewer = doc ? VIEWERS[doc.source.kind].View : null;
  const docPane = (
    <div className="desk-doc">
      {doc && !picking ? (
        <>
          <div className="desk-bar">
            <HStack gap={3} vAlign="center">
              <StackItem size="fill">
                <VStack gap={0}>
                  <Text weight="semibold" maxLines={1}>{doc.source.title}</Text>
                  <Text type="supporting" size="sm" hasTabularNumbers>
                    {at != null && VIEWERS[doc.source.kind].where(at, doc.segments.length)}
                  </Text>
                </VStack>
              </StackItem>
              <StackItem size="static">
                <HStack gap={1}>
                  <Button size="sm" variant="ghost" label={posing ? 'Writing a problem…' : 'Try one'} isDisabled={posing || Boolean(pending)}
                    tooltip="A practice problem on this part, with hints. Not graded." onClick={tryOne} />
                  <Button size="sm" variant="ghost" label="Change document" onClick={() => setPicking(true)} />
                </HStack>
              </StackItem>
            </HStack>
          </div>
          <SelectionAsk onAsk={askAbout}>
            {Viewer && <Viewer key={doc.source.key} doc={doc} at={at} onAt={onAt} jump={jump} active={isActive} />}
          </SelectionAsk>
        </>
      ) : (
        <Picker st={st} opening={opening} error={openError} onOpen={ref => open({ref})} onUpload={upload}
          onCancel={doc ? () => setPicking(false) : undefined} />
      )}
    </div>
  );

  const chatView = (
    <div ref={chatPane} className="desk-chat">
      <PlotAskContext.Provider value={askAboutPlot}>
        <ChatLayout
          density="compact"
          emptyState={
            <EmptyState title="Ask about what you are reading"
              description="Select a sentence in the document to ask about it, or ask for a summary, an explanation or a plot." />
          }
          composer={
            <ChatComposer
              value={draft}
              onChange={setDraft}
              onSubmit={ask}
              density="compact"
              isDisabled={!doc}
              placeholder={!doc ? 'Open a document first' : pending ? 'Thinking…' : 'Ask about this document'}
              status={askError ? {type: 'error', message: askError} : undefined}
              drawer={quote || plotAsk ? (
                <VStack gap={2}>
                  {plotAsk && <PlotAttached image={plotAsk.image} onClear={() => setPlotAsk(null)} />}
                  {quote && <Quote text={quote} onClear={() => setQuote(null)} />}
                </VStack>
              ) : undefined}
            />
          }>
          {turns.length || pending ? (
            <ChatMessageList density="compact">
              {thread}
              {posing && (
                <ChatMessage sender="assistant">
                  <ChatMessageBubble variant="ghost" width="100%">
                    <HStack gap={2} vAlign="center"><Spinner size="sm" /><Text type="supporting">Writing a problem on {at != null && doc ? VIEWERS[doc.source.kind].where(at, doc.segments.length).toLowerCase() : 'this part'} and checking it…</Text></HStack>
                  </ChatMessageBubble>
                </ChatMessage>
              )}
              {pending && (
                <>
                  <ChatMessage sender="user"><ChatMessageBubble><Asked question={pending.question} selection={pending.selection} plotImage={pending.plot?.image} /></ChatMessageBubble></ChatMessage>
                  <ChatMessage sender="assistant">
                    <ChatMessageBubble variant="ghost" width="100%">
                      {pending.answer ? <Answer isStreaming>{pending.answer}</Answer>
                        : <HStack gap={2} vAlign="center"><Spinner size="sm" /><Text type="supporting">Reading {pending.where ?? 'the document'}…</Text></HStack>}
                      {pending.fixing && <HStack gap={2} vAlign="center"><Spinner size="sm" /><Text type="supporting">Fixing a plot or formula that would not draw…</Text></HStack>}
                    </ChatMessageBubble>
                  </ChatMessage>
                </>
              )}
            </ChatMessageList>
          ) : null}
        </ChatLayout>
      </PlotAskContext.Provider>
    </div>
  );

  const scrawlContext = () => {
    const last = turns.at(-1);
    return {
      mode: 'desk',
      url: location.href,
      topic: T,
      source: doc?.source ?? null,
      at,
      selection: quote,
      pending: pending && {question: pending.question, answer_so_far: pending.answer.slice(-2000)},
      last: last && (last.kind === 'turn' ? {question: last.question, answer: last.answer.slice(0, 4000)} : {problem: last.problem.prompt}),
      error: loadError ?? openError ?? askError,
      viewport: `${innerWidth}x${innerHeight}`,
    };
  };

  return (
    <div className="desk-root">
      <Layout
        height="fill"
        header={
          <LayoutHeader hasDivider padding={6} paddingBlockEnd={4}>
            <HStack gap={3} vAlign="center">
              <StackItem size="fill"><Text type="supporting" weight="semibold">{st?.title ?? ' '}</Text></StackItem>
              <StackItem size="static">{modeSwitch}</StackItem>
            </HStack>
          </LayoutHeader>
        }
        content={
          loadError ? (
            <div style={{padding: 'var(--spacing-6)'}}><Banner status="error" title="The desk could not load" description={loadError} /></div>
          ) : isNarrow ? (
            <div className="desk-stack">{docPane}{chatView}</div>
          ) : (
            <div ref={split} className="desk-split">
              <div style={{width: chat.size, flex: 'none', minWidth: 0}}>{chatView}</div>
              <ResizeHandle direction="horizontal" resizable={chat.props} hasDivider label="Resize chat" />
              <div style={{flex: 1, minWidth: 0}}>{docPane}</div>
            </div>
          )
        }
      />
      {isActive && <RecordButton getContext={scrawlContext} />}
    </div>
  );
}

function Asked({question, selection, plotImage}: {question: string; selection: string | null; plotImage?: string}) {
  return (
    <VStack gap={2}>
      {plotImage && <img className="desk-asked-plot" src={plotImage} alt="The graph as they left it" />}
      {selection && <blockquote className="desk-quote"><Text size="sm" maxLines={4}>{selection}</Text></blockquote>}
      <Text textWrap="pretty">{question}</Text>
    </VStack>
  );
}

function Turn({turn, current, onGo}: {turn: DeskTurn; current?: string; onGo: () => void}) {
  const place = turn.where ?? 'start';
  return (
    <>
      <ChatMessage sender="user">
        <ChatMessageBubble metadata={
          <button type="button" className="desk-where" onClick={onGo} disabled={turn.at == null}
            title={turn.source.key === current ? `Go to ${place}` : `Open ${turn.source.title} at ${place}`}>
            {turn.source.key === current ? place : `${turn.source.title}, ${place}`}
          </button>
        }>
          <Asked question={turn.question} selection={turn.selection}
            plotImage={turn.plot && `/desk/plot?t=${T}&ts=${encodeURIComponent(turn.ts.replace(/:/g, ''))}`} />
        </ChatMessageBubble>
      </ChatMessage>
      <ChatMessage sender="assistant">
        <ChatMessageBubble variant="ghost" width="100%"><Answer>{turn.answer}</Answer></ChatMessageBubble>
      </ChatMessage>
    </>
  );
}

function PlotAttached({image, onClear}: {image: string; onClear: () => void}) {
  return (
    <div className="desk-attached">
      <HStack gap={3} vAlign="center">
        <img className="desk-plot-thumb" src={image} alt="The graph as you left it" width={96} height={64} />
        <StackItem size="fill"><Text size="sm" type="supporting">Your graph, as you left it, goes with the question.</Text></StackItem>
        <StackItem size="static"><Button size="sm" variant="ghost" label="Remove" onClick={onClear} /></StackItem>
      </HStack>
    </div>
  );
}

function Problem({item, current, onGo}: {item: DeskProblem; current?: string; onGo: () => void}) {
  const [shown, setShown] = useState(0);
  const [solved, setSolved] = useState(false);
  const p = item.problem;
  const place = item.where ?? 'start';
  return (
    <ChatMessage sender="assistant">
      <ChatMessageBubble variant="ghost" width="100%" metadata={
        <button type="button" className="desk-where" onClick={onGo} disabled={item.at == null}>
          {item.source.key === current ? `Practice, ${place}` : `Practice, ${item.source.title}, ${place}`}
        </button>
      }>
        <div className="desk-problem">
          <VStack gap={3}>
            <Text weight="semibold">Try this</Text>
            <Answer>{p.prompt}</Answer>
            {p.hints.slice(0, shown).map((h, i) => (
              <div key={i} className="desk-hint"><Text size="sm" type="supporting" weight="semibold">Hint {i + 1}</Text><Answer>{h}</Answer></div>
            ))}
            {solved && (
              <div className="desk-hint">
                <Text size="sm" type="supporting" weight="semibold">Solution</Text>
                <Answer>{p.solution}</Answer>
                <Answer>{`**Answer:** ${p.answer}`}</Answer>
              </div>
            )}
            {!solved && (
              <HStack gap={2}>
                {shown < 3 && <Button size="sm" variant="secondary" label={`Hint ${shown + 1}`} onClick={() => setShown(shown + 1)} />}
                <Button size="sm" variant="ghost" label="Show solution" onClick={() => setSolved(true)} />
              </HStack>
            )}
            {!solved && <Text size="sm" type="supporting">Type your working below to have it checked. Nothing here is graded.</Text>}
          </VStack>
        </div>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

function Quote({text, onClear}: {text: string; onClear: () => void}) {
  return (
    <div className="desk-attached">
      <HStack gap={2} vAlign="start">
        <StackItem size="fill"><blockquote className="desk-quote"><Text size="sm" maxLines={3}>{text}</Text></blockquote></StackItem>
        <StackItem size="static"><Button size="sm" variant="ghost" label="Remove" onClick={onClear} /></StackItem>
      </HStack>
    </div>
  );
}

// Rendered math reads back as its TeX once: the browser would give KaTeX's MathML and its HTML glyphs, each mangled.
function selectedText(range: Range) {
  const box = document.createElement('div');
  box.append(range.cloneContents());
  const start = range.startContainer.parentElement?.closest('.katex');
  if (start && !box.querySelector('.katex')) return `$${start.querySelector('annotation')?.textContent ?? ''}$`;
  for (const k of box.querySelectorAll('.katex')) {
    const tex = k.querySelector('annotation')?.textContent;
    k.replaceWith(tex ? (k.closest('.katex-display') ? `$$${tex}$$` : `$${tex}$`) : '');
  }
  return (box.textContent ?? '').replace(/\s+/g, ' ').trim();
}

// Wraps a viewer; when text inside it is selected, an "Ask about selection" button appears under the selection.
function SelectionAsk({children, onAsk}: {children: ReactNode; onAsk: (text: string) => void}) {
  const box = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{text: string; x: number; y: number} | null>(null);

  useEffect(() => {
    const read = () => {
      const s = window.getSelection();
      const text = s && !s.isCollapsed ? selectedText(s.getRangeAt(0)) : '';
      if (!s || s.isCollapsed || !text || !box.current?.contains(s.anchorNode)) return setSel(null);
      const r = s.getRangeAt(0).getBoundingClientRect();
      setSel({text, x: Math.min(Math.max(r.left + r.width / 2, 110), innerWidth - 110), y: Math.min(r.bottom + 8, innerHeight - 48)});
    };
    const onChange = () => {
      const s = window.getSelection();
      if (!s || s.isCollapsed || !box.current?.contains(s.anchorNode)) setSel(null);
    };
    const onScroll = () => setSel(null);
    const el = box.current!;
    el.addEventListener('mouseup', read);
    el.addEventListener('keyup', read);
    el.addEventListener('scroll', onScroll, {capture: true, passive: true});
    document.addEventListener('selectionchange', onChange);
    return () => {
      el.removeEventListener('mouseup', read);
      el.removeEventListener('keyup', read);
      el.removeEventListener('scroll', onScroll, {capture: true});
      document.removeEventListener('selectionchange', onChange);
    };
  }, []);

  return (
    <div ref={box} className="desk-viewer">
      {children}
      {sel && (
        <div className="desk-sel" style={{left: sel.x, top: sel.y}} onMouseDown={e => e.preventDefault()}>
          <Button size="sm" variant="primary" label="Ask about selection" onClick={() => { onAsk(sel.text); setSel(null); }} />
        </div>
      )}
    </div>
  );
}

function Picker({st, opening, error, onOpen, onUpload, onCancel}: {
  st: DeskState | null; opening: boolean; error: string | null; onOpen: (ref: string) => void; onUpload: (f: File) => void; onCancel?: () => void;
}) {
  const [link, setLink] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const errorBox = useRef<HTMLDivElement>(null);
  // The link field and upload sit at the bottom of a long list; the error shows at the top.
  useEffect(() => { if (error) errorBox.current?.scrollIntoView({block: 'nearest'}); }, [error]);
  return (
    <div style={{height: '100%', overflow: 'auto', padding: 'var(--spacing-6)'}}>
      <VStack gap={5} maxWidth={720}>
        <HStack gap={3} vAlign="center">
          <StackItem size="fill"><Heading level={2}>Open something to read</Heading></StackItem>
          {onCancel && <StackItem size="static"><Button size="sm" variant="ghost" label="Back to document" onClick={onCancel} /></StackItem>}
        </HStack>
        {error && <div ref={errorBox}><Banner status="error" title="That did not open" description={error} /></div>}
        {st && st.picks.length > 0 && (
          <VStack gap={2}>
            <Text type="supporting" weight="semibold">This course's sources</Text>
            {st.picks.map(p => (
              <button key={p.id} type="button" className="desk-pick" disabled={opening} onClick={() => onOpen(p.url)}>
                <Text textWrap="pretty">{p.cite}</Text>
              </button>
            ))}
          </VStack>
        )}
        <form onSubmit={e => { e.preventDefault(); if (link.trim()) onOpen(link.trim()); }}>
          <HStack gap={2} vAlign="end">
            <StackItem size="fill">
              <TextInput label="Or paste a link" description="A PDF (arXiv works), a web page or a YouTube video" value={link} onChange={setLink}
                placeholder="https://arxiv.org/abs/…" />
            </StackItem>
            <StackItem size="static">
              <Button type="submit" variant="secondary" label={opening ? 'Opening…' : 'Open'} isDisabled={opening || !link.trim()} />
            </StackItem>
          </HStack>
        </form>
        <HStack gap={3} vAlign="center">
          <Button variant="secondary" label="Upload a file" isDisabled={opening} onClick={() => file.current?.click()} />
          {opening && <HStack gap={2} vAlign="center"><Spinner size="sm" /><Text type="supporting">Downloading and reading…</Text></HStack>}
        </HStack>
        <input ref={file} type="file" accept={ACCEPT} hidden
          onChange={e => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} />
      </VStack>
    </div>
  );
}
