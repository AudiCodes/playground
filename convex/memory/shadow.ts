// Pure: the shadow logs (learning-design-v2.md, build step 11). For each answer of an idea, what three things the
// schedule does not do would have done: counting a key point of another idea's question (implicit), counting his own
// unasked use of the idea (used), and FSRS-6 with default parameters. Nothing here changes any state and nothing is
// shown on screen: it is the evidence for deciding later whether shadow becomes credit.
// Also the one outcome measure the ledger can give by itself: of ideas missed or asked for the first time, the share
// answered right the next time they were asked.
import {apply, DAY, fresh, gapDays, TOP, type EvidenceIn, type IdeaState} from './mastery';

// FSRS-6 default parameters (py-fsrs 6.x). Fitted to flashcards shown again and self-graded, which is why it runs in
// shadow here and is not the scheduler: the research's own check (deep/02-fsrs-check.py) is this module's test.
const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
const DECAY = -W[20], FACTOR = 0.9 ** (1 / DECAY) - 1, RETENTION = 0.9;
const clampD = (d: number) => Math.min(10, Math.max(1, d));
const d0 = (g: number) => W[4] - Math.exp(W[5] * (g - 1)) + 1;
export type Fsrs = {s: number; d: number; at: number} | null;
/** 1 again, 2 hard, 3 good. A miss or "I don't know" is again, a full typed answer good, anything else right is hard. */
export type Rating = 1 | 2 | 3;
export const ratingOf = (e: EvidenceIn): Rating => (e.result === 'right' && e.form === 'words' && e.graded !== 'self' ? 3 : e.result === 'right' || e.result === 'partial' ? 2 : 1);
/** One review under FSRS-6 defaults: the card after it and the days until it would be due (retention 0.9, no fuzz). */
export function fsrsReview(card: Fsrs, g: Rating, at: number): {card: NonNullable<Fsrs>; days: number} {
  let s: number, d: number;
  if (!card) { s = W[g - 1]; d = clampD(d0(g)); }
  else {
    const t = (at - card.at) / DAY, r = (1 + FACTOR * t / card.s) ** DECAY;
    if (t < 1) s = card.s * Math.exp(W[17] * (g - 3 + W[18])) * card.s ** -W[19];
    else if (g === 1) s = Math.min(W[11] * card.d ** -W[12] * ((card.s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]), card.s / Math.exp(W[17] * W[18]));
    else s = card.s * (1 + Math.exp(W[8]) * (11 - card.d) * card.s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1) * (g === 2 ? W[15] : 1));
    const moved = card.d + (-W[6] * (g - 3)) * (10 - card.d) / 9;
    d = clampD(W[7] * d0(4) + (1 - W[7]) * moved);
  }
  s = Math.max(0.001, s);
  return {card: {s, d, at}, days: Math.max(1, Math.round(s / FACTOR * (RETENTION ** (1 / DECAY) - 1)))};
}

const isShadow = (e: EvidenceIn) => e.source === 'used' || e.source === 'implicit';
/** A shadow row counted instead of logged: half strength times timing, as an answer by tap would move it. */
function counted(s: IdeaState, e: EvidenceIn): IdeaState {
  if (s.last === 'wrong' || s.last === 'dontknow') return s;
  const timing = Math.max(0, Math.min(1, (e.at - s.lastAt) / (gapDays(s.rung) * DAY)));
  if (timing <= 0.05) return s;
  const rung = Math.min(TOP, s.rung + 0.5 * timing);
  return {...s, rung, lastAt: e.at, dueAt: e.at + gapDays(rung) * DAY};
}

/** One answer, with where the schedule put the idea and where each shadow policy would have. Gaps are in days. */
export type ShadowRow = {at: number; result: EvidenceIn['result']; gap: number; ifKeyPoints: number; ifUse: number; fsrs: number};

/** The shadow log of one idea: its evidence rows oldest first, its first meeting. One entry per answer that counted. */
export function shadowLog(rows: EvidenceIn[], metAt: number): ShadowRow[] {
  const sorted = [...rows].sort((a, b) => a.at - b.at);
  let real = fresh(metAt), keyed = fresh(metAt), used = fresh(metAt), card: Fsrs = null;
  const out: ShadowRow[] = [];
  for (const e of sorted) {
    const before = real.asked;
    real = apply(real, e);
    keyed = e.source === 'implicit' ? counted(keyed, e) : isShadow(e) ? keyed : apply(keyed, e);
    used = e.source === 'used' ? counted(used, e) : isShadow(e) ? used : apply(used, e);
    if (real.asked === before || e.tag) continue;
    const f = fsrsReview(card, ratingOf(e), e.at);
    card = f.card;
    const gap = (s: IdeaState) => Math.round(((s.dueAt - e.at) / DAY) * 10) / 10;
    out.push({at: e.at, result: e.result, gap: gap(real), ifKeyPoints: gap(keyed), ifUse: gap(used), fsrs: f.days});
  }
  return out;
}

/** Of ideas missed, or asked for the first time, the share answered right the next time they were asked. Each idea's
 *  rows oldest first; skips, guesses, shadow rows and answers he took out are not asks. */
export function unaidedNext(ideas: EvidenceIn[][]): {afterMiss: {of: number; right: number}; afterFirst: {of: number; right: number}} {
  const out = {afterMiss: {of: 0, right: 0}, afterFirst: {of: 0, right: 0}};
  for (const rows of ideas) {
    const asks = [...rows].sort((a, b) => a.at - b.at).filter(e => e.weight === 1 && e.result !== 'skip' && !e.tag && !isShadow(e) && e.source !== 'reask' && e.source !== 'guess');
    asks.forEach((e, k) => {
      const next = asks[k + 1];
      if (!next) return;
      const right = next.result === 'right' ? 1 : 0;
      if (k === 0) { out.afterFirst.of++; out.afterFirst.right += right; }
      if (e.result === 'wrong' || e.result === 'dontknow') { out.afterMiss.of++; out.afterMiss.right += right; }
    });
  }
  return out;
}
