// Dev-only harness: /wall-harness.html?theme=light|dark
// The card on the page in its three cases (wall.ts), each over a stand-in page the size of a Browser panel, the way
// the Mac app's browser shows it (a webview cannot run in a plain browser tab, so the page under it is a picture).
import './proto.css';
import '../../ui/ui.css';
import './web.css';
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {WallCard} from './WallCard';
import type {Wall} from './wall';

const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') ?? 'dark';
const CASES: {wall: Wall; url: string; label: string}[] = [
  {wall: 'frame', url: 'https://github.com/login', label: 'Website: a page that will not open in the frame'},
  {wall: 'site', url: 'https://learning.quantum.ibm.com/login', label: 'Mac app: a site that wants a sign-in'},
  {wall: 'google', url: 'https://accounts.google.com/v3/signin/identifier', label: 'Mac app: Google'},
];
function One({c}: {c: typeof CASES[number]}) {
  const [said, setSaid] = useState<string | null>(null);
  return <section style={{display: 'flex', flexDirection: 'column', gap: 6}}>
    <h2 style={{font: '600 13px/1.3 var(--sans, system-ui)', color: 'var(--muted)', margin: 0}}>{c.label}</h2>
    <div className="wb" style={{position: 'relative', height: 300, border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden'}}>
      <div className="wb-bar"><input className="wb-url" readOnly value={c.url} aria-label="Web address" /></div>
      <div style={{flex: 1, display: 'grid', placeItems: 'center', background: '#fff', color: '#333', font: '15px system-ui'}}>{said ?? 'Sign in to continue'}</div>
      {!said && <WallCard wall={c.wall} url={c.url} onAnswer={id => setSaid(`Pressed: ${id}. Remembered for ${new URL(c.url).hostname}.`)} />}
    </div>
  </section>;
}
createRoot(document.getElementById('root')!).render(<main style={{display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, padding: 20, background: 'var(--bg)', minHeight: '100vh'}}>
  {CASES.map(c => <One key={c.wall} c={c} />)}
</main>);
