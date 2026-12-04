import {defineConfig, loadEnv, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, normalize, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {handler as personalize} from './local/personalize.mjs';

// Dev only: the Code panel reaches local/code-server.mjs through this proxy, which adds the token the page never sees.
const codeToken = () => { const f = join(homedir(), '.playground-local', 'code.token'); return existsSync(f) ? readFileSync(f, 'utf8').trim() : ''; };

// a browser marks who started a request; only this app's own pages (same-origin) or a typed address (none) may use the local proxies
const crossSite = (h: Record<string, string | string[] | undefined>) => { const s = h['sec-fetch-site']; return typeof s === 'string' && s !== 'same-origin' && s !== 'none'; };

// The Sketch panel's editor (Excalidraw) fetches its canvas fonts at run time. This app serves them itself, under
// /excalidraw/fonts (SketchEngine.tsx sets EXCALIDRAW_ASSET_PATH): from the package in dev, copied into the build otherwise.
// Xiaolai, its 12 MB Chinese hand font, is left out: Chinese text in a sketch draws in the system's own font.
// Excalidraw also keeps a second address for every font, on the esm.sh CDN, for when the first fails. That address is
// rewritten to this app's own origin (where nothing answers), so a missing font is never fetched from a CDN, and a build
// that still names esm.sh fails.
const FONTS = fileURLToPath(new URL('./node_modules/@excalidraw/excalidraw/dist/prod/fonts/', import.meta.url));
const fontFiles = (dir = ''): string[] => readdirSync(join(FONTS, dir), {withFileTypes: true})
  .flatMap(f => (f.isDirectory() ? (f.name === 'Xiaolai' ? [] : fontFiles(join(dir, f.name))) : [join(dir, f.name)]));
// (the rewrite runs twice: on the build's modules, and on the dev server's pre-bundled copy of the package)
const noFontCdn = {
  name: 'pg-excalidraw-no-cdn',
  transform(code: string, id: string) {
    if (!id.includes('excalidraw') || !code.includes('https://esm.sh/')) return;
    return {code: code.replaceAll('`https://esm.sh/', '`${location.origin}/excalidraw/none/'), map: null};
  },
};
const excalidrawAssets = (): Plugin => ({
  ...noFontCdn,
  name: 'pg-excalidraw-assets',
  configureServer(server) {
    server.middlewares.use('/excalidraw/fonts', (req, res, next) => {
      let path = '';
      try { path = decodeURIComponent((req.url ?? '').split('?')[0]); } catch { return next(); }
      const file = normalize(join(FONTS, path));
      if (!file.startsWith(FONTS) || !file.endsWith('.woff2') || /\/xiaolai\//i.test(file) || !existsSync(file)) return next();
      res.setHeader('Content-Type', 'font/woff2');
      res.end(readFileSync(file));
    });
  },
  generateBundle(_, bundle) {
    const named = Object.values(bundle).find(f => f.type === 'chunk' && f.code.includes('esm.sh'));
    if (named) this.error(`${named.fileName} still names the esm.sh CDN: Excalidraw's font fallback was not rewritten (vite.config.ts excalidrawAssets).`);
    if (!Object.values(bundle).some(f => f.type === 'chunk' && f.code.includes('/excalidraw/none/'))) return;  // a build without the Sketch panel
    for (const f of fontFiles()) this.emitFile({type: 'asset', fileName: `excalidraw/fonts/${f}`, source: readFileSync(join(FONTS, f))});
  },
});

// The paper reader (PaperPdf.tsx) has pdf.js fetch what it draws with at run time: character maps, the standard fonts,
// its image decoders and a colour profile. This app serves them itself under /pdfjs, the same way as the fonts above:
// from the package in dev, copied into the build otherwise. Without the maps a paper's text can draw wrong or blank.
const PDFJS = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url));
const PDF_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
const pdfFiles = () => PDF_DIRS.flatMap(d => readdirSync(join(PDFJS, d)).filter(f => !f.startsWith('quickjs')).map(f => `${d}/${f}`));  // (quickjs runs a PDF's own scripts, which the reader never does)
const pdfAssets = (): Plugin => ({
  name: 'pg-pdfjs-assets',
  configureServer(server) {
    server.middlewares.use('/pdfjs', (req, res, next) => {
      let path = '';
      try { path = decodeURIComponent((req.url ?? '').split('?')[0]); } catch { return next(); }
      const file = normalize(join(PDFJS, path));
      if (!PDF_DIRS.some(d => file.startsWith(join(PDFJS, d) + sep)) || !existsSync(file) || !statSync(file).isFile()) return next();
      res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
      res.end(readFileSync(file));
    });
  },
  generateBundle(_, bundle) {
    if (!Object.values(bundle).some(f => f.type === 'chunk' && f.code.includes('pdfjs/cmaps/'))) return;  // a build without the reader
    for (const f of pdfFiles()) this.emitFile({type: 'asset', fileName: `pdfjs/${f}`, source: readFileSync(join(PDFJS, f))});
  },
});

export default defineConfig(({command, mode}) => {
  // Dev only: VITE_DEV_TEST_KEY_FROM_ENV=1 hands TEST_OPENROUTER_KEY to src/lib/keys.ts; a build always gets ''.
  const env = loadEnv(mode, process.cwd(), '');
  const devKey = command === 'serve' && env.VITE_DEV_TEST_KEY_FROM_ENV === '1' ? env.TEST_OPENROUTER_KEY ?? '' : '';
  const serve = command === 'serve';
  return {
    // Dev only: the Personalize page's Claude Code session lives inside this dev server (local/personalize.mjs guards who may call it)
    plugins: [react(), excalidrawAssets(), pdfAssets(), ...(serve ? [{name: 'pg-personalize', configureServer(server: {middlewares: {use: (path: string, fn: unknown) => void}}) { server.middlewares.use('/__personalize', personalize()); }}] : [])],
    build: {outDir: 'dist', emptyOutDir: true, sourcemap: true},
    // The sketch engine loads lazily. Found late, the dev server bundles it against a second copy of React and every
    // whiteboard with a sketch goes blank ("Invalid hook call"), so it is bundled at startup with the one React.
    // pdf.js loads lazily too (the first paper opened); found late it makes the dev server bundle again and reload the page.
    resolve: {dedupe: ['react', 'react-dom']},
    optimizeDeps: {include: ['@excalidraw/excalidraw', '@dagrejs/dagre', 'pdfjs-dist/legacy/build/pdf.mjs'], rolldownOptions: {plugins: [noFontCdn]}},
    // __PG_CODE__: the Code panel exists only on the local dev server; a build has neither the tile nor the proxy
    define: {__PG_DEV_KEY__: JSON.stringify(devKey), __PG_CODE__: JSON.stringify(serve)},
    // no other site may put this app in a frame: its Personalize page drives a session with a shell
    ...(serve && {server: {headers: {'Content-Security-Policy': "frame-ancestors 'self'"}, proxy: {'/__code': {
      // a request another site's page started (a page in the Web panel, a cross-site form) never gets the token
      bypass: (req: {headers: Record<string, string | string[] | undefined>}, res: {statusCode: number; end: () => void}) => {
        if (crossSite(req.headers)) { res.statusCode = 403; res.end(); return false; }
      },
      target: 'http://127.0.0.1:8796', ws: true, rewrite: (p: string) => p.replace(/^\/__code/, ''),
      configure: (proxy: {on: (ev: string, fn: (req: {setHeader: (k: string, v: string) => void}) => void) => void}) => {
        const auth = (r: {setHeader: (k: string, v: string) => void}) => r.setHeader('Authorization', `Bearer ${codeToken()}`);
        proxy.on('proxyReq', auth);
        proxy.on('proxyReqWs', auth);
      },
    },
    // Dev only: the VS Code panel reaches code-server (local/vscode-server.mjs) on its owner-only unix socket. code-server
    // has no sign-in of its own, so a request whose Host is not this Mac's own (DNS rebinding) is cut off here.
    '/__vscode': {
      target: {socketPath: join(homedir(), '.playground-local', 'vscode.sock')} as unknown as string, ws: true,
      rewrite: (p: string) => p.replace(/^\/__vscode/, '') || '/',
      configure: (proxy: {on: (ev: string, fn: (proxyReq: {destroy: () => void}, req: {headers: Record<string, string | undefined>}, out: {destroy?: () => void; writeHead?: (s: number) => void; end?: () => void}) => void) => void}) => {
        const local = (h?: string) => /^(localhost|127\.0\.0\.1):\d+$/.test(h ?? '');
        proxy.on('proxyReq', (pr, req, res) => { if (!local(req.headers.host) || crossSite(req.headers)) { pr.destroy(); res.writeHead?.(403); res.end?.(); } });
        proxy.on('proxyReqWs', (pr, req, socket) => {
          if (!local(req.headers.host) || crossSite(req.headers) || (req.headers.origin && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin))) { pr.destroy(); socket.destroy?.(); }
        });
      },
    }}}}),
  };
});
