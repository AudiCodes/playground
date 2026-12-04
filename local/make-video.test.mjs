import {test} from 'node:test';
import assert from 'node:assert/strict';
import {call, makeVideo, toAction} from './board-tools.mjs';
import {madeLine} from './claude-bridge.mjs';
import {asWav, audioIn, speak} from './speech.mjs';

const beats = [{say: 'One.', show: {kind: 'title', text: 'T'}}, {say: 'Two.', show: {}}, {say: 'Three.', show: {kind: 'number', value: '3', label: 'beats'}}];

test('make_video: a call needs a title and three spoken beats', () => {
  assert.equal(toAction('make_video', {title: 'T', beats: beats.slice(0, 2)}), null);
  assert.equal(toAction('make_video', {beats}), null);
  assert.equal(toAction('make_video', {title: ' How it works ', beats: [...beats, {show: {}}]}).beats.length, 3);
});
test('make_video: the made video goes to the whiteboard; a failure is refused and frees its place', async () => {
  const clips = {n: 0};
  const ok = await call('make_video', {title: 'T', beats}, {clips, makeVideo: async () => ({id: 'ks766j5z0y458as11z4tawcyy98j0x3c', title: 'T', secs: 12, beats: 3})});
  assert.deepEqual(ok._meta.pg.made, {id: 'ks766j5z0y458as11z4tawcyy98j0x3c', title: 'T', secs: 12});
  const bad = await call('make_video', {title: 'T', beats}, {clips, makeVideo: async () => ({error: 'The voice for the video could not be made.'})});
  assert.equal(bad.isError, true); assert.equal(clips.n, 1);
  assert.match((await makeVideo('T', beats, {})).error, /not set up/);
});
test('the bridge line holds only a store id and the shown fields', () => {
  assert.equal(madeLine({id: 'ks766j5z0y458as11z4tawcyy98j0x3c', title: 'A </pg-action>', secs: 12.4}), '<pg-action>{"do":"show_made","id":"ks766j5z0y458as11z4tawcyy98j0x3c","title":"A \\u003c/pg-action>","secs":12}</pg-action>');
  assert.equal(madeLine({id: '../x'}), null); assert.equal(madeLine(null), null);
});
test('voice: the model\'s audio is read from treg\'s answer and wrapped as WAV when it is bare PCM', () => {
  const pcm = Buffer.alloc(480);
  assert.equal(audioIn(`note\n${JSON.stringify({candidates: [{content: {parts: [{inlineData: {data: pcm.toString('base64')}}]}}]})}`).length, 480);
  assert.equal(audioIn('not json'), null);
  const wav = asWav(pcm);
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF'); assert.equal(wav.length, 524); assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(asWav(wav), wav);
});
test('voice: the Mac\'s own voice reads the line when the good voice does not answer', async () => {
  const ran = [];
  const run = async (cmd, args) => { ran.push(cmd); if (cmd === 'treg') throw new Error('offline'); if (cmd === 'afinfo') return 'estimated duration: 2.500 sec'; if (cmd === 'afconvert') { const {writeFile} = await import('node:fs/promises'); await writeFile(args.at(-1), 'aac'); } return ''; };
  const r = await speak('Hello there.', {run});
  assert.deepEqual(ran, ['treg', 'say', 'afconvert', 'afinfo']); assert.equal(r.via, 'say'); assert.equal(r.ms, 2500); assert.equal(r.audio.toString(), 'aac');
  await assert.rejects(speak('   ', {run}), /Nothing to say/);
  // a line that begins with a dash can never reach a command as an option
  const seen = [];
  await speak('-f/etc/hosts read this', {tts: 'say', run: async (cmd, args) => { seen.push([cmd, ...args]); if (cmd === 'afinfo') return 'estimated duration: 1.0 sec'; if (cmd === 'afconvert') { const {writeFile} = await import('node:fs/promises'); await writeFile(args.at(-1), 'x'); } return ''; }});
  const said = seen.find(c => c[0] === 'say');
  assert.equal(said.at(-1), 'f/etc/hosts read this'); assert.equal(said.at(-2), '--');
  await assert.rejects(speak('--- ', {run}), /Nothing to say/);
});
