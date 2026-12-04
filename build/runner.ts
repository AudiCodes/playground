// Entry point of a build, bundled to runner.mjs and run inside the Vercel Sandbox (or the local fallback):
//   PG_KEY=<provider key> node runner.mjs <workdir>
// Reads <workdir>/job.json, appends BuildEvents to <workdir>/progress.jsonl. The key lives only in this process.
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NoOutputGeneratedError } from "ai";
import { buildCourse } from "./agent";
import { MODELS } from "./models";
import type { BuildEvent, Job } from "./types";
import { localWorkspace } from "./workspace";

const root = resolve(process.argv[2] ?? ".");
const key = process.env.PG_KEY ?? "";
delete process.env.PG_KEY; // the python scripts the model runs never inherit it
const job: Job = JSON.parse(readFileSync(`${root}/job.json`, "utf8"));
const emit = (e: BuildEvent) => appendFileSync(`${root}/progress.jsonl`, JSON.stringify(e) + "\n");

buildCourse(job, MODELS[job.provider](key, job.model), localWorkspace(root), emit).catch((e: Error & { statusCode?: number }) => {
  // NoOutputGeneratedError's own text ("No output generated.") names no cause; agent.ts turns a stopped call into words
  // first, so reaching it here means a path that check missed.
  const message = NoOutputGeneratedError.isInstance(e) ? "the model ended its answer without writing one" : e.message || String(e);
  const reason = e.statusCode === 401 || e.statusCode === 403 ? `Your ${job.provider} key was rejected. Check it in Settings.`
    : e.statusCode === 402 ? `Your ${job.provider} key is out of credit. Add credit or use another key.`
    : `Build crashed: ${message.split(key || "\u0000").join("[key]").slice(0, 500)}`;
  emit({ type: "failed", reason, usage: { input: 0, output: 0 } });
  process.exitCode = 1;
});
