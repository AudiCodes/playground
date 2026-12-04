import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanPassage, MAX_PASSAGE, Passage, pagesOf, shortTitle, sourceLine, trimPassage, withReferent} from './passage';
import {ChatMsg, toMessages} from './core';

test('a PDF selection reads as running prose', () => {
  assert.equal(cleanPassage('RQ1: Does large-scale egocentric human pretraining improve downstream dexterous manipulation performance\ncompared to training from scratch or embodiment-aligned data alone?'),
    'RQ1: Does large-scale egocentric human pretraining improve downstream dexterous manipulation performance compared to training from scratch or embodiment-aligned data alone?');
  assert.equal(cleanPassage('in con-\nstrained settings, dex-\n  terous hands'), 'in constrained settings, dexterous hands');
  assert.equal(cleanPassage('a Vision-\nLanguage-Action model, 22-\n3 joints'), 'a Vision- Language-Action model, 22- 3 joints');
  assert.equal(cleanPassage('  lightweight\naligned   human–robot\tmid-training  '), 'lightweight aligned human–robot mid-training');
  assert.equal(cleanPassage('soft­hyphen\r\nnext'), 'softhyphen next');
  assert.equal(cleanPassage('a -\nb'), 'a - b');
  // a compound the page also prints on one line keeps its hyphen; a split word does not
  assert.equal(cleanPassage('quality and real-\nrobot performance', 'downstream real-robot performance\nin con-\nstrained settings'), 'quality and real-robot performance');
  assert.equal(cleanPassage('in con-\nstrained settings', 'real-robot\nconstrained'), 'in constrained settings');
  assert.equal(cleanPassage('few-shot and few-\nshot'), 'few-shot and few-shot');
  assert.equal(cleanPassage('Real-\nrobot runs', 'a real-robot run'), 'Real-robot runs');
});

test('a long passage is cut at a word end and says so', () => {
  const long = 'word '.repeat(600).trim();
  const {text, trimmed} = trimPassage(long);
  assert.ok(trimmed && text.length <= MAX_PASSAGE && text.endsWith('word'));
  assert.deepEqual(trimPassage('short'), {text: 'short', trimmed: false});
  assert.equal(trimPassage('x'.repeat(2000)).text.length, MAX_PASSAGE);
});

test('the source line names the paper briefly and the page', () => {
  assert.equal(shortTitle('EgoScale: Scaling Dexterous Manipulation with Diverse Egocentric Human Data'), 'EgoScale');
  assert.equal(shortTitle('notes-week-3.pdf'), 'notes-week-3');
  assert.equal(shortTitle(''), 'Paper');
  assert.ok(shortTitle('A very long title with no subtitle that keeps going and going and going').endsWith('…'));
  assert.equal(sourceLine({title: 'EgoScale: Scaling', page: 6}), 'EgoScale, p. 6');
  assert.equal(pagesOf({page: 6, pageEnd: 7}), 'pp. 6 to 7');
  assert.equal(pagesOf({page: 6, pageEnd: 6}), 'p. 6');
});

test('the tutor is told which passage the message is about', () => {
  const p: Passage = {text: 'Does X improve downstream performance?', title: 'EgoScale: Scaling', page: 6};
  const out = withReferent('what do they mean downstream?', p);
  assert.ok(out.includes('highlighted this passage in "EgoScale: Scaling", page 6'));
  assert.ok(out.includes('<passage>\nDoes X improve downstream performance?\n</passage>'));
  assert.ok(out.endsWith('what do they mean downstream?'));
  assert.equal(withReferent('plain', undefined), 'plain');
  assert.ok(withReferent('q', {...p, pageEnd: 7, trimmed: true}).includes('pages 6 to 7 (its start; the highlight ran on)'));
  assert.ok(withReferent('q', {...p, title: ''}).includes('in the paper open beside this chat, page 6'));
});

test('a passage is bounded', () => {
  assert.ok(Passage.safeParse({text: 'a', title: 't', page: 1}).success);
  assert.ok(!Passage.safeParse({text: 'x'.repeat(MAX_PASSAGE + 100), title: 't', page: 1}).success);
  assert.ok(!Passage.safeParse({text: '', title: 't', page: 1}).success);
  assert.ok(!Passage.safeParse({text: 'a', title: 't', page: 0}).success);
});

test('the passage reaches the model inside the learner message, on every turn that carries one', () => {
  const quote = {text: 'Does X improve downstream performance?', title: 'EgoScale', page: 6};
  const out = toMessages([{who: 'me', text: 'what does downstream mean?', quote}, {who: 'ai', text: 'After pretraining.'}, {who: 'me', text: 'ok'}]);
  assert.equal(out.length, 3);
  assert.ok(typeof out[0].content === 'string' && out[0].content.includes('<passage>\nDoes X improve downstream performance?\n</passage>') && out[0].content.endsWith('what does downstream mean?'));
  assert.equal(out[2].content, 'ok');
  assert.ok(ChatMsg.safeParse({who: 'me', text: 'q', quote}).success);
  assert.ok(!ChatMsg.safeParse({who: 'me', text: 'q', quote: {...quote, text: 'x'.repeat(5000)}}).success);
  assert.deepEqual(Object.keys(ChatMsg.parse({who: 'me', text: 'q', quote: {...quote, from: 2}}).quote!).sort(), ['page', 'text', 'title']);
});
