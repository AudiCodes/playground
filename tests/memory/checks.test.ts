import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pickChecks, poolOf, standingOf, type Cand, type Idea} from '../../convex/memory/checks';
import {apply, comingBack, DAY as D, fresh, isFirm, ownedBy, type EvidenceIn, type IdeaState, type Result} from '../../convex/memory/mastery';

const NOW = 1_800_000_000_000 - (1_800_000_000_000 % D);
let seq = 0;
const answer = (s: IdeaState, at: number, form: 'tap' | 'words', result: Result): IdeaState =>
  apply(s, {_id: `e${seq++}`, nodeId: 'x', weight: 1, source: 'check', at, form, result, ...(form === 'words' && {graded: 'grader' as const})} as EvidenceIn);
/** an idea met `met` days before NOW, then answered: [days before NOW, result] */
const cand = (id: string, line: string, met: number, ...answers: [number, Result][]): Cand =>
  ({id, line, state: answers.reduce((s, [ago, r]) => answer(s, NOW - ago * D, 'tap', r), fresh(NOW - met * D))});
const ids = (p: {id: string}[]) => p.map((x) => x.id);

test('only ideas from a whiteboard he sat in, inside the scope, not retired and with something to ask from', () => {
  const idea = (id: string, boards: string[], over: Partial<Idea> = {}): Idea => ({id, name: id, statement: `${id} holds`, aliases: [], boards, hold: 'seen', at: NOW - 3 * D, ...over});
  const ideas = [idea('met', ['A']), idea('briefed', ['B']), idea('both', ['B', 'A']), idea('retired', ['A'], {retired: true}), idea('bare', ['A'], {bare: true})];
  const pool = poolOf(ideas, new Map(), new Set(['A']), {boards: 'all'});
  assert.deepEqual(pool.map((c) => [c.id, c.line]), [['met', 'A'], ['both', 'A']]);
  assert.deepEqual(poolOf(ideas, new Map([['briefed', answer(fresh(NOW - 3 * D), NOW - D, 'tap', 'wrong')]]), new Set(), {boards: 'all'}), [], 'not even one he somehow missed');
  assert.deepEqual(ids(poolOf(ideas, new Map(), new Set(['A']), {boards: 'all', words: 'both holds'})), ['both']);
  assert.deepEqual(ids(poolOf(ideas, new Map(), new Set(['A', 'B']), {boards: new Set(['B'])})), ['briefed', 'both']);
});

test('eight due and four never asked give two never-asked in five', () => {
  const pool = [...Array.from({length: 8}, (_, k) => cand(`due${k}`, `L${k % 4}`, 9, [6, 'right'])), ...Array.from({length: 4}, (_, k) => cand(`never${k}`, `N${k}`, 3))];
  const got = pickChecks(pool, NOW, 5);
  assert.equal(got.length, 5);
  assert.equal(got.filter((p) => p.why === 'never').length, 2);
  assert.equal(got.filter((p) => p.why === 'due').length, 3);
  assert.equal(pickChecks(pool, NOW, 3).filter((p) => p.why === 'never').length, 1, 'one of three');
});

test('never more than two missed in five or one in three', () => {
  const pool = [...Array.from({length: 6}, (_, k) => cand(`miss${k}`, `L${k}`, 9, [3 + k, 'wrong'])), ...Array.from({length: 6}, (_, k) => cand(`due${k}`, `M${k}`, 9, [6, 'right']))];
  const five = pickChecks(pool, NOW, 5), three = pickChecks(pool, NOW, 3);
  assert.deepEqual(ids(five.filter((p) => p.why === 'missed')).sort(), ['miss4', 'miss5'], 'the oldest misses');
  assert.equal(three.filter((p) => p.why === 'missed').length, 1);
  const oneLine = Array.from({length: 6}, (_, k) => cand(`miss${k}`, 'L', 9, [3, 'wrong']));
  assert.equal(pickChecks(oneLine, NOW, 5).length, 2, 'even when misses are all there is, the check is short, not mostly failures');
});

test('one eligible idea gives one question, and nothing gives none: a check is never padded', () => {
  assert.deepEqual(pickChecks([cand('only', 'L', 3)], NOW, 5).map((p) => [p.id, p.form]), [['only', 'tap']]);
  assert.deepEqual(pickChecks([], NOW, 5), []);
  assert.deepEqual(pickChecks([cand('today', 'L', 0.2)], NOW, 3), [], 'met today: a quick check leaves it');
  assert.deepEqual(ids(pickChecks([cand('today', 'L', 0.2)], NOW, 5, {test: true})), ['today'], '/test asks it');
});

test('an idea answered two hours ago is left out, missed or not', () => {
  const pool = [cand('missed-now', 'A', 5, [2 / 24, 'wrong']), cand('right-now', 'B', 5, [2 / 24, 'right']), cand('slip-now', 'C', 5, [3, 'right']), cand('open', 'D', 5)];
  pool[2].state = apply(pool[2].state, {_id: 'slip', nodeId: 'x', weight: 1, source: 'check', form: 'tap', result: 'wrong', tag: 'slip', at: NOW - 3_600_000});
  assert.deepEqual(ids(pickChecks(pool, NOW, 5, {test: true})), ['open']);
  assert.deepEqual(ids(pickChecks(pool, NOW + D, 5, {test: true})).sort(), ['missed-now', 'open', 'right-now', 'slip-now'], 'a day on they are back');
});

test('mixed: never two in a row from one line, at most two from a line while others have something, confused pairs kept apart', () => {
  const pool = [...Array.from({length: 4}, (_, k) => cand(`a${k}`, 'A', 9, [6, 'right'])), cand('b0', 'B', 9, [5, 'right']), cand('c0', 'C', 9, [5, 'right'])];
  const got = pickChecks(pool, NOW, 4);
  assert.equal(got.filter((p) => p.line === 'A').length, 2);
  assert.ok(got.every((p, k) => k === 0 || p.line !== got[k - 1].line));
  const five = pickChecks(pool, NOW, 5);
  assert.equal(five.length, 5, 'when the other lines run out the rest are still taken');
  const apart = pickChecks(pool, NOW, 5, {apart: [['b0', 'c0']]});
  assert.equal(apart.filter((p) => p.id === 'b0' || p.id === 'c0').length, 1);
});

test('form follows the idea\'s history: a sentence after a right tap, at most two typed in five and one in three, and the first two are taps', () => {
  const tapped = (id: string, line: string) => cand(id, line, 9, [6, 'right']);
  const pool = [tapped('t0', 'A'), tapped('t1', 'B'), tapped('t2', 'C'), cand('n0', 'D', 3), cand('n1', 'E', 3)];
  const five = pickChecks(pool, NOW, 5, {test: true});
  assert.deepEqual([five.slice(0, 2).map((p) => p.form), five.filter((p) => p.form === 'words').length], [['tap', 'tap'], 2]);
  assert.ok(five.filter((p) => p.form === 'words').every((p) => p.id.startsWith('t')), 'never-asked ideas are taps');
  assert.equal(pickChecks(pool, NOW, 3).filter((p) => p.form === 'words').length, 1);
  const allNew = Array.from({length: 5}, (_, k) => cand(`n${k}`, `L${k}`, 3));
  assert.deepEqual(pickChecks(allNew, NOW, 5, {test: true}).map((p) => p.form), ['tap', 'tap', 'words', 'tap', 'tap'], 'a /test of three or more always has one typed, third');
  assert.ok(pickChecks(allNew, NOW, 3).every((p) => p.form === 'tap'), 'a quick check on new ideas is all taps');
});

test('standingOf: missed, due, never asked and a day old, or nothing to ask yet', () => {
  assert.equal(standingOf(cand('x', 'L', 5, [2, 'wrong']).state, NOW), 'missed');
  assert.equal(standingOf(cand('x', 'L', 5, [2, 'right']).state, NOW), 'due');
  assert.equal(standingOf(cand('x', 'L', 5, [0.5, 'right']).state, NOW), null);
  assert.equal(standingOf(fresh(NOW - 2 * D), NOW), 'never');
  assert.equal(standingOf(fresh(NOW - D / 2), NOW), null);
});

// ---- the design's simulation, replayed through the real picker and fold (learning-design-v2.md 2.5)

const T = NOW;
const IDEAS: [string, string][] = [['A', 'L1'], ['B', 'L1'], ['C', 'L1'], ['D', 'L2'], ['E', 'L2'], ['F', 'L2'], ['G', 'L3'], ['H', 'L3'], ['I', 'L3'], ['J', 'L4'], ['K', 'L4'], ['L', 'L4']];
const MET: Record<string, number> = {L1: 0, L2: 2, L3: 4, L4: 9};
// what he does the nth time an idea is asked; anything not listed is right. part: half an answer when typed, right when tapped
const ANSWERS: Record<string, string[]> = {C: ['wrong'], E: ['dontknow', 'right', 'right'], G: ['wrong', 'right'], H: ['right', 'wrong'], K: ['part']};
type Day = {check?: number; test?: number; reask?: string[]};
const DAYS: Record<number, Day> = {1: {check: 3}, 4: {check: 3}, 7: {test: 5}, 9: {reask: ['B']}, 11: {check: 3}, 14: {test: 5}, 16: {check: 3}, 18: {test: 5}, 21: {check: 3}};
const SAID = new Set(['A', 'D']);  // used in his own words on days 0 and 2: "yours" by the chat, which moves nothing
const show = (id: string, s: IdeaState) => (isFirm(s) ? 'firm' : `${SAID.has(id) || ownedBy(s) ? 'yours' : 'seen'}${comingBack(s) ? ', coming back' : ''}`);

function runTwelve(days: Record<number, Day>) {
  const state: Record<string, IdeaState> = {}, times: Record<string, number> = {}, sittings: string[] = [];
  let questions = 0, right = 0, typed = 0;
  for (let day = 0; day <= 21; day++) {
    for (const [id, line] of IDEAS) if (MET[line] === day) state[id] = fresh(T + day * D);
    const d = days[day];
    if (!d) continue;
    for (const id of d.reask ?? []) state[id] = apply(state[id], {_id: `r${seq++}`, nodeId: id, weight: 0, source: 'reask', result: 'skip', at: T + day * D});
    const n = d.check ?? d.test;
    if (!n) continue;
    const qs = pickChecks(IDEAS.filter(([id]) => state[id]).map(([id, line]) => ({id, line, state: state[id]})), T + day * D, n, {test: !!d.test});
    sittings.push(qs.map((q) => q.id + (q.form === 'words' ? '*' : '')).sort().join(' '));
    for (const q of qs) {
      let a = (ANSWERS[q.id] ?? [])[times[q.id] ?? 0] ?? 'right';
      times[q.id] = (times[q.id] ?? 0) + 1;
      if (a === 'part') a = q.form === 'words' ? 'partial' : 'right';
      state[q.id] = answer(state[q.id], T + day * D, q.form, a as Result);
      questions++; if (a === 'right') right++; if (q.form === 'words') typed++;
    }
  }
  const all = Object.entries(state), shown = all.map(([id, s]) => show(id, s));
  return {state, sittings, questions, right, typed, never: all.filter(([, s]) => s.asked === 0).length, firm: shown.filter((x) => x === 'firm').length,
    yours: shown.filter((x) => x.startsWith('yours')).length, seen: shown.filter((x) => x.startsWith('seen')).length, due: all.filter(([, s]) => s.dueAt <= T + 21 * D).length};
}

test('scenario 1: the picker asks what the design\'s log asks, sitting for sitting, and the three weeks end on its totals', () => {
  const r = runTwelve(DAYS);
  assert.deepEqual(r.sittings, ['A B C', 'A* C D', 'B* C D* E G', 'A E J', 'C* E* G H K', 'B F J*', 'D G* I K* L', 'F H* I']);
  assert.deepEqual([r.questions, r.typed, r.right, r.firm, r.yours, r.seen, r.never, r.due], [30, 9, 26, 4, 6, 2, 0, 5]);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  assert.deepEqual(Object.entries(r.state).map(([id, s]) => `${id} ${s.asked} ${s.coldRight} ${s.wordsRights} ${r1(s.rung)} ${r1((s.dueAt - T) / D)} ${show(id, s)}`), [
    'A 3 3 1 2 18 firm', 'B 3 3 1 2 23 firm', 'C 4 3 1 2 21 firm', 'D 3 3 1 2 25 firm', 'E 3 2 1 1.5 18.6 yours', 'F 2 2 0 1 24 yours',
    'G 3 2 1 1.5 22.6 yours', 'H 2 1 0 0 22 seen, coming back', 'I 2 2 0 1 24 yours', 'J 2 2 1 1.5 20.6 yours', 'K 2 2 1 1.5 22.6 yours', 'L 1 1 0 0.5 19.7 seen',
  ]);
});

test('table 2, last row: a check every day gives 51 questions and 10 firm', () => {
  const every: Record<number, Day> = Object.fromEntries(Array.from({length: 21}, (_, i) => [i + 1, DAYS[i + 1]?.test ? DAYS[i + 1] : {check: 3, ...DAYS[i + 1]}]));
  const r = runTwelve(every);
  assert.deepEqual([r.questions, r.typed, r.right, r.never, r.firm, r.yours, r.seen], [51, 19, 47, 0, 10, 2, 0]);
});

function runFifty(sittingDays: number[], seats = (d: number) => (d % 7 === 0 ? 5 : 3)) {
  const ideas = Array.from({length: 50}, (_, k) => ({id: `i${k}`, line: `L${Math.floor(k / 4)}`, met: Math.floor(k / 4), state: null as IdeaState | null}));
  let q = 0;
  for (let day = 0; day <= 21; day++) {
    for (const i of ideas) if (i.met === day) i.state = fresh(T + day * D);
    if (!sittingDays.includes(day)) continue;
    const n = seats(day), met = ideas.filter((i) => i.state) as (typeof ideas[number] & {state: IdeaState})[];
    for (const p of pickChecks(met, T + day * D, n, {test: n === 5})) { const i = ideas.find((x) => x.id === p.id)!; q++; i.state = answer(i.state!, T + day * D, p.form, q % 6 === 0 ? 'wrong' : 'right'); }
  }
  const met = ideas.filter((i) => i.state).map((i) => ({...i, state: i.state!}));
  return [q, met.filter((i) => i.state.asked > 0).length, new Set(met.filter((i) => i.state.asked > 0).map((i) => i.line)).size, met.filter((i) => i.state.asked === 0).length,
    met.filter((i) => isFirm(i.state)).length, met.filter((i) => i.state.asked > 0 && i.state.dueAt <= T + 21 * D).length];
}

test('table 3: fifty ideas over 13 lines. Thirty questions reach 11 lines; only more questions reach more ideas', () => {
  // questions, ideas asked, lines asked about, never asked, firm, asked and due on day 21
  assert.deepEqual(runFifty([1, 4, 7, 11, 14, 16, 18, 21]), [30, 13, 11, 37, 7, 6]);
  const daily = Array.from({length: 21}, (_, i) => i + 1);
  assert.deepEqual(runFifty(daily), [69, 28, 13, 22, 10, 17]);
  assert.deepEqual(runFifty(daily, () => 5), [105, 46, 13, 4, 9, 33]);
});

test('table 4: forty ideas all due, he comes back on day 40, and the quick check is still three with one miss', () => {
  const forty = Array.from({length: 40}, (_, k) => ({id: `m${k}`, line: `L${k % 8}`, state: answer(fresh(T + (k % 6) * D), T + ((k % 6) + 1) * D, 'tap', k % 5 === 0 ? 'wrong' : 'right')}));
  assert.equal(forty.filter((i) => i.state.dueAt <= T + 40 * D).length, 40);
  const back = pickChecks(forty, T + 40 * D, 3);
  assert.deepEqual(back.map((b) => `${b.id} ${b.form}`).sort(), ['m0 tap', 'm12 tap', 'm6 words']);
  assert.equal(back.filter((b) => b.why === 'missed').length, 1);
});

import {saybackOrder} from '../../convex/memory/checks';

test('say it back: the idea the next line names is asked, and the line\'s other ideas stand by for a seat no fair question can be written for', () => {
  // (live: he pressed "I'll try" and got "Nothing here I can ask a fair question about yet", with two more ideas of the line unasked)
  const ideas = [{id: 'a', name: 'Qubits', aliases: []}, {id: 'b', name: 'Error correction', aliases: ['QEC']}, {id: 'c', name: 'Superposition', aliases: []}, {id: 'd', name: 'Decoherence', aliases: []}];
  assert.deepEqual(saybackOrder(['a', 'b', 'c', 'd'], ideas, 'A talk on error correction and decoders'), {ask: 'b', spares: ['a', 'c']});
  assert.deepEqual(saybackOrder(['a', 'b'], ideas), {ask: 'a', spares: ['b']});
  assert.deepEqual(saybackOrder([], ideas), null);
});

test('a check asks one thing of each idea before a second thing of any idea', () => {
  const thing = (id: string, group: string, met: number): Cand => ({...cand(id, 'A', met), group});
  const pool = [thing('a1', 'A', 5), thing('a2', 'A', 4), thing('a3', 'A', 3), thing('b1', 'B', 2), {...cand('c', 'B2', 2)}];
  assert.deepEqual(ids(pickChecks(pool, NOW, 3, {test: true})).sort(), ['a1', 'b1', 'c']);
  // with nothing else to ask, a second thing of an idea still comes
  assert.deepEqual(ids(pickChecks([thing('a1', 'A', 5), thing('a2', 'A', 4)], NOW, 2, {test: true})).sort(), ['a1', 'a2']);
});
