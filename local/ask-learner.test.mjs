import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TOOLS, call, toAction, toolsFor} from './board-tools.mjs';

const tool = TOOLS.find(t => t.name === 'ask_learner');
const SECTION = {id: 'section', header: 'Section', prompt: 'Which part of the SAT?', options: [{label: 'Math', hint: '70 minutes'}, {label: 'Reading and Writing'}, {label: 'Both', preset: true}]};

test('ask_learner is a tool beside make_test, and a chat on this Mac may call it', () => {
  assert.ok(tool, 'the tool is offered');
  assert.equal(TOOLS[TOOLS.findIndex(t => t.name === 'make_test') + 1].name, 'ask_learner');
  for (const kind of ['main', 'channel', 'plain', 'builder']) assert.ok(toolsFor({kind}).some(t => t.name === 'ask_learner'), kind);
});

test('its schema takes one to three questions, each with an id, a header and a prompt, and two to five choices when it has any', () => {
  const q = tool.inputSchema.properties.questions;
  assert.deepEqual(tool.inputSchema.required, ['questions']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['questions', 'no']);
  assert.deepEqual([q.minItems, q.maxItems], [1, 3]);
  assert.deepEqual(q.items.required, ['id', 'header', 'prompt']);
  assert.deepEqual(Object.keys(q.items.properties), ['id', 'header', 'prompt', 'options', 'multi', 'quiz']);
  assert.deepEqual([q.items.properties.options.minItems, q.items.properties.options.maxItems], [2, 5]);
  assert.deepEqual(Object.keys(q.items.properties.options.items.properties), ['label', 'hint', 'preset', 'right']);
  assert.equal(tool.inputSchema.additionalProperties, false);
});

test('its description tells the tutor to stop and wait, and never to ask what is already known', () => {
  assert.match(tool.description, /stop after calling this and wait/);
  assert.match(tool.description, /Never ask what the answers so far/);
});

test('a call becomes one request to the chat, with only the known fields kept', () => {
  assert.deepEqual(toAction('ask_learner', {questions: [{...SECTION, junk: 1}, {id: 'class', header: 'Class', prompt: 'Which class?', multi: true}], extra: true}),
    {do: 'ask', questions: [SECTION, {id: 'class', header: 'Class', prompt: 'Which class?'}]});
  assert.deepEqual(toAction('ask_learner', {questions: [{id: 'a', header: 'A', prompt: 'Pick any?', options: [{label: 'One'}, {label: 'Two', preset: true, x: 1}], multi: true}]}),
    {do: 'ask', questions: [{id: 'a', header: 'A', prompt: 'Pick any?', options: [{label: 'One'}, {label: 'Two', preset: true}], multi: true}]});
});

test('a call the chat could not draw asks nothing: no questions, more than three, a question with no prompt, an id used twice', () => {
  const q = {id: 'a', header: 'A', prompt: 'One?'};
  for (const bad of [{}, {questions: []}, {questions: 'x'}, {questions: [q, {...q, id: 'b'}, {...q, id: 'c'}, {...q, id: 'd'}]}, {questions: [{id: 'a', header: 'A'}]}, {questions: [q, q]}, {questions: [null]}])
    assert.equal(toAction('ask_learner', bad), null, JSON.stringify(bad));
});

test('the tutor is told the question is showing, to stop there, and not to repeat it in words', async () => {
  const r = await call('ask_learner', {questions: [SECTION]});
  assert.ok(!r.isError);
  assert.match(r.content[0].text, /Stop here: end your turn now, with no more words/);
  assert.match(r.content[0].text, /next message/);
  assert.match(r.content[0].text, /Do not repeat the question/);
  const refused = await call('ask_learner', {questions: []});
  assert.ok(refused.isError);
});

test('a set may carry its own no, which the chat shows as the one press that ends it; a skip flag is not the tutor\'s to set', () => {
  assert.deepEqual(toAction('ask_learner', {questions: [{...SECTION, skip: false}], no: 'Skip, just draft it'}), {do: 'ask', questions: [SECTION], no: 'Skip, just draft it'});
  assert.equal(toAction('ask_learner', {questions: [SECTION], no: 'x'.repeat(40)}).no.length, 24, 'a long one is cut to what the button holds');
  assert.match(tool.description, /skip any question/);
  assert.match(tool.description, /never in your answer/);
});

const offer = TOOLS.find(t => t.name === 'offer_learner');

test('offer_learner sits beside ask_learner, for the tutor\'s chats and not for one that builds a test', () => {
  assert.equal(TOOLS[TOOLS.findIndex(t => t.name === 'ask_learner') + 1].name, 'offer_learner');
  for (const kind of ['main', 'channel', 'plain']) assert.ok(toolsFor({kind}).some(t => t.name === 'offer_learner'), kind);
  assert.ok(!toolsFor({kind: 'builder'}).some(t => t.name === 'offer_learner'));
  assert.deepEqual(offer.inputSchema.required, ['kind', 'prompt', 'options']);
  assert.deepEqual(offer.inputSchema.properties.kind.enum, ['draft_map', 'open_line', 'say_back', 'skill', 'choice', 'where_next', 'start_project']);
  assert.match(offer.description, /none is written in your answer/);
  assert.match(offer.description, /never shown again/);
});

test('an offer becomes one request to the chat; one with nothing a no could be remembered under is refused', () => {
  assert.deepEqual(toAction('offer_learner', {kind: 'open_line', prompt: 'Open the Preskill paper?', options: [{label: 'Open it', junk: 1}], line: 'n2', extra: 1}),
    {do: 'offer', offer: {kind: 'open_line', prompt: 'Open the Preskill paper?', options: [{label: 'Open it'}], line: 'n2'}});
  assert.equal(toAction('offer_learner', {kind: 'choice', prompt: 'Shorter?', options: [{label: 'A'}, {label: 'B'}, {label: 'C'}], topic: 'shorter source'}).offer.options.length, 2);
  assert.equal(toAction('offer_learner', {kind: 'where_next', prompt: 'Where next?', options: [1, 2, 3, 4, 5, 6].map(n => ({label: `Step ${n}`}))}).offer.options.length, 5);
  for (const bad of [{kind: 'open_line', prompt: 'Open it?', options: [{label: 'Open it'}]}, {kind: 'open_line', prompt: 'Open it?', options: [{label: 'Open it'}], line: 'three'}, {kind: 'skill', prompt: 'Try it?', options: [{label: 'Try'}], skill: 'dance'},
    {kind: 'choice', prompt: 'This?', options: [{label: 'Yes'}]}, {kind: 'draft_map', prompt: 'Draft?', options: []}, {kind: 'nag', prompt: 'x', options: [{label: 'y'}]}, {kind: 'draft_map', options: [{label: 'Draft it'}]}])
    assert.equal(toAction('offer_learner', bad), null, JSON.stringify(bad));
});

test('the tutor is told the offer is showing, to stop there, and never to make it again after a no', async () => {
  const r = await call('offer_learner', {kind: 'draft_map', prompt: 'Draft a map for this?', options: [{label: 'Draft it'}]});
  assert.ok(!r.isError);
  assert.match(r.content[0].text, /with no question and no offer in them/);
  assert.doesNotMatch(r.content[0].text, /Stop here/, 'lines written after an offer are kept: only a question cuts the answer off');
  assert.match(r.content[0].text, /never make this offer again/);
});

test('an offer to start a project carries the project in the learner\'s words, and is refused without them', () => {
  assert.deepEqual(toAction('offer_learner', {kind: 'start_project', prompt: 'Start this as a project?', options: [{label: 'Start it'}], topic: 'a 3D mockup of a quantum computer in Blender, with the cables and the chip'}),
    {do: 'offer', offer: {kind: 'start_project', prompt: 'Start this as a project?', options: [{label: 'Start it'}], topic: 'a 3D mockup of a quantum computer in Blender, with the cables and the chip'}});
  assert.equal(toAction('offer_learner', {kind: 'start_project', prompt: 'Start this as a project?', options: [{label: 'Start it'}]}), null);
});

// ---- a check's questions are written by the app (convex/checkWrite.ts), never by the tutor

test('the tutor has no check tool: questions with keys are not its to write', () => {
  assert.ok(!TOOLS.some(t => t.name === 'check_learner'));
  assert.equal(toAction('check_learner', {questions: [{idea: 'k1', q: 'A question?', kind: 'taps', options: ['a', 'b'], right: 0}]}), null);
});

test('a question may carry its key: the one right choice, marked, and never more than the mark', () => {
  const got = toAction('ask_learner', {questions: [{id: 'q', header: 'Chapter', prompt: 'What stops?', options: [{label: 'One', right: true}, {label: 'Two', right: 'yes'}]}]});
  assert.deepEqual(got.questions[0].options, [{label: 'One', right: true}, {label: 'Two'}]);
  assert.equal(tool.inputSchema.properties.questions.items.properties.options.items.properties.right.type, 'boolean');
});

test('a question sent with one choice keeps it, with "Not now" beside it', () => {
  const a = toAction('ask_learner', {questions: [{id: 'goal', header: 'Goal', prompt: 'Take this goal for the project?', options: [{label: 'Take this goal'}]}]});
  assert.deepEqual(a.questions[0].options.map(o => o.label), ['Take this goal', 'Not now']);
});

test('a quiz question is passed on as one, and a question with a right choice is one too', () => {
  const opts = [{label: '0.36'}, {label: '0.6'}];
  assert.equal(toAction('ask_learner', {questions: [{id: 'q', header: 'Quiz', prompt: 'Which?', quiz: true, options: opts}]}).questions[0].quiz, true);
  assert.equal(toAction('ask_learner', {questions: [{id: 'q', header: 'Stop', prompt: 'Which?', options: [{label: 'A', right: true}, {label: 'B'}]}]}).questions[0].quiz, true);
  assert.equal(toAction('ask_learner', {questions: [{id: 'q', header: 'Exam', prompt: 'When?', options: opts}]}).questions[0].quiz, undefined);
});
