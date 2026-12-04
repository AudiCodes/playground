#!/usr/bin/env node
// Perf harness: plays the browser's part of tutor turns against a THROWAWAY backend's /ai/chat on the Claude
// subscription provider, and times each from the client's side: request sent, response headers, first {delta}, {done}.
// It signs its own Convex Auth token with the throwaway deployment's JWT key (never a real one's).
//   node scripts/perf/turn.mjs --site http://127.0.0.1:3532 --key <jwt.key> --seed <seed.json> --panel <panelId> [--board <boardId>] \
//     [--model claude-sonnet-5-5] [--effort low] [--cleared N] [--url http://127.0.0.1:3531] [--full 1] "first message" "second message" ...
// Prints one JSON line per turn. The thread carries on across the messages given, as the app's would. A message
// "@tick" is not sent: it moves the board's open videos on 10 s instead (tick.mjs), as playing one between turns does.
import {createSign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {tick} from './tick.mjs';

const opt = {}, said = [];
for (let a = process.argv.slice(2); a.length;) { const x = a.shift(); if (x.startsWith('--')) opt[x.slice(2)] = a.shift(); else said.push(x); }
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

export function token(keyPem, userId, site, sessionId) {
  // (the key is kept on one line, as the JWT_PRIVATE_KEY env value is)
  const body64 = keyPem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const pem = `-----BEGIN PRIVATE KEY-----\n${body64.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({alg: 'RS256', typ: 'JWT'})}.${b64({sub: `${userId}|${sessionId}`, iss: site, aud: 'convex', iat: now, exp: now + 3600})}`;
  return `${head}.${createSign('RSA-SHA256').update(head).sign(pem).toString('base64url')}`;
}

export async function turn({site, jwt, panel, msgs, model = 'claude-sonnet-5-5', effort, cleared}) {
  const t0 = performance.now(), ms = () => Math.round(performance.now() - t0), sentAt = Date.now();
  const r = await fetch(`${site}/ai/chat`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${jwt}`, 'x-pg-provider': 'claude', 'x-pg-model': model},
    body: JSON.stringify({panelId: panel, msgs, ...(effort && {effort}), ...(cleared && {cleared: +cleared})})});
  const out = {status: r.status, sentAt, headersMs: ms(), deltas: 0, waits: 0, text: ''};
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    buf += dec.decode(value, {stream: true});
    for (let nl; (nl = buf.indexOf('\n')) >= 0; buf = buf.slice(nl + 1)) {
      const line = buf.slice(0, nl).trim();
      if (!line) continue;
      let l; try { l = JSON.parse(line); } catch { out.bad = (out.bad ?? 0) + 1; continue; }
      if (l.delta) { out.firstDeltaMs ??= ms(); out.deltas++; out.text += l.delta; }
      if (l.wait) out.waits++;
      if (l.done) out.doneMs = ms();
      if (l.error) out.error = l.error;
    }
  }
  out.endMs = ms();
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const site = opt.site ?? 'http://127.0.0.1:3532', seed = JSON.parse(readFileSync(opt.seed, 'utf8')), jwt = token(readFileSync(opt.key, 'utf8'), seed.userId, site, seed.sessionId);
  const msgs = [];
  for (const text of said) {
    if (text === '@tick') { console.log(JSON.stringify({ticked: await tick({url: opt.url, jwt, board: opt.board})})); continue; }
    msgs.push({who: 'me', text});
    const t = await turn({site, jwt, panel: opt.panel, msgs, model: opt.model, effort: opt.effort, cleared: opt.cleared});
    msgs.push({who: 'ai', text: t.text});
    console.log(JSON.stringify({at: new Date().toISOString(), said: text.slice(0, 60), ...t, text: opt.full ? t.text : t.text.slice(0, 160), chars: t.text.length}));
  }
}
