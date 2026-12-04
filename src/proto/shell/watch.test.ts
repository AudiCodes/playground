import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LISTEN, pageInUrl, readFor, READ_IDLE_MS, watched, ytInfo, type Watch} from './watch';

test('the player\'s messages give the second it is at and whether it is playing; anything else is ignored', () => {
  assert.deepEqual(ytInfo('{"event":"infoDelivery","info":{"currentTime":754.2,"playerState":1}}'), {t: 754.2, playing: true});
  assert.deepEqual(ytInfo({event: 'infoDelivery', info: {playerState: 2}}), {playing: false});
  assert.deepEqual(ytInfo('{"event":"infoDelivery","info":{"currentTime":3}}'), {t: 3});
  for (const junk of ['not json', '{"event":"onReady"}', '{"info":{"volume":50}}', '{"info":{"currentTime":"7"}}', null, 7, {info: null}]) assert.equal(ytInfo(junk), null);
  assert.equal(JSON.parse(LISTEN).event, 'listening');
});

test('only the time a video actually played counts as watched: not a pause, a seek, or a sleeping tab', () => {
  let w: Watch = {now: 0, spent: 0, playing: false};
  w = watched(w, {t: 720}, 1000);  // it opened at a chapter and has not been played
  assert.deepEqual([w.now, w.spent], [720, 0]);
  w = watched(w, {playing: true}, 2000);
  w = watched(w, {t: 720.5}, 2500);
  w = watched(w, {t: 721.5}, 3500);
  assert.deepEqual([w.now, w.spent], [721.5, 1.5]);
  w = watched(w, {t: 1500}, 3600);  // a seek moves where they are, not how long they watched
  assert.deepEqual([w.now, Math.round(w.spent * 10)], [1500, 16]);
  w = watched(w, {t: 1900}, 603_600);  // ten minutes of silence is a tab asleep
  assert.equal(Math.round(w.spent * 10), 36);
  w = watched(w, {playing: false}, 603_700);
  w = watched(w, {t: 1900}, 700_000);
  assert.equal(Math.round(w.spent * 10), 37);
});

test('a paper is being read while it shows and the reader touched it lately, not while it is only open', () => {
  assert.equal(readFor(5, 1000, true), 5);
  assert.equal(readFor(5, READ_IDLE_MS + 1, true), 0);
  assert.equal(readFor(5, 1000, false), 0);
});

test('a paper\'s address may name the page to open at', () => {
  assert.deepEqual(pageInUrl('https://arxiv.org/pdf/1706.03762#page=4'), {url: 'https://arxiv.org/pdf/1706.03762', page: 4});
  assert.deepEqual(pageInUrl('https://a.example/x.pdf#view=FitH&page=12'), {url: 'https://a.example/x.pdf', page: 12});
  assert.deepEqual(pageInUrl('https://arxiv.org/abs/1706.03762'), {url: 'https://arxiv.org/abs/1706.03762'});
  assert.deepEqual(pageInUrl('https://a.example/x#page=0'), {url: 'https://a.example/x'});
  assert.deepEqual(pageInUrl('https://a.example/list?page=3'), {url: 'https://a.example/list?page=3'});
});

test('a player reloaded at a chapter says 0 until it plays: the place stays where the learner sent it', () => {
  let w: Watch = {now: 952, spent: 148, playing: false};
  w = watched(w, {t: 0, playing: false}, 1000);
  assert.equal(w.now, 952);
  w = watched(w, {playing: true}, 2000);
  w = watched(w, {t: 953}, 3000);
  assert.equal(w.now, 953);
});
