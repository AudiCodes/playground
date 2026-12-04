import { generateText, NoObjectGeneratedError, Output, type FinishReason, type LanguageModel, type LanguageModelUsage } from "ai";
import { z } from "zod";
import { type BuildEvent, type Job, type Usage, type Workspace } from "./types";

export const TOPIC = "topic";
export const FIX_ROUNDS = 3;
export const ATOM_CONCURRENCY = 3;
// Per model call. An atom answer is about 5k tokens with its evidence; low reasoning keeps hidden thinking short.
const MAX_OUTPUT = 12_000;
const REASONING = "low" as const;
// How much of each cited source an atom call sees, and how many sources. Its quotes must come from this text.
const SOURCE_CHARS = 16_000;
const MAX_SOURCES = 3;
const MIN_TEXT = 2_000;
// The plan prompt's limits, held by the schema so a plan cannot grow the build's spend without bound.
export const MAX_ATOMS = 14;
const MAX_PLAN_SOURCES = 6;
// An exam set names atoms that are still stubs until the last one is written; only the final gate may count that.
const PENDING = /is not a written atom/;

type Emit = (e: BuildEvent) => void | Promise<void>;

// A call that ended before its answer was complete. Its message is for the learner, so it starts with "the model" and
// plainReason passes it through as written. Resending the same call would stop the same way, so a stage ends on it.
export class ModelStopped extends Error {}
const n = (x: number) => x.toLocaleString("en-US");
function stopped(finish: FinishReason | undefined, usage: LanguageModelUsage | undefined): string {
  const thinking = usage?.outputTokenDetails?.reasoningTokens ?? 0;
  if (finish === "length") return `the model used its whole ${n(MAX_OUTPUT)}-token answer limit${thinking ? ` (${n(thinking)} of it thinking)` : ""} before it finished the answer`;
  if (finish === "content-filter") return "the model provider's content filter stopped the answer";
  return `the model stopped without an answer (finish reason "${finish ?? "none"}")`;
}

// Every write built from a model answer (a plan id, an atom) lands under topic/, so skill/ and the
// runner's own files stay as shipped and `run` executes only them.
function writeCourse(ws: Workspace, path: string, content: string) {
  if (!path.startsWith(`${TOPIC}/`) || path.split("/").includes("..")) throw new Error(`only files under ${TOPIC}/ can be written, not ${path}`);
  return ws.write(path, content);
}

async function lintErrors(ws: Workspace, ids: string[], final = false): Promise<string[]> {
  const r = await ws.run(final ? "build" : "lint", final ? [TOPIC] : [TOPIC, ...ids]);
  if (r.code === 0) return [];
  const lines = r.out.split("\n").filter((l) => l && !l.startsWith("NOT built"));
  const errs = final ? lines : lines.filter((l) => !PENDING.test(l));
  return errs.length ? errs : final ? [r.out] : [];
}

// lint.py also prints topic-level errors (R0, R5, R6) for any atom it is asked about. An atom run counts only lines that
// name its own id ("R1 a1 practice 0: ..."), so one atom cannot fail another's gate; the final build stage checks the rest.
// A line that is not a rule error (a traceback from a malformed file) still counts.
const ownErrors = (errs: string[], id: string) => errs.filter((l) => !/^R\d+ /.test(l) || l.split(" ")[1].replace(/:$/, "") === id);

let quotecheckLock: Promise<unknown> = Promise.resolve();

// An atom is done when its JSON lints, its evidence file exists and every quote in that file is in a source.
async function atomErrors(ws: Workspace, id: string): Promise<string[]> {
  const lint = ownErrors(await lintErrors(ws, [id]), id);
  const evidence = `${TOPIC}/src/evidence/${id}.md`;
  if (!(await ws.read(evidence).then(() => true, () => false))) return [...lint, `${evidence} is missing`];
  // One quotecheck at a time: each run downloads missing sources into the shared .sources/ cache through one .tmp path.
  const q = await (quotecheckLock = quotecheckLock.catch(() => undefined).then(() => ws.run("quotecheck", [TOPIC])));
  if (q.code === 0) return lint;
  // quotecheck.py prints "<id>.md: ..." per evidence file, then that file's indented near/MISS lines
  const mine: string[] = [];
  let inMine = false;
  for (const l of q.out.split("\n")) {
    if (!l.startsWith(" ")) inMine = l.startsWith(`${id}.md:`);
    if (inMine) mine.push(l.trim());
  }
  if (!mine.length) return [...lint, `quotecheck failed: ${q.out.slice(-300)}`];
  const failed = /\(FAIL\)/.test(mine[0]) || !/ 0 MISS$/.test(mine[0]);
  return failed ? [...lint, ...mine.filter((l) => !l.startsWith("near:")).map((l) => `quotecheck ${l}`)] : lint;
}

const text = z.string().min(1);
// Ids become file names (src/atoms/<id>.json, source-<id>.txt).
const fileId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const questions = z.object({ A: text, B: text });
// meta.json minus `order` and `verified` (the harness derives both), plus the atom stubs and MAP.md, as one structured answer.
export const PlanSchema = z.object({
  title: text,
  fallback: text.describe("one sentence the tutor says when the learner is stuck"),
  terminal_test: z.object({
    text, scope: z.enum(["field", "company"]), company: z.string().nullable(), questions, template: text,
    rubric: z.array(z.object({ point: text, weight: z.number().int() })).describe("weights sum to 100"),
    draft: z.object({ text, questions }).describe("a different prompt of the same shape; text and questions both differ from the cold memo"),
  }),
  sources: z.array(z.object({ id: fileId, cite: text, url: z.string().url(), kind: z.enum(["original", "skeptic", "guide"]) }))
    .max(MAX_PLAN_SOURCES).describe("HTML pages that load without a login; no PDFs"),
  atoms: z.array(z.object({ id: fileId, title: text, serves: z.enum(["A", "B", "A,B", "bear", "memo"]), kind: z.enum(["concept", "memo-prep"]), sources: z.array(fileId),
    classes: z.array(text).min(2).max(3).describe("the verdicts this atom's rule sorts a case into, e.g. [\"boils\", \"does not boil\"]") })).min(1).max(MAX_ATOMS)
    .describe("in teaching order; the last atom is kind memo-prep"),
  map_md: text.describe("MAP.md: each rubric point, the atoms that teach it, the question it answers, and every default you chose"),
});
export type Plan = z.infer<typeof PlanSchema>;

// fetch.py prints a cached page 8000 characters at a time, after a "[<total> chars ...]" header.
async function pageText(ws: Workspace, url: string, limit: number, first?: string): Promise<string> {
  let text = "";
  for (let out = first ?? (await ws.run("fetch", [TOPIC, url])).out, at = 0; ; ) {
    const total = Number(/^\[(\d+) chars/.exec(out)?.[1] ?? 0);
    text += out.replace(/^\[[^\n]*\]\n/, "");
    at += 8000;
    if (at >= Math.min(total, limit)) return text.slice(0, limit);
    out = (await ws.run("fetch", [TOPIC, url, String(at)])).out;
  }
}

// Writes the plan's files and returns what is still wrong with it. A source counts as verified once fetch.py downloads it;
// the atom runs read it again for their quotes. A source that does not load is dropped, and only an atom left with no
// readable original or skeptic sends the plan back, so a dead link costs no model call.
async function writePlan(ws: Workspace, slug: string, plan: Plan): Promise<string[]> {
  // A page that loads but is a script shell (docs sites render client-side) has nothing to quote, so it counts as dead too.
  const fetched = (await Promise.all(plan.sources.map((s) => ws.run("fetch", [TOPIC, s.url])))).map((r) => {
    const chars = Number(/^\[(\d+) chars/.exec(r.out)?.[1] ?? 0);
    return r.code || chars >= MIN_TEXT ? r : { code: 1, out: `the page has only ${chars} characters of text; it needs JavaScript or a login` };
  });
  const live = plan.sources.filter((_, i) => fetched[i].code === 0);
  const dead = plan.sources.flatMap((s, i) => fetched[i].code ? [`${s.id} (${s.url}): ${fetched[i].out.trim().split("\n").pop()}`] : []);
  // A guide source needs a local copy for lint's copy check (R5); fetch.py prints the cached page 8000 characters at a time.
  await Promise.all(plan.sources.map(async (s, i) => {
    if (s.kind !== "guide" || fetched[i].code) return;
    await writeCourse(ws, `${TOPIC}/source-${s.id}.txt`, await pageText(ws, s.url, Infinity, fetched[i].out));
  }));
  const sources = Object.fromEntries(live.map((s) => [s.id, { cite: s.cite, url: s.url, kind: s.kind, verified: true }]));
  const atoms = plan.atoms.map((a) => ({ ...a, sources: a.sources.filter((id) => id in sources) }));
  const meta = { id: slug, title: plan.title, fallback: plan.fallback, order: atoms.map((a) => a.id), terminal_test: plan.terminal_test, sources };
  await writeCourse(ws, `${TOPIC}/src/meta.json`, JSON.stringify(meta, null, 1));
  await writeCourse(ws, `${TOPIC}/src/MAP.md`, plan.map_md);
  await Promise.all(atoms.map((a) => writeCourse(ws, `${TOPIC}/src/atoms/${a.id}.json`, JSON.stringify(a))));
  const bare = atoms.filter((a) => !a.sources.some((id) => sources[id].kind !== "guide")).map((a) => a.id);
  const errs = bare.length ? [`atoms ${bare.join(", ")} cite no source that loads as an original or skeptic`] : await lintErrors(ws, ["__plan__"]);
  // The retry resends the whole plan, so it must know which sources were dropped or it puts them back. They go first
  // because the retry prompt keeps only the first 30 lines.
  return errs.length ? [...dead.map((d) => `could not fetch ${d}; pick another page`), ...errs] : [];
}

// The atom as the model answers it. Everything lint can check by membership is an enum or a length here, so the answer
// cannot hold it wrong: verdicts and answers are the atom's own classes, a pair or practice source is one of its loading
// originals or skeptics, counts sit inside lint's limits, and every practice item carries must_include. taught_by is
// not asked for at all; taught_by.py derives it from lint's own coverage test. Only judgment (sentence style, words a
// point needs, abbreviations, quotes found in the source) is left to lint and the fix rounds.
export function atomSchema(classes: string[], cited: string[], backed: string[]) {
  const verdict = z.enum(classes as [string, ...string[]]);
  const source = z.enum(backed as [string, ...string[]]);
  const side = z.object({ case: text, verdict, source, locator: text.describe("where in the source the fact is, e.g. a section heading") });
  const points = z.array(text).min(1).describe("short phrases: the verdict (a class name), then the deciding fact as words copied from the rule or a pair case; a point using any word the rule, terms and pairs do not contain is graded as untaught");
  return z.object({
    title: text,
    rule: text.describe("a deciding question applied to a case, in full sentences with no 'label: value' colon, <= 25 words, each sentence <= 20 words, naming every class"),
    terms: z.array(z.object({ term: text, meaning: text })).max(5).describe("every abbreviation the atom uses (LLM, GPU), spelled out; at most 5"),
    pairs: z.array(z.object({ subject: text, differs_in: text, a: side, b: side })).min(1).max(3).describe("a and b have opposite verdicts"),
    questions: z.array(z.object({ q: text, rule: text.describe("a correction hint in full sentences, no colon"), must_include: points,
      variants: z.array(z.object({ q: text, must_include: points })).min(1).max(2) })).min(1).max(3),
    // Anthropic's structured output drops minItems above 1 and every maxItems, so counts are also said in words
    practice: z.array(z.object({ q: text, answer: verdict, source, must_include: points })).min(10).max(12).describe("10 to 12 items"),
    evidence: z.array(z.object({ locator: text.describe("pair:0.a, practice 3, q0 ..."), source: z.enum(cited as [string, ...string[]]),
      quote: text.describe("1-3 sentences copied character for character from that source's text above, at least 25 characters") })).min(1),
  });
}
type AtomDraft = z.infer<ReturnType<typeof atomSchema>>;
type Stub = Plan["atoms"][number];

// What the learner sees when a lesson or the plan cannot be made: the first matching phrase per lint line, at most two.
const PLAIN: [RegExp, string][] = [
  [/^R1 .*point/, "a question grades words the lesson never teaches"],
  [/^R1 .*answer/, "a practice answer is not one the lesson shows"],
  [/^R1 /, "a question points at a part of the lesson that does not exist"],
  [/^R10 /, "it uses an abbreviation it never spells out"],
  [/^R11 /, "a rule reads as a label instead of a sentence"],
  [/^R2 .*(word|sentence|block)/, "some of its text is too long to read at a glance"],
  [/^R2 /, "it has too few practice items or questions"],
  [/^R3 /, "a contrast pair does not show two different verdicts"],
  [/^R4 /, "a fact is not tied to a source that loads"],
  [/^R5 /, "it copies a study guide word for word"],
  [/^R6 /, "the final test is incomplete"],
  [/^R7 /, "a question asks to recall a definition instead of judging a case"],
  [/^R12 /, "a practice case repeats another lesson's case with a different answer"],
  [/quotecheck failed|Traceback|taught_by\.py/, "the builder hit an error on our side; retry the build"],
  [/quotecheck|evidence/, "a quote could not be found in its source"],
  [/could not fetch|cite no source/, "its sources did not load"],
  [/did not match/, "the model's answer was not in the lesson format"],
];
export function plainReason(errs: string[]): string {
  const said = [...new Set(errs.map((l) => l.startsWith("the model ") ? l : PLAIN.find(([re]) => re.test(l))?.[1] ?? "it did not pass the course checks"))];
  return said.slice(0, 2).join(", and ");
}

// The item a lint line names ("q1", "q0 variant 1", "practice 5", "pair:2"), so a fix round sees what to change.
function excerpt(d: AtomDraft, line: string): string {
  const m = /\bq(\d+)(?: variant (\d+))?|practice (\d+)|pair:(\d+)/.exec(line);
  const q = m?.[1] !== undefined ? d.questions[Number(m[1])] : undefined;
  const item = !m ? undefined : m[2] !== undefined ? q?.variants[Number(m[2])] : q ?? (m[3] !== undefined ? d.practice[Number(m[3])] : d.pairs[Number(m[4])]);
  if (!item && /^R1[01] /.test(line)) return `\n  rule: ${JSON.stringify(d.rule)}; terms: ${JSON.stringify(d.terms)}`;
  return item ? `\n  -> ${JSON.stringify(item).slice(0, 400)}` : "";
}

// lint R11 reads ": " in a rule as label shorthand; ", " says the same as a sentence.
const sentence = (s: string) => s.replace(/:\s+/g, ", ");

async function writeAtom(ws: Workspace, stub: Stub, d: AtomDraft, prune: boolean) {
  const atom = {
    id: stub.id, title: d.title, serves: stub.serves, kind: stub.kind, sources: stub.sources, classes: stub.classes, rule: sentence(d.rule),
    terms: Object.fromEntries(d.terms.map((t) => [t.term, t.meaning])), pairs: d.pairs,
    questions: d.questions.map((q) => ({ ...q, rule: sentence(q.rule), taught_by: ["rule"], variants: q.variants.map((v) => ({ ...v, taught_by: ["rule"] })) })),
    practice: d.practice.map((p) => ({ ...p, taught_by: ["rule"] })),
    ...(stub.kind === "memo-prep" ? { samples: [] } : {}),
  };
  await writeCourse(ws, `${TOPIC}/src/evidence/${stub.id}.md`, d.evidence.map((e) => `- ${e.locator} (${e.source})\n> "${e.quote.replace(/^[>\s"“]+|["”\s]+$/g, "").replace(/"/g, "'")}"`).join("\n") + "\n");
  await writeCourse(ws, `${TOPIC}/src/atoms/${stub.id}.json`, JSON.stringify(atom));
  const r = await ws.run("taught_by", [TOPIC, stub.id, ...(prune ? ["prune"] : [])]);
  if (r.code) throw new Error(`taught_by.py: ${r.out.slice(-300)}`);
}

export async function buildCourse(job: Job, model: LanguageModel, ws: Workspace, emit: Emit, concurrency = ATOM_CONCURRENCY): Promise<void> {
  const usage: Usage = { input: 0, output: 0 };
  const doc = (p: string) => ws.read(`skill/${p}`);
  const hosted = await doc("HOSTED.md");
  const spec = await doc("reference/spec.md");
  const planSystem = [hosted, await doc("SKILL.md"), spec].join("\n\n---\n\n");
  const atomSystem = [hosted, await doc("reference/atom-rules.md"), await doc("reference/atom-example.md"), spec].join("\n\n---\n\n");
  let trail = "";
  const log = async (line: string) => {
    trail += `${new Date().toISOString()} ${line}\n`;
    await ws.write("steps.log", trail);
  };
  const ask = async <T>(label: string, system: string, prompt: string, schema: z.ZodType<T>): Promise<T> => {
    const t0 = Date.now();
    const count = async (u: LanguageModelUsage | undefined, finish: FinishReason | undefined) => {
      usage.input += u?.inputTokens ?? 0;
      usage.output += u?.outputTokens ?? 0;
      await log(`${label} in=${u?.inputTokens ?? 0} out=${u?.outputTokens ?? 0} thinking=${u?.outputTokenDetails?.reasoningTokens ?? 0} finish=${finish} ms=${Date.now() - t0}`);
    };
    const res = await generateText({ model, system, prompt, output: Output.object({ schema }), maxOutputTokens: MAX_OUTPUT, reasoning: REASONING })
      .catch(async (e) => {
        if (!NoObjectGeneratedError.isInstance(e)) throw e;
        await count(e.usage, e.finishReason);
        // an answer cut off at the token limit fails the schema too, but the limit is the cause the learner needs
        throw e.finishReason && e.finishReason !== "stop" ? new ModelStopped(stopped(e.finishReason, e.usage)) : e;
      });
    await count(res.totalUsage, res.finishReason);
    // The AI SDK has no output for a call that ended any way but "stop" with no text, and reading it throws a bare
    // "No output generated."; the finish reason says what happened.
    if (res.finishReason !== "stop" && !res.text) throw new ModelStopped(stopped(res.finishReason, res.totalUsage));
    return res.output;
  };
  // A rejected key or a spent limit is the runner's to report; an answer that misses the schema is one more check to fix,
  // and the check lines name the fields that missed.
  const schemaMiss = (e: unknown) => {
    if (!NoObjectGeneratedError.isInstance(e)) throw e;
    // the cause chain ends in zod's issues; their paths and messages say what to fix, the echoed value does not
    let c: unknown = e;
    while (c && !(c as { issues?: unknown }).issues) c = (c as { cause?: unknown }).cause;
    const issues = (c as { issues?: { path: PropertyKey[]; message: string }[] } | undefined)?.issues;
    if (!issues) return [`the answer did not match the schema: ${e.message.slice(0, 300)}`];
    return issues.slice(0, 10).map((i) => `the answer did not match the schema at ${i.path.map(String).join(".") || "the top"}: ${i.message}`);
  };

  const brief = [`Course id (meta.json "id"): ${job.slug}.`, `Title: ${job.title}`, `Goal: ${job.goal}`, job.planMd ? `Approved plan:\n${job.planMd}` : ""].filter(Boolean).join("\n");

  // The plan is one structured answer: the harness writes the files and verifies the sources, and a failed check goes
  // back as a fresh call with the previous answer and the errors. A rerun whose plan already lints skips it.
  async function planStage(): Promise<string[]> {
    let errs = await lintErrors(ws, ["__plan__"]).catch(() => ["no plan yet"]);
    if (!errs.length) return [];
    let prev = "";
    for (let round = 0; round <= FIX_ROUNDS; round++) {
      const prompt = `${brief}\n\nRun Stages 1 to 3 of the skill for this goal and answer with the plan: the terminal test, the sources, the atom map ` +
        `(one stub per atom, in teaching order, with its classes, at most ${MAX_ATOMS} atoms and ${MAX_PLAN_SOURCES} sources) and MAP.md. Do not write any atom beyond its stub. Every source must be a public HTML page that loads without a login.` +
        (round ? `\n\nYour previous plan:\n${prev}\n\nIt fails these checks (fix round ${round} of ${FIX_ROUNDS}):\n${errs.slice(0, 30).join("\n")}\nAnswer with the whole corrected plan.` : "");
      try {
        const plan = await ask(`plan round=${round}`, planSystem, prompt, PlanSchema);
        prev = JSON.stringify(plan);
        errs = await writePlan(ws, job.slug, plan);
      } catch (e) {
        if (e instanceof ModelStopped) return [e.message];
        errs = schemaMiss(e);
      }
      await log(`plan round=${round} errors=${errs.length}`);
      if (!errs.length) return [];
    }
    return errs;
  }
  const planLeft = await planStage();
  if (planLeft.length) {
    return emit({ type: "failed", reason: `The course plan could not be made: ${plainReason(planLeft)}. Retry, or pick a stronger model.`, lint: planLeft, usage: { ...usage } });
  }

  const metaText = await ws.read(`${TOPIC}/src/meta.json`);
  const meta = JSON.parse(metaText) as { order: string[]; sources: Record<string, { url: string; kind: string }> };
  const mapText = await ws.read(`${TOPIC}/src/MAP.md`);
  const order = meta.order;
  const stubs: Stub[] = await Promise.all(order.map(async (id) => JSON.parse(await ws.read(`${TOPIC}/src/atoms/${id}.json`))));
  await emit({ type: "plan", order, titles: stubs.map((s) => s.title), usage: { ...usage } });

  // Each atom is one structured call given the plan and its sources' text inline, then up to FIX_ROUNDS calls that
  // resend its previous answer with the lint lines and the items they name. It goes live as soon as its gate passes.
  const planContext = `${TOPIC}/src/meta.json:\n${metaText}\n\n${TOPIC}/src/MAP.md:\n${mapText}\n\nAtom stubs, in order:\n${stubs.map((s) => JSON.stringify(s)).join("\n")}`;
  const failures: string[] = [];
  const failedErrs: string[] = [];
  const atomStage = async (index: number) => {
    const stub = stubs[index];
    const id = stub.id;
    let errs = await atomErrors(ws, id).catch(() => ["not written"]);
    const guide = (s: string) => Number(meta.sources[s].kind === "guide");
    const cited = [...stub.sources].sort((a, b) => guide(a) - guide(b)).slice(0, MAX_SOURCES);
    const backed = cited.filter((s) => meta.sources[s].kind !== "guide");
    const texts = await Promise.all(cited.map(async (s) => `Source ${s} (${meta.sources[s].url}):\n${await pageText(ws, meta.sources[s].url, SOURCE_CHARS)}`));
    const schema = atomSchema(stub.classes, cited, backed);
    const base = `${brief}\n\n${planContext}\n\nWrite atom ${id} (${index + 1} of ${order.length}), "${stub.title}", with classes ${JSON.stringify(stub.classes)}. ` +
      `Every pair case and practice fact comes from the source text below, and every evidence quote is copied from it verbatim. ` +
      `Every must_include point reuses words from the rule, terms or a pair case; spell out every abbreviation in terms; keep every sentence under 20 words.\n\n${texts.join("\n\n")}`;
    let prev: AtomDraft | undefined;
    for (let round = 0; errs.length && round <= FIX_ROUNDS; round++) {
      const p = prev;
      const prompt = round === 0 ? base : `${base}\n\n${p ? `Your previous answer:\n${JSON.stringify(p)}\n\n` : ""}It fails these checks (fix round ${round} of ${FIX_ROUNDS}):\n` +
        `${errs.slice(0, 30).map((l) => l + (p ? excerpt(p, l) : "")).join("\n")}\nAnswer with the whole corrected atom.`;
      try {
        const draft = await ask(`${id} round=${round}`, atomSystem, prompt, schema);
        await writeAtom(ws, stub, draft, round === FIX_ROUNDS);
        prev = draft;
        errs = await atomErrors(ws, id);
      } catch (e) {
        errs = e instanceof ModelStopped ? [e.message] : e instanceof Error && e.message.startsWith("taught_by.py") ? [e.message] : schemaMiss(e);
      }
      await log(`${id} round=${round} errors=${errs.length}${errs.length ? ` ${errs.slice(0, 3).join(" | ")}` : ""}`);
      if (errs[0]?.startsWith("the model ")) break;
    }
    if (!errs.length) return emit({ type: "atom", id, index, atom: JSON.parse(await ws.read(`${TOPIC}/src/atoms/${id}.json`)), usage: { ...usage } });
    failures.push(id);
    failedErrs.push(...errs);
    await emit({ type: "atom_failed", id, index, reason: `This lesson was skipped because ${plainReason(errs)}.`, lint: errs, usage: { ...usage } });
  };
  // Atom 1 goes first and alone, so the learner can start it as early as possible; the rest share the pool.
  await atomStage(0);
  let next = 1;
  const worker = async () => {
    while (next < order.length) await atomStage(next++);
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, order.length - 1) }, worker));
  if (failures.length * 2 > order.length) {
    return emit({ type: "failed", reason: `Only ${order.length - failures.length} of ${order.length} lessons could be written: ${plainReason(failedErrs)}. Retry on a stronger model.`,
      lint: [`atoms that failed: ${failures.join(", ")}`], usage: { ...usage } });
  }
  // topic.json is built from the lessons that passed. Every lesson is already live, so a topic-level miss (a guide
  // copy, a case repeated across atoms) is recorded for debugging and does not hold the course back.
  if (failures.length) await writeCourse(ws, `${TOPIC}/src/meta.json`, JSON.stringify({ ...meta, order: order.filter((id) => !failures.includes(id)) }, null, 1));
  const left = await lintErrors(ws, [], true);
  await emit({ type: "done", ...(left.length ? { lint: left } : {}), usage: { ...usage } });
}
