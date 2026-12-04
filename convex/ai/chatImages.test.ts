import {test} from 'node:test';
import assert from 'node:assert/strict';
import {imagesToSend, toMessages, ChatMsg, type Loaded} from './core';

const pic = (n: number) => ({data: new Uint8Array([n]), mediaType: 'image/png'});

test('a message with images goes to the model as text plus picture parts; one with none stays a plain string', () => {
  const loaded: Loaded = new Map([['a', pic(1)], ['b', pic(2)]]);
  const out = toMessages([{who: 'me', text: 'what is this?', images: ['a', 'b']}, {who: 'ai', text: 'A plot.'}, {who: 'me', text: 'thanks'}], loaded);
  assert.deepEqual(out[0], {role: 'user', content: [{type: 'text', text: 'what is this?'}, {type: 'image', image: pic(1).data, mediaType: 'image/png'}, {type: 'image', image: pic(2).data, mediaType: 'image/png'}]});
  assert.deepEqual(out[2], {role: 'user', content: 'thanks'});
});

test('an image with no words is still a turn, and an image that was not loaded becomes a line of text', () => {
  const only = toMessages([{who: 'me', text: '', images: ['a']}], new Map([['a', pic(1)]]));
  assert.deepEqual(only, [{role: 'user', content: [{type: 'image', image: pic(1).data, mediaType: 'image/png'}]}]);
  const gone = toMessages([{who: 'me', text: 'see this', images: ['x']}]);
  assert.equal(gone[0].role, 'user');
  assert.match(gone[0].content as string, /^see this\n\n\[An image was attached here; it is not shown to you again\.\]$/);
  assert.deepEqual(toMessages([{who: 'me', text: '   '}]), []);
});

test('only the newest four images of a thread are sent, and only the learner can attach them', () => {
  const msgs = [{who: 'me' as const, text: 'one', images: ['1', '2', '3']}, {who: 'ai' as const, text: 'ok', images: ['evil']}, {who: 'me' as const, text: '', images: ['4', '5']}];
  assert.deepEqual(imagesToSend(msgs), ['2', '3', '4', '5']);
  assert.equal(ChatMsg.safeParse({who: 'me', text: 'x', images: ['1', '2', '3', '4', '5']}).success, false);
  assert.equal(ChatMsg.safeParse({who: 'me', text: 'x'}).success, true);
});

import {imageTrouble, sniffImage} from './imageBytes';

test('an image is known by its first bytes, whatever its upload said it was', () => {
  assert.equal(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])), 'image/png');
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffImage(new TextEncoder().encode('GIF89a....')), 'image/gif');
  assert.equal(sniffImage(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.equal(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.equal(sniffImage(new TextEncoder().encode('%PDF-1.7')), null);
  assert.equal(sniffImage(new Uint8Array([])), null);
});

test('only a refusal of the pictures themselves is image trouble; a key, balance or rate error is not', () => {
  assert.equal(imageTrouble({message: 'No endpoints found that support image input', statusCode: 404}), true);
  assert.equal(imageTrouble({message: 'Bad request', responseBody: '{"error":"Invalid base64 data in image_url"}', statusCode: 400}), true);
  assert.equal(imageTrouble({message: 'Retries failed', lastError: {message: 'This model does not support vision'}}), true);
  assert.equal(imageTrouble({message: 'Rate limited while reading image', statusCode: 429}), false);
  assert.equal(imageTrouble({message: 'Invalid API key', statusCode: 401}), false);
  assert.equal(imageTrouble(new Error('The model sent an empty answer.')), false);
});

test('the retry without pictures tells the model they were there and could not be read', () => {
  const out = toMessages([{who: 'me', text: 'what is this?', images: ['a', 'b']}], new Map(), true);
  assert.match(out[0].content as string, /^what is this\?\n\n\[2 images were attached here, but this model could not read them\./);
});
