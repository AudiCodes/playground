import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitWithin, imageType, sortFiles} from './images';

test('a screenshot, a photo and a typeless drop with an image extension count; a PDF, an SVG and a HEIC do not', () => {
  assert.equal(imageType({type: 'image/png', name: 'Screenshot 2026-11-10 at 5.45.18 PM.png'}), 'image/png');
  assert.equal(imageType({type: '', name: 'photo.JPG'}), 'image/jpeg');
  assert.equal(imageType({type: 'application/pdf', name: 'paper.pdf'}), null);
  assert.equal(imageType({type: 'image/svg+xml', name: 'a.svg'}), null);
  assert.equal(imageType({type: 'image/heic', name: 'a.heic'}), null);
  assert.equal(imageType({name: 'notes'}), null);
});

test('a large picture is scaled to the long edge and a small one is left alone', () => {
  assert.deepEqual(fitWithin(3024, 1964), {w: 1568, h: 1018});
  assert.deepEqual(fitWithin(900, 3600), {w: 392, h: 1568});
  assert.deepEqual(fitWithin(800, 600), {w: 800, h: 600});
  assert.deepEqual(fitWithin(20000, 1), {w: 1568, h: 1});
});

test('files are split into images that still fit the message and the rest', () => {
  const png = (n: number) => ({type: 'image/png', name: `${n}.png`}), pdf = {type: 'application/pdf', name: 'p.pdf'};
  assert.deepEqual(sortFiles([png(1), pdf, png(2)], 0), {images: [png(1), png(2)], over: false, others: [pdf]});
  const five = sortFiles([1, 2, 3, 4, 5].map(png), 0);
  assert.equal(five.images.length, 4); assert.equal(five.over, true);
  assert.deepEqual(sortFiles([png(1), png(2)], 3), {images: [png(1)], over: true, others: []});
  assert.deepEqual(sortFiles([png(1)], 4), {images: [], over: true, others: []});
});

import {pasteIsImage} from './images';

test('a paste is an image unless it is text copied from a document app that also carries a picture of itself', () => {
  assert.equal(pasteIsImage(1, ['Files'], ''), true);                                   // a screenshot
  assert.equal(pasteIsImage(1, ['text/plain', 'Files'], 'shot.png'), true);              // an image file copied in Finder
  assert.equal(pasteIsImage(1, ['text/html', 'Files'], ''), true);                       // "Copy image" in a browser
  assert.equal(pasteIsImage(1, ['text/plain', 'text/html', 'Files'], 'a\tb\n1\t2'), false);  // spreadsheet cells: the text is pasted
  assert.equal(pasteIsImage(0, ['text/plain'], 'hello'), false);
});
