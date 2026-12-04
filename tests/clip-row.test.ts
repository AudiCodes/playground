import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answerParts, asClipRow, isClip, modelAnswer, storedAnswer, MAX_CLIPS} from '../convex/ai/shownImages';
import {takeActions} from '../src/proto/shell/actions';

const mark = (o: unknown) => `<pg-action>${JSON.stringify(o)}</pg-action>`;
const clip = (id = 'MOl7ETX4pc8', extra = {}) => mark({do: 'show_video', id, title: 'Hand demo', secs: 60, ...extra});

test('a show_video line is a clip row, and only with a real YouTube id', () => {
  assert.deepEqual(asClipRow({do: 'show_video', id: 'MOl7ETX4pc8', title: ' Hand demo ', secs: 60, start: 12.7}), {clip: 'MOl7ETX4pc8', title: 'Hand demo', start: 12, secs: 60});
  assert.equal(asClipRow({do: 'show_video', id: 'short', title: 'x'}), null);
  assert.equal(asClipRow({do: 'show_video', id: 'javascript:1', title: 'x'}), null);
  assert.equal(asClipRow({do: 'open_video', id: 'MOl7ETX4pc8'}), null);
  assert.deepEqual(asClipRow({do: 'show_video', id: 'MOl7ETX4pc8'}), {clip: 'MOl7ETX4pc8', title: 'Video'});
});
test('the clip stays in the stored answer of the session, in place, and is dropped for any other provider', () => {
  const text = `Watch this.\n${clip()}\nThen try it.`;
  const kept = storedAnswer(text, true), parts = answerParts(kept);
  assert.equal(parts.length, 3);
  assert.ok(typeof parts[1] !== 'string' && isClip(parts[1]) && parts[1].clip === 'MOl7ETX4pc8');
  assert.equal(storedAnswer(text, false), 'Watch this.\nThen try it.');
});
test('one answer keeps at most MAX_CLIPS clips', () => {
  const kept = storedAnswer(Array.from({length: MAX_CLIPS + 2}, () => clip()).join('\n'), true);
  assert.equal(answerParts(kept).filter(p => typeof p !== 'string').length, MAX_CLIPS);
});
test('the model reads a clip back as a line, and the board keeps it in the live text', () => {
  assert.match(modelAnswer(`A\n${clip('MOl7ETX4pc8', {start: 75})}\nB`), /\[Video played in the chat: "Hand demo", from 1:15\]/);
  const got = takeActions(`A\n${clip()}\nB`, true);
  assert.equal(got.actions.length, 0);
  assert.match(got.text, /show_video/);
  assert.equal(takeActions(`A\n${clip()}\nB`, false).text, 'A\nB');
});
