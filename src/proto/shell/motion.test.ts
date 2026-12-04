// What the sidebar's folding lists and the plan under a pin do when they open, read off the stylesheet that does it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css = readFileSync(new URL('./proto.css', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const at = css.indexOf(`\n${selector}{`);
  assert.ok(at >= 0, `no rule for ${selector}`);
  return css.slice(at + selector.length + 2, css.indexOf('}', at));
};
const transitions = (body: string) => (body.match(/(?:^|;)transition:([^;]+)/)?.[1] ?? '').split(/,(?![^(]*\))/).map(t => {
  const [prop, time, ...ease] = t.trim().split(/\s+/);
  return {prop, ms: parseFloat(time), ease: ease.join(' ')};
});
const EASE_OUT = ['ease-out', 'var(--ease)'];  // --ease is cubic-bezier(.23,1,.32,1): fast at first, settling at the end

for (const box of ['.p-fold', '.p-plan-reveal', '.p-steps-reveal']) {
  test(`${box} opens by its height and opacity together, easing out over about 200ms`, () => {
    const list = transitions(rule(box));
    assert.deepEqual(list.map(t => t.prop).sort(), ['grid-template-rows', 'opacity']);
    for (const t of list) {
      assert.ok(t.ms >= 180 && t.ms <= 220, `${t.prop} takes ${t.ms}ms`);
      assert.ok(EASE_OUT.includes(t.ease), `${t.prop} eases ${t.ease}`);
    }
  });
}

test('the rows of an opening list and the steps of a plan come in one after another, 30ms apart', () => {
  assert.match(rule('.p-fold[data-open]>div>ul>li'), /transition-delay:calc\(var\(--i\) \* 30ms\)/);
  assert.match(rule('.p-plan-reveal .p-steps li'), /var\(--i\) \* 30ms/);
  assert.match(rule('.p-fold>div>ul>li:nth-child(2)'), /--i:1/);
  for (const rows of ['.p-fold>div>ul>li', '.p-plan-reveal .p-steps li']) {
    for (const t of transitions(rule(rows))) assert.ok(['opacity', 'translate'].includes(t.prop) && t.ms >= 150 && t.ms <= 220 && EASE_OUT.includes(t.ease), `${rows}: ${t.prop} ${t.ms}ms ${t.ease}`);
  }
});

test('nothing in the shell transitions every property at once', () => {
  assert.doesNotMatch(css, /transition(-property)?:\s*all\b/);
});

test('with reduced motion asked for, no transition or animation runs', () => {
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation:none!important;transition:none!important\}\}/);
});

const OPEN = 'grid-template-rows:1fr;opacity:1';

test('resting on a pin shows only its Steps row, after a real pause; the keyboard on the pin, or a press to keep it open, shows it too', () => {
  // (keyboard focus only: a press leaves focus on the Steps row, and pressing it again must still fold the plan)
  assert.doesNotMatch(css, /\.p-(plan|steps)-reveal[^{]*:focus-within/);
  assert.ok(css.includes(`.p-row-wrap:hover+.p-plan-reveal,.p-plan-reveal:hover{${OPEN}}`));
  assert.ok(css.includes(`.p-plan-reveal:is([data-open],:has(:focus-visible)),.p-row-wrap:has(:focus-visible)+.p-plan-reveal{${OPEN}}`));
  // the pause before it shows: long enough that a pointer passing over the pin on its way elsewhere opens nothing
  const wait = parseFloat(css.match(/\.p-row-wrap:hover\+\.p-plan-reveal:not\(\[data-open\]\)\{transition-delay:(\d+)ms\}/)?.[1] ?? '0');
  assert.ok(wait >= 300 && wait <= 400, `the Steps row waits ${wait}ms`);
});

test('the list of steps is a second stage: nothing about the pin opens it, only the Steps row or a press to keep it open', () => {
  const opens = [...css.matchAll(/(?:^|\}|\n)\s*([^{}@]*\.p-steps-reveal[^{}]*)\{--on:1;grid-template-rows:1fr;opacity:1\}/g)].flatMap(m => m[1].split(',').map(x => x.trim()));
  assert.deepEqual(opens.sort(), ['.p-plan-reveal[data-open] .p-steps-reveal', '.p-plan-row:focus-visible+.p-steps-reveal', '.p-plan-row:hover+.p-steps-reveal', '.p-steps-reveal:hover'].sort());
  for (const sel of opens) assert.doesNotMatch(sel, /p-row-wrap/, `${sel}: the pin's own row never opens the list`);
  // resting on the Steps row, not crossing it
  assert.match(css, /\.p-plan-reveal:not\(\[data-open\]\) \.p-plan-row:hover\+\.p-steps-reveal\{--wait:150ms;transition-delay:150ms\}/);
  // the Steps row has no movement of its own: only the steps under it slide in
  assert.doesNotMatch(css, /\.p-plan-row[^{]*\{[^}]*(translate|transform|animation)/);
  const app = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8');
  assert.match(app, /className="p-row p-plan-row"[\s\S]{0,400}<div className="p-steps-reveal"><div>\s*<ol className="p-steps"/, 'the list sits in its own fold, straight after the Steps row');
});

test("a new panel's second step: the tile travels and its options arrive one after another, each easing out, on the times the panel sets", () => {
  assert.match(rule('.p-empty[data-out] .p-tile'), /transition:transform var\(--step-travel\) var\(--ease\)/);
  assert.match(rule('.p-empty .p-tile'), /transition:transform var\(--step-back\) var\(--ease\)/);
  assert.match(rule('.p-empty[data-out] .p-step-in'), /opacity var\(--step-option\) var\(--ease\) calc\(var\(--step-wait\) \+ var\(--i,0\) \* var\(--step-stagger\)\)/);
  const board = readFileSync(new URL('./Board.tsx', import.meta.url), 'utf8');
  assert.match(board, /STEP_MS = \{travel: 280, back: 200, fade: 140, wait: 110, stagger: 40, option: 220, leave: 120\}/);
});

test('an option that does not fit wraps onto the next row with its whole name', () => {
  assert.match(rule('.p-opts'), /flex-wrap:wrap/);
  assert.match(rule('.p-opt'), /white-space:nowrap/);
  assert.match(rule('.p-opt'), /flex:none/);
});
