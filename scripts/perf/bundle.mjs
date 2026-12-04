#!/usr/bin/env node
// Bundle size of a production build: what the first page load downloads (the entry chunk, its static imports and the
// CSS index.html links) and everything else, raw, gzip and brotli. With --attribute, splits each initial chunk by the
// package (or src/ folder) its bytes come from, read off the build's source maps.
// --files attributes to each source file instead of its package.
// Usage: node scripts/perf/bundle.mjs [distDir] [--attribute [--files]] [--json]
import {readFileSync, readdirSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {gzipSync, brotliCompressSync, constants} from 'node:zlib';
import {SourceMapConsumer} from 'source-map-js';

const args = process.argv.slice(2);
const dist = args.find(a => !a.startsWith('--')) ?? 'dist';
const attribute = args.includes('--attribute');
const asJson = args.includes('--json');
const byFile = args.includes('--files');
const html = readFileSync(join(dist, 'index.html'), 'utf8');

const sizes = file => {
  const buf = readFileSync(join(dist, file));
  return {raw: buf.length, gzip: gzipSync(buf, {level: 9}).length, brotli: brotliCompressSync(buf, {params: {[constants.BROTLI_PARAM_QUALITY]: 11}}).length};
};
const staticImports = (file, code) => {
  const out = new Set();
  // rolldown output: import{a as b}from"./x.js"; import"./x.js"; export{..}from"./x.js" (dynamic import("./x.js") is skipped)
  for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*["'](\.\.?\/[^"']+\.js)["']/g)) out.add(join(dirname(file), m[1]));
  return out;
};

const entries = [...html.matchAll(/<script[^>]+src="\/([^"]+\.js)"/g)].map(m => m[1]);
const linkedCss = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\/([^"]+\.css)"/g)].map(m => m[1]);
const initial = new Set();
const queue = [...entries];
while (queue.length) {
  const f = queue.pop();
  if (initial.has(f)) continue;
  initial.add(f);
  for (const d of staticImports(f, readFileSync(join(dist, f), 'utf8'))) queue.push(d);
}

const all = readdirSync(join(dist, 'assets')).filter(f => /\.(js|css)$/.test(f)).map(f => `assets/${f}`);
const sum = list => list.reduce((a, f) => { const s = sizes(f); return {raw: a.raw + s.raw, gzip: a.gzip + s.gzip, brotli: a.brotli + s.brotli}; }, {raw: 0, gzip: 0, brotli: 0});
const js = all.filter(f => f.endsWith('.js'));
const css = all.filter(f => f.endsWith('.css'));
const initialJs = [...initial];
const result = {
  initialJs: {files: initialJs.length, ...sum(initialJs)},
  initialCss: {files: linkedCss.length, ...sum(linkedCss)},
  entry: {file: entries[0], ...sizes(entries[0])},
  allJs: {files: js.length, ...sum(js)},
  allCss: {files: css.length, ...sum(css)},
  initialChunks: initialJs.map(f => ({file: f, ...sizes(f)})).sort((a, b) => b.raw - a.raw),
};

const owner = src => {
  const p = src.replace(/^(\.\.\/)+/, '').replace(/^\/?/, '');
  const nm = p.lastIndexOf('node_modules/');
  if (nm >= 0) { const rest = p.slice(nm + 13).split('/'); return rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]; }
  const parts = p.split('/');
  return parts.length > 2 ? parts.slice(0, parts[0] === 'src' && parts[1] === 'proto' ? 3 : 2).join('/') : p;
};
if (attribute) {
  result.attribution = {};
  for (const f of initialJs) {
    const mapFile = join(dist, f + '.map');
    if (!existsSync(mapFile)) continue;
    const code = readFileSync(join(dist, f), 'utf8');
    const lineStarts = [0];
    for (let i = 0; i < code.length; i++) if (code.charCodeAt(i) === 10) lineStarts.push(i + 1);
    const consumer = new SourceMapConsumer(JSON.parse(readFileSync(mapFile, 'utf8')));
    const segs = [];
    consumer.eachMapping(m => segs.push([lineStarts[m.generatedLine - 1] + m.generatedColumn, m.source ? (byFile ? m.source.replace(/^(\.\.\/)+/, '') : owner(m.source)) : '(none)']));
    segs.sort((a, b) => a[0] - b[0]);
    const by = {};
    for (let i = 0; i < segs.length; i++) {
      const end = i + 1 < segs.length ? segs[i + 1][0] : code.length;
      by[segs[i][1]] = (by[segs[i][1]] ?? 0) + (end - segs[i][0]);
    }
    if (segs.length) by['(unmapped)'] = segs[0][0];
    result.attribution[f] = Object.entries(by).sort((a, b) => b[1] - a[1]).filter(([, n]) => n >= 4096);
  }
}

if (asJson) { console.log(JSON.stringify(result, null, 1)); process.exit(0); }
const kb = n => (n / 1024).toFixed(1).padStart(8);
const row = (name, s) => console.log(`${name.padEnd(28)}${String(s.files ?? '').padStart(5)} ${kb(s.raw)} ${kb(s.gzip)} ${kb(s.brotli)}`);
console.log(`${''.padEnd(28)}files    raw KB  gzip KB    br KB`);
row('initial JS (entry closure)', result.initialJs);
row('initial CSS (index.html)', result.initialCss);
row('entry chunk', {files: 1, ...result.entry});
row('all JS', result.allJs);
row('all CSS', result.allCss);
console.log('\ninitial chunks:');
for (const c of result.initialChunks) console.log(`  ${c.file.padEnd(52)} ${kb(c.raw)} ${kb(c.gzip)} ${kb(c.brotli)}`);
if (attribute) for (const [f, rows] of Object.entries(result.attribution)) {
  console.log(`\n${f} by source (>= 4 KB raw):`);
  for (const [k, n] of rows) console.log(`  ${k.padEnd(60)} ${kb(n)}`);
}
