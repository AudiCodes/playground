import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EVERY_S, quizNext, saidBetween, step, stopMessage, type Run} from './videoTutor';

const CH = [{t: 0, title: 'Intro'}, {t: 38, title: 'Training'}, {t: 94, title: 'World Models'}, {t: 127, title: 'Architecture'}];
// plays from `a` to `b`, the player reporting every half second: the stops it crosses
function play(run: Run | null, a: number, b: number, chapters = CH) {
  const stops = [];
  for (let t = a; t <= b; t += .5) { const r = step(run, t, true, chapters); run = r.run; if (r.stop) stops.push(r.stop); }
  return {run, stops};
}

test('a chapter played straight through stops the video at its end, for a question on that chapter', () => {
  const {stops} = play(null, 38, 95);
  assert.deepEqual(stops, [{from: 38, to: 94, chapter: 'Training'}]);
});

test('a chapter that is too short to have heard much of is not asked about', () => {
  assert.deepEqual(play(null, 0, 40).stops, []);         // Intro is 38 seconds
  assert.deepEqual(play(null, 94, 128).stops, []);       // World Models is 33 seconds
});

test('a stretch he scrubbed past is never asked about', () => {
  const a = play(null, 38, 50);                          // twelve seconds of Training
  const jumped = step(a.run, 90, true, CH);              // then dragged to just before its end
  assert.equal(jumped.stop, undefined);
  assert.deepEqual(play(jumped.run, 90.5, 96).stops, []);  // four seconds heard: no question on Training
  const back = step({from: 38, last: 80}, 20, true, CH);   // dragged back: the stretch starts again there
  assert.deepEqual(back.run, {from: 20, last: 20});
});

test('a jump while paused is a scrub too, and a pause alone is not', () => {
  const paused = step({from: 38, last: 60}, 60, false, CH);
  assert.deepEqual(paused.run, {from: 38, last: 60});
  assert.deepEqual(step(paused.run, 85, false, CH).run, {from: 85, last: 85});
  assert.deepEqual(play(paused.run, 60.5, 95).stops, [{from: 38, to: 94, chapter: 'Training'}]);
});

test('joining a chapter part-way asks only about what was heard of it', () => {
  assert.deepEqual(play(null, 45, 95).stops, [{from: 45, to: 94, chapter: 'Training'}]);
});

test('without chapters a question comes every three and a half minutes of straight playing', () => {
  const {stops, run} = play(null, 100, 100 + 2 * EVERY_S + 5, []);
  assert.deepEqual(stops, [{from: 100, to: 100 + EVERY_S}, {from: 100 + EVERY_S, to: 100 + 2 * EVERY_S}]);
  assert.equal(run!.from, 100 + 2 * EVERY_S);
  const scrubbed = step({from: 100, last: 200}, 900, true, []);
  assert.deepEqual(play(scrubbed.run, 900.5, 1000, []).stops, []);
});

test('nothing stops a video that is not playing, and the same stop is not crossed twice', () => {
  assert.deepEqual(step(null, 50, false, CH), {run: null});
  const once = play(null, 38, 95);
  assert.deepEqual(play(once.run, 95.5, 100).stops, []);
});

test('the tutor is given the captions of the stretch, the latest part of a long one', () => {
  const cues = Array.from({length: 60}, (_, i) => ({t: i * 5, text: `line ${i} "quoted" <b>`}));
  const all = saidBetween(cues, 40, 60);
  assert.equal(all.text, "[0:40] line 8 'quoted' b [0:45] line 9 'quoted' b [0:50] line 10 'quoted' b [0:55] line 11 'quoted' b");
  const long = saidBetween(cues, 0, 300, 400);
  assert.ok(long.text.length <= 400 && long.text.endsWith("line 59 'quoted' b") && long.from > 0);
  assert.deepEqual(saidBetween(cues, 1000, 1100), {text: '', from: 1000});
  const msg = stopMessage('World Models explained', {from: 38, to: 94, chapter: 'Training'}, {...all, auto: true});
  assert.ok(msg.includes('0:40 to 1:34') && msg.includes('the chapter "Training"') && msg.includes('line 9') && msg.includes('ask_learner') && msg.includes('automatic captions'));
});

test('a stop tells the tutor its question stands in for the say-it-back one, since the video is only part way through', () => {
  // (played past two minutes, the notes say the source was "had" and order a say-it-back question: live, the tutor then
  // wrote "You've now watched the video" at the 3:30 stop of a 7 minute one and asked for the whole video back)
  const msg = stopMessage('Quantum Computers Explained', {from: 0, to: 210}, {text: '[3:17] This is called superposition.', from: 28, auto: false});
  assert.match(msg, /takes the place of the say-it-back question/);
  assert.match(msg, /part way through/);
  assert.ok(msg.includes('0:28 to 3:30') && !msg.includes('the chapter'));
});

test('a question that failed to arrive keeps the video held, so Retry does not let it play on under the question', () => {
  // (live: the model stalled on the stop's question; Retry then brought the question while the video played on beside it)
  assert.equal(quizNext('asking', true, false, false), 'asking', 'the turn ended with no answer: still asking');
  assert.equal(quizNext('asking', false, true, false), 'asking', 'Retry starts the turn again');
  assert.equal(quizNext('asking', true, false, true), 'waiting', 'the question is up: the video waits for the answer');
  assert.equal(quizNext('waiting', false, true, true), 'feedback');
  assert.equal(quizNext('feedback', true, false, true), 'done', 'the feedback has ended: the video carries on');
  assert.equal(quizNext('waiting', true, false, true), 'waiting');
});

test('a stop asks the tutor to mark the right choice, so the app can record the tap', () => {
  const msg = stopMessage('World Models explained', {from: 38, to: 94}, {text: '[0:40] A world model predicts.', from: 38, auto: false});
  assert.match(msg, /mark that one choice "right": true/);
});

import {captionsOf} from './videoTutor';

test('whether Tutor mode can run: captions kept or known absent settle it; a lookup that failed is unread only once it was tried again', () => {
  assert.equal(captionsOf('yes', false), 'yes');
  assert.equal(captionsOf('none', false), 'none');
  assert.equal(captionsOf(undefined, false), 'looking');
  assert.equal(captionsOf('unknown', false), 'looking');
  assert.equal(captionsOf('unknown', true), 'unread');
});
