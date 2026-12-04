import {test} from 'node:test';
import assert from 'node:assert/strict';
import {COMMANDS, SKILLS, STARTERS, mapRun, markedAt, stepMark, exactCommand, fitsModel, helpLines, menuFor, parseCommand, turnOf, type Place, type Scene, type Seat, type Turn} from './commands';
import {placeOf} from './place';

const MODELS = [
  {id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5'}, {id: 'claude-opus-5-5', label: 'Claude Opus 5.5'},
  {id: 'claude-fable-5-2', label: 'Claude Fable 5.2'}, {id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5'},
];
const scene = (over: Partial<Scene> = {}): Scene => ({streaming: false, hasThread: true, hasAsked: true, models: MODELS, model: 'claude-sonnet-5-5', defaultModel: 'claude-sonnet-5-5', canEffort: true, effort: null, place: {kind: 'chat'}, seat: {at: 'main', mapped: false}, ...over});
const labels = (text: string, s = scene()) => menuFor(text, s).map(i => i.label);

test('only a one-line "/word" or "/word argument" is a command line', () => {
  assert.deepEqual(parseCommand('/'), {name: '', arg: null});
  assert.deepEqual(parseCommand('/Model'), {name: 'model', arg: null});
  assert.deepEqual(parseCommand('/model '), {name: 'model', arg: ''});
  assert.deepEqual(parseCommand('/model  Opus '), {name: 'model', arg: 'opus'});
  assert.equal(parseCommand('/usr/bin/env is what?'), null);
  assert.equal(parseCommand('what is /clear'), null);
  assert.equal(parseCommand(' /clear'), null);
  assert.equal(parseCommand('/clear\nand more'), null);
  assert.equal(parseCommand('/3d plot'), null);
});

test('a bare slash lists every command and typing filters them', () => {
  assert.deepEqual(labels('/'), ['/map', '/explain-back', '/brief', '/clear', '/context', '/retry', '/help']);
  assert.deepEqual(labels('/c'), ['/clear', '/context']);
  assert.deepEqual(labels('/cl'), ['/clear']);
  assert.deepEqual(labels('/zzz'), []);
  assert.deepEqual(labels('/q'), []);  // /quiz is gone: it was /test with a score
  assert.equal(exactCommand('/quiz', scene()), null);
  assert.deepEqual(labels('/usr/bin/env is what?'), []);
});

test('a command that takes nothing is not one once words follow it', () => {
  assert.deepEqual(labels('/clear '), ['/clear']);
  assert.deepEqual(labels('/help me with this'), []);
  assert.deepEqual(labels('/clear the board please'), []);
});

test('no /model and no /effort: the app picks the model, and a typed /model is just a message', () => {
  assert.deepEqual(labels('/model '), []);
  assert.deepEqual(labels('/effort '), []);
  assert.equal(exactCommand('/model opus', scene()), null);
  assert.equal(exactCommand('/effort high', scene()), null);
});

test('a model fits by the start of its label, a word in it, or its id', () => {
  const m = {id: 'openai/gpt-6.1-sol', label: 'GPT-6.1 Sol'};
  for (const a of ['', 'gpt', 'sol', 'openai', 'gpt-6.1 s']) assert.ok(fitsModel(m, a), a);
  for (const a of ['pt', 'opus']) assert.ok(!fitsModel(m, a), a);
});

test('clear and retry are held back while an answer streams, with the reason', () => {
  const busy = menuFor('/', scene({streaming: true}));
  assert.equal(busy.find(i => i.label === '/clear')!.disabled, 'Wait for the answer, or stop it');
  assert.equal(busy.find(i => i.label === '/retry')!.disabled, 'Wait for the answer, or stop it');
  assert.equal(busy.find(i => i.label === '/help')!.disabled, undefined);
  const fresh = menuFor('/', scene({hasThread: false, hasAsked: false}));
  assert.equal(fresh.find(i => i.label === '/clear')!.disabled, 'Nothing to clear yet');
  assert.equal(fresh.find(i => i.label === '/retry')!.disabled, 'Nothing to ask again yet');
});

test('with the menu closed, a whole command still runs and anything less is a message', () => {
  assert.deepEqual(exactCommand('/clear', scene())!.run, {do: 'clear'});
  assert.equal(exactCommand('/cle', scene()), null);
  assert.equal(exactCommand('/usr/bin/env is what?', scene()), null);
});

// ---- skills: a command that is a prompt the tutor runs, shaped by where the chat is

const MAP: Place = {kind: 'map', goal: 'Read the frontier research on world models', done: [{text: 'World Models explained in 10min', verdict: 'training in the dream clicked'}], open: 4};
const VIDEO: Place = {kind: 'source', what: 'video', title: 'Yann LeCun: World Models', sources: 1};

test('a skill is one entry: a name, one line of what it does, and what running it comes to', () => {
  assert.deepEqual(SKILLS.map(k => k.id), ['test', 'explain-back', 'brief']);
  for (const k of SKILLS) {
    assert.ok(COMMANDS.some(c => c.id === k.id), k.id);
    for (const p of [MAP, VIDEO, {kind: 'chat'} as Place]) { const h = k.hint(p); assert.ok(h.length > 10 && h.length < 70 && !h.includes('\u2014'), `${k.id}: ${h}`); }
  }
  assert.deepEqual(parseCommand('/explain-back'), {name: 'explain-back', arg: null});
  assert.deepEqual(labels('/e'), ['/explain-back']);
  assert.deepEqual(exactCommand('/test', scene())!.run, {do: 'skill', id: 'test'});
  assert.equal(menuFor('/test', scene({streaming: true}))[0].disabled, 'Wait for the answer, or stop it');
});

test('/test is a quiet alias of "Test me": it runs when typed in full, makes a kept test, and is never listed', () => {
  assert.equal(menuFor('/test', scene({place: MAP}))[0].hint, 'A test on the lines you finished, kept under Tests');
  assert.equal(menuFor('/test', scene({place: VIDEO}))[0].hint, 'A test on this video, kept under Tests');
  assert.ok(!labels('/').includes('/test') && !labels('/t').includes('/test'));
  for (const place of [MAP, VIDEO, {kind: 'chat'} as Place]) assert.deepEqual(turnOf('test', scene({place})), {app: 'check'});
});

test('/test takes a number, "all" or words, and runs with what was typed', () => {
  assert.deepEqual(menuFor('/test 10', scene()).map(i => [i.label, i.run]), [['/test 10', {do: 'skill', id: 'test', arg: '10'}]]);
  assert.deepEqual(exactCommand('/test decoherence', scene())!.run, {do: 'skill', id: 'test', arg: 'decoherence'});
  assert.deepEqual(exactCommand('/test', scene())!.run, {do: 'skill', id: 'test'});
  assert.equal(menuFor('/brief now', scene()).length, 0);  // a skill that takes nothing still takes nothing
  assert.ok(!helpLines(scene()).some(l => l.name.startsWith('/test')));
});

test('with nothing covered yet a skill is one line and no tutor turn', () => {
  const fresh: Place = {...MAP, done: []};
  for (const id of ['explain-back', 'brief']) { const got: Turn = turnOf(id, scene({place: fresh}))!; assert.ok('say' in got && got.say.startsWith('Nothing on your map is finished yet'), id); }
  const bare = turnOf('explain-back', scene({hasThread: false}))!;
  assert.ok('say' in bare);
  assert.ok('tell' in turnOf('explain-back', scene())!);  // a chat that holds a conversation is ground enough
  assert.equal(turnOf('nope', scene()), null);
});

test('/brief is the whiteboard\'s brief off a map page, and a short one in the chat on it', () => {
  assert.deepEqual(turnOf('brief', scene({place: {...VIDEO, sources: 2}})), {app: 'brief'});
  const one: Turn = turnOf('brief', scene({place: VIDEO}))!;  // the whiteboard's brief needs two sources: one is briefed in the chat
  assert.ok('tell' in one && one.tell.includes('"Yann LeCun: World Models"') && one.tell.includes('skeptical'));
  assert.deepEqual(turnOf('brief', scene()), {app: 'brief'});
  const t = turnOf('brief', scene({place: MAP}))!;
  assert.ok('tell' in t && t.tell.includes('4 lines are still open') && t.tell.includes('Do not change the map'));
});

test('where a chat is: a map page by its finished lines, a channel by its open source, else alone', () => {
  const map = {goal: 'g', seq: 3, at: 1, nodes: [{id: 'n1', text: 'Part one', state: 'open' as const, children: [{id: 'n2', text: 'A video', state: 'done' as const, verdict: 'clear'}, {id: 'n3', text: 'A paper', state: 'open' as const}]}, {id: 'n4', text: 'Dropped', state: 'cut' as const}]};
  assert.deepEqual(placeOf(map, [{kind: 'chat'}, {kind: 'map'}]), {kind: 'map', goal: 'g', done: [{text: 'A video', verdict: 'clear'}], open: 1});
  assert.deepEqual(placeOf(null, [{kind: 'chat'}, {kind: 'video', src: 'abc', title: 'T'}]), {kind: 'source', what: 'video', title: 'T', sources: 1});
  assert.deepEqual(placeOf(null, [{kind: 'doc', src: 'u'}]), {kind: 'source', what: 'paper', title: 'the paper', sources: 1});
  assert.deepEqual(placeOf(undefined, [{kind: 'chat'}, {kind: 'video'}]), {kind: 'chat'});
});

test('Enter on a bare "/" runs nothing: no command is marked until a letter is typed or one is chosen', () => {
  const all = menuFor('/', scene());
  assert.equal(markedAt('/', null, all, false), -1);
  assert.equal(markedAt(' / ', null, all, false), -1);
  // a letter narrows the list and marks its first command; an arrow or the pointer chooses one on the bare list
  assert.equal(markedAt('/t', null, menuFor('/t', scene()), false), 0);
  assert.equal(markedAt('/', 2, all, false), 2);
  assert.equal(stepMark(-1, 1, all.length), 0);
  assert.equal(stepMark(-1, -1, all.length), all.length - 1);
  assert.equal(stepMark(all.length - 1, 1, all.length), 0);
  // the list opened by its button over a draft marks its first command, as before
  assert.equal(markedAt('half a question', null, all, true), 0);
});

// ---- /map

const HEAD = {id: 'b1', title: 'Quantum computing'};
const at = (seat: Seat, over: Partial<Scene> = {}) => scene({seat, ...over});
const hintOfMap = (s: Scene) => menuFor('/map', s)[0].hint;
const dockOf = (s: Scene) => { const r = mapRun(s); assert.ok('dock' in r); return r.dock; };

test('/map is the first command, is named among the starters, and its hint says what it does where the chat is', () => {
  assert.equal(COMMANDS[0].id, 'map');
  assert.equal(STARTERS[0], 'map');
  assert.match(hintOfMap(at({at: 'main', mapped: false})), /^Start a map/);
  assert.match(hintOfMap(at({at: 'main', mapped: true})), /^Change your map/);
  assert.match(hintOfMap(at({at: 'channel', head: HEAD, line: 'Preskill'})), /where this channel sits on your map/);
  assert.match(hintOfMap(at({at: 'project', head: HEAD, title: 'Mockup', steps: 3})), /this project's steps/);
  assert.equal(menuFor('/map', at({at: 'main', mapped: true}, {streaming: true}))[0].disabled, 'Wait for the answer, or stop it');
});

test('/map on a main session with no map is a turn that asks on the box, never in the answer', () => {
  const none = mapRun(at({at: 'main', mapped: false}, {hasThread: false}));
  assert.ok('tell' in none && /ask_learner[\s\S]*"What do you want to learn\?"/.test(none.tell) && /Never write a question in the answer/.test(none.tell));
  const some = mapRun(at({at: 'main', mapped: false}, {hasThread: true}));
  assert.ok('tell' in some && /"no" as "Skip, just draft it"/.test(some.tell));
});

test('/map on a main session with a map shows it and asks what to change, as a card with a no and no tutor turn', () => {
  const run = mapRun(at({at: 'main', mapped: true}));
  assert.equal(run.show, true);
  const d = dockOf(at({at: 'main', mapped: true}));
  assert.equal(d.asked.asks[0].prompt, 'What do you want to change on your map?');
  assert.deepEqual(d.asked.asks[0].options!.map(o => o.label), ['Add something', 'Make it shorter', 'Change the order']);
  assert.equal(d.no, 'Nothing'); assert.equal(d.key, undefined);  // asked for, so a no is not remembered
});

test('/map in a channel says where the channel sits and offers the way there', () => {
  const d = dockOf(at({at: 'channel', head: HEAD, line: 'Preskill, NISQ era', under: ['Hardware']}));
  assert.equal(d.asked.asks[0].prompt, '"Preskill, NISQ era" is a line on your map, under "Hardware". Go to it there?');
  assert.deepEqual(d.asked.asks[0].options!.map(o => o.act), [{do: 'go', boardId: 'b1'}]);
  assert.equal(d.no, 'Stay here');
  assert.match(dockOf(at({at: 'channel', head: HEAD})).asked.asks[0].prompt, /is not a line on its map/);
  assert.match(dockOf(at({at: 'channel', head: HEAD, line: 'X', cut: true})).asked.asks[0].prompt, /was cut from your map/);
});

test('/map in a project shows its small map: with no steps the tutor drafts them, with steps it asks what to change', () => {
  const empty = mapRun(at({at: 'project', head: HEAD, title: 'Mockup', steps: 0}));
  assert.ok(empty.show && 'tell' in empty && /no steps yet\. Draft them/.test(empty.tell));
  const run = mapRun(at({at: 'project', head: HEAD, title: 'Mockup', steps: 4}));
  assert.equal(run.show, true);
  const d = dockOf(at({at: 'project', head: HEAD, title: 'Mockup', steps: 4}));
  assert.deepEqual(d.asked.asks[0].options!.map(o => o.label), ['Add a step', 'Redo the steps', 'Go to the main map']);
  assert.ok('say' in mapRun(at({at: 'none'})));
});
