#!/usr/bin/env node
// Writes public/third-party-notices.txt, which ships with the app at /third-party-notices.txt: the licence notices for the
// Sketch panel's editor (Excalidraw), the layout library (dagre), the packages Excalidraw brings with it, and the fonts
// this app serves for it. Run after changing any of those: node scripts/third-party-notices.mjs
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgOf = (name, from = root) => { for (const base of [join(from, 'node_modules', name), join(root, 'node_modules', name)]) if (existsSync(join(base, 'package.json'))) return {dir: base, ...JSON.parse(readFileSync(join(base, 'package.json'), 'utf8'))}; return null; };
const licenceText = dir => { for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license']) if (existsSync(join(dir, f))) return readFileSync(join(dir, f), 'utf8').trim(); return null; };

// The npm package of Excalidraw ships no licence file; this is the text of LICENSE in github.com/excalidraw/excalidraw.
const MIT = holder => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

// The fonts served under /excalidraw/fonts (vite.config.ts), with the licence each font's own project publishes.
const FONTS = [['Excalifont', 'SIL Open Font License 1.1'], ['Virgil', 'SIL Open Font License 1.1'], ['Nunito', 'SIL Open Font License 1.1'], ['Lilita One', 'SIL Open Font License 1.1'],
  ['Comic Shanns', 'MIT'], ['Liberation Sans', 'SIL Open Font License 1.1'], ['Cascadia Code', 'SIL Open Font License 1.1'], ['Assistant', 'SIL Open Font License 1.1']];

const excalidraw = pkgOf('@excalidraw/excalidraw'), dagre = pkgOf('@dagrejs/dagre'), graphlib = pkgOf('@dagrejs/graphlib', dagre.dir);
const brought = Object.keys(excalidraw.dependencies ?? {}).sort().map(name => { const p = pkgOf(name, excalidraw.dir); return p ? `${name} ${p.version}: ${typeof p.license === 'string' ? p.license : 'see its package'}` : `${name}: not installed`; });
const rule = '='.repeat(78);
const out = [
  'Third-party notices',
  '',
  'Playground includes the software and fonts below. Each is the work of its authors and is used under its own licence.',
  '',
  rule, `@excalidraw/excalidraw ${excalidraw.version} (the Sketch panel's editor)`, 'https://github.com/excalidraw/excalidraw', rule, '', MIT('2020 Excalidraw'), '',
  rule, `@dagrejs/dagre ${dagre.version} (lays out the tutor's drawings)`, 'https://github.com/dagrejs/dagre', rule, '', licenceText(dagre.dir), '',
  rule, `@dagrejs/graphlib ${graphlib.version}`, 'https://github.com/dagrejs/graphlib', rule, '', licenceText(graphlib.dir), '',
  rule, 'Packages that come with @excalidraw/excalidraw (name, version, licence)', rule, '', ...brought, '',
  rule, 'Fonts served for the Sketch panel, which come with @excalidraw/excalidraw (font, licence)', rule, '', ...FONTS.map(f => f.join(', ')), '',
].join('\n');
writeFileSync(join(root, 'public', 'third-party-notices.txt'), out);
console.log(`wrote public/third-party-notices.txt: ${out.split('\n').length} lines, ${brought.length} packages listed`);
