// A code step: one small piece of a project, written by the learner in Python that runs in the page.
// The tutor writes the step once (set_code_step): the task, a labelled solution with the slots he fills, the checks, the
// hints and a worked sibling. Everything he sees is derived from that here, by code: the starter at his rung, whether a
// reply gives the line away, and how his rung moves. The tutor has no way to write into his editor.

/** How much is already written when a step opens. 1 fills one slot, 2 fills several, 3 is an outline of comments,
 *  4 is an empty editor. Never shown as a level: he sees only "More help" and "Less help". */
export type Rung = 1 | 2 | 3 | 4;
export const RUNGS: readonly Rung[] = [1, 2, 3, 4];
export const clampRung = (n: number): Rung => (Math.min(4, Math.max(1, Math.round(n))) as Rung);

/** One labelled piece of the solution. `slot`: the part of `code` he writes at the fullest rung (a substring of it). */
export type Part = {label: string; code: string; slot?: string};
export type Check = {label: string; test: string; got?: string; need?: string};
export type StepDef = {
  task: string;       // one plain sentence, shown above the editor
  idea: string;       // the one idea this step practises, a few words ("matrix times a vector")
  given: string;      // code already written for him, run before his (imports, the values)
  retry: string;      // the same setup with new values: the step comes back with these after the worked sibling
  parts: Part[];      // the tutor's own solution, in order, each with a plain label
  checks: Check[];    // two to four, each a Python expression on what his code made
  hints: [string, string, string];  // where to look, a question, a smaller step in words
  sibling: {title: string; code: string};  // the same move on different values, shown whole as the last hint
  example?: {title: string; parts: Part[]};  // a finished, different problem, for the first time the idea appears
};

export const BLANK = '____';
export const LIMITS = {task: 200, idea: 48, given: 2000, label: 70, code: 400, parts: 8, checks: [2, 4], check: 300, checkLabel: 90, hint: 320, sibling: 1200, title: 90} as const;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max + 1) : '');
/** Code text compared without spaces or backticks: "H @ zero" and "H@zero" are the same line. */
export const squash = (s: string) => s.replace(/[\s`]+/g, '');

/** The tutor's step, read from what it sent. Every field is checked; the first problem is said in words it can act on. */
export function parseStep(raw: unknown, ideaIsNew: boolean): {def: StepDef} | {error: string} {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const need = (name: string, v: string, max: number) => (!v ? `"${name}" is missing.` : v.length > max ? `"${name}" is longer than ${max} characters.` : '');
  const task = str(r.task, LIMITS.task), idea = str(r.idea, LIMITS.idea), given = str(r.given, LIMITS.given), retry = str(r.retry, LIMITS.given) || given;
  const bad = need('task', task, LIMITS.task) || need('idea', idea, LIMITS.idea) || (given.length > LIMITS.given ? `"given" is longer than ${LIMITS.given} characters.` : '') || (retry.length > LIMITS.given ? `"retry" is longer than ${LIMITS.given} characters.` : '');
  if (bad) return {error: bad};
  if (/\n/.test(task) || task.split(/[.!?](\s|$)/).filter(s => s && s.trim()).length > 1) return {error: '"task" must be one sentence.'};
  if (task.includes(BLANK)) return {error: '"task" is words, not code with a blank.'};
  // (a step with values to change comes back on new ones after the sibling; one with none comes back as it was)
  if (typeof r.retry === 'string' && r.retry.trim() && squash(retry) === squash(given)) return {error: '"retry" must be the setup with new values, different from "given", or left out when the step has no values to change.'};
  const parts = readParts(r.parts, 'parts');
  if ('error' in parts) return parts;
  const slots = parts.parts.filter(p => p.slot);
  if (!slots.length) return {error: 'At least one part needs a "slot": the piece of its code the learner writes.'};
  const checks = Array.isArray(r.checks) ? r.checks : [];
  if (checks.length < LIMITS.checks[0] || checks.length > LIMITS.checks[1]) return {error: `Give ${LIMITS.checks[0]} to ${LIMITS.checks[1]} checks. A step that needs more is two steps.`};
  const cs: Check[] = [];
  for (const c of checks as Record<string, unknown>[]) {
    const label = str(c?.label, LIMITS.checkLabel), test = str(c?.test, LIMITS.check), got = str(c?.got, LIMITS.check), needs = str(c?.need, 80);
    const e = need('checks.label', label, LIMITS.checkLabel) || need('checks.test', test, LIMITS.check);
    if (e) return {error: e};
    if (/\n/.test(test)) return {error: `The check "${label}" must be one Python expression on one line.`};
    cs.push({label, test, ...(got && {got}), ...(needs && {need: needs})});
  }
  const hints = Array.isArray(r.hints) ? r.hints.map(h => str(h, LIMITS.hint)) : [];
  if (hints.length !== 3 || hints.some(h => !h || h.length > LIMITS.hint)) return {error: '"hints" must be exactly three short texts: where to look, a question, a smaller step in words.'};
  const sib = (r.sibling && typeof r.sibling === 'object' ? r.sibling : {}) as Record<string, unknown>;
  const sibling = {title: str(sib.title, LIMITS.title), code: str(sib.code, LIMITS.sibling)};
  if (!sibling.title || !sibling.code) return {error: '"sibling" needs a "title" and its "code": the same move on different values, shown whole.'};
  let example: StepDef['example'];
  if (r.example && typeof r.example === 'object') {
    const ex = r.example as Record<string, unknown>, title = str(ex.title, LIMITS.title), ps = readParts(ex.parts, 'example.parts');
    if ('error' in ps) return ps;
    if (!title) return {error: '"example.title" is missing.'};
    example = {title, parts: ps.parts.map(({label, code}) => ({label, code}))};
  }
  if (ideaIsNew && !example) return {error: `"${idea}" is new to this learner: add an "example", a finished worked example on a different problem with labelled parts.`};
  const def: StepDef = {task, idea, given, retry, parts: parts.parts, checks: cs, hints: hints as StepDef['hints'], sibling, ...(example && {example})};
  // nothing he reads before he has written it may hold the line itself
  const shown = [task, given, retry, ...parts.parts.map(p => p.label), ...cs.flatMap(c => [c.label, c.need ?? '']), ...hints, sibling.title, sibling.code, ...(example ? [example.title, ...example.parts.flatMap(p => [p.label, p.code])] : [])];
  const leak = leakIn(shown.join('\n'), def);
  if (leak) return {error: `Something the learner reads before writing (the task, a label, a check, a hint, the sibling or the example) contains "${leak}", which is what they write. Say it another way, on other values.`};
  // the step's Python runs on this Mac before it is kept: nothing in it may reach outside Python
  const code = [given, retry, ...parts.parts.map(p => p.code), ...cs.flatMap(c => [c.test, c.got ?? '']), sibling.code, ...(example?.parts.map(p => p.code) ?? [])].join('\n');
  const reach = /\b(?:import|from)\s+(js|pyodide\w*|micropip|subprocess|socket|ctypes)\b|\b(?:run_js|os\.system|os\.popen|__import__|eval\s*\(\s*compile)/.exec(code);
  if (reach) return {error: `The step uses "${reach[0]}". A step works on Python and NumPy alone. Nothing was written.`};
  return {def};
}

function readParts(v: unknown, name: string): {parts: Part[]} | {error: string} {
  const list = Array.isArray(v) ? v : [];
  if (!list.length || list.length > LIMITS.parts) return {error: `"${name}" needs 1 to ${LIMITS.parts} parts.`};
  const parts: Part[] = [];
  for (const p of list as Record<string, unknown>[]) {
    const label = str(p?.label, LIMITS.label), code = typeof p?.code === 'string' ? p.code.replace(/\s+$/, '').slice(0, LIMITS.code + 1) : '', slot = str(p?.slot, LIMITS.code);
    if (!label || label.length > LIMITS.label) return {error: `Every part in "${name}" needs a short "label" in plain words.`};
    if (!code.trim() || code.length > LIMITS.code) return {error: `The part "${label}" needs its "code", ${LIMITS.code} characters at most.`};
    if (slot && !code.includes(slot)) return {error: `The slot "${slot}" is not in the code of "${label}" exactly as written.`};
    if (slot && squash(slot).length < 3) return {error: `The slot "${slot}" is too short to be the learner's work. Make it the whole expression.`};
    parts.push({label, code, ...(slot && {slot})});
  }
  return {parts};
}

/** The tutor's whole solution, as code. */
export const solution = (def: StepDef) => def.parts.map(p => p.code).join('\n');
const comment = (i: number, p: Part) => `# ${i + 1}. ${p.label}`;

/** What the editor holds when the step opens at this rung. 1: everything but the first slot. 2: every slot blank (with
 *  one slot, its whole line). 3: the labels as comments. 4: nothing. */
export function starter(def: StepDef, rung: Rung): string {
  if (rung === 4) return '';
  if (rung === 3) return def.parts.map((p, i) => `${comment(i, p)}\n`).join('\n');
  const first = def.parts.findIndex(p => p.slot), many = def.parts.filter(p => p.slot).length > 1;
  return def.parts.map((p, i) => {
    const blank = p.slot && (rung === 2 || i === first);
    const code = !blank ? p.code : rung === 2 && !many ? p.code.split('\n').map(l => (l.includes(p.slot!) ? l.replace(/^(\s*).*$/, `$1${BLANK}`) : l)).join('\n') : p.code.replace(p.slot!, BLANK);
    return `${comment(i, p)}\n${code}`;
  }).join('\n');
}

/** The first blank in a starter, as an offset: where the cursor goes when the step opens. */
export const firstBlank = (code: string) => { const at = code.indexOf(BLANK); return at < 0 ? null : {from: at, to: at + BLANK.length}; };

// ---- the guard: nothing the tutor says may write his line for him -------------------------------------------------

/** The assignment targets of the lines he writes ("plus" for "plus = H @ zero"). */
const targets = (def: StepDef) => def.parts.filter(p => p.slot).flatMap(p => p.code.split('\n').filter(l => l.includes(p.slot!)).map(l => /^\s*([A-Za-z_][\w.]*(?:\[[^\]]*\])?)\s*[+\-*/@]?=(?!=)/.exec(l)?.[1]).filter((t): t is string => !!t));
/** The code in a reply: fenced blocks and `inline` pieces. */
const codeIn = (text: string) => [...text.matchAll(/```[\w-]*\n?([\s\S]*?)```/g)].map(m => m[1]).concat([...text.replace(/```[\s\S]*?```/g, '').matchAll(/`([^`\n]+)`/g)].map(m => m[1]));

/** What in this text gives his line away, or null: a slot itself (spaces ignored), or code that assigns what a slot
 *  makes ("plus = np.matmul(H, zero)" when he writes plus). */
export function leakIn(text: string, def: StepDef): string | null {
  const flat = squash(text);
  for (const p of def.parts) if (p.slot && flat.includes(squash(p.slot))) return p.slot;
  const names = targets(def);
  for (const code of codeIn(text)) for (const l of code.split('\n')) {
    const lhs = /^\s*([A-Za-z_][\w.]*(?:\[[^\]]*\])?)\s*[+\-*/@]?=(?!=)/.exec(l)?.[1];
    if (lhs && names.includes(lhs) && /\S/.test(l.split('=').slice(1).join('='))) return l.trim();
  }
  return null;
}

/** The tutor's reply in a code step, made safe before he sees it: unchanged, or the line held back with a plain word on
 *  why. The app's own markers in it (<pg-action>) are kept, so a card it raised still shows. */
export const HELD = 'That answer had your line in it, so I held it back: the line is yours to write. Press Run and open a hint if you want a nudge, or tell me what you think goes there and I will say how close it is.';
export function guardReply(text: string, def: StepDef, open: boolean, mine = ''): {text: string; held: string | null} {
  if (!open) return {text, held: null};
  // a slot he has already written himself is his: the tutor may quote it back to him
  const have = squash(mine), still: StepDef = {...def, parts: def.parts.map(p => (p.slot && have.includes(squash(p.slot)) ? {label: p.label, code: p.code} : p))};
  const words = text.replace(/<pg-action>[\s\S]*?<\/pg-action>/g, ''), held = leakIn(words, still);
  if (!held) return {text, held: null};
  const actions = text.match(/<pg-action>[\s\S]*?<\/pg-action>/g) ?? [];
  return {text: [HELD, ...actions].join('\n'), held};
}

// ---- where he is on a step, and how his rung moves ----------------------------------------------------------------

/** One step's work. rev: counts the times the app replaced his code (a new starter, his code brought back), so the page
 *  knows to take it. hints: how many rungs of the ladder are open (0 to 4). ran: a Run since the last hint opened.
 *  fails: failed runs. retry: the step came back on new values after the sibling. moved: his rung for this idea
 *  already moved down on this step (it moves once per step). */
export type Work = {rev?: number; rung: Rung; code: string; hints: number; ran: boolean; fails: number; retry: boolean; passed: boolean; moved: boolean};
/** His rung for one idea, and the clean passes in a row that move it emptier. */
export type Level = {rung: Rung; clean: number};

export const HINTS = 4;
/** Whether the next hint can open: one per Run, four in all. */
export const canHint = (w: Work) => !w.passed && w.ran && w.hints < HINTS;

export type Event = {do: 'run'; ok: boolean} | {do: 'hint'} | {do: 'help'; more: boolean};
/** One thing he did, applied to the step and to his rung for its idea. Two clean passes in a row (first Run, no hint)
 *  start the next step one rung emptier. Two failed runs on a step, or a hint past the second, start it one rung fuller.
 *  More help and Less help change this step at once and are kept for the idea. */
export function apply(w: Work, lv: Level, e: Event): {work: Work; level: Level} {
  if (e.do === 'help') {
    const rung = clampRung(w.rung + (e.more ? -1 : 1));
    return {work: {...w, rung}, level: {rung, clean: 0}};
  }
  if (e.do === 'hint') {
    if (!canHint(w)) return {work: w, level: lv};
    const hints = w.hints + 1, down = hints > 2 && !w.moved;
    return {work: {...w, hints, ran: false, moved: w.moved || down, ...(hints === HINTS && {retry: true})}, level: down ? {rung: clampRung(lv.rung - 1), clean: 0} : lv};
  }
  if (w.passed) return {work: {...w, ran: true}, level: lv};
  if (e.ok) {
    const clean = w.fails === 0 && w.hints === 0 ? lv.clean + 1 : 0;
    return {work: {...w, ran: true, passed: true}, level: clean >= 2 ? {rung: clampRung(lv.rung + 1), clean: 0} : {rung: lv.rung, clean}};
  }
  const fails = w.fails + 1, down = fails >= 2 && !w.moved;
  return {work: {...w, ran: true, fails, moved: w.moved || down}, level: down ? {rung: clampRung(lv.rung - 1), clean: 0} : {...lv, clean: 0}};
}

// ---- checks, as Python ------------------------------------------------------------------------------------------

/** A JSON string as a Python string literal (JSON's escapes are Python's). */
const pyStr = (s: string) => JSON.stringify(s);
/** Python that defines __pg_checks(ns, checks): each check evaluated on what the code made, with what it got. Shared by
 *  the page's worker and the tutor's own run of a new step. */
export const CHECKS_PY = `
import json as __pg_json
def __pg_checks(ns, checks):
    out = []
    for c in __pg_json.loads(checks):
        try: ok = bool(eval(c['test'], ns))
        except Exception: ok = False
        got = None
        if c.get('got'):
            try: got = str(eval(c['got'], ns))[:200]
            except Exception: got = None
        out.append({'label': c['label'], 'ok': ok, 'got': got})
    return __pg_json.dumps(out)
`;
/** One whole program: setup, code, then the checks on whatever it made (even when it stopped); its value is {error, checks} as JSON. */
export function checkProgram(setup: string, code: string, checks: Check[]): string {
  return `${CHECKS_PY}
__pg_ns = {}
__pg_err = None
try:
    exec(compile(${pyStr(`${setup}\n${code}`)}, '<step>', 'exec'), __pg_ns)
except BaseException as e:
    __pg_err = type(e).__name__ + ': ' + str(e)
__pg_json.dumps({'error': __pg_err, 'checks': __pg_json.loads(__pg_checks(__pg_ns, ${pyStr(JSON.stringify(checks))}))})
`;
}
/** What the tutor's new step must do before he sees it: the checks fail on the starter, pass on the tutor's own solution
 *  with both sets of values, and the sibling and the example run. */
export type Proof = {name: string; code: string; want: 'fail' | 'pass' | 'runs'};
export function proofs(def: StepDef): Proof[] {
  return [
    {name: 'the starter with None in its blank', code: checkProgram(def.given, starter(def, 1).replace(BLANK, 'None'), def.checks), want: 'fail'},
    {name: 'your own solution', code: checkProgram(def.given, solution(def), def.checks), want: 'pass'},
    {name: 'your own solution on the retry values', code: checkProgram(def.retry, solution(def), def.checks), want: 'pass'},
    {name: 'the sibling', code: checkProgram(def.given, def.sibling.code, []), want: 'runs'},
    ...(def.example ? [{name: 'the example', code: checkProgram('', def.example.parts.map(p => p.code).join('\n'), []), want: 'runs' as const}] : []),
  ];
}
/** A proof's outcome in words for the tutor, or null when it did what it must. */
export function proofFailed(p: Proof, r: {error: string | null; checks: {label: string; ok: boolean; got: string | null}[]}): string | null {
  const failing = r.checks.filter(c => !c.ok).map(c => `"${c.label}"${c.got !== null ? ` (got ${c.got})` : ''}`);
  if (p.want === 'runs') return r.error ? `${p.name} stops with ${r.error}` : null;
  if (p.want === 'fail') return !failing.length ? `every check already passes on ${p.name}, so the checks do not test the learner's line` : null;
  return r.error ? `${p.name} stops with ${r.error}` : failing.length ? `on ${p.name} these checks fail: ${failing.join(', ')}` : null;
}

/** The help he starts a project with, as the tutor heard it from him: never a label he sees. */
export const START = {most: 1, some: 2, little: 3, none: 4} as const satisfies Record<string, Rung>;
export type Start = keyof typeof START;
