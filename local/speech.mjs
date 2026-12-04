// Local only: one spoken line for a made video (convex/http.ts /video/make). The good voice is Gemini TTS through the owner's
// treg CLI (the route his own video pipeline uses; about a quarter of a cent per 10 seconds); when that is not available,
// or PG_TTS=say, macOS's own voice reads it. Either way the line comes back as a small AAC file with its length.
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const run = (cmd, args, opts = {}) => new Promise((done, fail) => execFile(cmd, args, {maxBuffer: 96 * 1024 * 1024, timeout: 120_000, ...opts},
  (err, stdout, stderr) => (err ? fail(Object.assign(err, {stderr: String(stderr).slice(-300)})) : done(String(stdout)))));

export const MAX_LINE = 600;  // characters spoken in one line
const VOICE = process.env.PG_TTS_VOICE || 'Puck', STYLE = 'clear, warm and upbeat, like a good science video host; an even, unhurried pace';
const TREG = ['call', 'google-ai.voice-gen.gemini-3-8-flash-tts', '--method', 'POST', '--query', 'model=gemini-3.8-flash-tts', '--data'];

/** A WAV file from what the voice model returned: its bytes as they are when they already carry a RIFF header, otherwise
 *  wrapped as 24 kHz mono 16-bit PCM (the model's bare format). */
export function asWav(raw) {
  if (raw.subarray(0, 4).toString('latin1') === 'RIFF') return raw;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + raw.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(raw.length, 40);
  return Buffer.concat([h, raw]);
}

/** The audio bytes inside treg's answer for a voice call; null when there are none. */
export function audioIn(stdout) {
  try {
    const j = JSON.parse(stdout.slice(stdout.indexOf('{')));
    const part = j?.candidates?.[0]?.content?.parts?.find(p => p?.inlineData?.data);
    return part ? Buffer.from(part.inlineData.data, 'base64') : null;
  } catch { return null; }
}

/** One line spoken: {audio (AAC in an .m4a, as a Buffer), ms, via}. Throws when no voice could read it. */
export async function speak(text, deps = {}) {
  // (a line can never begin with a dash: it is handed to command-line tools, where a leading dash would read as an option)
  const line = String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^[-\u2013\u2014\s]+/, '').slice(0, MAX_LINE);
  if (!line) throw new Error('Nothing to say.');
  const exec = deps.run ?? run, dir = await mkdtemp(join(tmpdir(), 'pg-say-')), src = join(dir, 'line'), out = join(dir, 'line.m4a');
  try {
    let via = 'gemini';
    const wav = (deps.tts ?? process.env.PG_TTS) === 'say' ? null : await exec('treg', [...TREG, JSON.stringify({
      contents: [{parts: [{text: line, speechMetadata: {style: STYLE}}]}],
      generationConfig: {responseModalities: ['AUDIO'], speechConfig: {voiceConfig: {prebuiltVoiceConfig: {voiceName: VOICE}}}},
    })], {timeout: 30_000}).then(audioIn).catch(() => null);
    if (wav?.length) await writeFile(`${src}.wav`, asWav(wav));
    else { via = 'say'; await exec('say', ['-v', 'Samantha', '-r', '178', '-o', `${src}.aiff`, '--', line], {timeout: 20_000}); }
    await exec('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '64000', via === 'say' ? `${src}.aiff` : `${src}.wav`, out]);
    const secs = Number((await exec('afinfo', [out])).match(/estimated duration: ([\d.]+) sec/)?.[1]);
    return {audio: await readFile(out), ms: Math.round((Number.isFinite(secs) && secs > 0 ? secs : line.split(' ').length / 2.6) * 1000), via};
  } finally { await rm(dir, {recursive: true, force: true}).catch(() => undefined); }
}
