// Python in the page: Pyodide in a worker. Each Run starts from a fresh namespace: the earlier steps' code, then the
// step's given code, then his, then the checks. So a Stop or a reload loses nothing his next Run cannot rebuild.
// In: {t:'boot', base}, then {t:'run', id, prelude, given, code, checks}. Out: 'stage' while it starts, 'ready',
// 'out' lines while a run prints, then 'done'.
import {CHECKS_PY} from '../codeStep';

type Py = {
  runPythonAsync: (code: string, o?: {globals?: unknown; filename?: string}) => Promise<unknown>;
  loadPackagesFromImports: (code: string, o?: {messageCallback?: (m: string) => void}) => Promise<{name: string}[]>;
  setStdout: (o: {batched: (s: string) => void}) => void; setStderr: (o: {batched: (s: string) => void}) => void;
  globals: {get: (k: string) => (...a: unknown[]) => unknown}; version: string;
};
let py: Py;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
const now = () => performance.now();

const SETUP = `
import os, sys, json, warnings
os.environ['MPLBACKEND'] = 'Agg'
warnings.filterwarnings('ignore', message='.*non-interactive.*')
def __pg_figs():
    if 'matplotlib.pyplot' not in sys.modules: return '[]'
    import matplotlib.pyplot as plt, io, base64
    out = []
    for n in plt.get_fignums():
        b = io.BytesIO(); plt.figure(n).savefig(b, format='png', dpi=144, bbox_inches='tight'); out.append(base64.b64encode(b.getvalue()).decode())
    plt.close('all')
    return json.dumps(out)
${CHECKS_PY}`;

async function boot(base: string) {
  const t0 = now();
  post({t: 'stage', stage: 'download'});
  const {loadPyodide} = await import(/* @vite-ignore */ base + 'pyodide.mjs');
  const t1 = now();
  post({t: 'stage', stage: 'start'});
  py = await loadPyodide({indexURL: base});
  const t2 = now();
  post({t: 'stage', stage: 'numpy'});
  await py.loadPackagesFromImports('import numpy');
  await py.runPythonAsync(SETUP);
  post({t: 'ready', ms: {fetch: Math.round(t1 - t0), core: Math.round(t2 - t1), numpy: Math.round(now() - t2)}, version: py.version});
}

type Run = {id: number; prelude: string; given: string; code: string; checks: string};
async function run({id, prelude, given, code, checks}: Run) {
  const t0 = now();
  const line = (s: string, err = false) => post({t: 'out', id, s, err});
  const quiet = () => { py.setStdout({batched: () => undefined}); py.setStderr({batched: () => undefined}); };
  let error: {type: string; text: string; where: 'earlier' | 'given' | 'code'} | null = null, figs: string[] = [], out: unknown[] = [];
  const ns = await py.runPythonAsync('dict()');
  const pieces: [string, 'earlier' | 'given' | 'code'][] = [[prelude, 'earlier'], [given, 'given'], [code, 'code']];
  for (const [text, where] of pieces) {
    if (!text.trim()) continue;
    if (where === 'code') { py.setStdout({batched: s => line(s)}); py.setStderr({batched: s => line(s, true)}); } else quiet();
    try {
      await py.loadPackagesFromImports(text, {messageCallback: () => undefined});
      await py.runPythonAsync(text, {globals: ns, filename: `<${where}>`});
    } catch (e) {
      const err = e as {type?: string; message?: string};
      error = {type: err.type ?? 'Error', text: String(err.message ?? e), where};
      if (where !== 'code') break;
    }
  }
  quiet();
  try { figs = JSON.parse(String(await py.runPythonAsync('__pg_figs()'))); } catch { /* no plot */ }
  // the checks read whatever his code made, even when it stopped partway
  try { out = JSON.parse(String(py.globals.get('__pg_checks')(ns, checks))); } catch (e) { out = [{label: 'The check could not run', ok: false, got: String(e).slice(0, 200)}]; }
  (ns as {destroy?: () => void}).destroy?.();
  post({t: 'done', id, error, figs, checks: out, ms: Math.round(now() - t0)});
}

let chain: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.t === 'boot') chain = boot(m.base).catch(err => post({t: 'failed', why: String(err?.message ?? err)}));
  else if (m.t === 'run') chain = chain.then(() => run(m));
};
