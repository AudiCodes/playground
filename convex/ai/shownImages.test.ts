import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answerParts, asImageRow, modelAnswer, storedAnswer, withoutActions} from './shownImages';

const img = {thumb: 'https://t.example/1.jpg', url: 'https://i.example/1.jpg', title: 'Shadow Hand', page: 'https://www.site.example/p', site: 'site.example'};
const row = `<pg-action>${JSON.stringify({do: 'show_images', query: 'robot hand', images: [img]})}</pg-action>`;
const open = '<pg-action>{"do":"open_page","url":"https://a.example/x"}</pg-action>';

test('an image row keeps only plain https results', () => {
  assert.deepEqual(asImageRow({do: 'show_images', query: ' robot hand ', images: [img, {...img, url: 'javascript:1'}, null, 'x']}), {query: 'robot hand', images: [img]});
  assert.equal(asImageRow({do: 'open_page', url: 'https://a.example'}), null);
  assert.equal(asImageRow({do: 'show_images', query: '', images: []}), null);
  assert.equal(asImageRow({do: 'show_images', query: 'q', images: Array(9).fill(img)})!.images.length, 4);
});

test('a stored answer keeps image rows only for the session, and never any other marker', () => {
  const text = `A gripper.\n\n${row}\n\nLook at the jaws.\n\n${open}\n\nWant it?`;
  assert.equal(storedAnswer(text, true), `A gripper.\n\n${row}\n\nLook at the jaws.\n\nWant it?`);
  assert.equal(storedAnswer(text, false), 'A gripper.\n\nLook at the jaws.\n\nWant it?');
  assert.equal(storedAnswer(`Hi.\n\n<pg-action>{"do":"show_im`, true), 'Hi.');  // a stopped answer leaves no half marker
  assert.equal(withoutActions('Text <pg-act'), 'Text');
});

test('a model reading the answer back is told what was shown', () => {
  assert.equal(modelAnswer(`A gripper.\n\n${row}\n\nLook.`), 'A gripper.\n\n[Images shown in the chat for "robot hand": 1. Shadow Hand (site.example)]\n\nLook.');
  assert.match(modelAnswer('<pg-action>{"do":"show_images","query":"zz","images":[]}</pg-action>'), /No images were found for "zz"/);
});

test('an answer splits into its text and its image rows, in order', () => {
  const parts = answerParts(`A gripper.\n\n${row}\n\nLook at the jaws.\n\n${open}\n\n<pg-action>{"do":"show`);
  assert.equal(parts.length, 3);
  assert.equal(parts[0], 'A gripper.\n\n');
  assert.deepEqual(parts[1], {query: 'robot hand', images: [img]});
  assert.equal((parts[2] as string).trim(), 'Look at the jaws.');
  assert.deepEqual(answerParts('Plain.'), ['Plain.']);
});
