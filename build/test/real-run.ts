// One real build on the local host (key from .env.local TEST_OPENROUTER_KEY):
//   node build/test/.out/real-run.mjs <provider> <model> [atoms=2] [stop-after-first] [vercel] [llm]
// "llm" builds the production goal that failed on 2026-11-08 ("Learn the basics of LLMs") instead of the boiling toy.
// "vercel" runs it in a real Vercel Sandbox (VERCEL_TOKEN, VERCEL_TEAM_ID, VERCEL_PROJECT_ID in the env).
import { readFileSync } from "node:fs";
import { localHost, pickHost } from "../hosts";
import { estimateCost } from "../cost";
import type { Job } from "../types";

const env = readFileSync(new URL("../../../.env.local", import.meta.url), "utf8");
const key = /^TEST_OPENROUTER_KEY=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, "") ?? "";
if (!key) throw new Error("no TEST_OPENROUTER_KEY in .env.local");
const [provider, model] = [process.argv[2] ?? "openrouter", process.argv[3] ?? "deepseek/deepseek-v4-flash"];
const atoms = Number(process.argv[4] ?? 2);
const stopAfterFirst = process.argv.includes("stop-after-first");
const job: Job = process.argv.includes("llm") ? {
  slug: "llm-basics", title: "Learn the basics of LLMs", provider: provider as Job["provider"], model,
  goal: `Learn the basics of LLMs. Background: I am a first-year business student who uses ChatGPT every day but has never studied how it works. ` +
    `I want to explain to a friend what an LLM is, how it is trained, and why it sometimes makes things up. Exactly ${atoms} atoms, the last one memo-prep.`,
} : {
  slug: "mountain-boil", title: "Why water boils cooler on a mountain", provider: provider as Job["provider"], model,
  goal: `Explain to a friend why pasta water boils at a lower temperature high on a mountain. Keep the course small: exactly ${atoms} atoms, ` +
    `${atoms - 1} concept atom${atoms > 2 ? "s" : ""} and then the memo-prep atom. Use at most 2 sources.`,
};
const host = process.argv.includes("vercel") ? pickHost(process.env) : localHost();
const t0 = Date.now();
let firstSeen = false;
const h = await host.start(job, key);
console.log("started", h);
for (;;) {
  await new Promise((r) => setTimeout(r, 10_000));
  const p = await host.progress(h);
  const last = p.events.at(-1);
  console.log(`${((Date.now() - t0) / 60000).toFixed(1)} min`, p.events.map((e) => e.type).join(","), last ? JSON.stringify(last.usage) : "");
  const firstAt = p.events.findIndex((e) => e.type === "atom");
  if (firstAt >= 0 && !firstSeen) {
    firstSeen = true;
    console.log(`first task live at ${((Date.now() - t0) / 60000).toFixed(1)} min`, JSON.stringify(p.events[firstAt].usage));
    if (stopAfterFirst) { if (h.kind === "local") process.kill(h.pid); break; }
  }
  if (last && (last.type === "done" || last.type === "failed")) {
    if (last.type === "failed") console.log("reason:", last.reason, last.lint);
    if (last.type === "done" && last.lint) console.log("final lint:", last.lint.slice(0, 10));
    for (const e of p.events) if (e.type === "atom_failed") console.log("skipped", e.id, e.reason, e.lint.slice(0, 5));
    console.log(`atoms live ${p.events.filter((e) => e.type === "atom").length}, skipped ${p.events.filter((e) => e.type === "atom_failed").length}`);
    console.log("usage", last.usage, "minutes", ((Date.now() - t0) / 60000).toFixed(1));
    break;
  }
  if (!p.running) { console.log("runner exited with no terminal event"); break; }
}
// a local workdir stays for steps-report.mjs; a sandbox is deleted
if (h.kind === "vercel") await host.stop(h);
