// Local only: runs a new code step's proofs (src/proto/shell/codeStep.ts proofs) in real Python, the same Pyodide the
// page runs, before the step is kept. The Python is the tutor's, so it runs in a child process of its own with an empty
// environment, killed when it runs too long (Pyodide runs on its thread, so nothing inside it could stop a loop).
// Each program's value is {error, checks} as JSON (codeStep.ts checkProgram).
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

const DIR = fileURLToPath(new URL('../public/pyodide/', import.meta.url));
export const PROOF_MS = 30_000;

/** Each proof's outcome: {results: [{name, want, error, checks}]}, or {failed} when Python could not run them. */
export function runProofs(proofs, ms = PROOF_MS) {
  if (!existsSync(DIR + 'pyodide.mjs')) return Promise.resolve({failed: 'Python is not set up on this Mac (run scripts/fetch-pyodide.sh).'});
  return new Promise(resolve => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--child'], {cwd: tmpdir(), env: {PG_PYODIDE: DIR}, stdio: ['pipe', 'pipe', 'ignore']});
    let out = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({failed: `the step's Python ran longer than ${ms / 1000} s (an endless loop?).`}); }, ms);
    child.stdout.on('data', c => { out += c; });
    child.on('close', () => { clearTimeout(timer); try { resolve(JSON.parse(out)); } catch { resolve({failed: 'Python stopped without an answer.'}); } });
    child.stdin.end(JSON.stringify(proofs));
  });
}

async function child() {
  let input = '';
  for await (const c of process.stdin) input += c;
  // stdout carries the one answer: Pyodide's "Loading numpy" lines and the step's own prints go nowhere
  const answer = s => process.stdout.write(s);
  console.log = console.info = console.warn = console.error = () => undefined;
  try {
    const {loadPyodide} = await import(process.env.PG_PYODIDE + 'pyodide.mjs');
    const py = await loadPyodide({indexURL: process.env.PG_PYODIDE});
    py.setStdout({batched: () => undefined}); py.setStderr({batched: () => undefined});
    await py.runPythonAsync("import os\nos.environ['MPLBACKEND'] = 'Agg'");
    const results = [];
    for (const p of JSON.parse(input)) {
      // (the step's code sits inside a string in the program, so its imports are read out of it by name)
      const imports = [...p.code.matchAll(/(?:^|\\n|\n|")\s*(?:import|from)\s+([A-Za-z_]\w*)/g)].map(m => `import ${m[1]}`).join('\n');
      await py.loadPackagesFromImports(imports, {messageCallback: () => undefined});
      results.push({name: p.name, want: p.want, ...JSON.parse(String(await py.runPythonAsync(p.code)))});
    }
    answer(JSON.stringify({results}));
  } catch (e) { answer(JSON.stringify({failed: String(e?.message ?? e).slice(0, 300)})); }
}
if (process.argv[2] === '--child') await child();
