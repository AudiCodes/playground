// Dev-only harness: /tiles-harness.html?view=settings|tiles&theme=light|dark&desktop=1&local=1&w=760&h=420
// Mounts one piece of the shell with no account and no server, so its look can be checked:
// - settings: the Personalize page with a replayed session, and the Settings dialog open over it
// - tiles: one empty panel, the way a new panel on a whiteboard offers what it can hold (w, h: its size). Under it, what
//   the last pick came to: the panel it opens, or what is asked of the tutor and how the tutor reads it
// Run vite with VITE_CONVEX_URL set to any https address: nothing is ever fetched from it.
import './proto.css';
import '../../ui/ui.css';
import {useState} from 'react';
import {createRoot} from 'react-dom/client';

const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') ?? 'dark';

const lines = Array.from({length: 40}, (_, i) => `${i + 1}: number ${i + 1} has a sentence of its own, long enough to run across the page.`).join(' ');
const turns = [{id: 't1', ask: 'Count to forty, one short sentence each.', at: 1}, {id: 't2', ask: 'make my playground have a red mode', at: 2}];
const said: Record<string, string> = {t1: lines, t2: 'Red mode is in. Turn it on in Settings, Appearance, Red.\n\n- The sun and moon button in the sidebar switches from Red to Light, and from Light to Dark.\n- Your choice is saved in the browser like the other two.'};
// the Personalize page talks to /__personalize (local/personalize.mjs); here a finished session answers instead
const real = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes('/__personalize')) return real(input, init);
  if (url.includes('/state')) return Promise.resolve(Response.json({turns, busy: null, ready: true}));
  const turn = /turn=(\w+)/.exec(url)?.[1];
  if (turn) return Promise.resolve(new Response(`${JSON.stringify({t: said[turn]})}\n${JSON.stringify({done: true})}\n`));
  return Promise.resolve(new Response('{}', {status: 404}));
};

async function settings() {
  const [{ConvexClientProvider}, {Settings}, {Personalize}] = await Promise.all([import('../../lib/convex'), import('./Settings'), import('./Personalize')]);
  return function View() {
    const [open, setOpen] = useState(true);
    return (
      <ConvexClientProvider>
        <div className="p-app"><main className="p-main"><Personalize /></main></div>
        <button type="button" className="p-btn" style={{position: 'fixed', left: 12, bottom: 12}} onClick={() => setOpen(true)}>Settings</button>
        <Settings open={open} onClose={() => setOpen(false)} />
      </ConvexClientProvider>
    );
  };
}

async function tiles() {
  const [{ConvexClientProvider}, {Empty}, {tilesFor, forTutor}] = await Promise.all([import('../../lib/convex'), import('./Board'), import('./tiles')]);
  const size = (k: string, d: number) => Number(q.get(k)) || d;
  // desktop=1: as in the app, where a Browser panel is a real browser. local=1: as on the owner's dev server
  const offered = tilesFor({local: q.get('local') === '1', desktop: q.get('desktop') === '1'});
  return function View() {
    const [picked, setPicked] = useState<string | null>(null);
    return (
      <ConvexClientProvider><div className="p-app"><main className="p-main" style={{padding: 24}}>
        <section className="p-pane" style={{position: 'relative', width: size('w', 760), height: size('h', 420), border: '1px solid var(--line)'}}><div className="p-pane-body">
          <Empty tiles={offered} onPick={o => setPicked(`opens: ${JSON.stringify(o)}`)} onAsk={a => setPicked(`asks: ${JSON.stringify(a)}\n\nthe tutor reads:\n${forTutor(a.text, a.picking)}`)} />
        </div></section>
        <pre data-picked style={{margin: '12px 0 0', font: '12px/1.4 ui-monospace,monospace', color: 'var(--muted)', whiteSpace: 'pre-wrap', maxWidth: 760}}>{picked ?? 'nothing picked'}</pre>
      </main></div></ConvexClientProvider>
    );
  };
}

const View = await (q.get('view') === 'tiles' ? tiles() : settings());
createRoot(document.getElementById('root')!).render(<View />);
