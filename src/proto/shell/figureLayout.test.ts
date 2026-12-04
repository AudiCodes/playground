// Every drawing form keeps its words inside the figure's width and never sets one label on another, whatever the
// writer's labels are: long ones, numbers far apart and close together.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseFigure, type Figure} from '../../../convex/memory/figures';
import {FIG_W, layoutFigure} from './lesson/figureLayout';

const measure = (t: string, size: number) => t.length * size * 0.55;
type Box = {x0: number; y0: number; x1: number; y1: number; text: string};
const textBoxes = (f: Figure): Box[] => layoutFigure(f, measure, {fontFamily: 5}).filter(s => s.type === 'text').map(s => {
  const lines = String(s.text).split('\n'), size = s.fontSize as number, w = Math.max(...lines.map(l => measure(l, size))), h = lines.length * size * 1.25;
  const x0 = s.textAlign === 'center' ? s.x - w / 2 : s.textAlign === 'right' ? s.x - w : s.x;
  return {x0, y0: s.y, x1: x0 + w, y1: s.y + h, text: String(s.text)};
});
const long = 'a label that runs on well past what fits';
const figures: unknown[] = [
  {form: 'bars', unit: '$', bars: [{label: long, value: 4000}, {label: 'Compound, 30 years', value: 17449, text: 'about $17,449'}, {label: 'none', value: 0}]},
  {form: 'count', groups: [{label: long, n: 1}, {label: '4 qubits', n: 64}]},
  {form: 'line', min: 0, max: 30, marks: [{at: 7, label: '10%: 7.2 years'}, {at: 7.5, label: '9%: 8 years'}, {at: 8, label: '8%: 9 years'}, {at: 12, label: long}, {at: 30, label: 'end'}]},
  {form: 'change', before: {label: long, value: 1000, text: '$1,000'}, after: {label: 'After 3 years', value: 1331}, by: long},
  {form: 'change', before: {label: long}, after: {label: 'Horizontal or vertical'}, by: long},
  {form: 'steps', steps: [{label: long, value: 1000}, {label: 'Year 1', value: 1100, text: '$1,100'}, {label: 'Year 2', value: 1210}]},
  {form: 'steps', steps: [{label: long}, {label: 'Measure: each qubit collapses to 0 or 1'}]},
  {form: 'grid', rows: 4, cols: 8, label: long, cells: Array.from({length: 32}, (_, i) => i.toString(2).padStart(5, '0')), on: [3]},
  {form: 'curve', x: 'years', y: 'dollars', curves: [{label: long, points: [[0, 1000], [30, 17449]]}, {label: 'Simple', points: [[0, 1000], [30, 17000]]}, {label: 'Flat', points: [[0, 1000], [30, 16900]]}]},
  // (from review: crowded three-line marks; a value with no text far too large to print; unbroken words; a long x name)
  {form: 'line', min: 0, max: 100, marks: [{at: 28, label: 'the the before collapse collapse'}, {at: 33, label: 'measure the'}, {at: 45, label: 'state rate interest'}]},
  {form: 'bars', bars: [{label: 'Atoms in a mole', value: 6.022e23}, {label: 'Atoms in a dozen', value: 12}]},
  {form: 'bars', bars: [{label: 'Compounding-interest-formula-x', value: 3}, {label: 'b', value: 4, text: 'revenue growth after'}]},
  {form: 'curve', x: 'x qubit revenue rate revenue year', y: 'dollars', curves: [{label: 'Compound 10%', points: [[0, 1000], [30, 17449]]}]},
  {form: 'table', head: ['Compounding-interest-formula-x', 'Compounding-interest-formula-y', 'Compounding-interest-formula-z', 'w'], rows: [['a', 'b', 'c', 'd']]},
  {form: 'table', head: ['How often', long], rows: [['Once a year', '$1,100'], [long, '$1,104.71']]},
];

test('every form is drawn inside its width with no label on another', () => {
  for (const raw of figures) {
    const f = parseFigure(raw);
    assert.ok(f, `parsed: ${JSON.stringify(raw).slice(0, 60)}`);
    const bs = textBoxes(f), x0 = Math.min(...bs.map(b => b.x0));
    for (const b of bs) assert.ok(b.x1 - x0 <= FIG_W + 2, `${f.form}: "${b.text}" ends at ${Math.round(b.x1 - x0)}`);
    for (const [i, a] of bs.entries()) for (const b of bs.slice(i + 1))
      assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, `${f.form}: "${a.text}" overlaps "${b.text}"`);
  }
});

test('bars are drawn to scale, however large a value is', () => {
  const bars = layoutFigure(parseFigure({form: 'bars', bars: [{label: 'mole', value: 6.022e23}, {label: 'dozen', value: 12}, {label: 'half', value: 3.011e23}]})!, measure, {fontFamily: 5}).filter(s => s.type === 'rectangle');
  assert.ok((bars[0].width as number) > 150, `the largest bar is ${bars[0].width} long`);
  assert.ok(Math.abs((bars[2].width as number) / (bars[0].width as number) - 0.5) < 0.02, 'half the value is half the length');
});

test('the writer cannot hand the layout something it cannot draw', () => {
  assert.equal(parseFigure({form: 'bars', bars: [{label: 'one', value: 3}]}), null);
  assert.equal(parseFigure({form: 'grid', rows: 20, cols: 20}), null);
  assert.equal(parseFigure({form: 'line', min: 5, max: 5, marks: [{at: 5, label: 'x'}]}), null);
  assert.equal(parseFigure({form: 'boxes', nodes: []}), null);
  assert.equal(parseFigure({form: 'line', min: -1e308, max: 1e308, marks: [{at: 0, label: 'a'}]}), null);
  assert.deepEqual(parseFigure({form: 'bars', bars: [{label: 'a', value: '$1,331'}, {label: 'b', value: 1000}]})?.form, 'bars');
});
