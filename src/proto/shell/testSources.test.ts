import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KIND_ASK, TEST_KINDS, asksFor, kindOf, type Given} from './testSources';

// pick a kind by the name on its choice, as the screen does, and read the questions it then asks
const asked = (label: string, g: Given = {}) => {
  const k = kindOf(label);
  assert.ok(k, `a "${label}" choice is offered`);
  return k.asks(g);
};
const labels = (label: string, id: string, g: Given = {}) => asked(label, g).find(q => q.id === id)?.options?.map(o => o.label);

test('a new test first asks what kind it is, with the four kinds in this order, each explained in one line', () => {
  assert.equal(KIND_ASK.prompt, 'What are you studying for?');
  assert.deepEqual(KIND_ASK.options?.map(o => o.label), ['Standard exam', 'School test', 'From a whiteboard', 'Something else']);
  for (const o of KIND_ASK.options!) assert.ok(o.hint && !o.hint.includes('\n'), `${o.label} says what it is in one line`);
  assert.equal(KIND_ASK.must, true);
  assert.equal(KIND_ASK.allowOther, false);
  assert.deepEqual(asksFor(undefined, {}), [KIND_ASK]);
  assert.deepEqual(asksFor(kindOf('Standard exam'), {}).map(q => q.id), ['kind', 'exam', 'date', 'material']);
});

test('a standard exam asks which exam, when it is, and what to build from', () => {
  const qs = asked('Standard exam');
  assert.deepEqual(qs.map(q => [q.id, q.prompt, !q.must]), [['exam', 'Which exam are you taking?', false], ['date', 'When is the exam?', true], ['material', 'What should I build it from?', true]]);
  assert.deepEqual(labels('Standard exam', 'exam'), ['SAT', 'ACT', 'An AP exam', 'GMAT']);
  assert.equal(qs[0].allowOther, true, 'any other exam can be typed');
  assert.deepEqual(labels('Standard exam', 'date'), ['This week', 'In 1 to 2 weeks', 'In a month or more', 'No date yet']);
  assert.equal(qs[2].multi, true);
  assert.deepEqual(labels('Standard exam', 'material'), ['Official practice material', 'YouTube videos', 'My own notes or files']);
  assert.deepEqual(qs[2].options!.filter(o => o.preset).map(o => o.label), ['Official practice material']);
});

test('a school test with no school site saved asks where the class posts its material first', () => {
  const qs = asked('School test');
  assert.deepEqual(qs.map(q => q.id), ['site', 'class', 'date', 'material']);
  assert.deepEqual(labels('School test', 'site'), ['Canvas', 'Blackboard', 'Google Classroom', "It isn't online"]);
  assert.equal(qs[1].kind, 'text');
  assert.deepEqual(labels('School test', 'material'), ['Old exams from the class', 'YouTube videos', 'My own notes or files']);
});

test('with a school site saved, the site is not asked for and is offered as material, chosen already', () => {
  const g = {school: 'https://canvas.school.edu'}, qs = asked('School test', g);
  assert.deepEqual(qs.map(q => q.id), ['class', 'date', 'material']);
  assert.deepEqual(labels('School test', 'material', g), ['My school site', 'Old exams from the class', 'YouTube videos', 'My own notes or files']);
  assert.deepEqual(qs[2].options!.filter(o => o.preset).map(o => o.label), ['My school site', 'Old exams from the class']);
  assert.ok(!JSON.stringify(qs).includes('canvas.school.edu'), 'the address itself is never put in a question');
});

test('connected sources that are on are offered as material in every kind that gathers, and only those', () => {
  const g = {connected: ['Google Drive', 'Notion', 'Gmail', 'Google Calendar']};
  for (const kind of ['Standard exam', 'School test', 'Something else']) {
    const got = labels(kind, 'material', g)!;
    assert.deepEqual(got.slice(-4), ['YouTube videos', 'Google Drive', 'Notion', 'My own notes or files'], kind);
    assert.ok(!got.includes('Gmail') && !got.includes('Google Calendar'), 'mail and the calendar are not study material');
  }
  assert.deepEqual(labels('Standard exam', 'material', {connected: ['Notion']}), ['Official practice material', 'YouTube videos', 'Notion', 'My own notes or files']);
  assert.match(asked('Standard exam', g)[2].options!.find(o => o.label === 'Google Drive')!.hint!, /^Connected/);
});

test('something else asks for the topic in the learner\'s own words, then the date and the material', () => {
  const qs = asked('Something else');
  assert.deepEqual(qs.map(q => [q.id, q.kind]), [['topic', 'text'], ['date', 'choice'], ['material', 'choice']]);
  assert.equal(qs[0].must, true);
  assert.deepEqual(qs[2].options!.filter(o => o.preset).map(o => o.label), ['The web']);
});

test('from a whiteboard asks only which whiteboard: no date, no material', () => {
  const qs = asked('From a whiteboard', {boards: [{id: 'w7', title: 'Supply and demand', age: 'Today'}, {id: 'w9', title: 'Accrual accounting'}]});
  assert.deepEqual(qs.map(q => q.id), ['board']);
  assert.deepEqual(qs[0].options, [{label: 'Supply and demand', hint: 'Today'}, {label: 'Accrual accounting'}]);
  assert.equal(qs[0].allowOther, false);
});

test('no question uses a word the app does not: task, past paper, verdict', () => {
  const all = JSON.stringify([KIND_ASK, ...TEST_KINDS.flatMap(k => k.asks({school: 'x', connected: ['Google Drive', 'Notion']}))]);
  assert.doesNotMatch(all, /\btasks?\b|past paper|verdict|practice test|\u2014/i);
});
