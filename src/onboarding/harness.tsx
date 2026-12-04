// Dev-only harness: /study/onboarding-harness.html?view=<name>&theme=light|dark&fake=1
import '../proto/shell/proto.css';
import '../ui/ui.css';
import {useRef, useState, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {AboutYou, AuthPage, ContextStep, FirstSubject, KeyStep, boardTourSteps, newWhiteboardStep} from './index';
import {AskPopup} from '../ui/Popup';
import {Dictate} from '../ui/Dictate';
import {TourView, useTour, type TourStep} from '../ui/Coachmark';

const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') ?? 'dark';
const fake = q.get('fake') === '1' || q.get('fake') === '2';
// ?rm=1 answers prefers-reduced-motion with true, to check the reduced-motion paths.
if (q.get('rm') === '1') {
  const real = matchMedia.bind(window);
  window.matchMedia = (m: string) => (m.includes('reduced-motion') ? {...real(m), matches: true, media: m, addEventListener() {}, removeEventListener() {}} as MediaQueryList : real(m));
}
// ?fake=2 also stands in for SpeechRecognition with a recognizer that hears two phrases.
if (q.get('fake') === '2') {
  const w = window as {SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown};
  w.SpeechRecognition = w.webkitSpeechRecognition = class {
    onresult: ((e: unknown) => void) | null = null; onend: (() => void) | null = null; onerror = null;
    continuous = false; interimResults = false; lang = '';
    start() {
      const said = [[{transcript: 'hello'}]];
      setTimeout(() => this.onresult?.({results: said}), 200);
      setTimeout(() => { said[0] = [{transcript: 'hello world'}]; this.onresult?.({results: said}); }, 500);
    }
    stop() { setTimeout(() => this.onend?.(), 0); }
    abort() {}
  };
}
const log = (...a: unknown[]) => { console.log('[harness]', ...a); (window as {harnessLog?: unknown[]}).harnessLog?.push(a); };
(window as {harnessLog?: unknown[]}).harnessLog = [];

// A tone whose loudness swells and drops, standing in for a voice when mic permission is unavailable.
async function fakeStream() {
  const ctx = new AudioContext();
  const osc = ctx.createOscillator(), amp = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
  osc.frequency.value = 220;
  lfo.frequency.value = 1.3;
  depth.gain.value = 0.15;
  amp.gain.value = 0.15;
  lfo.connect(depth).connect(amp.gain);
  const out = ctx.createMediaStreamDestination();
  osc.connect(amp).connect(out);
  osc.start(); lfo.start();
  const s = out.stream;
  (window as {lastStream?: MediaStream}).lastStream = s;
  s.getTracks()[0].addEventListener('ended', () => ctx.close());
  return s;
}
const dictateOpts = fake ? {getStream: fakeStream, speech: q.get('fake') === '2'} : {};

function Frame({children}: {children: ReactNode}) {
  return <div className="h-frame">{children}</div>;
}

function PopupDemo() {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(false);
  const trig = useRef<HTMLButtonElement>(null);
  return (
    <div className="h-pad">
      <button ref={trig} className="p-btn p-btn-primary" onClick={() => setOpen(true)} id="open-popup">Learn geometry</button>
      <AskPopup open={open} trigger={trig.current} title="Tell me your background so I don't have to grill you"
        body="A few lines on what you already know, typed or dictated. Takes about a minute." yes="Yes" no="Skip"
        onYes={() => { log('popup', 'yes'); setOpen(false); }} onNo={() => { log('popup', 'skip'); setOpen(false); }} />
      <div className="h-chat">
        <p className="h-msg">open a YouTube video on world models</p>
        <button className="p-btn" onClick={() => setAsk(true)} id="open-inline">Show inline ask</button>
        <AskPopup inline open={ask} title="Open “World models, explained” as a new panel?" yes="Yes" no="No"
          onYes={() => { log('inline', 'yes'); setAsk(false); }} onNo={() => { log('inline', 'no'); setAsk(false); }} />
      </div>
    </div>
  );
}

function DictateDemo() {
  const [v, setV] = useState('The caret goes here: | and the rest stays.');
  const box = useRef<HTMLTextAreaElement>(null);
  const one = useRef<HTMLInputElement>(null);
  return (
    <div className="h-pad h-col">
      <p className="p-muted">{fake ? `Fake audio source (oscillator with a 1.3 Hz swell), ${q.get('fake') === '2' ? 'fake recognizer' : 'speech off'}.` : 'Real microphone and SpeechRecognition.'}</p>
      <div className="p-composer h-dictate">
        <textarea ref={box} rows={3} value={v} onChange={e => setV(e.target.value)} aria-label="Dictation target" />
        <Dictate target={box} {...dictateOpts} />
      </div>
      <div className="h-row">
        <input ref={one} className="u-input" aria-label="Single line" defaultValue="" placeholder="Single-line input" />
        <Dictate target={one} {...dictateOpts} />
      </div>
      <div className="h-row"><span className="p-muted">Mic denied:</span><Dictate getStream={() => Promise.reject(new DOMException('denied', 'NotAllowedError'))} speech={false} /></div>
    </div>
  );
}

// A fake app shell carrying the same data-tour hooks the real sidebar and board will.
function TourDemo() {
  const [board, setBoard] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [msgs, setMsgs] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const [panels, setPanels] = useState<string[]>(['Chat']);
  const [ask, setAsk] = useState(false);
  const [events, setEvents] = useState<string[]>([]);
  const note = (s: string) => { setEvents(e => [...e, s]); log('tour', s); };
  const steps: TourStep[] = [newWhiteboardStep, ...boardTourSteps('world models', 'how prediction error drops with training')];
  const tour = useTour(steps, {
    onStep: (s, i) => { note(`step ${i + 1}: ${s.id}`); if (s.prefill) setPrompt(s.prefill); },
    onFinish: () => note('finished'),
    onSkip: (s, i) => note(`skipped at ${i + 1}: ${s.id}`),
  });
  const send = () => {
    if (!prompt) return;
    setMsgs(m => [...m, prompt]);
    if (/youtube/i.test(prompt)) setAsk(true);
    setPrompt('');
  };
  return (
    <div className="h-app">
      <aside className="p-side">
        <button className="p-new">New subject</button>
        <p className="p-group">World models</p>
        <button className="p-row" data-depth="1" data-tour="new-whiteboard" onClick={() => setBoard(true)}>+ New whiteboard</button>
        <button className="p-row" data-depth="1">Plan</button>
        <button className="p-row" data-depth="1">Tasks <span className="p-meta">building</span></button>
      </aside>
      <section className="h-main">
        {!board ? <p className="p-muted h-pad">Tasks are building…</p> : (
          <div className="h-board">
            {panels.map(p => (
              <div key={p} className="h-panel">
                <header data-tour={p === 'Chat' ? undefined : 'panel-header'} className="h-panel-head">{p}</header>
                {p === 'Chat' && <div className="h-thread">
                  {msgs.map((m, i) => <p key={i} className="h-msg">{m}</p>)}
                  <AskPopup inline open={ask} title="Open “World models in 5 minutes” as a new panel?" yes="Open" yesTour="open-panel-yes"
                    onYes={() => { setAsk(false); setPanels(x => [...x, 'YouTube']); }} onNo={() => setAsk(false)} />
                </div>}
                {p === 'Sketch' && <div className="h-canvas" data-tour="sketch-canvas">draw here</div>}
              </div>
            ))}
            <div className="h-tools p-pop-anchor">
              <button className="p-icon-btn" aria-label="Add panel" data-tour="panel-add" onClick={() => setMenu(m => !m)}>+</button>
              {menu && <div className="p-pop h-menu">
                <button className="p-menu-item" data-tour="panel-sketch" onClick={() => { setMenu(false); setPanels(x => [...x, 'Sketch']); }}>Sketch</button>
                <button className="p-menu-item" onClick={() => setMenu(false)}>Document</button>
              </div>}
            </div>
            <form className="p-composer h-composer" onSubmit={e => { e.preventDefault(); send(); }}>
              <textarea aria-label="Message" rows={1} value={prompt} onChange={e => setPrompt(e.target.value)} />
              <button className="p-send" data-tour="send" type="submit" aria-label="Send">↑</button>
            </form>
          </div>
        )}
        <pre className="h-log" id="tour-log">{events.join('\n')}</pre>
      </section>
      <TourView tour={tour} />
    </div>
  );
}

const views: Record<string, () => ReactNode> = {
  auth: () => <AuthPage onSubmit={v => log('auth', v.email, v.mode)} error={q.get('error') ? 'That password does not match this email.' : null}
    busy={q.get('busy') === '1'} googleEnabled={q.get('google') === '1'} onGoogle={() => log('google')}
    magicLinkEnabled={q.get('magic') === '1'} onMagicLink={e => log('magic', e)} linkSentTo={q.get('sent')} />,
  about: () => <AboutYou onDone={r => { log('about', r); (window as {learnerMd?: string}).learnerMd = r.learnerMd; }} onSkip={() => log('about skip')} />,
  key: () => <KeyStep onSaveKey={v => log('key', v.provider)} onOpenRouter={() => log('openrouter')} onSkip={() => log('key skip')} />,
  first: () => <FirstSubject name="Aditya" onSubmit={(g, t) => log('goal', g, t?.textContent)} />,
  context: () => <ContextStep goal="Learn world models" chips={['Linear algebra', 'Probability', 'Neural network training', 'Reinforcement learning basics']}
    onDone={r => log('context', r)} />,
  popup: () => <PopupDemo />,
  dictate: () => <DictateDemo />,
  tour: () => <TourDemo />,
};

function Harness() {
  const view = q.get('view');
  if (view && views[view]) return <Frame>{views[view]()}</Frame>;
  return (
    <main className="h-pad h-col">
      <h1>Onboarding harness</h1>
      {Object.keys(views).map(v => <a key={v} href={`?view=${v}&theme=${document.documentElement.dataset.theme}`}>{v}</a>)}
    </main>
  );
}

const css = document.createElement('style');
css.textContent = `
.h-pad{padding:32px}.h-col{display:flex;flex-direction:column;gap:16px;max-width:640px}.h-row{display:flex;gap:8px;align-items:center}
.h-frame{min-height:100dvh}.h-chat{display:flex;flex-direction:column;gap:10px;margin-top:40px;max-width:480px}
.h-msg{align-self:flex-end;padding:8px 12px;border-radius:12px;background:var(--raise)}
.h-dictate{flex-direction:column;align-items:stretch}.h-dictate .u-dictate-wrap{align-self:flex-end}
.h-app{display:flex;height:100dvh}.h-main{flex:1;display:flex;flex-direction:column;min-width:0}
.h-board{position:relative;flex:1;display:flex;gap:1px;background:var(--line);padding-bottom:80px}
.h-panel{flex:1;display:flex;flex-direction:column;background:var(--bg);min-width:0}
.h-panel-head{padding:8px 12px;border-bottom:1px solid var(--line);font-size:13px;color:var(--muted);cursor:grab;user-select:none;touch-action:none}
.h-thread{flex:1;display:flex;flex-direction:column;gap:8px;padding:16px;overflow:auto}
.h-canvas{flex:1;display:grid;place-items:center;color:var(--faint);touch-action:none}
.h-tools{position:absolute;top:6px;right:8px}.h-menu{top:calc(100% + 6px);right:0;width:180px}
.h-composer{position:absolute;left:16px;right:16px;bottom:12px}
.h-log{margin:0;padding:8px 16px;font-size:12px;color:var(--faint);border-top:1px solid var(--line);min-height:60px}
`;
document.head.append(css);
createRoot(document.getElementById('root')!).render(<Harness />);
