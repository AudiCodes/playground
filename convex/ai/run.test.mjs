// Bundles core.test.ts (extensionless imports, like Convex) and runs it. From the repo root: node convex/ai/run.test.mjs
// ari-plot's dist has extensionless imports, so it is bundled too; node --test would skip a file under node_modules.
import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';

const outfile = 'node_modules/.cache/pg-ai-test/core.test.mjs';
await build({entryPoints: ['convex/ai/core.test.ts'], bundle: true, platform: 'node', format: 'esm', external: ['ai', 'ai/*', '@ai-sdk/*', '@openrouter/*', 'zod'], outfile, logLevel: 'error'});
process.exit(spawnSync(process.execPath, [outfile], {stdio: 'inherit'}).status ?? 1);
