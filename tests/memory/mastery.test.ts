import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply, comingBack, computeMastery, DAY as D, factsOf, fresh, gapDays, isFirm, localDayStart, ownedBy, reviewsDoneToday, selectDue, weightFor, type EvidenceIn, type IdeaState} from '../../convex/memory/mastery';
import {holdOf} from '../../convex/memory/graph';

const T = 1_800_000_000_000 - (1_800_000_000_000 % D);
let n = 0;
const ev = (p: Partial<EvidenceIn>): EvidenceIn => ({_id: `e${String(n++).padStart(5, '0')}`, nodeId: 'N', weight: 1, result: 'right', at: T, source: 'check', form: 'tap', ...p});
const tap = (day: number, result: EvidenceIn['result'] = 'right', p: Partial<EvidenceIn> = {}) => ev({at: T + day * D, result, ...p});
const words = (day: number, result: EvidenceIn['result'] = 'right', p: Partial<EvidenceIn> = {}) => ev({at: T + day * D, result, form: 'words', graded: 'grader', ...p});
/** one idea met at T, folded */
const fold = (rows: EvidenceIn[], met = T): IdeaState => rows.reduce(apply, fresh(met));
const r1 = (x: number) => Math.round(x * 10) / 10;
const day = (at: number) => r1((at - T) / D);

test('weights come from the source, wander boards weigh 0, and an answer of his own counts anywhere', () => {
  assert.equal(weightFor('drill'), 1);
  assert.equal(weightFor('guided'), 0.5);
  assert.equal(weightFor('guided', 'wander'), 0);
  assert.equal(weightFor('drill', 'wander'), 0);
  assert.equal(weightFor('onboarding'), 0);
  for (const s of ['check', 'sayback', 'chapter'] as const) assert.equal(weightFor(s, 'wander'), 1);
  for (const s of ['reask', 'guess', 'used', 'implicit'] as const) assert.equal(weightFor(s), 0);
});

test('the gap between rungs is on a log scale: 1, 3, 7, 21, 60 days at whole rungs', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(gapDays), [1, 3, 7, 21, 60]);
  assert.equal(r1(gapDays(0.5)), 1.7);
  assert.equal(r1(gapDays(1.5)), 4.6);
});

// ---- one case per row of learning-design-v2.md 2.2

test('a right answer made early moves less than one made late', () => {
  const early = fold([tap(0.25)]), late = fold([tap(1)]);
  assert.equal(early.rung, 0.125);
  assert.equal(late.rung, 0.5);
  assert.ok(early.rung < late.rung && early.dueAt - (T + 0.25 * D) < late.dueAt - (T + D));
});

test('typed, every point, graded by the grader: a full rung on time, and a late one may jump to the rung its gap fits, at most two up', () => {
  assert.equal(fold([words(1)]).rung, 1);
  assert.equal(fold([words(1), words(4)]).rung, 2, 'on its due date at rung 1: one more rung');
  assert.equal(fold([words(8)]).rung, 2, 'eight days late and still right: straight to the 7 day rung');
  assert.equal(fold([words(70)]).rung, 2, 'never more than two rungs in one answer');
  const s = fold([words(1)]);
  assert.deepEqual([s.typed, s.wordsRights, s.coldRight, s.last], [1, 1, 1, 'right']);
});

test('typed, some points: half strength, never past the 7 day rung, last is partial and never a miss', () => {
  const s = fold([words(1, 'partial')]);
  assert.deepEqual([s.rung, s.last, s.coldRight, s.coldWrong, s.typed, s.wordsRights], [0.5, 'partial', 0, 0, 1, 0]);
  assert.equal(comingBack(s), false);
  assert.equal(ownedBy(s), true, 'partly right in his own words is his');
  const high = apply({...fresh(T), rung: 2, lastAt: T}, words(7, 'partial'));
  assert.equal(high.rung, 2, 'held at the 7 day rung');
});

test('typed, no point: the rung halves and it is due tomorrow; stating the opposite sends it to the start', () => {
  const at3: IdeaState = {...fresh(T), rung: 3, asked: 3, lastAt: T};
  const miss = apply(at3, words(21, 'wrong'));
  assert.deepEqual([miss.rung, day(miss.dueAt), miss.last, miss.coldWrong], [1, 22, 'wrong', 1]);
  const contra = apply(at3, words(21, 'wrong', {contra: true}));
  assert.deepEqual([contra.rung, day(contra.dueAt)], [0, 22]);
});

test('"I had it": counted as right at half strength, never the typed proof', () => {
  const s = fold([words(1, 'right', {graded: 'self'})]);
  assert.deepEqual([s.rung, s.coldRight, s.wordsRights, s.typed], [0.5, 1, 0, 1]);
  const high = apply({...fresh(T), rung: 2, lastAt: T}, words(7, 'right', {graded: 'self'}));
  assert.equal(high.rung, 2);
  assert.equal(isFirm(fold([words(1, 'right', {graded: 'self'}), words(9, 'right', {graded: 'self'})])), false, 'two self-marked answers a week apart are not firm');
});

test('a tap: right is half strength and stops at the 7 day rung; wrong halves and returns tomorrow', () => {
  assert.equal(fold([tap(1)]).rung, 0.5);
  let s = fresh(T);
  for (let k = 0; k < 12; k++) s = apply(s, {...tap(0), at: s.dueAt});
  assert.equal(s.rung, 2, 'taps alone never pass the 7 day rung');
  const miss = apply({...fresh(T), rung: 2, asked: 4, lastAt: T}, tap(7, 'wrong'));
  assert.deepEqual([miss.rung, day(miss.dueAt), miss.streak], [1, 8, 0]);
});

test('"I don\'t know" is its own result: it halves like a miss and is never read as wrong', () => {
  const s = apply({...fresh(T), rung: 2, asked: 2, lastAt: T}, tap(7, 'dontknow'));
  assert.deepEqual([s.rung, s.last, day(s.dueAt), s.asked], [1, 'dontknow', 8, 3]);
  assert.equal(comingBack(s), true);
});

test('a second right answer inside 20 hours moves nothing; a miss inside 20 hours still counts', () => {
  const first = fold([tap(1)]), again = apply(first, tap(1.5));
  assert.deepEqual([again.rung, again.dueAt, again.lastAt, again.coldRight, again.asked], [first.rung, first.dueAt, first.lastAt, 1, 2]);
  const typedAgain = apply(first, words(1.5));
  assert.deepEqual([typedAgain.rung, typedAgain.wordsRights, typedAgain.typed], [first.rung, 0, 1], 'his own words still make it his, with no date moved');
  const miss = apply(first, tap(1.5, 'wrong'));
  assert.deepEqual([miss.rung, miss.last, day(miss.dueAt)], [0, 'wrong', 2.5]);
});

test('"asked another way", a slip and "I guessed or looked" are recorded and move nothing', () => {
  const base = fold([tap(1), tap(3, 'wrong')]);
  for (const [tag, result] of [['retest', 'right'], ['slip', 'wrong'], ['aided', 'right']] as const) {
    const s = apply(base, tap(5, result, {tag}));
    assert.deepEqual({...s, asked: 0, askedAt: 0}, {...base, asked: 0, askedAt: 0}, tag);
    assert.equal(s.asked, base.asked + 1);
  }
});

test('"Bad question" is the row leaving: the state is what it was before it', () => {
  const rows = [tap(1), words(4), tap(9, 'wrong')];
  assert.deepEqual(computeMastery(rows.slice(0, 2), new Map([['node:N', T]])), computeMastery([rows[0], rows[1]], new Map([['node:N', T]])));
  const [before] = computeMastery(rows.slice(0, 2), new Map([['node:N', T]])), [after] = computeMastery(rows, new Map([['node:N', T]]));
  assert.notDeepEqual(after, before);
  assert.deepEqual(computeMastery(rows.filter((r) => r !== rows[2]), new Map([['node:N', T]]))[0], before);
});

test('skip, a guess before the source, and a built test\'s warm rows change nothing and are not asked', () => {
  assert.deepEqual(computeMastery([tap(1, 'skip'), ev({source: 'guess', weight: 0, result: 'skip'}), ev({source: 'guided', weight: 0.5, form: undefined}), ev({source: 'onboarding', weight: 0, form: undefined})]), []);
});

test('asking about an idea again only ever pulls its next check in, to two days out', () => {
  const far = fold([words(1), words(4), words(11)]);
  assert.equal(day(far.dueAt), 32);
  const pulled = apply(far, ev({source: 'reask', weight: 0, result: 'skip', at: T + 12 * D}));
  assert.deepEqual([day(pulled.dueAt), pulled.rung, pulled.asked, pulled.coldRight], [14, far.rung, far.asked, far.coldRight]);
  const soon = apply(fold([tap(1)]), ev({source: 'reask', weight: 0, result: 'skip', at: T + D + 1}));
  assert.equal(soon.dueAt, fold([tap(1)]).dueAt, 'never pushed later');
  const [alone] = computeMastery([ev({source: 'reask', weight: 0, result: 'skip', at: T + 3 * D})], new Map([['node:N', T]]));
  assert.deepEqual([alone.asked, day(alone.dueAt)], [0, 1], 'a never-asked idea is already due');
});

test('shadow rows are logged and never applied: his own unasked use, and another question\'s key point', () => {
  const used = fold([ev({source: 'used', weight: 0, at: T + D})]);
  assert.deepEqual([used.rung, used.asked, used.would, used.dueAt], [0, 0, 0.5, T + D]);
  const afterMiss = apply(fold([tap(1, 'wrong')]), ev({source: 'implicit', weight: 0, at: T + 2 * D}));
  assert.equal(afterMiss.would, 0, 'nothing is even logged while the last answer was a miss');
  const rows = [tap(1), ev({source: 'used', weight: 0, at: T + 2 * D}), words(4)];
  const [on] = computeMastery(rows), [off] = computeMastery(rows.filter((r) => r.source !== 'used'));
  assert.deepEqual({...on, would: 0}, {...off, would: 0}, 'a replay with shadow rows gives the same state');
});

test('one right tap leaves an idea "seen"; his own words or two days of right answers make it "yours"', () => {
  const one = fold([tap(1)]);
  assert.equal(ownedBy(one), false);
  assert.equal(holdOf([{messageIds: ['m1']}], ownedBy(one)), 'seen');
  assert.equal(ownedBy(fold([tap(1), tap(1.2)])), false, 'twice in one sitting is still one day');
  assert.equal(holdOf([{messageIds: ['m1']}], ownedBy(fold([tap(1), tap(4)]))), 'yours');
  assert.equal(ownedBy(fold([words(0.01, 'partial')])), true);
  assert.equal(ownedBy(undefined), false);
});

test('firm is two right answers, one typed and graded, a week apart, the last one right; a miss removes it and never "yours"', () => {
  const s = fold([tap(1), words(4), tap(11)]);
  assert.equal(isFirm(s), true);
  assert.equal(factsOf(s), 'Right three times, 10 days apart');
  assert.equal(isFirm(fold([tap(1), tap(4), tap(11)])), false, 'taps alone are never firm');
  assert.equal(isFirm(fold([tap(1), words(4)])), false, 'three days is not a week');
  const missed = apply(s, tap(20, 'wrong'));
  assert.deepEqual([isFirm(missed), ownedBy(missed), comingBack(missed)], [false, true, true]);
  assert.equal(factsOf(fold([tap(1)])), 'Right once');
  assert.equal(factsOf(fold([tap(1, 'wrong')])), '');
});

test('same evidence in any order gives the same rows; a row with a node and a task makes one of each', () => {
  const list = [tap(0), tap(1, 'wrong'), tap(2, 'right', {nodeId: 'M'}), tap(3), ev({nodeId: 'N', taskId: 'A', at: T + 5 * D})];
  assert.deepEqual(computeMastery([...list].reverse()), computeMastery(list));
  assert.deepEqual(computeMastery(list).map((r) => ('nodeId' in r ? `node:${r.nodeId}` : `task:${r.taskId}`)), ['node:M', 'node:N', 'task:A']);
});

// ---- the design's simulation, replayed through the real fold (learning-design-v2.md 2.5; the picker's half is in checks.test.ts)

const MET: Record<string, number> = {A: 0, B: 0, C: 0, D: 2, E: 2, F: 2, G: 4, H: 4, I: 4, J: 9, K: 9, L: 9};
// the day log of scenario 1, row for row. t: tap, w: typed, u: used in his words, r: asked about again, i: named in another key
const LOG: [number, string][] = [
  [0, 'A u'], [1, 'A t right'], [1, 'B t right'], [1, 'C t wrong'], [2, 'D u'], [4, 'C t right'], [4, 'D t right'], [4, 'A w right'],
  [7, 'G t wrong'], [7, 'E t dontknow'], [7, 'B w right'], [7, 'D w right'], [7, 'C t right'], [9, 'B r'],
  [11, 'E t right'], [11, 'J t right'], [11, 'A t right'], [14, 'G t right'], [14, 'K t right'], [14, 'H t right'], [14, 'C w right'], [14, 'E w right'],
  [16, 'F t right'], [16, 'J w right'], [16, 'B t right'], [18, 'I t right'], [18, 'L t right'], [18, 'D t right'], [18, 'G w right'], [18, 'K w right'], [18, 'J i'],
  [21, 'H w wrong'], [21, 'F t right'], [21, 'I t right'],
];
const rowOf = ([d, line]: [number, string]): EvidenceIn => {
  const [id, kind, result] = line.split(' ');
  if (kind === 'u') return ev({nodeId: id, source: 'used', weight: 0, at: T + (d + 0.01) * D});
  if (kind === 'i') return ev({nodeId: id, source: 'implicit', weight: 0, at: T + d * D});
  if (kind === 'r') return ev({nodeId: id, source: 'reask', weight: 0, result: 'skip', at: T + d * D});
  return (kind === 'w' ? words : tap)(d, result as EvidenceIn['result'], {nodeId: id});
};
/** what the app may show: firm as facts, else seen or yours, with "coming back" beside it. said: his own words in chat */
const show = (s: IdeaState, said: boolean) => (isFirm(s) ? 'firm' : `${said || ownedBy(s) ? 'yours' : 'seen'}${comingBack(s) ? ', coming back' : ''}`);

test('scenario 1 of the design, three weeks on twelve ideas: the fold gives its table idea for idea', () => {
  const rows = computeMastery(LOG.map(rowOf), new Map(Object.entries(MET).map(([id, d]) => [`node:${id}`, T + d * D])));
  const table = rows.map((r) => [(r as {nodeId: string}).nodeId, r.asked, r.coldRight, r.wordsRights, r1(r.rung), day(r.dueAt), show(r, ['A', 'D'].includes((r as {nodeId: string}).nodeId))]);
  assert.deepEqual(table, [
    ['A', 3, 3, 1, 2, 18, 'firm'],
    ['B', 3, 3, 1, 2, 23, 'firm'],
    ['C', 4, 3, 1, 2, 21, 'firm'],
    ['D', 3, 3, 1, 2, 25, 'firm'],
    ['E', 3, 2, 1, 1.5, 18.6, 'yours'],
    ['F', 2, 2, 0, 1, 24, 'yours'],
    ['G', 3, 2, 1, 1.5, 22.6, 'yours'],
    ['H', 2, 1, 0, 0, 22, 'seen, coming back'],
    ['I', 2, 2, 0, 1, 24, 'yours'],
    ['J', 2, 2, 1, 1.5, 20.6, 'yours'],
    ['K', 2, 2, 1, 1.5, 22.6, 'yours'],
    ['L', 1, 1, 0, 0.5, 19.7, 'seen'],
  ]);
  const asked = rows.reduce((t, r) => t + r.asked, 0), right = rows.reduce((t, r) => t + r.coldRight, 0);
  assert.deepEqual([asked, right, rows.filter((r) => r.dueAt <= T + 21 * D).length], [30, 26, 5], '30 questions, 26 right, 5 due on day 21');
});

test('table 5 of the design: always right in his own words on the due date, the checks fall on days 1, 4, 11, 32, 92, 152, 212', () => {
  let s = fresh(T); const days: number[] = [];
  for (let k = 0; k < 7; k++) { const at = s.dueAt; days.push(Math.round((at - T) / D)); s = apply(s, {...words(0), at}); }
  assert.deepEqual(days, [1, 4, 11, 32, 92, 152, 212]);
});

test('table 6 of the design: a miss on the 21 day rung halves it, and three right answers bring it back', () => {
  const start: IdeaState = {...fresh(T), rung: 3, asked: 3, coldRight: 3, wordsRights: 1, typed: 1, streak: 3, rightDays: 3, lastAt: T + 40 * D, dueAt: T + 61 * D, firstRightAt: T + D, lastRightAt: T + 40 * D, last: 'right'};
  const path = (miss: EvidenceIn) => {
    let s = apply(start, miss); const out: (number | string)[] = [r1(s.rung)];
    for (let k = 0; k < 3; k++) { const at = s.dueAt; s = apply(s, {...words(0), at}); out.push(Math.round((at - T) / D), r1(s.rung)); }
    return [...out, Math.round((s.dueAt - T) / D)];
  };
  assert.deepEqual(path(tap(61, 'wrong')), [1, 62, 1.3, 66, 2.3, 76, 3.3, 106]);
  assert.deepEqual(path(words(61, 'wrong', {contra: true})), [0, 62, 1, 65, 2, 72, 3, 93]);
});

// ---- the built tests' review queue (unchanged)

const task = (p: Partial<EvidenceIn>): EvidenceIn => ev({nodeId: undefined, taskId: 'A', source: 'drill', form: undefined, ...p});

test('due checks: only due rows, oldest first, capped at 5 minus reviews done today', () => {
  const rows = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => ({taskId: id, dueAt: T - i}));
  rows.push({taskId: 'later', dueAt: T + 1});
  assert.deepEqual(selectDue(rows, T, 0).map((r) => r.taskId), ['g', 'f', 'e', 'd', 'c']);
  assert.deepEqual(selectDue(rows, T, 3).map((r) => r.taskId), ['g', 'f']);
  assert.deepEqual(selectDue(rows, T, 7), []);
});

test('reviews done today count only cold checks on items seen before today', () => {
  const dayStart = T;
  const list = [
    task({taskId: 'old', at: T - D}),
    task({taskId: 'old', at: T + 10}),
    task({taskId: 'old', at: T + 20}),
    task({taskId: 'new', at: T + 30}),
    task({taskId: 'seenGuided', at: T - D, weight: 0.5}),
    task({taskId: 'seenGuided', at: T + 40}),
  ];
  const scope = new Set(['task:old', 'task:new', 'task:seenGuided']);
  assert.equal(reviewsDoneToday(list, dayStart, scope), 2, 'each cold check on an old item is one review');
});

test('a review on a row with both a node and a task counts once', () => {
  const list = [task({taskId: 'A', nodeId: 'N', at: T - D}), task({taskId: 'A', nodeId: 'N', at: T + 10})];
  assert.equal(reviewsDoneToday(list, T, new Set(['task:A', 'node:N'])), 1);
});

test('node-only evidence counts toward its subject; other subjects do not', () => {
  const list = [task({taskId: undefined, nodeId: 'N', at: T - D}), task({taskId: undefined, nodeId: 'N', at: T + 10}), task({taskId: 'X', at: T - D}), task({taskId: 'X', at: T + 10})];
  assert.equal(reviewsDoneToday(list, T, new Set(['node:N'])), 1);
});

test('day start is local midnight in the profile timezone, UTC when unknown', () => {
  const now = Date.UTC(2026, 10, 8, 3, 0);
  assert.equal(localDayStart(now, 'America/Los_Angeles'), Date.UTC(2026, 10, 7, 8, 0), 'PST is UTC-8, so 03:00Z is still Nov 7');
  assert.equal(localDayStart(Date.UTC(2026, 2, 8, 12, 0), 'America/New_York'), Date.UTC(2026, 2, 8, 5, 0), 'DST start day: midnight was EST');
  assert.equal(localDayStart(Date.UTC(2026, 10, 8, 22, 0), 'Asia/Kolkata'), Date.UTC(2026, 10, 8, 18, 30), '22:00Z is Nov 9 03:30 IST');
  assert.equal(localDayStart(now, undefined), Date.UTC(2026, 10, 8));
  assert.equal(localDayStart(now, 'Not/AZone'), Date.UTC(2026, 10, 8));
});


test('a built test\'s cold rows run on the same fold, as taps: right is due in a day, a miss tomorrow', () => {
  const [row] = computeMastery([task({})]);
  assert.deepEqual([row.coldRight, row.streak, row.dueAt], [1, 1, T + D]);
  const [missed] = computeMastery([task({}), task({at: T + 2 * D, result: 'wrong'})]);
  assert.deepEqual([missed.coldRight, missed.coldWrong, missed.streak, missed.dueAt], [1, 1, 0, T + 3 * D]);
});
