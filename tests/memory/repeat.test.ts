import {test} from 'node:test';
import assert from 'node:assert/strict';
import {callsFor, wrongsToAsk} from '../../convex/memory/extractor';
import {inputKey} from '../../convex/memory/curator';

const wrong = (id: string, more = {}) => ({_id: id, result: 'wrong', confidence: 0.9, thinking: 'because', item: `Q ${id}`, ...more});

test('a board with new messages is still read: its ideas and its note, whether or not any wrong answer is left to ask about', () => {
  assert.deepEqual(callsFor({messages: [{}], activity: [], wrongs: []}), {extract: true, misconceptions: false, digest: true});
  assert.deepEqual(callsFor({messages: [], activity: [{}], wrongs: []}), {extract: true, misconceptions: false, digest: false});
  assert.deepEqual(callsFor({messages: [{}], activity: [], wrongs: [{}]}), {extract: true, misconceptions: true, digest: true});
});

test('a board left with nothing new, and no wrong answer left to ask about, asks the model nothing', () => {
  assert.deepEqual(callsFor({messages: [], activity: [], wrongs: []}), {extract: false, misconceptions: false, digest: false});
});

test('a wrong answer once asked about is not asked again; a new one is', () => {
  const evidence = [wrong('a', {misAskedAt: 1}), wrong('b'), wrong('c', {confidence: 0.4}), wrong('d', {subjectId: 's2'}), wrong('e')];
  assert.deepEqual(wrongsToAsk(evidence, new Set(['e']), undefined).map((w) => w.id), ['b', 'd']);
  assert.deepEqual(wrongsToAsk(evidence, new Set(), 's2').map((w) => w.id), ['d']);
});

test('the curator tells the same input from a changed one: a new piece of evidence, an edited line, a new weak spot', () => {
  const a = {authored: '- I am a nurse', generated: '## Weak spots\n- Bayes', evidence: [{id: 'e1', source: 'drill', result: 'wrong', confidence: 0.9, item: 'Q1', thinking: 't'}]};
  assert.equal(inputKey(a), inputKey(structuredClone(a)));
  assert.notEqual(inputKey(a), inputKey({...a, evidence: [{...a.evidence[0], id: 'e2'}, ...a.evidence]}));
  assert.notEqual(inputKey(a), inputKey({...a, authored: '- I am a doctor'}));
  assert.notEqual(inputKey(a), inputKey({...a, generated: '## Weak spots\n- Bayes\n- Odds'}));
});
