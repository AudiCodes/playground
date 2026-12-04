import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { buildCourse, MAX_ATOMS, PlanSchema } from "../agent";
import { MODELS } from "../models";
import { nowOrder } from "../../convex/builds";
import { FILES } from "../bundle.gen";
import type { BuildEvent, Job } from "../types";
import { localWorkspace } from "../workspace";

const fixture = (f: string) => readFileSync(join(import.meta.dirname, "fixture", f), "utf8");
const job: Job = { slug: "boiling", title: "When water boils", goal: "explain why pasta water boils", provider: "openrouter", model: "mock" };

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };

// A turn that spent its whole output limit thinking, as Claude Sonnet 5.5 answered on OpenRouter at its default effort.
type Answer = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>;
const THOUGHT_OUT: Answer = {
  content: [{ type: "reasoning" as const, text: "Let me think about the cases..." }], finishReason: { unified: "length" as const, raw: "length" },
  usage: { inputTokens: usage.inputTokens, outputTokens: { total: 12_000, text: 0, reasoning: 12_000 } }, warnings: [],
};

// Each turn is one model answer: a JSON string, or a whole provider result.
function scripted(turns: (string | Answer)[]) {
  let n = 0;
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      const text = turns[n++];
      assert.ok(text !== undefined, `model called more often than scripted (call ${n})`);
      if (typeof text !== "string") return text;
      return { content: [{ type: "text" as const, text }], finishReason: { unified: "stop" as const, raw: undefined }, usage, warnings: [] };
    },
  });
  return { model, calls: () => n, prompts };
}

function workdir() {
  const root = mkdtempSync(join(tmpdir(), "pg-build-"));
  const ws = localWorkspace(root);
  // fetch.py reads its cache first, so the plan's one source verifies without the network
  const page = `topic/.sources/fetch-${createHash("sha1").update(meta.sources.usgs.url).digest("hex").slice(0, 16)}`;
  const html = "<p>Water boils at 100 degrees at sea level.</p>" + "<p>Steam rises from the pot as it heats.</p>".repeat(60);
  // quotecheck.py keeps its own copy per source id
  return { root, ws, seed: () => Promise.all([...Object.entries(FILES), [page, html], ["topic/.sources/usgs.html", html]].map(([p, c]) => ws.write(p, c))) };
}

const meta = JSON.parse(fixture("meta.json"));
const stubOf = (id: string, kind: string) =>
  ({ id, title: id === "a1" ? "Does the water boil?" : "Grade a memo line", serves: id === "a1" ? "A" : "memo", kind, sources: ["usgs"],
    classes: id === "a1" ? ["boils", "does not boil"] : ["meets", "misses"] });
const plan = JSON.stringify({
  title: meta.title, fallback: meta.fallback, terminal_test: meta.terminal_test,
  sources: [{ id: "usgs", cite: meta.sources.usgs.cite, url: meta.sources.usgs.url, kind: "original" }],
  atoms: [stubOf("a1", "concept"), stubOf("a2", "memo-prep")], map_md: "| point | atoms | question |\n",
});

const QUOTE = "Water boils at 100 degrees at sea level.";
type Fixture = { title: string; rule: string; terms: Record<string, string>; pairs: unknown[];
  questions: { q: string; rule: string; must_include: string[]; variants: { q: string; must_include: string[] }[] }[];
  practice: { q: string; answer: string; source: string; must_include?: string[] }[] };
// The model's answer for a fixture atom: no ids or taught_by (the harness owns them), terms as a list, evidence inline.
function draft(id: string, edit: (a: Fixture) => void = () => undefined, quote = QUOTE) {
  const a = JSON.parse(fixture(`${id}.json`)) as Fixture;
  edit(a);
  return JSON.stringify({
    title: a.title, rule: a.rule, terms: Object.entries(a.terms).map(([term, meaning]) => ({ term, meaning })), pairs: a.pairs,
    questions: a.questions.map((q) => ({ q: q.q, rule: q.rule, must_include: q.must_include, variants: q.variants.map((v) => ({ q: v.q, must_include: v.must_include })) })),
    practice: a.practice.map((p) => ({ q: p.q, answer: p.answer, source: p.source, must_include: p.must_include ?? [p.answer] })),
    evidence: [{ locator: "pair:0.a", source: "usgs", quote }],
  });
}
const types = (events: BuildEvent[]) => events.map((e) => e.type);

test("a build goes plan, atom by atom with a fix round, to a topic.json that lint accepts", async () => {
  const { root, ws, seed } = workdir();
  await seed();
  const colon = draft("a1", (a) => { a.rule = "Ask whether the water reached 100 degrees at NASA sea level. If it did, it boils. If not, it does not boil."; });
  const { model, calls, prompts } = scripted([plan, colon, draft("a1"), draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);

  assert.deepEqual(types(events), ["plan", "atom", "atom", "done"]);
  assert.deepEqual(events[0].type === "plan" && events[0].order, ["a1", "a2"]);
  assert.match(prompts[2], /R10 a1: 'NASA' is never spelled out/, "the fix round gets the lint line");
  assert.match(prompts[2], /rule: .{0,4}Ask whether the water reached 100 degrees at NASA/, "and the text it names");
  assert.equal(events[1].type === "atom" && !(events[1].atom as { rule: string }).rule.includes("NASA"), true, "the fix round's atom is the one shipped");
  assert.equal(calls(), 4);
  assert.deepEqual(events.at(-1)!.usage, { input: 4_000, output: 400 });
  assert.equal(events.at(-1)!.type === "done" && events.at(-1)!.lint, undefined);
  assert.equal(execFileSync("python3", ["skill/scripts/lint.py", "topic"], { cwd: root, encoding: "utf8" }).trim(), "ok");
  assert.deepEqual(JSON.parse(readFileSync(join(root, "topic/topic.json"), "utf8")).atoms.map((a: { id: string }) => a.id), ["a1", "a2"]);
});

test("on the last fix round a point the lesson never teaches is dropped, and a rule's colon becomes a comma", async () => {
  const { root, ws, seed } = workdir();
  await seed();
  const stray = draft("a1", (a) => { a.rule = "Ask whether the water reached 100 degrees at sea level. If yes: it boils. If not, it does not boil."; a.questions[0].must_include = ["boils", "the kettle sings loudly"]; });
  const { model } = scripted([plan, stray, stray, stray, stray, draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom", "atom", "done"]);
  const atom = JSON.parse(readFileSync(join(root, "topic/src/atoms/a1.json"), "utf8"));
  assert.deepEqual(atom.questions[0].must_include, ["boils"]);
  assert.match(atom.rule, /If yes, it boils/);
});

test("taught_by comes from what the rule and pairs say, not from the model", async () => {
  const { root, ws, seed } = workdir();
  await seed();
  // "big bubbles rise" is only in pair 0, so the item that grades it is taught by that pair
  const a1 = draft("a1", (a) => { a.practice[0].must_include = ["boils", "big bubbles rise"]; });
  const { model } = scripted([plan, a1, draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom", "atom", "done"]);
  const atom = JSON.parse(readFileSync(join(root, "topic/src/atoms/a1.json"), "utf8"));
  assert.deepEqual(atom.practice[0].taught_by, ["pair:0"]);
  assert.deepEqual(atom.practice[1].taught_by, ["rule"]);
});

test("an answer outside the atom's classes is a schema miss the next round fixes", async () => {
  const { ws, seed } = workdir();
  await seed();
  const bad = draft("a1", (a) => { a.practice[4].answer = "prints correctly"; });
  const { model, prompts } = scripted([plan, bad, draft("a1"), draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom", "atom", "done"]);
  assert.match(prompts[2].slice(-3000), /did not match the schema at practice\.4\.answer/, "the fix round is told which field missed");
});

test("an atom call that thinks through its whole token limit is skipped with that cause, and the build does not crash", async () => {
  const { ws, seed } = workdir();
  await seed();
  const { model, calls } = scripted([plan, THOUGHT_OUT, draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom_failed", "atom", "done"]);
  assert.equal(calls(), 3, "the same call is not resent: it would stop the same way");
  const skipped = events[1];
  assert.ok(skipped.type === "atom_failed" && skipped.reason ===
    "This lesson was skipped because the model used its whole 12,000-token answer limit (12,000 of it thinking) before it finished the answer.", JSON.stringify(skipped));
  assert.ok(!JSON.stringify(events).includes("No output generated"));
  assert.deepEqual(events.at(-1)!.usage, { input: 3_000, output: 12_200 }, "the stopped call's tokens are counted");
});

test("a plan call that stops early fails the build with the cause in words", async () => {
  const { ws, seed } = workdir();
  await seed();
  const filtered: Answer = { ...THOUGHT_OUT, content: [], finishReason: { unified: "content-filter" as const, raw: "content_filter" } };
  const { model, calls } = scripted([filtered]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.equal(calls(), 1);
  assert.deepEqual(events.map((e) => e.type === "failed" && e.reason), [
    "The course plan could not be made: the model provider's content filter stopped the answer. Retry, or pick a stronger model."]);
});

test("on OpenRouter a Claude build model sends a low reasoning effort, and DeepSeek sends none", async () => {
  const real = globalThis.fetch;
  let body: { reasoning?: unknown } = {};
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    body = JSON.parse(init?.body ?? "{}");
    return new Response(JSON.stringify({ id: "x", model: "m", choices: [{ index: 0, message: { role: "assistant", content: "{}" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const sent = async (id: string) => {
    await (MODELS.openrouter("k", id) as MockLanguageModelV4).doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }], maxOutputTokens: 100 });
    return body.reasoning;
  };
  try {
    assert.deepEqual(await sent("anthropic/claude-sonnet-5.5"), { effort: "low" });
    assert.equal(await sent("deepseek/deepseek-v4-flash"), undefined);
  } finally {
    globalThis.fetch = real;
  }
});

test("an atom that never passes is skipped with a plain reason, and the course still finishes", async () => {
  const { root, ws, seed } = workdir();
  await seed();
  const made = draft("a1", undefined, "Water freezes at minus forty degrees on the moon");
  const { model, calls } = scripted([plan, made, made, made, made, draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom_failed", "atom", "done"]);
  assert.equal(calls(), 6, "one plan call, then a1's run and 3 fix rounds, then a2");
  const skipped = events[1];
  assert.ok(skipped.type === "atom_failed" && skipped.reason === "This lesson was skipped because a quote could not be found in its source.", JSON.stringify(skipped));
  assert.ok(skipped.type === "atom_failed" && skipped.lint.some((l) => /MISS/.test(l)), "the raw quotecheck line is kept");
  assert.equal(events[2].type === "atom" && events[2].index, 1, "a1 failing does not block a2");
  assert.deepEqual(JSON.parse(readFileSync(join(root, "topic/src/meta.json"), "utf8")).order, ["a2"], "topic.json holds only the lessons that passed");
});

test("more than half the atoms failing fails the build", async () => {
  const { root, ws, seed } = workdir();
  await seed();
  rmSync(join(root, "topic/.sources/usgs.html"));
  mkdirSync(join(root, "topic/.sources/usgs.html")); // quotecheck crashes on every atom, which never counts as a pass
  const { model } = scripted([plan, ...Array(4).fill(draft("a1")), ...Array(4).fill(draft("a2"))]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom_failed", "atom_failed", "failed"]);
  assert.match(events[3].type === "failed" ? events[3].reason : "", /^Only 0 of 2 lessons could be written/);
  assert.ok(events[1].type === "atom_failed" && events[1].lint.some((l) => /quotecheck failed/.test(l)));
  assert.equal(events[1].type === "atom_failed" && events[1].reason, "This lesson was skipped because the builder hit an error on our side; retry the build.", "a crash is not blamed on the quotes");
});

test("a plan whose atom id is a path is rejected, and nothing is written outside topic/", async () => {
  const { root, ws, seed } = workdir();
  await seed();
  const bad = JSON.stringify({ ...JSON.parse(plan), atoms: [stubOf("../../../skill/evil", "memo-prep")] });
  const { model } = scripted([bad, bad, bad, bad]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["failed"]);
  const failed = events[0];
  assert.ok(failed.type === "failed" && failed.reason === "The course plan could not be made: the model's answer was not in the lesson format. Retry, or pick a stronger model.", JSON.stringify(failed));
  assert.ok(failed.type === "failed" && /plan schema|schema/.test(failed.lint!.join()), "the raw error is kept");
  assert.ok(!existsSync(join(root, "skill/evil.json")), "no file written into skill/");
});

test("atom 1 lints before the other atoms start, then they run in parallel", async () => {
  const { ws, seed } = workdir();
  await seed();
  const events: BuildEvent[] = [];
  const startedBeforeA1: string[] = [];
  let n = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const id = n++ === 0 ? "" : /Write atom (a\d)/.exec(JSON.stringify(prompt))![1];
      if (id && !events.some((e) => e.type === "atom" && e.id === "a1")) startedBeforeA1.push(id);
      return { content: [{ type: "text" as const, text: id ? draft(id) : plan }], finishReason: { unified: "stop" as const, raw: undefined }, usage, warnings: [] };
    },
  });
  await buildCourse(job, model, ws, (e) => void events.push(e), 3);
  assert.deepEqual(types(events), ["plan", "atom", "atom", "done"]);
  assert.deepEqual(startedBeforeA1, ["a1"], "no other atom starts until a1 is live");
});

test("a plan retry for a lint error still names the sources that did not load", async () => {
  const { ws, seed } = workdir();
  await seed();
  const good = JSON.parse(plan);
  const dead = { id: "gone", cite: "A page that is gone", url: "http://127.0.0.1:9/gone", kind: "skeptic" };
  const first = JSON.stringify({ ...good, sources: [...good.sources, dead], terminal_test: { ...good.terminal_test, draft: { ...good.terminal_test.draft, text: good.terminal_test.text } } });
  const { model, prompts } = scripted([first, plan, draft("a1"), draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom", "atom", "done"]);
  assert.match(prompts[1], /R6 the draft prompt must differ/);
  assert.match(prompts[1], /could not fetch gone \(http:\/\/127\.0\.0\.1:9\/gone\)/);
});

test("a source that loads as a script shell with no text is dropped like a dead link", async () => {
  const { root, ws, seed } = workdir();
  await seed();
  const good = JSON.parse(plan);
  const shellUrl = "https://docs.example.com/shell";
  await ws.write(`topic/.sources/fetch-${createHash("sha1").update(shellUrl).digest("hex").slice(0, 16)}`, "<title>Documentation</title>");
  const withShell = JSON.stringify({ ...good, sources: [...good.sources, { id: "shell", cite: "Docs", url: shellUrl, kind: "original" }] });
  const { model } = scripted([withShell, draft("a1"), draft("a2")]);
  const events: BuildEvent[] = [];
  await buildCourse(job, model, ws, (e) => void events.push(e), 1);
  assert.deepEqual(types(events), ["plan", "atom", "atom", "done"]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(root, "topic/src/meta.json"), "utf8")).sources), ["usgs"]);
});

test("an atom's prompt carries its sources' text, so its quotes can come from it", async () => {
  const { ws, seed } = workdir();
  await seed();
  const { model, prompts } = scripted([plan, draft("a1"), draft("a2")]);
  await buildCourse(job, model, ws, () => undefined, 1);
  assert.match(prompts[1], /Source usgs \(https:[^)]*\):\\n[^"]*Water boils at 100 degrees at sea level/);
});

test("tools refuse paths and arguments outside the workdir", async () => {
  const { ws } = workdir();
  await assert.rejects(ws.read("../etc/passwd"), /outside the workdir/);
  await assert.rejects(ws.write("/tmp/x", "y"), /outside the workdir/);
  await assert.rejects(ws.run("lint", ["../../x"]), /leaves the workdir/);
});

test("a string taught_by is one lint error, not one per character", async () => {
  const { ws, seed } = workdir();
  await seed();
  await ws.write("topic/src/meta.json", fixture("meta.json"));
  const a1 = JSON.parse(fixture("a1.json"));
  a1.practice[0].taught_by = "rule";
  await ws.write("topic/src/atoms/a1.json", JSON.stringify(a1));
  await ws.write("topic/src/atoms/a2.json", fixture("a2.json"));
  const out = (await ws.run("lint", ["topic", "a1"])).out;
  assert.deepEqual(out.split("\n").filter((l) => /taught_by/.test(l)), ["R1 a1 practice 0: taught_by must be a list of refs, not 'rule'"], out);
});

test("the lesson to start is the first one not failed or firm, decided from every task on each apply", () => {
  const at = (...states: string[]) => states.map((state, order) => ({ order, state }));
  // lesson 0 failed, lesson 2 went live while lesson 1 was in fix rounds, then lesson 1 failed
  assert.equal(nowOrder(at("failed", "failed", "locked", "building")), 2);
  assert.equal(nowOrder(at("failed", "building", "locked")), undefined, "lesson 1 may still pass, so lesson 2 waits");
  assert.equal(nowOrder(at("firm", "now", "locked")), undefined, "a lesson already started stays the one");
  assert.equal(nowOrder(at("firm", "split", "locked")), undefined, "a split lesson is still being worked");
  assert.equal(nowOrder(at("locked", "locked")), 0);
  assert.equal(nowOrder(at("firm", "firm")), undefined);
});

test("plans past 14 atoms or 6 sources do not match the plan schema", () => {
  const good = JSON.parse(plan);
  assert.ok(PlanSchema.safeParse(good).success);
  assert.ok(!PlanSchema.safeParse({ ...good, atoms: Array.from({ length: MAX_ATOMS + 1 }, (_, i) => stubOf(`a${i}`, "concept")) }).success);
  assert.ok(!PlanSchema.safeParse({ ...good, sources: Array.from({ length: 7 }, (_, i) => ({ ...good.sources[0], id: `s${i}` })) }).success);
});
