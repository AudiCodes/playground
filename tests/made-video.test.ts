import {test} from 'node:test';
import assert from 'node:assert/strict';
import {asBeats, asShow, MAX_BEATS} from '../convex/ai/madeVideo';
import {answerParts, asMadeRow, isMade, modelAnswer, storedAnswer} from '../convex/ai/shownImages';
import {asAction, takeActions} from '../src/proto/shell/actions';

test('each kind of picture keeps only what it can show, and a broken one falls back to the spoken line', () => {
  assert.deepEqual(asShow({kind: 'number', value: '20,854', label: 'hours of human video', junk: 1}, 'x'), {kind: 'number', value: '20,854', label: 'hours of human video'});
  assert.deepEqual(asShow({kind: 'line', text: 'Where the motor sits decides it', mark: 'motor'}, 'x'), {kind: 'line', text: 'Where the motor sits decides it', mark: 'motor'});
  assert.deepEqual(asShow({kind: 'line', text: 'Where the motor sits', mark: 'cable'}, 'x'), {kind: 'line', text: 'Where the motor sits'});
  assert.deepEqual(asShow({kind: 'steps', items: ['a', 'b', 'c'], at: 9}, 'x'), {kind: 'steps', items: ['a', 'b', 'c'], at: 2});
  assert.deepEqual(asShow({kind: 'bars', items: [{label: 'human', value: 20854}, {label: 'robot', value: 4}, {label: 'bad', value: 'x'}], unit: 'hours'}, 'x'), {kind: 'bars', items: [{label: 'human', value: 20854}, {label: 'robot', value: 4}], unit: 'hours'});
  assert.deepEqual(asShow({kind: 'versus', left: {head: 'Tendon', text: 'motor away'}, right: {head: 'Direct'}}, 'Say this.'), {kind: 'line', text: 'Say this.'});
  assert.deepEqual(asShow({kind: 'hologram'}, 'Say this.'), {kind: 'line', text: 'Say this.'});
});
test('a video needs at least three spoken beats and is capped', () => {
  assert.match((asBeats([{say: 'one', show: {}}]) as {error: string}).error, /at least 3/);
  const many = asBeats(Array.from({length: 30}, (_, i) => ({say: `line ${i}`, show: {kind: 'title', text: 'T'}})));
  assert.ok('beats' in many && many.beats.length === MAX_BEATS);
  assert.ok('error' in asBeats('nope'));
});
test('a made video rides in the stored answer like a row, only for the session, and reads back as one line', () => {
  const mark = '<pg-action>{"do":"show_made","id":"ks766j5z0y458as11z4tawcyy98j0x3c","title":"How a tendon hand works","secs":58}</pg-action>';
  assert.deepEqual(asMadeRow({do: 'show_made', id: 'ks766j5z0y458as11z4tawcyy98j0x3c', title: 'T', secs: 58}), {made: 'ks766j5z0y458as11z4tawcyy98j0x3c', title: 'T', secs: 58});
  assert.equal(asMadeRow({do: 'show_made', id: '../etc'}), null);
  const parts = answerParts(storedAnswer(`Watch.\n${mark}\nThen try.`, true));
  assert.ok(parts.length === 3 && typeof parts[1] !== 'string' && isMade(parts[1]));
  assert.equal(storedAnswer(`Watch.\n${mark}\nThen try.`, false), 'Watch.\nThen try.');
  assert.match(modelAnswer(`A\n${mark}\nB`), /A video you made was played in the chat: "How a tendon hand works"/);
});
test('the status line is an action that is never kept in the text', () => {
  assert.deepEqual(asAction({do: 'status', text: 'Making a video'}), {do: 'status', text: 'Making a video'});
  const got = takeActions('Here.\n<pg-action>{"do":"status","text":"Making a video"}</pg-action>\n', true);
  assert.equal(got.text.trim(), 'Here.'); assert.equal(got.actions.length, 1);
});
