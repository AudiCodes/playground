import {test} from 'node:test';
import assert from 'node:assert/strict';
import {asAction, takeActions} from './actions';

test('takeActions strips a complete marker and returns its action', () => {
  const r = takeActions('Opening it now.\n\n<pg-action>{"do":"open_video","title":"Tesla AI Day 2021","speaker":"Andrej Karpathy","start_seconds":2881.7}</pg-action>\n\nStart at the data engine part.');
  assert.equal(r.text, 'Opening it now.\n\nStart at the data engine part.');
  assert.deepEqual(r.actions, [{do: 'open_video', title: 'Tesla AI Day 2021', speaker: 'Andrej Karpathy', start_seconds: 2881}]);
});

test('takeActions keeps the order of several actions', () => {
  const r = takeActions('<pg-action>{"do":"open_page","url":"https://sre.google/sre-book/monitoring-distributed-systems/"}</pg-action>\n\nA\n\n<pg-action>{"do":"seek_video","seconds":90}</pg-action>\n\nB');
  assert.deepEqual(r.actions.map(a => a.do), ['open_page', 'seek_video']);
  assert.equal(r.text, 'A\n\nB');
});

test('takeActions hides a marker that is still streaming', () => {
  assert.deepEqual(takeActions('Here.\n\n<pg-action>{"do":"open_vid'), {text: 'Here.\n\n', actions: []});
  assert.deepEqual(takeActions('Here.\n\n<pg-ac'), {text: 'Here.\n\n', actions: []});
  assert.deepEqual(takeActions('Here. <'), {text: 'Here.', actions: []});
  assert.equal(takeActions('if a < b then').text, 'if a < b then');
  assert.equal(takeActions('plain text').text, 'plain text');
});

test('takeActions drops markers that are not valid actions', () => {
  const r = takeActions('x\n\n<pg-action>{"do":"run","cmd":"rm"}</pg-action>\n\ny\n\n<pg-action>not json</pg-action>\n\nz');
  assert.deepEqual(r.actions, []);
  assert.equal(r.text, 'x\n\ny\n\nz');
});

test('asAction validates shapes', () => {
  assert.equal(asAction({do: 'open_video'}), null);
  assert.equal(asAction({do: 'open_video', title: '  '}), null);
  assert.equal(asAction({do: 'open_page', url: 'javascript:alert(1)'}), null);
  assert.equal(asAction({do: 'open_page', url: 'file:///etc/passwd'}), null);
  assert.deepEqual(asAction({do: 'open_page', url: 'https://example.com/a', title: 'A', extra: 1}), {do: 'open_page', url: 'https://example.com/a', title: 'A'});
  assert.equal(asAction({do: 'seek_video', seconds: -1}), null);
  assert.equal(asAction({do: 'seek_video', seconds: '90'}), null);
  assert.deepEqual(asAction({do: 'seek_video', seconds: 90.9}), {do: 'seek_video', seconds: 90});
  assert.deepEqual(asAction({do: 'open_video', title: 'T', start_seconds: -5}), {do: 'open_video', title: 'T'});
});

test('image rows stay in the text for the session and are dropped for anyone else', () => {
  const row = '<pg-action>{"do":"show_images","query":"robot hand","images":[{"thumb":"https://t.example/1.jpg","url":"https://i.example/1.jpg","title":"Hand","page":"https://s.example/p","site":"s.example"}]}</pg-action>';
  const text = `A hand.\n\n${row}\n\nLook.\n\n<pg-action>{"do":"seek_video","seconds":90}</pg-action>`;
  const kept = takeActions(text, true);
  assert.deepEqual(kept.actions, [{do: 'seek_video', seconds: 90}]);
  assert.equal(kept.text.trimEnd(), `A hand.\n\n${row}\n\nLook.`);
  assert.equal(takeActions(text).text.trimEnd(), 'A hand.\n\nLook.');
  assert.equal(takeActions(`A hand.\n\n${row.slice(0, 40)}`, true).text.trimEnd(), 'A hand.');  // a row still being written is not shown as text
});

test('a request to make a test from the gathered sources carries its title, goal, parts and mode, or is dropped', () => {
  const ok = {do: 'build_test', title: 'IB midterm', goal: 'Midterm on Friday', parts: 'both', mode: 'normal', count: 4, extra: 1};
  assert.deepEqual(asAction(ok), {do: 'build_test', title: 'IB midterm', goal: 'Midterm on Friday', parts: 'both', mode: 'normal', count: 4});
  assert.deepEqual(asAction({...ok, count: 9}), {do: 'build_test', title: 'IB midterm', goal: 'Midterm on Friday', parts: 'both', mode: 'normal'});
  for (const bad of [{...ok, title: ''}, {...ok, goal: undefined}, {...ok, parts: 'all'}, {...ok, mode: 'hard'}]) assert.equal(asAction(bad), null);
  const taken = takeActions(`Ready.\n\n<pg-action>${JSON.stringify(ok)}</pg-action>`, true);  // the line is a request, never shown as text
  assert.deepEqual([taken.text.trimEnd(), taken.actions], ['Ready.', [{do: 'build_test', title: 'IB midterm', goal: 'Midterm on Friday', parts: 'both', mode: 'normal', count: 4}]]);
});

test('the tutor\'s ask_learner rides in the answer as questions the chat can draw, and unusable ones are dropped', () => {
  const line = '<pg-action>{"do":"ask","questions":[{"id":"section","header":"Section","prompt":"Which part of the SAT?","options":[{"label":"Math"},{"label":"Both","preset":true}],"skip":true}],"no":"Just draft it"}</pg-action>';
  const taken = takeActions(`The SAT has two sections.\n${line}\n`);
  assert.equal(taken.text.trimEnd(), 'The SAT has two sections.');
  assert.deepEqual(taken.actions, [{do: 'ask', questions: [{id: 'section', kind: 'choice', header: 'Section', prompt: 'Which part of the SAT?', options: [{label: 'Math'}, {label: 'Both', preset: true}], allowOther: true, otherHint: 'Type your answer', multi: false}], no: 'Just draft it'}]);
  const offer = {kind: 'open_line', prompt: 'Open the Preskill paper?', options: [{label: 'Open it'}], line: 'n2'};
  assert.deepEqual(asAction({do: 'offer', offer: {...offer, junk: 1}}), {do: 'offer', offer});
  assert.equal(asAction({do: 'offer', offer: {...offer, line: undefined}}), null);
  assert.equal(asAction({do: 'ask', questions: []}), null);
  assert.equal(asAction({do: 'ask', questions: [{id: 'a', header: 'A'}]}), null);
});

test('the tutor asks for a test on the whole whiteboard or on one paper, never on a chat, and says whether the learner asked', () => {
  assert.deepEqual(asAction({do: 'make_test', source: 'whiteboard', asked: true}), {do: 'make_test', source: 'whiteboard', asked: true});
  assert.deepEqual(asAction({do: 'make_test', source: 'paper', asked: false, first: 3, last: 5}), {do: 'make_test', source: 'paper', asked: false, first: 3, last: 5});
  // a session from before, still saying "chat": it gets the whole whiteboard, and who asked is left for the learner's words to decide
  assert.deepEqual(asAction({do: 'make_test', source: 'chat'}), {do: 'make_test', source: 'whiteboard'});
  assert.deepEqual(asAction({do: 'make_test'}), {do: 'make_test', source: 'whiteboard'});
});

test('a drawing asked for by the tutor is an action carrying its checked spec', () => {
  const spec = {direction: 'right', nodes: [{id: 'a', label: 'Sunlight', role: 'input'}, {id: 'b', label: 'Sugar', role: 'output'}], edges: [{from: 'a', to: 'b', label: 'feeds'}]};
  const r = takeActions(`Here it is.\n\n<pg-action>${JSON.stringify({do: 'draw_sketch', spec, replace: true})}</pg-action>\n\nStart on the left.`);
  assert.equal(r.text, 'Here it is.\n\nStart on the left.');
  assert.deepEqual(r.actions, [{do: 'draw_sketch', spec, replace: true}]);
  assert.deepEqual(asAction({do: 'draw_sketch', spec: {...spec, direction: 'up', nodes: [...spec.nodes, {id: 'c', label: 'Odd', role: 'nope'}]}}), {do: 'draw_sketch', replace: false, spec: {...spec, direction: 'down', nodes: [...spec.nodes, {id: 'c', label: 'Odd', role: 'process'}]}});
  assert.equal(asAction({do: 'draw_sketch', spec: {nodes: [spec.nodes[0]], edges: []}}), null, 'a spec that cannot be drawn is no action');
  assert.equal(asAction({do: 'draw_sketch'}), null);
});

test('an open the learner asked for carries that through; anything but true is an ordinary offer', () => {
  assert.deepEqual(asAction({do: 'open_page', url: 'https://arxiv.org/abs/1803.10122', title: 'World Models', asked: true}), {do: 'open_page', url: 'https://arxiv.org/abs/1803.10122', title: 'World Models', asked: true});
  assert.deepEqual(asAction({do: 'open_page', url: 'https://arxiv.org/abs/1803.10122', asked: 'yes'}), {do: 'open_page', url: 'https://arxiv.org/abs/1803.10122'});
  assert.deepEqual(asAction({do: 'open_video', title: 'World Models, Explained', asked: true}), {do: 'open_video', title: 'World Models, Explained', asked: true});
  assert.equal(asAction({do: 'open_page', url: 'http://192.168.1.1/', asked: true}), null);  // asked for or not, never a private address
});

test('a channel\'s "open the next one" reaches the whiteboard as the line to open, by its id only', () => {
  assert.deepEqual(takeActions('Opening it.\n<pg-action>{"do":"open_line","id":"n12"}</pg-action>', true).actions, [{do: 'open_line', id: 'n12'}]);
  assert.deepEqual(takeActions('<pg-action>{"do":"open_line","id":"../x"}</pg-action>ok', true).actions, []);
});
