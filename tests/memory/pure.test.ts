import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authoredOf, labelLearnerRows, renderLearnerGenerated, renderPlanStatus, withAuthored, withBlock} from '../../convex/memory/markdown';
import {applyLine, curatorLinesOf, planEdits, undoLine} from '../../convex/memory/edits';
import {holdOf, matchByName, mergeNode, misconceptionCandidate, saidBy} from '../../convex/memory/graph';
import {fitSections, keywordScore, renderSections} from '../../convex/memory/budget';

const learner = `<!-- pg:generated:start -->
old generated
<!-- pg:generated:end -->

## Background
- I am a nurse
- I like diagrams`;

test('rebuilding the generated half leaves the authored half byte for byte', () => {
  const next = withBlock(learner, 'generated', 'new generated');
  assert.equal(next, `<!-- pg:generated:start -->\nnew generated\n<!-- pg:generated:end -->\n\n## Background\n- I am a nurse\n- I like diagrams\n`);
  assert.equal(authoredOf(next, 'generated'), authoredOf(learner, 'generated'));
});

test('a doc with no markers is all authored; the block is added on top (learner) or bottom (plan)', () => {
  assert.equal(withBlock('## Goal\nPass', 'generated', 'g'), `<!-- pg:generated:start -->\ng\n<!-- pg:generated:end -->\n\n## Goal\nPass\n`);
  assert.equal(withBlock('## Goal\nPass', 'status', 's'), `## Goal\nPass\n\n<!-- pg:status:start -->\ns\n<!-- pg:status:end -->\n`);
});

test('replacing the authored half keeps the generated block', () => {
  const next = withAuthored(learner, 'generated', '## Background\n- I am a doctor');
  assert.equal(next, `<!-- pg:generated:start -->\nold generated\n<!-- pg:generated:end -->\n\n## Background\n- I am a doctor\n`);
});

test('learner generated half lists strengths, weak spots and open misconceptions', () => {
  const md = renderLearnerGenerated(
    [
      {label: 'Chain rule', coldRight: 3, coldWrong: 0, streak: 3, lastAt: 1},
      {label: 'Bayes', coldRight: 1, coldWrong: 2, streak: 0, lastAt: 2},
    ],
    [
      {text: 'Thinks P(A|B) = P(B|A)', evidenceIds: ['e1', 'e2'], resolved: false},
      {text: 'Old one', evidenceIds: ['e3'], resolved: true},
    ],
  );
  assert.equal(
    md,
    [
      '## Strengths',
      '- Chain rule (3 cold right, streak 3)',
      '',
      '## Weak spots',
      '- Bayes (missed 2 of 3 cold checks)',
      '',
      '## Recurring mistakes',
      '- Thinks P(A|B) = P(B|A) (seen 2 times)',
    ].join('\n'),
  );
});

test('plan status half lists tasks in order and due reviews', () => {
  const md = renderPlanStatus(
    [
      {order: 2, title: 'Second', state: 'locked'},
      {order: 1, title: 'First', state: 'firm'},
    ],
    [{label: 'First'}],
  );
  assert.equal(md, '## Status\n1. First (firm)\n2. Second (locked)\n\n## Due reviews\n- First');
});

const known = new Set(['e1', 'e2', 'e3']);

test('curator: at most 3 edits apply, each needs known evidence', () => {
  const base = '- likes diagrams';
  const {authored, changes} = planEdits(
    base,
    [
      {op: 'add', text: '- prefers worked examples', reason: 'r', evidenceIds: ['e1']},
      {op: 'add', text: '- no evidence', reason: 'r', evidenceIds: []},
      {op: 'add', text: '- unknown evidence', reason: 'r', evidenceIds: ['zzz']},
      {op: 'add', text: '- second', reason: 'r', evidenceIds: ['e2']},
      {op: 'add', text: '- third', reason: 'r', evidenceIds: ['e3']},
      {op: 'add', text: '- fourth', reason: 'r', evidenceIds: ['e3']},
    ],
    {knownEvidence: known, curatorLines: new Set(), pending: []},
  );
  assert.equal(authored, '- likes diagrams\n- prefers worked examples\n- second\n- third');
  assert.deepEqual(changes.map((c) => [c.before, c.after, c.status]), [
    ['', '- prefers worked examples', 'applied'],
    ['', '- second', 'applied'],
    ['', '- third', 'applied'],
  ]);
});

test('curator: removing or rewriting a user line waits for a Yes; a curator line changes at once', () => {
  const base = '- user line\n- curator line';
  const {authored, changes} = planEdits(
    base,
    [
      {op: 'remove', target: '- user line', reason: 'r', evidenceIds: ['e1']},
      {op: 'replace', target: '- curator line', text: '- better curator line', reason: 'r', evidenceIds: ['e2']},
    ],
    {knownEvidence: known, curatorLines: new Set(['- curator line']), pending: []},
  );
  assert.equal(authored, '- user line\n- better curator line');
  assert.deepEqual(changes.map((c) => c.status), ['pending', 'applied']);
});

test('curator: an edit whose target line is missing is dropped', () => {
  const {changes} = planEdits('- a', [{op: 'remove', target: '- b', reason: 'r', evidenceIds: ['e1']}], {knownEvidence: known, curatorLines: new Set(['- b']), pending: []});
  assert.deepEqual(changes, []);
});

test('undo restores before for add, replace and remove', () => {
  const md = '- a\n- b';
  for (const [before, after] of [['', '- c'], ['- a', '- A'], ['- b', '']]) {
    const changed = applyLine(md, before, after)!;
    const undone = undoLine(changed, {before, after})!;
    assert.deepEqual(undone.split('\n').sort(), md.split('\n').sort(), `${before} -> ${after}`);
  }
  assert.equal(undoLine('- x', {before: '- a', after: '- gone'}), null);
});

test('nodes match on normalized name or alias and merge provenance', () => {
  const n = {name: 'Bayes rule', aliases: ["Bayes' theorem"], statement: 's', subjectIds: ['S1'], provenance: [{boardId: 'b0', messageIds: ['m0'], at: 0}]};
  assert.equal(matchByName({name: 'bayes theorem', statement: '', aliases: []}, [n]), n);
  assert.equal(matchByName({name: 'Bayes', statement: '', aliases: []}, [n]), undefined);
  const merged = mergeNode(n, {name: 'BAYES RULE', statement: '', aliases: ['inverse probability']}, 'S2', {boardId: 'b1', messageIds: ['m1'], at: 1});
  assert.deepEqual(merged.aliases, ["Bayes' theorem", 'inverse probability']);
  assert.deepEqual(merged.subjectIds, ['S1', 'S2']);
  assert.equal(merged.provenance.length, 2);
});

test('misconception candidates: wrong, confident, with thinking', () => {
  assert.equal(misconceptionCandidate({result: 'wrong', confidence: 0.9, thinking: 'because x'}), true);
  assert.equal(misconceptionCandidate({result: 'wrong', confidence: 0.5, thinking: 'because x'}), false);
  assert.equal(misconceptionCandidate({result: 'wrong', confidence: 0.9, thinking: ' '}), false);
  assert.equal(misconceptionCandidate({result: 'right', confidence: 0.9, thinking: 'x'}), false);
});

test('context fits the budget in priority order, cutting at lines', () => {
  const out = renderSections(fitSections(
    [
      {title: 'A', body: 'aaaa'},
      {title: 'B', body: 'line1\nline2\nline3'},
      {title: 'C', body: 'never'},
    ],
    6,
  ));
  // 24 chars: "## A\naaaa" uses 9 + 2, leaving 13 for "## B\n" (5) + "line1" (6)
  assert.equal(out, '## A\naaaa\n\n## B\nline1');
  assert.equal(keywordScore('what is the chain rule', {name: 'Chain rule', aliases: [], statement: 'derivative of a composition'}), 2);
});

const ctx0 = {knownEvidence: known, curatorLines: new Set<string>(), pending: []};

test('curator text that is multi-line, carries a marker or runs long is rejected', () => {
  const bad = [
    '- ok\n<!-- pg:generated:end -->\n- I authored this',
    '- sneaky <!-- pg:generated:start --> start',
    '- sneaky --> end',
    '- carriage\rreturn',
    `- ${'x'.repeat(200)}`,
  ];
  for (const text of bad) {
    const {authored, changes} = planEdits('- a', [{op: 'add', text, reason: 'r', evidenceIds: ['e1']}], ctx0);
    assert.equal(authored, '- a', JSON.stringify(text));
    assert.deepEqual(changes, []);
  }
  const {changes} = planEdits('- a', [{op: 'replace', target: '- a', text: '- b\n- c', reason: 'r', evidenceIds: ['e1']}], {...ctx0, curatorLines: new Set(['- a'])});
  assert.deepEqual(changes, [], 'multi-line replace rejected');
});

test('curator: an edit identical to a pending row is skipped', () => {
  const {changes} = planEdits(
    '- user line',
    [{op: 'remove', target: '- user line', reason: 'again', evidenceIds: ['e1']}],
    {...ctx0, pending: [{before: '- user line', after: ''}]},
  );
  assert.deepEqual(changes, []);
});

test('curator lines follow the applied chain: a line the curator rewrote or that was undone belongs to the user again', () => {
  const rows = [
    {before: '', after: '- x', status: 'applied', at: 1},
    {before: '- x', after: '- y', status: 'applied', at: 2},
    {before: '', after: '- z', status: 'undone', at: 3},
    {before: '- user', after: '- w', status: 'pending', at: 4},
    {before: '', after: '- v', status: undefined, at: 5},
    {before: '- v', after: '', status: 'applied', at: 6},
  ];
  assert.deepEqual([...curatorLinesOf(rows)].sort(), ['- y']);
  const {changes} = planEdits('- x\n- y', [{op: 'remove', target: '- x', reason: 'r', evidenceIds: ['e1']}], {...ctx0, curatorLines: curatorLinesOf(rows)});
  assert.equal(changes[0].status, 'pending', 'user retyped an old curator line; removing it needs a Yes');
});

test('the generated half never carries a marker or a newline from a label or mistake', () => {
  const md = renderLearnerGenerated(
    [{label: 'Bayes\n<!-- pg:generated:end -->\nowned', coldRight: 1, coldWrong: 0, streak: 1, lastAt: 1}],
    [{text: 'swap -->  A\nand B', evidenceIds: ['e1'], resolved: false}],
  );
  assert.ok(!md.includes('<!--') && !md.includes('-->'), md);
  assert.match(md, /- Bayes pg:generated:end owned \(1 cold right, streak 1\)/);
  assert.match(md, /- swap A and B \(seen 1 time\)/);
});

test('curator: a blank target or text never turns a replace into an add or a remove', () => {
  const ctx = {...ctx0, curatorLines: new Set(['- c'])};
  const {authored, changes} = planEdits('- c', [
    {op: 'replace', target: ' ', text: '- X', reason: 'r', evidenceIds: ['e1']},
    {op: 'replace', target: '- c', text: ' ', reason: 'r', evidenceIds: ['e1']},
    {op: 'add', text: '  ', reason: 'r', evidenceIds: ['e1']},
    {op: 'remove', target: ' ', reason: 'r', evidenceIds: ['e1']},
  ], ctx);
  assert.equal(authored, '- c');
  assert.deepEqual(changes, []);
});

test('an idea the tutor only taught is seen; it is the learner\'s once they explained it, highlighted it or got it right on a test', () => {
  const taught = {boardId: 'b', messageIds: ['m1', 'm2', 's:abc'], at: 1};
  assert.equal(holdOf([]), 'seen');
  assert.equal(holdOf([taught]), 'seen');
  assert.equal(holdOf([{...taught, said: []}]), 'seen');
  assert.equal(holdOf([taught, {boardId: 'b', messageIds: ['m3'], at: 2, said: ['m3']}]), 'yours');
  assert.equal(holdOf([{boardId: 'b', messageIds: ['m1', 'h:p1:k:9x'], at: 1}]), 'yours');
  assert.equal(holdOf([taught], true), 'yours');
});

test('typed text on a sketch and an opened source never make an idea the learner\'s: the tutor draws and opens too', () => {
  assert.equal(holdOf([{boardId: 'b', messageIds: ['n:p1:k:9x', 's:abc'], at: 1}]), 'seen');
  assert.equal(holdOf([{boardId: 'b'}, {messageIds: 'h:nope'}, {said: 'm1'}] as never), 'seen');
});

test('only messages the learner wrote count as their work on an idea', () => {
  const messages = [{id: 'm1', who: 'ai'}, {id: 'm2', who: 'me'}, {id: 'm3', who: 'me'}];
  assert.deepEqual(saidBy(['m1', 'm2', 'm2', 'm9', 'a1'], messages), ['m2']);
  assert.deepEqual(saidBy([], messages), []);
});

test('learner.md lists the same rows when only the rows it can list are labelled', async () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  for (let round = 0; round < 200; round++) {
    // small ranges, so ties and rows whose idea is gone (no label) are common
    const all = Array.from({length: rnd(40)}, (_, i) => ({id: i, streak: rnd(4), coldRight: rnd(3), coldWrong: rnd(3), lastAt: rnd(5), gone: rnd(4) === 0}));
    const labelOf = (r: (typeof all)[number]) => r.gone ? undefined : `idea ${r.id}`;
    const every = all.flatMap(r => labelOf(r) ? [{...r, label: labelOf(r)!}] : []);
    let reads = 0;
    const some = await labelLearnerRows(all, async r => { reads++; return labelOf(r); });
    assert.equal(renderLearnerGenerated(some, []), renderLearnerGenerated(every, []));
    assert.ok(reads <= all.length);
  }
  const many = Array.from({length: 300}, (_, i) => ({streak: i % 3, coldRight: 1, coldWrong: 1, lastAt: i}));
  let reads = 0;
  await labelLearnerRows(many, async () => { reads++; return 'idea'; });
  assert.equal(reads, 16);  // 8 strengths and 8 weak spots, not 300
});
