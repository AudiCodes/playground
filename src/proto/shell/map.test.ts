import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TOOLS} from '../../../local/board-tools.mjs';
import {ideasOf, MAP_VIEW, viewMap, offerLevel, adoptName, swappedTitle, tally, stepsOf, whyOf, minsWords, CHANGE_LINE, lineMove, lineMoved, nameOwn, dropOwn, readSource, tickedOnly, projectChannelOpening, subMap, rewriteSteps, stepsWritten, stepLines, stepsUnstarted, firstStep, SET_STEPS, inFull, sideLines, learnOf, MAX, adoptChannel, waylines, isRough, lineOfSource, roughOpening, FINISH_LINE, SET_MAP, finishLine, finishedLine, ahead, leftLine, toText, asEdit, cutLines, edit, find, kindOf, linkChannel, mapLines, nodeOfBoard, rewrite, saidBy, upNext, walk, writtenLine, MAX_NODES, type LearnMap} from './map';

const ok = (r: LearnMap | {error: string}): LearnMap => { assert.ok(!('error' in r), 'error' in r ? r.error : ''); return r as LearnMap; };
const refused = (r: LearnMap | {error: string}): string => { assert.ok('error' in r, 'expected a refusal'); return (r as {error: string}).error; };
const texts = (m: LearnMap) => walk(m.nodes).map(p => `${'>'.repeat(p.depth - 1)}${p.node.text}:${p.node.state}`).join(' | ');

const OPENER = 'i want to learn quantum computing';
const heard = [OPENER, 'enough to judge startups for my mom', 'nothing really, high school physics'];
const VIDEO = 'https://www.youtube.com/watch?v=F_Riqjdh2oM', PAPER = 'https://arxiv.org/abs/2307.00523', SHORT = 'https://youtu.be/D5ciXJehyOs';
const first = {goal: 'Judge quantum startups', said: 'enough to judge startups for my mom', why: 'my mom\'s fund', nodes: [
  {text: 'What a qubit is', url: VIDEO, mins: 25, note: 'The one idea every pitch leans on'},
  {text: 'Where the field is', children: [
    {text: 'Hoefler, where speedups are real', url: PAPER, note: 'The narrow case'},
    {text: 'Which company is closest', note: 'A question to answer, not a source'},
  ]},
]};
const draft = () => ok(rewrite(undefined, first, 10, heard));

test('a first map keeps the tutor\'s outline as sent: a heading holds its lines, a source is a line with an address', () => {
  const m = draft();
  assert.equal(texts(m), 'What a qubit is:open | Where the field is:open | >Hoefler, where speedups are real:open | >Which company is closest:open');
  assert.deepEqual(walk(m.nodes).map(p => p.node.id), ['n1', 'n2', 'n3', 'n4']);
  assert.equal(m.seq, 4);
  assert.equal(kindOf(m.nodes[0]), 'video');
  assert.equal(m.nodes[0].mins, 25);
  assert.equal(m.goal, 'Judge quantum startups');
  assert.equal(m.why, 'my mom\'s fund');
  // you are here: the first source still ahead, and how many lines are left (the heading is not one)
  assert.equal(upNext(m)?.text, 'What a qubit is');
  assert.equal(ahead(m).length, 3);
});

test('a flat list of four lines is a map as good as an outline: no fixed count, no phases', () => {
  const m = ok(rewrite(undefined, {goal: 'quantum computing', said: OPENER, nodes: ['a', 'b', 'c', 'd'].map(t => ({text: t}))}, 1, heard));
  assert.equal(ahead(m).length, 4);
  assert.equal(ok(rewrite(undefined, {goal: 'quantum computing', said: OPENER, nodes: [{text: 'one line'}]}, 1, heard)).nodes.length, 1);
  assert.match(refused(rewrite(undefined, {goal: 'quantum computing', said: OPENER, nodes: []}, 1, heard)), /at least one line/);
});

test('the goal is the learner\'s: the tutor sets or changes it only by quoting words they said', () => {
  assert.match(refused(rewrite(undefined, {...first, said: undefined}, 1, heard)), /their own words/);
  assert.match(refused(rewrite(undefined, {...first, said: 'judge startups for VCs'}, 1, heard)), /their own words/);
  assert.match(refused(rewrite(undefined, {nodes: first.nodes}, 1, heard)), /needs "goal"/);
  // case, spacing and curly quotes do not matter; a word or two is too little to count as their statement
  assert.ok(saidBy('  ENOUGH to judge   startups', heard));
  assert.ok(!saidBy('i', heard));
  const m = draft();
  // the same goal needs no quote, and a rewrite that leaves it out keeps it
  assert.equal(ok(rewrite(m, {goal: 'judge quantum startups', nodes: first.nodes}, 2, [])).goal, 'judge quantum startups');
  assert.equal(ok(rewrite(m, {nodes: first.nodes}, 2, [])).goal, 'Judge quantum startups');
  assert.match(refused(rewrite(m, {goal: 'Build a quantum simulator', nodes: first.nodes}, 2, heard)), /their own words/);
});

test('the learner\'s hand edits: rename, cut, restore, finish with a verdict, move, add a line, change the goal', () => {
  let m = draft();
  m = edit(m, {op: 'rename', id: 'n1', text: '  Qubits,  3Blue1Brown '}, 20);
  assert.equal(find(m, 'n1')?.node.text, 'Qubits, 3Blue1Brown');
  assert.equal(m.at, 20);
  m = edit(m, {op: 'cut', id: 'n3'}, 21);
  assert.deepEqual(cutLines(m).map(n => n.id), ['n3']);
  assert.equal(ahead(m).length, 2);
  m = edit(m, {op: 'restore', id: 'n3'}, 22);
  assert.equal(find(m, 'n3')?.node.state, 'open');
  m = edit(m, {op: 'done', id: 'n1', verdict: 'kinda mid, a refresher'}, 23);
  assert.equal(find(m, 'n1')?.node.verdict, 'kinda mid, a refresher');
  assert.equal(upNext(m)?.id, 'n3');
  m = edit(m, {op: 'move', id: 'n4', by: -1}, 24);
  assert.deepEqual(m.nodes[1].children!.map(n => n.id), ['n4', 'n3']);
  m = edit(m, {op: 'add', text: 'Ask my mom which startups', after: 'n2'}, 25);
  assert.deepEqual(m.nodes.map(n => n.id), ['n1', 'n2', 'n5']);
  m = edit(m, {op: 'add', text: 'At the end'}, 26);
  assert.equal(m.nodes.at(-1)?.id, 'n6');
  m = edit(m, {op: 'goal', text: 'Write a one-page memo for my mom'}, 27);
  assert.equal(m.goal, 'Write a one-page memo for my mom');
  assert.deepEqual(m.was, ['Judge quantum startups']);
  // a change that no longer applies changes nothing
  for (const e of [{op: 'cut', id: 'nope'}, {op: 'restore', id: 'n1'}, {op: 'done', id: 'n1'}, {op: 'rename', id: 'n1', text: '  '}, {op: 'move', id: 'n1', by: -1}] as const)
    assert.equal(edit(m, e, 99), m);
});

test('a change from outside is read as one edit or refused', () => {
  assert.deepEqual(asEdit({op: 'done', id: 'n1', verdict: 'good'}), {op: 'done', id: 'n1', verdict: 'good'});
  assert.deepEqual(asEdit({op: 'add', text: 'x', after: 'n2'}), {op: 'add', text: 'x', after: 'n2'});
  assert.deepEqual(asEdit({op: 'move', id: 'n1', by: 2}), {op: 'move', id: 'n1', by: 2});
  for (const by of [0, 1.5, '1', 9999]) assert.equal(asEdit({op: 'move', id: 'n1', by}), null);
  assert.equal(asEdit({op: 'drop table', id: 'n1'}), null);
  assert.equal(asEdit({op: 'cut'}), null);
});

test('a line the learner cut never comes back from the tutor, under its id or as the same source', () => {
  const m = edit(draft(), {op: 'cut', id: 'n3'}, 20);
  assert.match(refused(rewrite(m, {nodes: [{id: 'n3', text: 'Hoefler', state: 'open'}]}, 30, [])), /The learner cut "Hoefler, where speedups are real"/);
  assert.match(refused(rewrite(m, {nodes: [{text: 'Hoefler again', url: 'https://arxiv.org/abs/2307.00523v2'}]}, 30, [])), /stays cut/);
  // left out, it stays, struck through, under its heading
  const kept = ok(rewrite(m, {nodes: [{id: 'n2', text: 'Where the field is', children: [{id: 'n4', text: 'Which company is closest'}]}]}, 30, []));
  assert.equal(find(kept, 'n3')?.node.state, 'cut');
  assert.equal(find(kept, 'n3')?.parent?.id, 'n2');
});

test('what the learner finished and their verdict are never lost, and only they undo a finish', () => {
  const m = edit(draft(), {op: 'done', id: 'n1', verdict: 'kinda mid'}, 20);
  // sent back as open, or with a verdict of the tutor's, it is still done with theirs
  const back = ok(rewrite(m, {nodes: [{id: 'n1', text: 'What a qubit is', state: 'open', verdict: 'great video'}]}, 30, []));
  assert.equal(find(back, 'n1')?.node.state, 'done');
  assert.equal(find(back, 'n1')?.node.verdict, 'kinda mid');
  // left out entirely, it is kept, first
  const gone = ok(rewrite(m, {nodes: [{text: 'Something new'}]}, 30, []));
  assert.equal(gone.nodes[0].id, 'n1');
  assert.equal(gone.nodes[0].verdict, 'kinda mid');
  assert.equal(edit(gone, {op: 'undone', id: 'n1'}, 31).nodes[0].state, 'open');
});

test('a line with a channel keeps its channel through a rewrite, and the tutor cannot set one', () => {
  const m = linkChannel(draft(), 'n3', 'board9', 20);
  assert.equal(nodeOfBoard(m, 'board9')?.node.id, 'n3');
  const r = ok(rewrite(m, {nodes: [{text: 'Other', boardId: 'evil'}]}, 30, []));
  assert.equal(nodeOfBoard(r, 'board9')?.node.id, 'n3');
  assert.equal(nodeOfBoard(r, 'evil'), undefined);
});

test('a counterpoint names the line it argues against and quotes the source that disagrees', () => {
  const m = draft();
  const bare = {text: 'Babbush on error correction', url: 'https://arxiv.org/abs/2011.04149', note: 'The counterpoint to Hoefler'};
  assert.match(refused(rewrite(m, {nodes: [...first.nodes, bare]}, 30, [])), /no line of it was quoted/);
  assert.match(refused(rewrite(m, {nodes: [...first.nodes, {...bare, counters: 'Hoefler', quote: 'too short'}]}, 30, [])), /no line of it was quoted/);
  const quote = 'We find that quadratic speedups will not enable quantum advantage on early generations of fault-tolerant devices.';
  const r = ok(rewrite(m, {nodes: [...first.nodes, {...bare, counters: 'Hoefler', quote}]}, 30, []));
  assert.match(mapLines(r), /argues against "Hoefler"/);
});

test('only public https links, three levels deep at most, a generous cap, and an id is never given twice', () => {
  const m = draft();
  assert.match(refused(rewrite(m, {nodes: [{text: 'Local', url: 'http://192.168.1.1/'}]}, 1, [])), /not a public https/);
  assert.match(refused(rewrite(m, {nodes: [{text: 'a', children: [{text: 'b', children: [{text: 'c', children: [{text: 'd'}]}]}]}]}, 1, [])), /3 levels deep/);
  assert.match(refused(rewrite(m, {nodes: Array.from({length: MAX_NODES + 1}, (_, i) => ({text: `line ${i}`}))}, 1, [])), /80 lines at most/);
  assert.match(refused(rewrite(m, {nodes: [{text: 'x', url: VIDEO}, {text: 'y', url: 'https://youtu.be/F_Riqjdh2oM'}]}, 1, [])), /twice/);
  // the tutor drops n4 and adds two: the new ones are n5 and n6, never n4 again
  const r = ok(rewrite(m, {nodes: [{id: 'n1', text: 'What a qubit is'}, {text: 'New A'}, {text: 'New B'}]}, 2, []));
  assert.deepEqual(walk(r.nodes).map(p => p.node.id), ['n1', 'n5', 'n6']);
  const again = edit(r, {op: 'add', text: 'By hand'}, 3);
  assert.equal(again.nodes.at(-1)?.id, 'n7');
});

// The learner changes the map by talking. Each case is the rewrite a tutor makes for one thing they say, and what the
// map must then hold whatever the tutor sends.
test('"I only have 3 hours": the budget is kept and the map is trimmed to fit, what is finished staying', () => {
  const m = edit(draft(), {op: 'done', id: 'n1'}, 20);
  const r = ok(rewrite(m, {budget: '3 hours', nodes: [{id: 'n3', text: 'Hoefler, pages 1 to 4', url: PAPER, mins: 40}]}, 30, ['i only have 3 hours']));
  assert.equal(r.budget, '3 hours');
  assert.equal(find(r, 'n1')?.node.state, 'done');
  assert.equal(ahead(r).map(n => n.text).join(), 'Hoefler, pages 1 to 4');
  assert.match(mapLines(r), /Time they have: 3 hours/);
});

test('"give me a shorter video for the first one": the long one is cut, the short one takes its place and is next', () => {
  const r = ok(rewrite(draft(), {nodes: [
    {id: 'n1', text: 'What a qubit is', url: VIDEO, state: 'cut'},
    {text: 'Qubits in two minutes', url: SHORT, mins: 2, note: 'The same idea, short'},
    ...first.nodes.slice(1)]}, 30, []));
  assert.equal(upNext(r)?.url, 'https://youtu.be/D5ciXJehyOs');
  assert.equal(upNext(r)?.mins, 2);
  assert.equal(find(r, 'n1')?.node.state, 'cut');
});

test('"skip this": the line is cut, and a later rewrite cannot slip it back', () => {
  const r = ok(rewrite(draft(), {nodes: [{id: 'n1', text: 'What a qubit is', url: VIDEO}, {id: 'n2', text: 'Where the field is', children: [{id: 'n3', text: 'Hoefler', url: PAPER, state: 'cut'}, {id: 'n4', text: 'Which company is closest'}]}]}, 30, []));
  assert.equal(find(r, 'n3')?.node.state, 'cut');
  assert.match(refused(rewrite(r, {nodes: [{text: 'Hoefler reconsidered', url: PAPER}]}, 31, [])), /stays cut/);
});

test('"why is this here": the tutor is shown each line\'s why, so it answers without a rewrite', () => {
  assert.match(mapLines(draft()), /\[n3\] "Hoefler, where speedups are real" \(paper, https:\/\/arxiv\.org\/abs\/2307\.00523\): ahead\. Why: The narrow case/);
});

test('"what next": the tutor marks the finished line done, writes the log, and the next line becomes "you are here"', () => {
  const r = ok(rewrite(draft(), {log: 'Watched the qubit video; next is Hoefler', nodes: [{id: 'n1', text: 'What a qubit is', url: VIDEO, state: 'done'}, ...first.nodes.slice(1)]}, 30, []));
  assert.equal(r.log, 'Watched the qubit video; next is Hoefler');
  assert.equal(upNext(r)?.id, 'n3');
  assert.equal(ahead(r).length, 2);
  assert.match(mapLines(r), /You are here: next is \[n3\] "Hoefler, where speedups are real", 2 lines left\.\nShown as: the Material tab\. How much to offer unasked \(never shown to them\): not judged yet\.\nLines:/);
  assert.match(writtenLine(r, false), /^Rewritten: 2 lines left; next is "Hoefler, where speedups are real"/);
});

test('"I actually want to build a simulator instead": a new goal in their words, the old one kept as history, finished work kept', () => {
  const m = edit(edit(draft(), {op: 'done', id: 'n1', verdict: 'clicked'}, 20), {op: 'cut', id: 'n4'}, 21);
  const said = 'I actually want to build a quantum circuit simulator instead';
  const r = ok(rewrite(m, {goal: 'Build a quantum circuit simulator', said: 'build a quantum circuit simulator', nodes: [{text: 'Qiskit statevector tutorial', url: 'https://docs.quantum.ibm.com/guides'}]}, 30, [...heard, said]));
  assert.equal(r.goal, 'Build a quantum circuit simulator');
  assert.deepEqual(r.was, ['Judge quantum startups']);
  assert.equal(find(r, 'n1')?.node.verdict, 'clicked');
  assert.equal(find(r, 'n4')?.node.state, 'cut');
  assert.equal(upNext(r)?.text, 'Qiskit statevector tutorial');
  assert.match(mapLines(r), /Earlier goals \(kept as history\): Judge quantum startups/);
});
test('the local session declares set_map in the same words as the hosted chat', () => {
  type Prop = {description: string; items?: {properties: Record<string, Prop>}};
  const local = (TOOLS as unknown as {name: string; description: string; inputSchema: {properties: Record<string, Prop>}}[]).find(t => t.name === SET_MAP.name)!;
  assert.equal(local.description, SET_MAP.description);
  const props = local.inputSchema.properties;
  for (const k of ['goal', 'said', 'why', 'budget', 'log', 'nodes', 'newcomer'] as const) assert.equal(props[k].description, SET_MAP[k]);
  // every level of lines carries the same field words
  let level: Record<string, Prop> | undefined = props.nodes.items!.properties;
  for (let depth = 1; level; depth++) {
    for (const [k, v] of Object.entries(level)) assert.equal(v.description, SET_MAP.node[k as keyof typeof SET_MAP.node], `${k} at depth ${depth}`);
    level = level.children?.items?.properties;
  }
});

test('a line the tutor sends back by id without its address keeps it, so a cut source is still known by its address', () => {
  const m = draft(), v = find(m, 'n1')!.node;
  assert.equal(v.url, VIDEO);
  // seen on a real turn: "shorter first video" sent the old line as {id, text, state: 'cut'} with no url
  const r = ok(rewrite(m, {nodes: [{id: 'n1', text: v.text, state: 'cut'}, {text: 'A shorter one', url: SHORT}]}, 20, heard));
  assert.equal(find(r, 'n1')!.node.url, VIDEO);
  assert.equal(find(r, 'n1')!.node.mins, v.mins);
  refused(rewrite(r, {nodes: [...r.nodes, {text: 'That talk again', url: VIDEO}]}, 30, heard));
});

test('review findings: a cut source cannot come back under another line\'s id, a finished line cannot be cut by the tutor, a counterpoint resent bare keeps its quote', () => {
  // a cut source sent under the id of an open line
  const cut = ok(edit(draft(), {op: 'cut', id: 'n1'}, 11));
  const back = refused(rewrite(cut, {nodes: [{id: 'n2', text: 'Something else', url: VIDEO}]}, 20, heard));
  assert.match(back, /cut/);
  // a finished line the tutor marks cut stays finished, with the learner's verdict
  const done = edit(draft(), {op: 'done', id: 'n1', verdict: 'mid, a refresher'}, 11);
  const r = ok(rewrite(done, {nodes: [{id: 'n1', text: 'What a qubit is', state: 'cut'}]}, 20, heard));
  assert.deepEqual([find(r, 'n1')!.node.state, find(r, 'n1')!.node.verdict], ['done', 'mid, a refresher']);
  // a counterpoint resent without counters and quote keeps them
  const q = 'Our analysis shows that quantum advantage for these problems is unlikely in practice.';
  const withC = ok(rewrite(draft(), {nodes: [...draft().nodes, {text: 'The skeptic', url: SHORT, counters: 'What a qubit is', quote: q}]}, 20, heard));
  const id = walk(withC.nodes).find(p => p.node.text === 'The skeptic')!.node.id;
  const again = ok(rewrite(withC, {nodes: [...withC.nodes.map(n => n.id === id ? {id, text: 'The skeptic'} : n)]}, 30, heard));
  assert.equal(find(again, id)!.node.quote, q);
});

test('a goal is only taken as said when the quote is more than a stray word', () => {
  assert.equal(saidBy('the', ['i want the thing']), false);
  assert.equal(saidBy('build a simulator', ['actually i want to build a simulator instead']), true);
});

test('the Next row adds up the minutes ahead only as far as they are known, and never shows a wrong total', () => {
  const at = (mins: (number | undefined)[]) => ({goal: 'g', seq: mins.length, at: 1, nodes: mins.map((m, i) => ({id: `n${i + 1}`, text: `line ${i + 1}`, state: 'open' as const, ...(m && {mins: m})}))});
  assert.equal(leftLine(at([25, 20, 18, 7])), '4 left · about 70 min');
  assert.equal(leftLine(at([25, 20, 18, undefined])), '4 left · about 65 min for 3 of them');
  assert.equal(leftLine(at([25, undefined, undefined, undefined])), '4 left');
  assert.equal(leftLine(at([undefined])), '1 left');
  assert.equal(leftLine(at([90, 45])), '2 left · about 2 h 15 min');
  assert.equal(leftLine(at([3, 4])), '2 left · about 7 min');
  // what is finished or cut is not ahead, and a heading counts by the lines under it
  const m = draft();
  assert.equal(leftLine(m), '3 left');
  const done = edit(m, {op: 'done', id: 'n1'}, 2);
  assert.equal(leftLine(done), '2 left');
  assert.equal(leftLine({...m, nodes: m.nodes.map(n => ({...n, state: 'done' as const}))}), '');
});

test('the map copies as plain text: the goal, what is done with the learner\'s verdicts, and what is next, without cut lines', () => {
  let m = draft();
  m = edit(m, {op: 'done', id: 'n1', verdict: 'kinda mid, the Bloch sphere part helped'}, 2);
  m = edit(m, {op: 'cut', id: 'n4'}, 3);
  m = {...m, log: 'Watched the qubit video; next is Hoefler'};
  assert.equal(toText(m), [
    '# Judge quantum startups', 'my mom\'s fund',
    `## Done\n- What a qubit is (Video, 25 min) ${VIDEO}\n  You said: "kinda mid, the Bloch sphere part helped"`,
    `## Next\n- Hoefler, where speedups are real (Paper) ${PAPER}`,
    'Last sitting: Watched the qubit video; next is Hoefler',
  ].join('\n\n') + '\n');
  assert.doesNotMatch(toText(m), /Which company is closest/);
  assert.match(toText({...m, nodes: m.nodes.map(n => ({...n, state: 'done' as const, children: undefined}))}), /## Next\nNothing left on the map\./);
});

test('"done" in a channel finishes its own line with the learner\'s verdict and writes the log, and only its own', () => {
  let m = linkChannel(draft(), 'n1', 'chan1', 2);
  m = linkChannel(m, 'n4', 'chan4', 3);
  const r = finishLine(m, 'chan1', '  kinda mid,\n the Bloch sphere part helped ', 4);
  assert.ok(!('error' in r));
  const {map, node} = r as {map: LearnMap; node: {state: string; verdict?: string}};
  assert.equal(node.state, 'done');
  assert.equal(node.verdict, 'kinda mid, the Bloch sphere part helped');
  assert.equal(map.log, 'Finished "What a qubit is": "kinda mid, the Bloch sphere part helped"');
  assert.equal(map.at, 4);
  assert.match(finishedLine(map, find(map, 'n1')!.node), /^Marked "What a qubit is" done on the learner's map, with their words "kinda mid, the Bloch sphere part helped"\. Next on the map is "Hoefler, where speedups are real"\./);
  // a channel of no line, or of another map, finishes nothing
  assert.match((finishLine(m, 'elsewhere', 'x', 5) as {error: string}).error, /not opened for a line of the map/);
  // a cut line cannot be finished from its channel
  assert.match((finishLine(edit(m, {op: 'cut', id: 'n4'}, 5), 'chan4', undefined, 6) as {error: string}).error, /cut "Which company is closest"/);
  // done again: the verdict is kept unless a new one is given
  const again = finishLine({...map, log: 'a later sitting'}, 'chan1', undefined, 7) as {map: LearnMap};
  assert.equal(again.map.log, 'a later sitting');
  assert.equal(find(again.map, 'n1')!.node.verdict, 'kinda mid, the Bloch sphere part helped');
  assert.equal(find((finishLine(map, 'chan1', 'actually great', 8) as {map: LearnMap}).map, 'n1')!.node.verdict, 'actually great');
  // the log is the app's and the tutor's: the learner's screen cannot send one
  assert.equal(asEdit({op: 'log', text: 'x'}), null);
});

test('the local finish_line tool carries the same words as the hosted one', () => {
  type Prop = {description: string};
  const local = (TOOLS as unknown as {name: string; description: string; inputSchema: {properties: Record<string, Prop>}}[]).find(t => t.name === FINISH_LINE.name)!;
  assert.equal(local.description, FINISH_LINE.description);
  assert.equal(local.inputSchema.properties.verdict.description, FINISH_LINE.verdict);
});

test('a long line is kept whole up to its limit, and past it cut at a word with an ellipsis', async () => {
  const {words, MAX, rewrite} = await import('./map');
  const long = 'Train a small world model on random play with actions, then learn a controller inside its dream using CMA-ES or simple policy gradient methods';
  assert.equal(words(long, MAX.text), long);
  const twice = `${long} ${long}`, cut = words(twice, MAX.text), kept = cut.slice(0, -1);
  assert.ok(cut.length <= MAX.text && cut.endsWith('…'), cut);
  assert.ok(twice.startsWith(kept) && twice[kept.length] === ' ', `cut mid-word: ${cut}`);
  const m = rewrite(undefined, {goal: 'Pong in a dream', said: 'i want pong in a dream', nodes: [{text: long}]}, 1, ['i want pong in a dream']);
  assert.ok(!('error' in m) && m.nodes[0].text === long);
});

test('a counterpoint stops arguing once the learner cuts the line it argued against', async () => {
  const {countering} = await import('./map');
  const pi = {id: 'n1', text: 'Physical Intelligence π0.7 paper', url: 'https://arxiv.org/abs/2410.24164', state: 'open' as const};
  const red = {id: 'n2', text: 'Red Teaming robot foundation models', state: 'open' as const, counters: 'Physical Intelligence π0.7 paper (the 40-minute one)', quote: 'we find that these policies fail under small shifts in the scene'};
  const m: LearnMap = {goal: 'Judge robotics startups', nodes: [pi, red], seq: 2, at: 1};
  assert.equal(countering(m, red), true);
  assert.match(mapLines(m), /\(argues against "Physical Intelligence π0\.7 paper \(the 40-minute one\)"\)/);
  const cut = edit(m, {op: 'cut', id: 'n1'}, 2);
  assert.equal(countering(cut, red), false);
  assert.match(mapLines(cut), /it argued against "Physical Intelligence[^"]*", which the learner cut: do not call it a counterpoint/);
  assert.equal(countering({...m, nodes: [red]}, red), true);  // a line it names that is not on the map at all: left as the tutor wrote it
});

test('a short topic the learner typed is their words: "crispr", then "idk", then "skip" still gets a map', () => {
  const said = ['skip', 'idk', 'crispr'];
  const m = ok(rewrite(undefined, {goal: 'Understand CRISPR', said: 'crispr', nodes: [{text: 'What CRISPR does, in 6 minutes'}]}, 1, said));
  assert.equal(m.goal, 'Understand CRISPR');
  assert.ok(saidBy('AI', ['AI']), 'a two-letter topic sent on its own counts');
  assert.ok(saidBy('fusion', ['fusion.']));
  assert.ok(!saidBy('crispr', ['i like crispr a lot']), 'a short phrase inside a longer message is too little to count');
  const why = refused(rewrite(undefined, {goal: 'Understand CRISPR', nodes: [{text: 'x'}]}, 1, said));
  assert.doesNotMatch(why, /\bapp\b/i);
  assert.match(why, /topic|field/i, 'the refusal says what to do when they stated no goal');
});

test('a line finished on a source swapped in from its channel follows that source, and the old one stays as cut', () => {
  const m = linkChannel(draft(), 'n3', 'chan3', 2);  // n3: the Hoefler paper
  const used = {url: SHORT, title: 'Science Channel, quantum speedups in 11 minutes', mins: 11};
  const r = finishLine(m, 'chan3', 'watched the short one instead', 4, used) as {map: LearnMap; node: {text: string; url?: string; mins?: number; state: string}};
  assert.equal(r.node.state, 'done');
  assert.equal(r.node.url, SHORT);
  assert.equal(r.node.text, used.title);
  assert.equal(r.node.mins, 11);
  const cut = cutLines(r.map);
  assert.deepEqual(cut.map(n => [n.text, n.url]), [['Hoefler, where speedups are real', PAPER]]);
  assert.match(toText(r.map), /Science Channel, quantum speedups in 11 minutes \(Video, 11 min\)/);
  // a rewrite cannot bring the old paper back under its channel's line
  assert.match(refused(rewrite(r.map, {nodes: [...r.map.nodes, {text: 'Hoefler again', url: PAPER}]}, 5, [])), /cut/);
  // the same source used: nothing swapped
  const same = finishLine(m, 'chan3', undefined, 4, {url: PAPER, title: 'x'}) as {map: LearnMap};
  assert.equal(cutLines(same.map).length, 0);
  assert.equal(find(same.map, 'n3')!.node.text, 'Hoefler, where speedups are real');
  // the source swapped in is already another open line: that line is marked done and this one cut, never a second copy
  const other = draft().nodes.flatMap(n => [n, ...(n.children ?? [])]).find(n => n.id !== 'n3' && n.url && n.state === 'open')!;
  const twin = finishLine(m, 'chan3', 'the short one was good', 4, {url: other.url!, title: 'x'}) as {map: LearnMap; node: {id: string; state: string; verdict?: string}};
  assert.equal(twin.node.id, other.id);
  assert.equal(twin.node.state, 'done');
  assert.equal(twin.node.verdict, 'the short one was good');
  assert.equal(find(twin.map, 'n3')!.node.state, 'cut');
  assert.match(find(twin.map, 'n3')!.node.note!, /^The app swapped it for "/);
  assert.equal(walk(twin.map.nodes).filter(p => p.node.url === other.url).length, 1);
  // the channel moved to the twin: a second finish_line lands there, and the cut line holds no channel
  assert.equal(find(twin.map, 'n3')!.node.boardId, undefined);
  const again = finishLine(twin.map, 'chan3', 'still good', 5, {url: other.url!}) as {node: {id: string; verdict?: string}};
  assert.equal(again.node.id, other.id);
  assert.equal(again.node.verdict, 'still good');
  // a done twin counts too
  const doneTwin = edit(m, {op: 'done', id: other.id}, 4);
  const d = finishLine(doneTwin, 'chan3', undefined, 5, {url: other.url!}) as {map: LearnMap; node: {id: string}};
  assert.equal(d.node.id, other.id);
  assert.equal(walk(d.map.nodes).filter(p => p.node.url === other.url).length, 1);
  // a source the learner cut is never brought back by a swap
  const cutOther = edit(m, {op: 'cut', id: other.id}, 4);
  const c = finishLine(cutOther, 'chan3', undefined, 5, {url: other.url!}) as {map: LearnMap; node: {id: string; url?: string}};
  assert.equal(c.node.id, 'n3');
  assert.equal(c.node.url, PAPER);
});

test('a newcomer\'s first two lines ahead are short sources with known minutes; a long paper may come later as its part', () => {
  const said = ['black holes', 'idk just understand it i guess'];
  const base = {goal: 'Understand black holes', said: 'black holes', newcomer: true};
  const why = refused(rewrite(undefined, {...base, nodes: [{text: 'Kurzgesagt, black holes', url: VIDEO, mins: 6}, {text: 'Luminet, a 33-page introduction', url: PAPER}]}, 1, said));
  assert.match(why, /"Luminet, a 33-page introduction" has no known length/);
  assert.match(refused(rewrite(undefined, {...base, nodes: [{text: 'A 25-minute lecture', url: VIDEO, mins: 25}, {text: 'x', url: SHORT, mins: 5}]}, 1, said)), /takes 25 minutes/);
  assert.match(refused(rewrite(undefined, {...base, nodes: [{text: 'Which question matters most?'}, {text: 'x', url: SHORT, mins: 5}]}, 1, said)), /has no source/);
  const m = ok(rewrite(undefined, {...base, nodes: [{text: 'Kurzgesagt, black holes', url: VIDEO, mins: 6}, {text: 'Luminet: read the abstract and figure 1', url: PAPER, mins: 5}, {text: 'A long lecture', url: SHORT}]}, 1, said));
  assert.equal(ahead(m).length, 3);
  // without the flag the map is the tutor's call, as before
  assert.ok(ok(rewrite(undefined, {...base, newcomer: undefined, nodes: [{text: 'Luminet', url: PAPER}]}, 1, said)));
});

test('a channel opened on a source that is not on the map becomes a line only when the learner adds it', () => {
  const m: LearnMap = {goal: 'World models', seq: 2, at: 1, nodes: [
    {id: 'n1', text: 'Ha and Schmidhuber', url: 'https://arxiv.org/abs/1803.10122', state: 'open'},
    {id: 'n2', text: 'A cut video', url: 'https://youtu.be/MqjvfJTCuqw', state: 'cut'}]};
  // the map's own line is found under any of the source's addresses
  assert.equal(lineOfSource(m, 'https://arxiv.org/pdf/1803.10122v4')?.id, 'n1');
  assert.equal(lineOfSource(m, 'https://example.org/else'), undefined);
  // a new source: a line of its own at the end, holding the channel
  const added = adoptChannel(m, {text: 'But what is a neural network?', url: 'https://www.youtube.com/watch?v=aircAruvnKk', mins: 19}, 'b9', 5);
  assert.deepEqual(added.nodes[2], {id: 'n3', text: 'But what is a neural network?', url: 'https://www.youtube.com/watch?v=aircAruvnKk', mins: 19, state: 'open', boardId: 'b9'});
  assert.equal(added.seq, 3);
  // pressed twice, nothing more happens
  assert.equal(adoptChannel(added, {text: 'x', url: 'https://www.youtube.com/watch?v=aircAruvnKk'}, 'b9', 6), added);
  // a source already a line takes the channel instead of a second line; a cut source stays cut
  assert.equal(adoptChannel(m, {text: 'World Models', url: 'https://arxiv.org/abs/1803.10122v2'}, 'b7', 5).nodes[0].boardId, 'b7');
  assert.equal(adoptChannel(m, {text: 'Turc', url: 'https://www.youtube.com/watch?v=MqjvfJTCuqw'}, 'b8', 5), m);
});

test('a line the learner adds in their own words is rough until the tutor works it out or a channel opens', () => {
  const said = ['i want to learn world models'];
  let m = ok(rewrite(undefined, {goal: 'World models', said: said[0], newcomer: false, nodes: [{text: 'Ha and Schmidhuber', url: 'https://arxiv.org/abs/1803.10122'}, {text: 'The skeptic\'s case, to find'}]}, 1, said));
  // the tutor's own lines are never rough, with or without a source
  assert.deepEqual(m.nodes.map(isRough), [false, false]);
  m = edit(m, {op: 'add', text: 'i want to add some stuff about people who tried to make world models'}, 2);
  const mine = m.nodes[2];
  assert.equal(isRough(mine), true);
  assert.match(mapLines(m), /\[n3\] "i want to add some stuff[^\n]*added by the learner in their own words and not worked out yet/);
  assert.equal(roughOpening(mine), 'I pressed the line "i want to add some stuff about people who tried to make world models" [n3] on my map. It has no source yet. Help me work it out.');
  // sent back untouched by the tutor (a rewrite about something else), it is still theirs to press
  const same = ok(rewrite(m, {nodes: m.nodes.map(n => ({id: n.id, text: n.text}))}, 3, said));
  assert.equal(isRough(same.nodes[2]), true);
  // worked out as one source, as a heading over sources, or as a piece of work with a note: no longer rough
  const one = ok(rewrite(m, {nodes: [...m.nodes.slice(0, 2), {id: 'n3', text: mine.text, url: 'https://arxiv.org/abs/2301.04104', mins: 10, note: 'Dreamer: one group that tried'}]}, 3, said));
  assert.equal(isRough(one.nodes[2]), false);
  assert.equal(one.nodes[2].text, mine.text);
  const group = ok(rewrite(m, {nodes: [...m.nodes.slice(0, 2), {id: 'n3', text: mine.text, children: [{text: 'Dreamer', url: 'https://arxiv.org/abs/2301.04104', mins: 10}]}]}, 3, said));
  assert.equal(isRough(group.nodes[2]), false);
  assert.equal(group.nodes[2].rough, undefined);
  const work = ok(rewrite(m, {nodes: [...m.nodes.slice(0, 2), {id: 'n3', text: mine.text, note: 'Done when you can name three attempts and why each stalled'}]}, 3, said));
  assert.equal(isRough(work.nodes[2]), false);
  // a channel opened for it, or finishing it, ends it too
  assert.equal(isRough(linkChannel(m, 'n3', 'b1', 4).nodes[2]), false);
  assert.equal(isRough(edit(m, {op: 'done', id: 'n3'}, 4).nodes[2]), false);
});

test('the sidebar lists a map\'s lines in map order with where each stands; finishing one moves "now" on, and nothing is locked', () => {
  const m: LearnMap = {goal: 'World models', seq: 7, at: 1, nodes: [
    {id: 'n1', text: 'Get the idea', state: 'open', children: [
      {id: 'n2', text: 'Turc video', url: 'https://youtu.be/MqjvfJTCuqw', mins: 12, state: 'done', boardId: 'b2'},
      {id: 'n3', text: 'Ha and Schmidhuber', url: 'https://arxiv.org/abs/1803.10122', state: 'open'}]},
    {id: 'n4', text: 'A cut one', url: 'https://arxiv.org/abs/2506.09985', state: 'cut'},
    {id: 'n5', text: 'V-JEPA 2', url: 'https://arxiv.org/abs/2603.19312', state: 'open', boardId: 'b5'},
    {id: 'n6', text: 'people who tried', state: 'open', rough: true}]};
  const w = waylines(m);
  // headings and cut lines are not rows; the rest keep the map's order
  assert.deepEqual(w.lines.map(l => [l.id, l.state]), [['n2', 'done'], ['n3', 'now'], ['n5', 'todo'], ['n6', 'todo']]);
  assert.deepEqual([w.done, w.total], [1, 4]);
  assert.deepEqual(w.lines.map(l => l.boardId), ['b2', undefined, 'b5', undefined]);
  assert.equal(w.lines[3].rough, true);
  // finishing the line he is on makes the next one "now", wherever he is; a later line finished first leaves "now" where it was
  assert.deepEqual(waylines(edit(m, {op: 'done', id: 'n3'}, 2)).lines.map(l => l.state), ['done', 'done', 'now', 'todo']);
  assert.deepEqual(waylines(edit(m, {op: 'done', id: 'n5'}, 2)).lines.map(l => l.state), ['done', 'now', 'done', 'todo']);
  // a cut line leaves the list, and one put back returns to its place
  assert.deepEqual(waylines(edit(m, {op: 'cut', id: 'n3'}, 2)).lines.map(l => l.id), ['n2', 'n5', 'n6']);
  assert.deepEqual(waylines(edit(m, {op: 'restore', id: 'n4'}, 2)).lines.map(l => l.id), ['n2', 'n3', 'n4', 'n5', 'n6']);
});

test('a first map is a draft until the learner presses a line or edits it, and never again after', () => {
  const said = ['i want to learn world models'];
  const first = ok(rewrite(undefined, {goal: 'World models', said: said[0], nodes: [{text: 'Ha and Schmidhuber', url: 'https://arxiv.org/abs/1803.10122'}, {text: 'Dreamer', url: 'https://arxiv.org/abs/2301.04104'}]}, 1, said));
  assert.equal(first.draft, true);
  // the app's own log of a sitting is not the learner acting on the map
  assert.equal(edit(first, {op: 'log', text: 'In "Dreamer": read a minute'}, 2).draft, true);
  // nor is the tutor writing it a second time (refining it in the same answer, or after "something shorter")
  assert.equal(ok(rewrite(first, {nodes: [{id: 'n2', text: 'Dreamer'}, {id: 'n1', text: 'Ha and Schmidhuber'}]}, 2, said)).draft, true);
  // a press (with or without a channel made) and any hand edit each end it
  assert.deepEqual(asEdit({op: 'seen'}), {op: 'seen'});
  for (const after of [edit(first, {op: 'seen'}, 2), linkChannel(first, 'n1', 'b1', 2), edit(first, {op: 'rename', id: 'n1', text: 'World Models (2018)'}, 2),
    edit(first, {op: 'cut', id: 'n2'}, 2), edit(first, {op: 'add', text: 'people who tried'}, 2), edit(first, {op: 'goal', text: 'Build one'}, 2)]) assert.equal(after.draft, undefined);
  // and it does not come back
  const touched = edit(first, {op: 'seen'}, 2);
  assert.equal(edit(touched, {op: 'seen'}, 3), touched);
  assert.equal(ok(rewrite(touched, {nodes: [{id: 'n1', text: 'Ha and Schmidhuber'}]}, 3, said)).draft, undefined);
});

test('a line says what the learner will learn: one to three short points, capped in code, kept with its source', () => {
  const long = `${'understand '.repeat(20)}end`;
  const m = ok(rewrite(undefined, {goal: 'Judge quantum startups', said: 'enough to judge startups for my mom', nodes: [
    {text: 'What a qubit is', url: VIDEO, learn: ['  what a qubit is,\n without the maths ', '', long, 'why error rates matter', 'a fourth point']},
    {text: 'Hoefler, where speedups are real', url: PAPER, note: 'I have only its title'},
  ]}, 10, heard));
  const [a, b] = m.nodes;
  // empty points go, the rest are cut to three, and a long one ends at a word
  assert.equal(a.learn!.length, 3);
  assert.equal(a.learn![0], 'what a qubit is, without the maths');
  assert.ok(a.learn![1].length <= MAX.learn && a.learn![1].endsWith('…') && !a.learn![1].includes('end'));
  assert.equal(a.learn![2], 'why error rates matter');
  // a line the tutor had only a title for carries none, and is stored without the field (as every older map is)
  assert.equal('learn' in b, false);
  assert.deepEqual(learnOf('not a list'), []);
  // the tutor is shown them, so it does not have to send them again
  assert.match(mapLines(m), /They will learn: what a qubit is, without the maths; /);
  // sent back by id without them: they stay
  const again = ok(rewrite(m, {nodes: [{id: a.id, text: a.text}, {id: b.id, text: b.text}]}, 20, heard));
  assert.deepEqual(again.nodes[0].learn, a.learn);
  // the line moved onto another source: the old source's points do not follow it
  const other = ok(rewrite(m, {nodes: [{id: a.id, text: 'A shorter one', url: SHORT}, {id: b.id, text: b.text}]}, 30, heard));
  assert.equal('learn' in other.nodes[0], false);
  // and new ones replace the old
  const fresh = ok(rewrite(m, {nodes: [{id: a.id, text: a.text, learn: ['one new point']}, {id: b.id, text: b.text}]}, 40, heard));
  assert.deepEqual(fresh.nodes[0].learn, ['one new point']);
});

test('the Map draws in full what is done, the next line and the two after it; the sidebar lists only opened lines and the next one', () => {
  const m = ok(rewrite(undefined, {goal: 'Judge quantum startups', said: 'enough to judge startups for my mom', nodes: [
    {text: 'A', url: VIDEO}, {text: 'B', url: PAPER}, {text: 'Group', children: [{text: 'C'}, {text: 'D'}]}, {text: 'E', url: SHORT}, {text: 'F'},
  ]}, 10, heard));
  const ids = (s: Set<string>) => walk(m.nodes).filter(p => s.has(p.node.id)).map(p => p.node.text).join('');
  // next is the first source ahead (A), then the two lines after it; the heading is not a line of work
  assert.equal(ids(inFull(m)), 'ABC');
  // finishing moves the window on, and what is done stays in full
  let n = edit(m, {op: 'done', id: find(m, 'n1')!.node.id}, 20);
  assert.equal(walk(n.nodes).filter(p => inFull(n).has(p.node.id)).map(p => p.node.text).join(''), 'ABCD');
  // a cut line gives its place to the next one
  n = edit(n, {op: 'cut', id: 'n2'}, 30);
  assert.equal(walk(n.nodes).filter(p => inFull(n).has(p.node.id)).map(p => p.node.text).join(''), 'ACDE');
  // the sidebar: with no channel opened there is one row, the line that is next
  assert.deepEqual(sideLines(waylines(m).lines, () => true).map(l => l.text), ['A']);
  // a channel opened for E is a row too, in map order; one whose whiteboard is gone is not
  const withE = linkChannel(m, 'n6', 'board-e', 40);
  assert.equal(find(withE, 'n6')!.node.text, 'E');
  assert.deepEqual(sideLines(waylines(withE).lines, () => true).map(l => l.text), ['A', 'E']);
  assert.deepEqual(sideLines(waylines(withE).lines, () => false).map(l => l.text), ['A']);
});

test('a line is moved past any number of the lines beside it, as a drop does: cut lines are not counted, and it stays under its heading', () => {
  const m0 = ok(rewrite(undefined, {goal: 'Judge quantum startups', said: 'enough to judge startups for my mom', nodes: [
    {text: 'A'}, {text: 'B'}, {text: 'C'}, {text: 'D'}, {text: 'Group', children: [{text: 'x'}, {text: 'y'}, {text: 'z'}]},
  ]}, 10, heard));
  const top = (m: LearnMap) => m.nodes.filter(n => n.state !== 'cut').map(n => n.text).join(''), id = (t: string) => walk(m0.nodes).find(p => p.node.text === t)!.node.id;
  // dropped two places down, and back up to the top
  let m = edit(m0, {op: 'move', id: id('A'), by: 2}, 20);
  assert.equal(top(m), 'BCADGroup');
  m = edit(m, {op: 'move', id: id('A'), by: -2}, 21);
  assert.equal(top(m), 'ABCDGroup');
  // further than the list goes: it stops at the end, and a move that changes nothing returns the same map
  m = edit(m0, {op: 'move', id: id('B'), by: 40}, 22);
  assert.equal(top(m), 'ACDGroupB');
  assert.equal(edit(m, {op: 'move', id: id('B'), by: 1}, 23), m);
  // a cut line between is stepped over: one step passes one line that is still on the map
  m = edit(m0, {op: 'cut', id: id('B')}, 24);
  m = edit(m, {op: 'move', id: id('A'), by: 1}, 25);
  assert.equal(top(m), 'CAD' + 'Group');
  m = edit(m, {op: 'move', id: id('D'), by: -2}, 26);
  assert.equal(top(m), 'DCAGroup');
  // inside a heading the same holds, and the line never leaves it
  m = edit(m0, {op: 'move', id: id('z'), by: -5}, 27);
  assert.equal(texts(m).includes('>z:open | >x:open | >y:open'), true);
  assert.equal(top(m), 'ABCDGroup');
});

test('a line\'s why is one short clause, and what the tutor could not read or had to estimate never sits on the line', () => {
  // the two caveats from the owner's recording, and the forms around them
  assert.deepEqual(whyOf('Gentle start on qubits and gates. Length is my estimate for the opening part; I have only its title.'), {note: 'Gentle start on qubits and gates.', hedged: true});
  assert.deepEqual(whyOf('Why noise is the central problem, which is where AI helps most. Minutes estimated from its pages.'), {note: 'Why noise is the central problem, which is where AI helps most.', hedged: true});
  assert.deepEqual(whyOf('A practitioner\'s view on when quantum computers might matter. I have only its title and date.'), {note: 'A practitioner\'s view on when quantum computers might matter.', hedged: false});
  assert.deepEqual(whyOf('Gentle start on qubits; length is my estimate'), {note: 'Gentle start on qubits', hedged: true});
  // a second sentence that is not a caveat goes too: the why is one clause
  assert.equal(whyOf('So you can tell which claims outrun the hardware. It is also widely cited.').note, 'So you can tell which claims outrun the hardware.');
  assert.deepEqual(whyOf('agrees with Hoefler, a second voice'), {note: 'agrees with Hoefler, a second voice', hedged: false});
  assert.deepEqual(whyOf('Minutes estimated from its pages.'), {note: '', hedged: true});
  assert.deepEqual(whyOf('I haven\'t read it, but it is the standard intro.'), {note: '', hedged: false});
  // a topic word is not a caveat, an abbreviation does not end the sentence, and a clean sentence keeps its punctuation
  for (const kept of ['Learn maximum likelihood estimation before the next step.', 'Covers the Born approximation, which the later papers assume.', 'Never seen in textbooks: the proof.',
    'Dr. Preskill gives the clearest account of NISQ limits.', 'Hoefler vs. Ng on where speedups are real.', 'Prereq: linear algebra, then this.', 'A long read on error rates.'])
    assert.deepEqual(whyOf(kept), {note: kept, hedged: false}, kept);
});

test('a guessed length is stored as a guess and read as "about 15 min"; a length read from the source replaces it', () => {
  const base = {goal: 'quantum computing', said: OPENER};
  let m = ok(rewrite(undefined, {...base, nodes: [
    {text: 'Said to be a guess', url: VIDEO, mins: 15, guess: true, note: 'A first pass.'},
    {text: 'Hedged in the note', url: PAPER, mins: 10, note: 'Why noise matters. Minutes estimated from its pages.'},
    {text: 'Known', url: SHORT, mins: 4, note: 'Short.'},
  ]}, 10, heard));
  const [a, b, c] = m.nodes;
  assert.deepEqual([a.guess, b.guess, c.guess], [true, true, undefined]);
  assert.equal(b.note, 'Why noise matters.');
  assert.deepEqual([minsWords(a), minsWords(c), minsWords({})], ['about 15 min', '4 min', '']);
  assert.match(mapLines(m), /about 15 min \(your estimate\)/);
  assert.match(toText(m), /about 15 min/);
  // a length sent as known ("guess" false) stays known whatever its note says
  assert.equal(ok(rewrite(undefined, {...base, nodes: [{text: 'Known, hedged note', url: VIDEO, mins: 25, guess: false, note: 'A first pass. Length is my estimate.'}]}, 10, heard)).nodes[0].guess, undefined);
  // sent again as it was, a guess stays a guess; sent with a new length and no flag, it is known; a line with no minutes has no guess
  m = ok(rewrite(m, {nodes: [{id: a.id, text: a.text, mins: 15}, {id: b.id, text: b.text, mins: 12}, {id: c.id, text: c.text}, {text: 'No length', guess: true}]}, 20, heard));
  assert.deepEqual(m.nodes.map(n => n.guess), [true, undefined, undefined, undefined]);
  // the app read the video: 25 minutes is more than the 15 guessed for a part, so the part's guess stays; a shorter real length replaces it
  const linked = linkChannel(m, a.id, 'chan', 30);
  assert.equal(find(readSource(linked, 'chan', {url: VIDEO, mins: 25}, 31), a.id)!.node.guess, true);
  const read = find(readSource(linked, 'chan', {url: VIDEO, mins: 9}, 31), a.id)!.node;
  assert.deepEqual([read.mins, read.guess], [9, undefined]);
});

test('the map and the sidebar count the same things: lines of work, and a project as one however many steps it has', () => {
  const m0 = ok(rewrite(undefined, {goal: 'quantum computing', said: OPENER, nodes: [{text: 'A', mins: 10}, {text: 'B', mins: 5}, {text: 'Group', children: [{text: 'x'}, {text: 'y'}]}]}, 10, heard));
  // (the owner's case: five reading lines, then a project with five steps, read "0 of 11")
  let m = edit(m0, {op: 'project', text: 'a 3d mockup in blender'}, 11);
  const pid = m.nodes[m.nodes.length - 1].id;
  assert.deepEqual([tally(m).done, tally(m).total], [0, 5]);
  m = ok(rewrite(m, {nodes: [...m.nodes.slice(0, 3).map(n => ({id: n.id, text: n.text, ...(n.children && {children: n.children.map(c => ({id: c.id, text: c.text}))})})), {id: pid, text: 'a 3d mockup in blender', children: [{text: 's1'}, {text: 's2'}, {text: 's3'}]}]}, 12, heard));
  assert.deepEqual([tally(m).done, tally(m).total], [0, 5]);
  assert.deepEqual([waylines(m).done, waylines(m).total], [0, 5]);
  assert.equal(leftLine(m), '5 left');
  const step = (t: string) => walk(m.nodes).find(p => p.node.text === t)!.node.id;
  // steps finished are the project's own count; the project is done on the map when all of them are
  m = edit(edit(m, {op: 'done', id: step('s1')}, 13), {op: 'done', id: step('s2')}, 14);
  assert.deepEqual(stepsOf(find(m, pid)!.node), {done: 2, total: 3});
  assert.equal(tally(m).done, 0);
  m = edit(m, {op: 'done', id: step('s3')}, 15);
  assert.deepEqual([tally(m).done, tally(m).total], [1, 5]);
  // (and it is not what is next: a heading whose lines are all finished is finished)
  assert.equal(ahead(m).some(n => n.id === pid), false);
  assert.equal(ahead(m).length, tally(m).left.length);
  assert.equal(leftLine(m), '4 left · about 15 min for 2 of them');
  // a cut step is not counted, and a cut line leaves the total
  m = edit(m, {op: 'cut', id: step('A')}, 16);
  assert.deepEqual([tally(m).done, tally(m).total], [1, 4]);
});

test('a dragged line is placed where it was dropped: among its own lines, into a heading, or out of one', () => {
  const m0 = ok(rewrite(undefined, {goal: 'Judge quantum startups', said: 'enough to judge startups for my mom', nodes: [
    {text: 'A'}, {text: 'B'}, {text: 'C'}, {text: 'Group', children: [{text: 'x'}, {text: 'y'}]}, {text: 'Deep', children: [{text: 'Mid', children: [{text: 'leaf'}]}]},
  ]}, 10, heard));
  const id = (t: string) => walk(m0.nodes).find(p => p.node.text === t)!.node.id;
  // among the top-level lines: before a named line, and at the end
  let m = edit(m0, {op: 'place', id: id('C'), before: id('A')}, 20);
  assert.equal(texts(m).startsWith('C:open | A:open | B:open | Group:open'), true);
  assert.equal(find(m, id('C'))!.node.hand, 20);
  m = edit(m0, {op: 'place', id: id('A')}, 21);
  assert.equal(m.nodes[m.nodes.length - 1].text, 'A');
  // into a heading, between its lines; and one of its lines out to the top level
  m = edit(m0, {op: 'place', id: id('B'), into: id('Group'), before: id('y')}, 22);
  assert.equal(texts(m).includes('Group:open | >x:open | >B:open | >y:open'), true);
  m = edit(m, {op: 'place', id: id('x'), before: id('A')}, 23);
  assert.equal(texts(m).startsWith('x:open | A:open | C:open | Group:open | >B:open | >y:open'), true);
  // the last line dragged out of a heading leaves a plain line behind, not an empty heading
  m = edit(edit(m0, {op: 'place', id: id('x')}, 24), {op: 'place', id: id('y')}, 25);
  assert.equal(find(m, id('Group'))!.node.children, undefined);
  // where it already is changes nothing, as does a place that cannot be: under a plain line, under itself, a line
  // that is not there, or deeper than a map goes
  for (const e of [{op: 'place', id: id('A'), before: id('B')}, {op: 'place', id: id('x'), into: id('Group'), before: id('y')}, {op: 'place', id: id('A'), into: id('B')},
    {op: 'place', id: id('Group'), into: id('Group')}, {op: 'place', id: id('A'), before: 'n99'}, {op: 'place', id: id('A'), into: 'n99'},
    {op: 'place', id: id('Group'), into: id('Mid')}, {op: 'place', id: id('Deep'), into: id('Group')}] as const) assert.equal(edit(m0, e, 30), m0, JSON.stringify(e));
  // a cut line is not dragged, and a cut line beside the drop is stepped over when asking whether anything moved
  const cut = edit(m0, {op: 'cut', id: id('B')}, 31);
  assert.equal(edit(cut, {op: 'place', id: id('B'), before: id('A')}, 32), cut);
  assert.equal(edit(cut, {op: 'place', id: id('A'), before: id('C')}, 33), cut);
  // what comes in from the screen
  assert.deepEqual(asEdit({op: 'place', id: 'n1', into: 'n4', before: 'n6'}), {op: 'place', id: 'n1', into: 'n4', before: 'n6'});
  assert.deepEqual(asEdit({op: 'place', id: 'n1'}), {op: 'place', id: 'n1'});
  for (const bad of [{into: 7}, {before: ''}, {into: 'x'.repeat(21)}]) assert.equal(asEdit({op: 'place', id: 'n1', ...bad}), null);
});

test('a project the learner starts is a heading on the map; the tutor writes its steps under it and each step is a line like any other', () => {
  const m0 = draft();
  let m = edit(m0, {op: 'project', text: '  build a tiny   world model '}, 20);
  const p = m.nodes[m.nodes.length - 1];
  assert.deepEqual({text: p.text, state: p.state, project: p.project, rough: p.rough}, {text: 'build a tiny world model', state: 'open', project: true, rough: true});
  assert.deepEqual(asEdit({op: 'project', text: 'x'}), {op: 'project', text: 'x'});
  assert.equal(edit(m, {op: 'project', text: '   '}, 21), m);
  // with no steps yet it is still to be worked out in the planning chat, and the tutor is told so by name and id
  assert.ok(isRough(p));
  assert.match(mapLines(m), new RegExp(`\\[${p.id}\\] "build a tiny world model": ahead, a project the learner started, with no steps yet\\.`));
  assert.match(projectChannelOpening(p.text, 0), /I started a project: "build a tiny world model"\. Draft its steps with me\./);
  assert.match(projectChannelOpening(p.text, 3), /It has 3 steps already/);
  assert.equal(waylines(m).lines.find(l => l.id === p.id)?.project, true);
  // a note on the heading and no steps: it is still a project to work out, so a press still asks for its steps
  const noted = ok(rewrite(m, {nodes: [...m.nodes.slice(0, -1).map(n => ({id: n.id, text: n.text, children: n.children?.map(c => ({id: c.id, text: c.text}))})), {id: p.id, text: 'Tiny world model', note: 'Built from the Genie 3 page'}]}, 25, heard));
  assert.ok(isRough(find(noted, p.id)!.node));
  // the tutor writes its steps: the heading stays the learner's project, and is no longer something to work out
  const send = (nodes: unknown[]) => ok(rewrite(m, {nodes: [...m.nodes.slice(0, -1).map(n => ({id: n.id, text: n.text, children: n.children?.map(c => ({id: c.id, text: c.text}))})), ...nodes]}, 30, heard));
  m = send([{id: p.id, text: p.text, project: false, children: [{text: 'Log 10,000 moves of a 5x5 gridworld', note: 'Done when the file holds state, action, next state'}, {text: 'Train a next-state predictor'}]}]);
  const head = find(m, p.id)!.node;
  assert.equal(head.project, true);
  assert.equal(isRough(head), false);
  assert.deepEqual(head.children!.map(c => c.text), ['Log 10,000 moves of a 5x5 gridworld', 'Train a next-state predictor']);
  assert.match(mapLines(m), /a project the learner started: the lines under it are its steps\./);
  // a step opens a channel like any line, and is a row of work; the tutor cannot make a project of its own
  const step = head.children![0];
  assert.ok(waylines(m).lines.some(l => l.id === step.id));
  assert.equal(find(linkChannel(m, step.id, 'board-s', 40), step.id)!.node.boardId, 'board-s');
  const fake = ok(rewrite(m, {nodes: [...m.nodes.map(n => ({id: n.id, text: n.text, children: n.children?.map(c => ({id: c.id, text: c.text}))})), {text: 'Another', project: true}]}, 50, heard));
  assert.equal('project' in fake.nodes[fake.nodes.length - 1], false);
});

// ---- the learner's hand edits made while the tutor is answering (the tutor's rewrite was written from the map as it was when its turn began)

test('a line the learner adds while the tutor is answering survives the tutor\'s rewrite', () => {
  const before = draft();                                                    // the map the tutor read, at 10
  const during = edit(before, {op: 'add', text: 'my own line added mid-answer'}, 60);   // the turn began at 50
  const sent = {nodes: [{id: 'n1', text: 'What a qubit is'}, {id: 'n2', text: 'Where the field is', children: [{id: 'n3', text: 'Hoefler, where speedups are real'}, {id: 'n4', text: 'Which company is closest'}]}, {text: 'A new source', url: SHORT}]};
  const m = ok(rewrite(during, sent, 70, heard, 50));
  assert.equal(texts(m), 'What a qubit is:open | Where the field is:open | >Hoefler, where speedups are real:open | >Which company is closest:open | A new source:open | my own line added mid-answer:open');
  assert.ok(isRough(find(m, 'n5')!.node), 'it is still theirs to press');
  // a line they added before the turn was read by the tutor: leaving it out is the tutor's change, as it always was
  assert.doesNotMatch(texts(ok(rewrite(during, sent, 70, heard, 65))), /my own line/);
  assert.doesNotMatch(texts(ok(rewrite(during, sent, 70, heard))), /my own line/);
});

test('a rename, an undo, a cut or a put-back made while the tutor is answering is not undone by its rewrite', () => {
  let m = draft();
  m = edit(m, {op: 'done', id: 'n1'}, 20);
  m = edit(m, {op: 'cut', id: 'n4'}, 21);
  // the turn begins at 50, reading n1 as done and n4 as cut
  m = edit(m, {op: 'undone', id: 'n1'}, 60);
  m = edit(m, {op: 'rename', id: 'n3', text: 'Hoefler, my name for it'}, 61);
  m = edit(m, {op: 'restore', id: 'n4'}, 62);
  m = edit(m, {op: 'cut', id: 'n2'}, 63);
  const sent = {nodes: [{id: 'n1', text: 'What a qubit is', state: 'done'}, {id: 'n2', text: 'Where the field is', children: [{id: 'n3', text: 'Hoefler, where speedups are real'}, {id: 'n4', text: 'Which company is closest', state: 'cut'}]}]};
  const after = ok(rewrite(m, sent, 70, heard, 50));
  assert.equal(texts(after), 'What a qubit is:open | Where the field is:cut | >Hoefler, my name for it:open | >Which company is closest:open');
});

test('a cut line takes its channel off the sidebar with it: the channel is the line\'s, not a stray whiteboard', () => {
  let m = linkChannel(draft(), 'n1', 'chan1', 20);
  m = linkChannel(m, 'n3', 'chan3', 21);
  assert.deepEqual(waylines(m).folded, []);
  m = edit(m, {op: 'cut', id: 'n1'}, 30);
  assert.deepEqual(waylines(m).folded, ['chan1']);
  assert.ok(!waylines(m).lines.some(l => l.boardId === 'chan1'));
  // a heading cut with a line under it that has a channel folds that channel too
  m = edit(m, {op: 'cut', id: 'n2'}, 31);
  assert.deepEqual(waylines(m).folded.sort(), ['chan1', 'chan3']);
  assert.deepEqual(waylines(edit(edit(m, {op: 'restore', id: 'n1'}, 40), {op: 'restore', id: 'n2'}, 41)).folded, []);
});

test('a line ticked done by hand and never opened is not told to the tutor as studied', () => {
  let m = draft();
  m = edit(m, {op: 'done', id: 'n1'}, 20);
  assert.ok(tickedOnly(find(m, 'n1')!.node));
  assert.match(mapLines(m), /\[n1\] "What a qubit is" [^\n]*: done, ticked by hand and never opened \(not something they studied here\)\./);
  // opened in a channel, or finished with their own words on it, it is done like any other
  assert.ok(!tickedOnly(find(linkChannel(m, 'n1', 'chan1', 21), 'n1')!.node));
  const said = edit(edit(draft(), {op: 'done', id: 'n1', verdict: 'knew this already'}, 20), {op: 'seen'}, 21);
  assert.ok(!tickedOnly(find(said, 'n1')!.node));
  assert.doesNotMatch(mapLines(said), /ticked by hand/);
});

test('a goal changed by hand drops the reason written for the old goal', () => {
  const m = edit(draft(), {op: 'goal', text: 'Write a one page memo on quantum startups'}, 20);
  assert.equal(m.goal, 'Write a one page memo on quantum startups');
  assert.equal(m.why, undefined);
  // the same goal typed again changes nothing
  assert.equal(edit(draft(), {op: 'goal', text: 'Judge quantum startups'}, 20).why, 'my mom\'s fund');
});

test('a line sent back under its id with another source is a new line: the channel stays with the source it holds', () => {
  const m = linkChannel(draft(), 'n1', 'chan1', 20);
  const sent = {nodes: [{id: 'n1', text: 'A shorter qubit video', url: SHORT, mins: 4}, {id: 'n2', text: 'Where the field is', children: [{id: 'n3', text: 'Hoefler, where speedups are real'}, {id: 'n4', text: 'Which company is closest'}]}]};
  const after = ok(rewrite(m, sent, 30, heard));
  const short = walk(after.nodes).find(p => p.node.url === SHORT)!.node, old = find(after, 'n1')!.node;
  assert.equal(short.boardId, undefined, 'the new source has no channel yet');
  assert.notEqual(short.id, 'n1');
  assert.equal(old.url, VIDEO);
  assert.equal(old.boardId, 'chan1');
  // with no channel on the line, the same id takes the new source as before
  assert.equal(find(ok(rewrite(draft(), sent, 30, heard)), 'n1')!.node.url, SHORT);
});

test('once the app has read a channel\'s source, the line stops claiming more minutes than the source has, and takes its length when it had none', () => {
  let m = linkChannel(ok(rewrite(undefined, {goal: 'Judge quantum startups', said: 'enough to judge startups for my mom', nodes: [{text: 'QEC short', url: SHORT, mins: 20}, {text: 'What a qubit is', url: VIDEO}, {text: 'Hoefler, first 10 minutes of reading', url: PAPER, mins: 10}]}, 10, heard)), 'n1', 'chan1', 20);
  m = linkChannel(m, 'n2', 'chan2', 21);
  assert.equal(find(readSource(m, 'chan1', {url: SHORT, mins: 4}, 30), 'n1')!.node.mins, 4);
  assert.equal(find(readSource(m, 'chan2', {url: VIDEO, mins: 25}, 30), 'n2')!.node.mins, 25);
  // a part of a longer source keeps its own minutes, and another source in the channel changes nothing
  const part = linkChannel(m, 'n3', 'chan3', 22);
  assert.equal(readSource(part, 'chan3', {url: PAPER, mins: 45}, 30), part);
  assert.equal(readSource(m, 'chan1', {url: VIDEO, mins: 2}, 30), m);
  assert.equal(readSource(m, 'nochan', {url: SHORT, mins: 4}, 30), m);
});

test('a link the learner pastes is a line of the map at once, theirs to take off with one press; the tutor cannot drop it', () => {
  const m: LearnMap = {goal: 'World models', seq: 1, at: 1, nodes: [{id: 'n1', text: 'Ha and Schmidhuber', url: 'https://arxiv.org/abs/1803.10122', state: 'open'}]};
  const pasted = adoptChannel(m, {text: 'science.org/doi/10.1126/science.abi8794', url: 'https://www.science.org/doi/10.1126/science.abi8794'}, 'b9', 5, true);
  assert.deepEqual(pasted.nodes[1], {id: 'n2', text: 'science.org/doi/10.1126/science.abi8794', url: 'https://www.science.org/doi/10.1126/science.abi8794', state: 'open', boardId: 'b9', own: true, hand: 5});
  assert.match(mapLines(pasted), /\[n2\] [^\n]*the learner's own find/);
  // named by its address only until the app has read its title
  const named = readSource(pasted, 'b9', {url: 'https://www.science.org/doi/10.1126/science.abi8794', title: 'Realizing topologically ordered states on a quantum processor'}, 9);
  assert.equal(find(named, 'n2')!.node.text, 'Realizing topologically ordered states on a quantum processor');
  // a name they or the tutor gave it is left alone
  const renamed = edit(pasted, {op: 'rename', id: 'n2', text: 'the Google topological paper'}, 6);
  assert.equal(readSource(renamed, 'b9', {url: 'https://www.science.org/doi/10.1126/science.abi8794', title: 'Realizing topologically ordered states'}, 9), renamed);
  // a rewrite keeps it theirs
  assert.equal(find(ok(rewrite(named, {nodes: [{id: 'n1', text: 'Ha and Schmidhuber'}, {id: 'n2', text: 'Realizing topologically ordered states on a quantum processor', note: 'Their own find'}]}, 20, [])), 'n2')!.node.own, true);
  // "take it off": the line goes, the channel stays a whiteboard of its own; only a line they put there this way can go like this
  const off = dropOwn(named, 'b9', 30);
  assert.equal(texts(off), 'Ha and Schmidhuber:open');
  assert.equal(dropOwn(linkChannel(m, 'n1', 'b1', 2), 'b1', 30).nodes.length, 1);
  assert.equal(adoptChannel(off, {text: 'x', url: 'https://www.science.org/doi/10.1126/science.abi8794'}, 'b9', 40, true).nodes.length, 2);
});

test('a pasted link whose page gave no title takes the name its channel is given later, once', () => {
  const m: LearnMap = {goal: 'World models', seq: 0, at: 1, nodes: []};
  const pasted = adoptChannel(m, {text: 'science.org/doi/10.1126/science.abi8794', url: 'https://www.science.org/doi/10.1126/science.abi8794'}, 'b9', 5, true);
  const named = nameOwn(pasted, 'b9', 'Probing topological spin liquids', 9);
  assert.equal(named.nodes[0].text, 'Probing topological spin liquids');
  assert.equal(nameOwn(named, 'b9', 'Another name', 10), named, 'a line that has a name keeps it');
  assert.equal(nameOwn(pasted, 'b9', 'science.org/doi/x', 9), pasted, 'an address is not a name');
  assert.equal(nameOwn(pasted, 'nochan', 'x y', 9), pasted);
});

test('a line can say what kind of source it is, from a fixed short list, and never without a source', () => {
  const sent = {...first, nodes: [
    {text: 'Google, below the surface code threshold', url: PAPER, origin: 'primary', note: 'The result itself'},
    {text: 'A company explainer', url: VIDEO, origin: 'Vendor'},
    {text: 'Something else', url: SHORT, origin: 'the best one'},
    {text: 'Which company is closest', origin: 'review'}]};
  const m = ok(rewrite(undefined, sent, 10, heard));
  assert.deepEqual(m.nodes.map(n => n.origin), ['primary', 'vendor', undefined, undefined]);
  assert.match(mapLines(m), /\[n1\] [^\n]*\(paper, [^)]*\), a primary source: ahead/);
  // sent back without it, the line keeps it while it holds the same source; another source starts with none
  const again = ok(rewrite(m, {nodes: [{id: 'n1', text: 'Google, below the surface code threshold'}, {id: 'n2', text: 'A company explainer', url: SHORT}, {id: 'n4', text: 'Which company is closest'}]}, 20, heard));
  assert.deepEqual(again.nodes.map(n => n.origin), ['primary', undefined, undefined]);
});

// ---- acting on the map from inside a channel, in words ("skip this", "open the next one", "something shorter")

const twoOpen = () => {
  let m = ok(rewrite(undefined, {goal: 'Judge quantum startups', said: 'enough to judge startups for my mom', nodes: [{text: 'What a qubit is', url: VIDEO, mins: 25}, {text: 'Hoefler', url: PAPER, mins: 30}, {text: 'A third thing'}]}, 10, heard));
  return linkChannel(m, 'n1', 'chan1', 20);
};
const moved = (r: ReturnType<typeof lineMove>) => { assert.ok(!('error' in r), 'error' in r ? r.error : ''); return r as Exclude<ReturnType<typeof lineMove>, {error: string}>; };

test('"skip this" in a channel cuts that channel\'s line, and only on the learner\'s own words', () => {
  const m = twoOpen();
  const r = moved(lineMove(m, 'chan1', {do: 'cut'}, 'skip this', ['skip this, i know qubits'], 30));
  assert.equal(find(r.map, 'n1')!.node.state, 'cut');
  assert.equal(r.next?.id, 'n2');
  assert.match(lineMoved(r, true), /^Cut "What a qubit is" from the learner's map[^]*Put it back[^]*Next on the map is "Hoefler"/);
  // the tutor's own idea, with words they never said, changes nothing
  const no = lineMove(m, 'chan1', {do: 'cut'}, 'this is too basic for me', ['what is a qubit'], 30);
  assert.match('error' in no ? no.error : '', /needs "said"[^]*Nothing was written/);
  // a channel that is no line's, a line already cut, and a finished line are all refused
  assert.ok('error' in lineMove(m, 'nochan', {do: 'cut'}, 'skip this', ['skip this'], 30));
  assert.ok('error' in lineMove(r.map, 'chan1', {do: 'cut'}, 'skip this', ['skip this'], 31));
  assert.ok('error' in lineMove(edit(m, {op: 'done', id: 'n1'}, 25), 'chan1', {do: 'cut'}, 'skip this', ['skip this'], 31));
});

test('"open the next one" in a channel names the line the app opens next: never this channel\'s own', () => {
  const m = twoOpen();
  const r = moved(lineMove(m, 'chan1', {do: 'next'}, 'open the next one', ['ok open the next one'], 30));
  assert.equal(r.map, m, 'nothing on the map changes');
  assert.equal(r.next?.id, 'n2');
  assert.match(lineMoved(r, true), /taking the learner to "Hoefler"/);
  assert.match(lineMoved(r, false), /"Hoefler"[^]*sidebar/);
  assert.doesNotMatch(lineMoved(r, false), /taking the learner/);
  // with this line the only one left, there is nothing to open
  const last = edit(edit(m, {op: 'cut', id: 'n2'}, 21), {op: 'cut', id: 'n3'}, 22);
  assert.match((lineMove(last, 'chan1', {do: 'next'}, 'next', ['next'], 30) as {error: string}).error, /Nothing else is left/);
});

test('"something shorter" in a channel moves the line onto the shorter source, and the one it had stays as cut', () => {
  const m = twoOpen();
  const r = moved(lineMove(m, 'chan1', {do: 'swap', url: SHORT, title: 'Qubits in 4 minutes', mins: 4}, 'something shorter', ['got something shorter?'], 30));
  const line = find(r.map, 'n1')!.node;
  assert.equal(line.url, SHORT); assert.equal(line.text, 'Qubits in 4 minutes'); assert.equal(line.mins, 4); assert.equal(line.boardId, 'chan1');
  assert.ok(walk(r.map.nodes).some(p => p.node.url === VIDEO && p.node.state === 'cut'));
  assert.match(lineMoved(r, true), /now holds "Qubits in 4 minutes"[^]*open_video or open_page/);
  // the same source, an address that is not public https, and a source they cut are refused
  assert.ok('error' in lineMove(m, 'chan1', {do: 'swap', url: VIDEO}, 'something shorter', ['something shorter'], 30));
  assert.ok('error' in lineMove(m, 'chan1', {do: 'swap', url: 'http://localhost/x'}, 'something shorter', ['something shorter'], 30));
  const cut = edit(m, {op: 'cut', id: 'n2'}, 25);
  assert.ok('error' in lineMove(cut, 'chan1', {do: 'swap', url: PAPER}, 'something shorter', ['something shorter'], 30));
});

test('the local change_line tool carries the same words as the hosted one', () => {
  type Prop = {description: string};
  const local = (TOOLS as unknown as {name: string; description: string; inputSchema: {properties: Record<string, Prop>}}[]).find(t => t.name === CHANGE_LINE.name)!;
  assert.equal(local.description, CHANGE_LINE.description);
  for (const k of ['do', 'said', 'url', 'title', 'mins'] as const) assert.equal(local.inputSchema.properties[k].description, CHANGE_LINE[k]);
});

test('a channel put back on the map keeps the name it earned, not the raw address its blocked page left on the panel', () => {
  // (live: a science.org paste was named "Topological spin liquid probing" from the tutor's answer; Take it off the map
  // and then Add to map brought the line back as "science.org/doi/10.1126/science.abi8794")
  assert.equal(adoptName('science.org/doi/10.1126/science.abi8794', 'Topological spin liquid probing'), 'Topological spin liquid probing');
  assert.equal(adoptName('Quantum supremacy using a programmable superconducting processor - Nature', 'my nature channel'), 'Quantum supremacy using a programmable superconducting processor - Nature');
  assert.equal(adoptName(undefined, 'A chat with no source'), 'A chat with no source');
  assert.equal(adoptName('science.org/doi/x', 'science.org/doi/x'), 'science.org/doi/x');
});

test('a channel named for its line takes the name of the source swapped in, and a name the learner gave it stays', () => {
  // (live: after "something shorter" the sidebar row read "What is the NISQ Era?" and the channel's own title still read
  // "Preskill, Quantum Computing in the NISQ era and beyond")
  assert.equal(swappedTitle('Preskill, Quantum Computing in the NISQ era and beyond', 'Preskill, Quantum Computing in the NISQ era and beyond', 'What is the NISQ Era?'), 'What is the NISQ Era?');
  assert.equal(swappedTitle('my NISQ notes', 'Preskill, Quantum Computing in the NISQ era and beyond', 'What is the NISQ Era?'), null);
  assert.equal(swappedTitle('Same', 'Same', 'Same'), null);
});

// ---- a project's own small map

const withProject = () => {
  const m = edit(draft(), {op: 'project', text: 'A 3D mockup in Blender'}, 20), p = m.nodes[m.nodes.length - 1];
  return {m: linkChannel(m, p.id, 'chan1', 21), id: p.id};
};
const kept = (r: LearnMap | {error: string}): LearnMap => { assert.ok(!('error' in r), 'error' in r ? r.error : ''); return r as LearnMap; };

test('a project\'s small map is its heading\'s own lines: steps written from its channel are the lines under the heading on the main map', () => {
  const {m, id} = withProject();
  assert.deepEqual(subMap(m, id), {goal: 'A 3D mockup in Blender', nodes: [], seq: m.seq, at: m.at});
  assert.equal(subMap(m, 'n999'), null);
  const next = kept(rewriteSteps(m, id, {steps: [{text: 'Collect reference photos', note: 'Five saved images', mins: 20}, {text: 'Block out the main shape'}, {text: 'Light it and render'}]}, 30));
  assert.equal(find(next, id)!.node.children![0].mins, undefined);  // a guessed length is not kept: no source gave it
  const head = find(next, id)!.node;
  assert.deepEqual(head.children!.map(c => c.text), ['Collect reference photos', 'Block out the main shape', 'Light it and render']);
  assert.equal(subMap(next, id)!.nodes, head.children);  // the same nodes, not a copy
  assert.equal(head.project, true); assert.equal(head.boardId, 'chan1');
  // nothing outside the project changed
  const rest = (x: LearnMap) => JSON.stringify(x.nodes.filter(n => n.id !== id));
  assert.equal(rest(next), rest(m));
  assert.equal(next.goal, m.goal);
  assert.match(stepsWritten(next, id), /Written: 3 steps ahead; the first is "Collect reference photos"/);
  assert.match(stepLines(next, id), new RegExp(`- \\[${head.children![0].id}\\] "Collect reference photos": ahead\\. Done when: Five saved images`));
  assert.equal(stepLines(m, id), 'This project has no steps yet.');
});

test('an edit made in the small map is an edit of the main map: cut, done and a move by id land on the lines under the heading', () => {
  const {m, id} = withProject();
  let next = kept(rewriteSteps(m, id, {steps: [{text: 'One'}, {text: 'Two'}, {text: 'Three'}]}, 30));
  const [a, b, c] = find(next, id)!.node.children!;
  next = edit(next, {op: 'move', id: c.id, by: -2}, 31);
  next = edit(next, {op: 'cut', id: b.id}, 32);
  next = edit(next, {op: 'done', id: a.id}, 33);
  assert.deepEqual(find(next, id)!.node.children!.map(x => `${x.text}:${x.state}`), ['Three:open', 'One:done', 'Two:cut']);
  assert.deepEqual(subMap(next, id)!.nodes.map(x => x.text), ['Three', 'One', 'Two']);
  // the title of the small map is the heading: renaming it renames the line
  next = edit(next, {op: 'rename', id, text: 'A Blender mockup'}, 34);
  assert.equal(subMap(next, id)!.goal, 'A Blender mockup');
});

test('a rewrite of the steps keeps what the learner did: a cut step stays cut, a finished one stays finished, one with a channel is never lost', () => {
  const {m, id} = withProject();
  let next = kept(rewriteSteps(m, id, {steps: [{text: 'One'}, {text: 'Two'}, {text: 'Three'}]}, 30));
  const [a, b, c] = find(next, id)!.node.children!;
  next = edit(edit(next, {op: 'done', id: a.id}, 31), {op: 'cut', id: b.id}, 32);
  next = linkChannel(next, c.id, 'chan-step', 33);
  const again = rewriteSteps(next, id, {steps: [{id: a.id, text: 'One', state: 'open'}, {id: b.id, text: 'Two'}, {text: 'Four'}]}, 40);
  assert.match((again as {error: string}).error, /The learner cut "Two"/);
  const ok2 = kept(rewriteSteps(next, id, {steps: [{id: a.id, text: 'One', state: 'open'}, {text: 'Four'}]}, 40));
  const steps = find(ok2, id)!.node.children!;
  assert.equal(steps.find(s => s.id === a.id)!.state, 'done');
  assert.ok(steps.some(s => s.id === c.id && s.boardId === 'chan-step'), 'the step with a channel stays');
  assert.ok(steps.some(s => s.id === b.id && s.state === 'cut'), 'the cut step stays, cut');
  assert.ok(steps.some(s => s.text === 'Four'));
});

test('steps cannot take a line from elsewhere on the map, and are only written for a project that is still on it', () => {
  const {m, id} = withProject();
  const other = walk(m.nodes).find(p => p.node.id !== id && !p.node.children?.length)!.node;
  const next = kept(rewriteSteps(m, id, {steps: [{id: other.id, text: 'A step with a borrowed id'}]}, 30));
  assert.equal(find(next, other.id)!.node.text, other.text);
  assert.notEqual(find(next, id)!.node.children![0].id, other.id);
  assert.match((rewriteSteps(m, other.id, {steps: [{text: 'x'}]}, 30) as {error: string}).error, /not a project/);
  assert.match((rewriteSteps(m, id, {steps: []}, 30) as {error: string}).error, /needs "steps"/);
  assert.match((rewriteSteps(m, id, {steps: Array.from({length: 13}, (_, i) => ({text: `s${i}`}))}, 30) as {error: string}).error, /12 steps at most/);
  assert.match((rewriteSteps(edit(m, {op: 'cut', id}, 25), id, {steps: [{text: 'x'}]}, 30) as {error: string}).error, /cut .* from the map/);
});

test('the first step is offered while the steps are drafted and none is started', () => {
  const {m, id} = withProject();
  assert.equal(stepsUnstarted(m, id), false);  // no steps yet
  let next = kept(rewriteSteps(m, id, {steps: [{text: 'One'}, {text: 'Two'}]}, 30));
  const [a, b] = find(next, id)!.node.children!;
  assert.equal(stepsUnstarted(next, id), true);
  assert.equal(firstStep(next, id)!.id, a.id);
  // reordered by hand: the first is the one now on top; cut: the next one
  assert.equal(firstStep(edit(next, {op: 'move', id: b.id, by: -1}, 31), id)!.id, b.id);
  assert.equal(firstStep(edit(next, {op: 'cut', id: a.id}, 31), id)!.id, b.id);
  // once a step has a channel or is done, the offer is over
  assert.equal(stepsUnstarted(linkChannel(next, a.id, 'c', 32), id), false);
  assert.equal(stepsUnstarted(edit(next, {op: 'done', id: a.id}, 32), id), false);
});

test('the sidebar lists a project that has a channel as a place to go, and never counts its heading as a line of work', () => {
  const {m, id} = withProject();
  const before = waylines(m);
  assert.equal(before.lines.find(l => l.id === id)?.project, true);
  const next = kept(rewriteSteps(m, id, {steps: [{text: 'One'}, {text: 'Two'}]}, 30)), way = waylines(next);
  const row = way.lines.find(l => l.id === id)!;
  assert.deepEqual({project: row.project, heading: row.heading, boardId: row.boardId}, {project: true, heading: true, boardId: 'chan1'});
  assert.equal(way.total, before.total);  // a project is one thing in the count, with or without steps (tally)
  assert.ok(sideLines(way.lines, b => b === 'chan1').some(l => l.id === id));
});

test('the local session declares set_steps in the same words as the hosted chat', () => {
  type Prop = {description: string; items?: {properties: Record<string, Prop>}};
  const local = (TOOLS as unknown as {name: string; description: string; inputSchema: {properties: Record<string, Prop>}}[]).find(t => t.name === SET_STEPS.name)!;
  assert.equal(local.description, SET_STEPS.description);
  assert.equal(local.inputSchema.properties.steps.description, SET_STEPS.steps);
  for (const [k, v] of Object.entries(local.inputSchema.properties.steps.items!.properties)) assert.equal(v.description, SET_STEPS.step[k as keyof typeof SET_STEPS.step], k);
  assert.deepEqual(Object.keys(local.inputSchema.properties.steps.items!.properties).sort(), Object.keys(SET_STEPS.step).sort());
});

test('the local session declares map_view in the same words as the hosted chat', () => {
  const local = (TOOLS as unknown as {name: string; description: string; inputSchema: {properties: Record<string, {description: string}>}}[]).find(t => t.name === MAP_VIEW.name)!;
  assert.equal(local.description, MAP_VIEW.description);
  assert.equal(local.inputSchema.properties.tab.description, MAP_VIEW.tab);
  assert.equal(local.inputSchema.properties.offer.description, MAP_VIEW.offer);
});

test('a line carries its ideas, each with a few things he will be able to do, capped in code and kept with its source', () => {
  const heard = ['i want to learn quantum computing'];
  const long = 'Say why entanglement sends nothing faster than light because each side alone sees only coin flips and nothing else at all';
  const m = ok(rewrite(undefined, {goal: 'quantum computing', said: heard[0], nodes: [
    {text: 'What a qubit is', url: VIDEO, ideas: [{name: 'Qubit versus bit', can: ['Say why a qubit gives one answer', '', long, 'a', 'b']}, {name: 'qubit VERSUS bit', can: []}, {name: 'Entanglement', can: ['x y', 'y z']}, {name: 'C', can: ['1', '2']}, {name: 'D', can: ['1', '2']}, {name: 'E'}]},
    {text: 'No source yet'}]}, 10, heard));
  const a = m.nodes[0];
  assert.equal(a.ideas!.length, 4, 'four ideas at most, a repeated name once');
  assert.deepEqual(a.ideas![0].can.slice(0, 1), ['Say why a qubit gives one answer']);
  assert.equal(a.ideas![0].can.length, 3);
  assert.ok(a.ideas![0].can[1].length <= MAX.can && a.ideas![0].can[1].endsWith('…'));
  assert.deepEqual(a.ideas![1], {name: 'Entanglement', can: ['x y', 'y z']});
  assert.match(refused(rewrite(m, {nodes: [{id: a.id, text: a.text, ideas: [{name: 'Thin', can: ['only one']}]}]}, 15, heard)), /"Thin" on "What a qubit is" has one thing under it/);
  assert.match(mapLines(m), /Ideas: Qubit versus bit \(Say why a qubit gives one answer; /);
  // sent back without them they stay; on another source they go
  assert.deepEqual(ok(rewrite(m, {nodes: [{id: a.id, text: a.text}, {id: 'n2', text: 'No source yet'}]}, 20, heard)).nodes[0].ideas, a.ideas);
  assert.equal(ok(rewrite(m, {nodes: [{id: a.id, text: a.text, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}, {id: 'n2', text: 'No source yet'}]}, 20, heard)).nodes[0].ideas, undefined);
  assert.equal(ok(rewrite(m, {nodes: [{id: a.id, text: a.text, ideas: []}, {id: 'n2', text: 'No source yet'}]}, 20, heard)).nodes[0].ideas, undefined, 'an empty list takes them back');
});

test('the tab is the learner\'s and how much to offer is the tutor\'s judgment, moved by what he does; both kept across rewrites', () => {
  const heard = ['i want to learn quantum computing'];
  const m = ok(rewrite(undefined, {goal: 'quantum computing', said: heard[0], nodes: [{text: 'What a qubit is', url: VIDEO}]}, 10, heard));
  assert.equal(offerLevel(m), 1, 'some, until judged');
  const r0 = viewMap(m, {offer: 2, tab: 'ideas'}, 20);
  assert.ok(!('error' in r0));
  const lot = (r0 as {map: LearnMap; said: string}).map;
  assert.equal(lot.draft, true, 'how it is shown is not an edit of its lines');
  assert.equal(offerLevel(lot), 2);
  assert.equal(lot.tab, 'ideas');
  assert.match((r0 as {said: string}).said, /Say nothing about this number/);
  assert.equal(offerLevel(edit(lot, asEdit({op: 'offer-by', by: 1})!, 21)), 2, 'never past a lot');
  assert.equal(offerLevel(edit(edit(lot, {op: 'offer-by', by: -1}, 22), {op: 'offer-by', by: -1}, 23)), 1, 'what he does never takes it to none');
  const less = (viewMap(lot, {offer: 0}, 23) as {map: LearnMap}).map;
  assert.equal(offerLevel(less), 0, 'none is the tutor\'s to set');
  assert.equal(offerLevel(edit(less, {op: 'offer-by', by: 1}, 24)), 0, 'and only the tutor lifts it');
  assert.equal(asEdit({op: 'offer', level: 2}), null, 'his screen never sets it');
  const again = ok(rewrite(less, {nodes: [{id: 'n1', text: 'What a qubit is'}]}, 30, heard));
  assert.equal(again.tab, 'ideas');
  assert.equal(again.offer, 0);
  assert.equal(edit(again, {op: 'tab', tab: 'material'}, 40).tab, undefined);
  assert.equal(asEdit({op: 'tab', tab: 'both'}), null);
  assert.ok('error' in viewMap(again, {offer: 5}, 50));
});

test('a thing written twice under one idea is kept once', () => {
  assert.deepEqual(ideasOf([{name: 'Qubits', can: ['Say what a qubit is', 'say what a qubit is', 'Name a gate']}]), [{name: 'Qubits', can: ['Say what a qubit is', 'Name a gate']}]);
});
