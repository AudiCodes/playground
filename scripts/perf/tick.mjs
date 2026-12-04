#!/usr/bin/env node
// Perf harness: does what a playing video does to a whiteboard every 10 s, once: reads the board as the app does
// (whiteboards.get) and saves it back (whiteboards.save) with the open video's position and watched time moved on.
//   node scripts/perf/tick.mjs --key <jwt.key> --seed <seed.json> --board <boardId> [--by 10] [--url http://127.0.0.1:3531]
import {readFileSync} from 'node:fs';
import {token} from './turn.mjs';

/** got: the board as a subscription already holds it (whiteboards.get), so the tick reads nothing itself. */
export async function tick({url = 'http://127.0.0.1:3531', jwt, board, by = 10, got}) {
  const call = async (kind, path, args) => {
    const r = await fetch(`${url}/api/${kind}`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${jwt}`}, body: JSON.stringify({path, args, format: 'json'})});
    const j = await r.json();
    if (j.status !== 'success') throw new Error(`${path}: ${j.errorMessage ?? JSON.stringify(j)}`);
    return j.value;
  };
  got ??= await call('query', 'whiteboards:get', {id: board});
  const panes = got.panes.map(({panelId: _, msgs: __, ...p}) => p.kind === 'video' ? {...p, now: (p.now ?? 0) + by, spent: (p.spent ?? 0) + by} : p);
  await call('mutation', 'whiteboards:save', {id: board, tree: got.tree, panes});
  return panes.filter(p => p.kind === 'video').map(p => ({now: p.now, spent: p.spent}));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opt = {};
  for (let a = process.argv.slice(2); a.length;) opt[a.shift().slice(2)] = a.shift();
  const seed = JSON.parse(readFileSync(opt.seed, 'utf8')), jwt = token(readFileSync(opt.key, 'utf8'), seed.userId, opt.site ?? 'http://127.0.0.1:3532', seed.sessionId);
  console.log(JSON.stringify({ticked: await tick({url: opt.url, jwt, board: opt.board, by: Number(opt.by ?? 10)})}));
}
