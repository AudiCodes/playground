import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ownWords} from './ownWords';

test('a whiteboard is named from what he said, never from a button he pressed or a command he ran', () => {
  // (live: a session started with /map and a typed topic stayed "Whiteboard 18", then took the name "I'll try" from the
  // label of a suggestion he accepted)
  const topic = {who: 'ai' as const, text: '', asked: {asks: [{id: 'q1'}], answers: [{id: 'q1', picked: [], other: 'how neutral atom quantum computers work'}]}};
  assert.equal(ownWords([{who: 'me', text: '/map'}, {who: 'me', text: '[The learner ran /map]', quiet: true}, {who: 'ai', text: 'I will draft a map.'}, topic]), 'how neutral atom quantum computers work');
  assert.equal(ownWords([{who: 'me', text: 'I\'ll try'}, {who: 'me', text: '[The learner finished the line]', quiet: true}, {who: 'ai', text: ''}]), null);
  assert.equal(ownWords([{who: 'me', text: '/test 3 blockade'}, {who: 'me', text: 'what is a qubit?'}]), 'what is a qubit?');
  assert.equal(ownWords([{who: 'ai', text: '', asked: {asks: [{id: 'g'}], answers: [{id: 'g', picked: ['Understand the ideas']}]}}, {who: 'ai', text: '', asked: {asks: [{id: 'g'}], answers: [{id: 'g', skipped: true}]}}]), null, 'a tapped choice is the tutor\'s wording, not his');
  assert.equal(ownWords([]), null);
});

test('several links pasted with no words name the whiteboard by where they are from, not by their raw addresses', () => {
  const four = 'https://arxiv.org/abs/1706.03762 https://www.youtube.com/watch?v=wjZofJX0v4M\nhttps://jalammar.github.io/illustrated-transformer/ https://en.wikipedia.org/wiki/Attention_(machine_learning)';
  assert.equal(ownWords([{who: 'me', text: four}]), 'arxiv.org, youtube.com, jalammar.github.io, en.wikipedia.org');
  assert.equal(ownWords([{who: 'me', text: 'https://arxiv.org/abs/1 https://arxiv.org/abs/2'}]), 'arxiv.org');
  assert.equal(ownWords([{who: 'me', text: 'https://arxiv.org/abs/1706.03762'}]), 'https://arxiv.org/abs/1706.03762', 'one link alone is left as it is: its source renames it');
  assert.equal(ownWords([{who: 'me', text: 'compare https://a.test/x and https://b.test/y'}]), 'compare https://a.test/x and https://b.test/y');
});

test('links he added through the card name the whiteboard by where they are from, not by the card\'s own words', () => {
  assert.equal(ownWords([{who: 'me', text: 'Add these to the map:\nhttps://arxiv.org/abs/1409.0473\nhttps://en.wikipedia.org/wiki/Softmax_function'}, {who: 'ai', text: 'Done.'}]), 'arxiv.org, en.wikipedia.org');
});
