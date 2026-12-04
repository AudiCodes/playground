// The plan under a pin: the big steps of a long piece of work, and where the learner is in them. The tutor writes it
// (the set_plan tool, convex/plans.ts); the sidebar shows it. Pure, and run on both sides like modes.ts.
// (A test's plan is a different thing: the memo a course is built from, `Plan` in data.ts.)

/** `at` is the step being worked on. Every step before it is done; `at === steps.length` means the whole plan is done.
 *  One number, so two current steps, or a done step after an undone one, cannot be stored. */
export type StepPlan = {steps: string[]; at: number};

export const MIN_STEPS = 2;
export const MAX_STEPS = 12;
export const MAX_STEP_TITLE = 80;

/** What came in from outside as a plan, or the sentence that says why it is not one. Titles are trimmed and cut to
 *  length; an empty one is refused, since dropping it would move `at` onto another step. `at` is clamped into the plan. */
export function cleanPlan(raw: unknown): StepPlan | {error: string} {
  const {steps: list, at} = (raw && typeof raw === 'object' ? raw : {}) as {steps?: unknown; at?: unknown};
  if (!Array.isArray(list) || list.some(s => typeof s !== 'string')) return {error: 'A plan needs its steps as a list of short titles.'};
  if (list.length < MIN_STEPS) return {error: `A plan needs at least ${MIN_STEPS} steps.`};
  if (list.length > MAX_STEPS) return {error: `A plan holds at most ${MAX_STEPS} steps. Keep only the big ones.`};
  const steps = (list as string[]).map(s => s.replace(/\s+/g, ' ').trim().slice(0, MAX_STEP_TITLE).trimEnd());
  if (steps.some(s => !s)) return {error: 'Every step needs a title.'};
  if (typeof at !== 'number' || !Number.isFinite(at)) return {error: 'A plan needs `at`: the number of steps already done (0 when none are).'};
  return {steps, at: Math.max(0, Math.min(steps.length, Math.trunc(at)))};
}

export type StepState = 'done' | 'current' | 'todo';
export const stepState = (p: StepPlan, i: number): StepState => (i < p.at ? 'done' : i === p.at ? 'current' : 'todo');
export const planDone = (p: StepPlan) => p.at >= p.steps.length;

/** "2/6": steps done of steps in all. */
export const progress = (p: StepPlan) => `${Math.min(p.at, p.steps.length)}/${p.steps.length}`;

const WORD: Record<StepState, string> = {done: 'done', current: 'working on this now', todo: 'to do'};
/** The plan as the tutor reads it, one numbered line per step. */
export const planLines = (p: StepPlan) => p.steps.map((s, i) => `${i + 1}. ${s} (${WORD[stepState(p, i)]})`).join('\n');
