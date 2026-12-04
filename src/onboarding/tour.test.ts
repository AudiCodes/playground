import {test} from 'node:test';
import assert from 'node:assert/strict';
import {graphSettled, boardTourSteps, stepAfterOpened, tourStart} from './tour';

test('the graph step waits while the answer streams, even with its text on screen', () => {
  assert.equal(graphSettled({streaming: true, answered: true, plots: 1, drawn: 0}), false);
  assert.equal(graphSettled({streaming: true, answered: true, plots: 1, drawn: 1}), false);
});

test('the graph step waits for every plot in the answer to be drawn', () => {
  assert.equal(graphSettled({streaming: false, answered: true, plots: 2, drawn: 1}), false);
  assert.equal(graphSettled({streaming: false, answered: true, plots: 1, drawn: 1}), true);
});

test('an answer with no plot still ends the step, so the tour never stalls; no answer yet does not', () => {
  assert.equal(graphSettled({streaming: false, answered: true, plots: 0, drawn: 0}), true);
  assert.equal(graphSettled({streaming: false, answered: false, plots: 0, drawn: 0}), false);
});

test('the panel steps come only after the plot step, and both prompts advance on a real send, not a click', () => {
  const ids = boardTourSteps('How Cells Make Energy', 'how cells make energy').map(s => s.id);
  assert.ok(ids.indexOf('graph-drawn') === ids.indexOf('graph') + 1 && ids.indexOf('graph-drawn') < ids.indexOf('panel-add'));
  for (const s of boardTourSteps('t', 'x').filter(s => s.prefill)) assert.equal(typeof s.waitFor, 'function');
});

const steps = boardTourSteps('LLM Basics', 'LLMs');
const at = (id: string) => steps.findIndex(s => s.id === id);

test('a Yes that lands while the tour still waits on the video Send moves it on, so it never asks for that video again', () => {
  // his board: the tour stayed on "Press Send" after a Yes had opened the video, so he sent it again and Yes opened a second panel
  assert.equal(stepAfterOpened(steps, at('video')), at('drag'));
  assert.equal(stepAfterOpened(steps, at('video-yes')), at('drag'));
  assert.equal(stepAfterOpened(steps, at('graph')), null);
  assert.equal(stepAfterOpened(steps, at('drag')), null);
});

test('the Yes step waits on the chat opening the panel, not on a click on the button', () => {
  assert.equal(typeof steps[at('video-yes')].waitFor, 'function');
});

test('an unfinished tour never comes back: only the page load that started it runs it', () => {
  const saved = {at: 'b/s/w', board: 'w', part: 'c', load: 'L1'};
  assert.equal(tourStart(steps, saved, 'w', 'L1'), at('video'));  // back on the board in the same load: the part's first step
  assert.equal(tourStart(steps, saved, 'w', 'L2'), null);  // a reload
  assert.equal(tourStart(steps, {...saved, load: undefined}, 'w', 'L1'), null);  // saved by a build before this rule
  assert.equal(tourStart(steps, null, 'w', 'L1'), null);  // another browser or device
  assert.equal(tourStart(steps, saved, 'other', 'L1'), null);  // another board
  assert.equal(tourStart(steps, {at: 'x', board: 'w', load: 'L1'}, 'w', 'L1'), 0);  // just started
});

test('the last mark points at Tasks, never at the middle of the board', () => {
  assert.equal(steps.at(-1)!.target, '[data-tour="tasks"]');
});
