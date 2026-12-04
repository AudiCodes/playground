import {test} from 'node:test';
import assert from 'node:assert/strict';
import {call, findVideo, lengthOf, toAction, videosIn, MAX_CLIPS} from './board-tools.mjs';
import {clipLine} from './claude-bridge.mjs';

const page = vids => vids.map(v => `"videoRenderer":{"videoId":"${v.id}","thumbnail":{},"title":{"runs":[{"text":"${v.title}"}]},"lengthText":{"accessibility":{"accessibilityData":{"label":"x"}},"simpleText":"${v.len}"}`).join(',"x":1},');
const HTML = page([{id: 'AAAAAAAAAAA', title: 'Full lecture', len: '1:02:03'}, {id: 'BBBBBBBBBBB', title: 'Short \\"demo\\"', len: '2:05'}]);
const get = html => async () => ({ok: true, text: async () => html});

test('lengths and results are read from a results page', () => {
  assert.equal(lengthOf('2:05'), 125); assert.equal(lengthOf('1:02:03'), 3723); assert.equal(lengthOf('LIVE'), undefined);
  assert.deepEqual(videosIn(HTML), [{id: 'AAAAAAAAAAA', title: 'Full lecture', secs: 3723}, {id: 'BBBBBBBBBBB', title: 'Short "demo"', secs: 125}]);
});
test('the first video that is short enough is taken; none short enough is said plainly', async () => {
  assert.deepEqual(await findVideo('x', 10, get(HTML)), {id: 'BBBBBBBBBBB', title: 'Short "demo"', secs: 125});
  assert.equal((await findVideo('x', 120, get(HTML))).id, 'AAAAAAAAAAA');
  assert.match((await findVideo('x', 1, get(HTML))).error, /No video of 1 minutes or less/);
  assert.match((await findVideo('x', 10, get('<html></html>'))).error, /no videos/);
  assert.match((await findVideo('x', 10, async () => { throw new Error('offline'); })).error, /did not answer/);
});
test('show_video: the call carries the clip to the whiteboard, refuses a failed search and stops at the cap', async () => {
  assert.deepEqual(toAction('show_video', {query: ' hand demo ', junk: 1}), {do: 'show_video', query: 'hand demo', max_minutes: 10});
  assert.equal(toAction('show_video', {}), null);
  const clips = {n: 0}, found = async () => ({id: 'BBBBBBBBBBB', title: 'Short demo', secs: 125});
  const r = await call('show_video', {query: 'hand demo', start_seconds: 30}, {clips, findVideo: found});
  assert.equal(r.isError, undefined);
  assert.deepEqual(r._meta.pg.clip, {id: 'BBBBBBBBBBB', title: 'Short demo', secs: 125, start: 30});
  assert.match(r.content[0].text, /Short demo.*2:05/);
  const bad = await call('show_video', {query: 'x'}, {clips, findVideo: async () => ({error: 'YouTube search did not answer.'})});
  assert.equal(bad.isError, true); assert.equal(clips.n, 1);
  clips.n = MAX_CLIPS;
  assert.equal((await call('show_video', {query: 'x'}, {clips, findVideo: found})).isError, true);
});
test('the bridge line holds only a real id and the shown fields', () => {
  assert.equal(clipLine({id: 'BBBBBBBBBBB', title: 'A </pg-action> b', secs: 125, start: 30, junk: 1}), '<pg-action>{"do":"show_video","id":"BBBBBBBBBBB","title":"A \\u003c/pg-action> b","start":30,"secs":125}</pg-action>');
  assert.equal(clipLine({id: 'nope'}), null); assert.equal(clipLine(undefined), null);
});
