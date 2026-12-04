// Dev-only harness: /draw-harness.html?data=/scripts/draw/out/<run>/<lesson>.json&theme=light|dark
// Every step of one lesson with the drawing it carries, twice: at the width of the lesson card beside the source, and at
// the width of the sketch board. Steps with no drawing say so. scripts/draw/shoot.sh screenshots it for scoring.
import '../proto.css';
import '../../../ui/ui.css';
import './lesson.css';
import {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {setTheme} from '../../../lib/theme';
import type {Point} from '../../../../convex/memory/lessons';
import {Picture} from './Picture';
import {drawingFor} from './drawings';

const q = new URLSearchParams(location.search);
setTheme(q.get('theme') === 'light' ? 'light' : 'dark');

type Lesson = {title: string; points: Point[]};
type Row = {name: string; text: string[]; card: unknown; board: unknown};
const rows = (l: Lesson): Row[] => l.points.flatMap((p, k) => [
  {name: `${k + 1} intro`, text: [p.title, ...p.intro], card: drawingFor(p, 'intro'), board: drawingFor(p, 'intro')},
  {name: `${k + 1} example`, text: [p.example.setup, ...p.example.steps.map((s, i) => `${i + 1}. ${s}`)], card: drawingFor(p, 'example'), board: drawingFor(p, 'example')},
]);

function Harness() {
  const [l, setL] = useState<Lesson | null>(null);
  useEffect(() => { void fetch(q.get('data') ?? '').then(r => r.json()).then(setL); }, []);
  if (!l) return <p>Loading</p>;
  return <main style={{padding: 24, display: 'grid', gap: 28, background: 'var(--bg)', color: 'var(--text)'}} data-ready>
    <h1 style={{margin: 0, font: '600 20px/1.3 var(--sans)'}}>{l.title}</h1>
    {rows(l).map(r => <section key={r.name} style={{display: 'grid', gridTemplateColumns: '360px 760px', gap: 28, alignItems: 'start'}}>
      <div className="p-need" style={{borderRadius: 16, borderBlockEnd: '1px solid var(--line-strong)', gap: 10, animation: 'none', maxHeight: 'none'}}>
        <p className="l-label">{r.name}</p>
        {r.text.map((t, i) => <p key={i} className={i ? 'l-p' : 'l-title'}>{t}</p>)}
        {r.card ? <Picture spec={r.card as never} label={r.name} /> : <p className="l-p" style={{color: 'var(--faint)'}}>No drawing</p>}
      </div>
      <div style={{border: '1px dashed var(--line-strong)', borderRadius: 12, padding: 16}}>
        {r.board ? <Picture spec={r.board as never} label={r.name} /> : <p className="l-p" style={{color: 'var(--faint)'}}>No drawing</p>}
      </div>
    </section>)}
  </main>;
}

createRoot(document.getElementById('root')!).render(<Harness />);
