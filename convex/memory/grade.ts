// Pure: what the grader's reply on a typed answer comes to (learning-design-v2.md 3.5). The grader proposes a hit per
// point with his words for it; this checks those words are in his answer (no quote, no credit) and computes the
// verdict by rule. The grader never decides right or wrong, and a reply that cannot be trusted is "I can't tell".

export type PointMark = {point: string; hit: boolean; contra?: boolean; quote?: string};
/** A graded answer. cant: the grader could not tell, or its reply could not be trusted. Nothing is recorded then. */
export type Graded = {points: PointMark[]; wrong: string; cant?: boolean};

// (NFKC: a model writes the micro sign and the Greek mu interchangeably. A full stop counts only inside a number.)
const flat = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[’‘']/g, '').replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/[^\p{L}\p{N}%.]+/gu, ' ').trim();
/** Whether words the grader quoted are in the answer: case, spacing and punctuation aside, at least two words or one number. */
export const inAnswer = (quote: string | undefined, answer: string) => {
  const q = flat(quote ?? '');
  return !!q && (q.includes(' ') || /\d/.test(q) || q.length >= 4) && ` ${flat(answer)} `.includes(` ${q} `);
};

/** The verdict on a typed answer, computed here and never by the grader (R9). Every point: right. Some: partly, never
 *  rounded up and never a miss. None: not yet. A point he contradicted makes it a miss whatever else he said, and the
 *  idea goes back to the start. A false claim beside a full answer leaves it right: it tested one idea and he showed it. */
export function verdictOf(g: Pick<Graded, 'points'>): {result: 'right' | 'partial' | 'wrong'; contra: boolean} {
  const hits = g.points.filter(p => p.hit && !p.contra).length, contra = g.points.some(p => p.contra);
  return {result: contra || !hits ? 'wrong' : hits === g.points.length ? 'right' : 'partial', contra};
}

type RawPoint = {hit?: unknown; quote?: unknown; contra?: unknown};
type RawAnswer = {points?: unknown; wrong?: unknown; unsure?: unknown};

/** One answer's reply from the grader, settled against the key and his words. A hit whose quoted words are not in the
 *  answer becomes a miss. A malformed reply, an "unsure", or a failed quote check that would change the verdict gives
 *  cant: he is told "I can't tell" and nothing is recorded. */
export function settle(raw: unknown, points: string[], answer: string): Graded {
  const r = (raw ?? {}) as RawAnswer, ps = Array.isArray(r.points) ? r.points as RawPoint[] : null;
  const blank: Graded = {points: points.map(point => ({point, hit: false})), wrong: '', cant: true};
  if (!ps || ps.length !== points.length || ps.some(p => !p || typeof p !== 'object')) return blank;
  const claimed: PointMark[] = points.map((point, i) => ({point, hit: ps[i].hit === true && ps[i].contra !== true, ...(ps[i].contra === true && {contra: true})}));
  const kept: PointMark[] = claimed.map((p, i) => {
    const quote = typeof ps[i].quote === 'string' ? (ps[i].quote as string).trim() : '';
    return p.hit && inAnswer(quote, answer) ? {...p, quote} : p.hit ? {point: p.point, hit: false} : p;
  });
  const wrong = typeof r.wrong === 'string' ? r.wrong.trim().slice(0, 300) : '';
  const changed = verdictOf({points: claimed}).result !== verdictOf({points: kept}).result;
  return {points: kept, wrong, ...((r.unsure === true || changed) && {cant: true})};
}

/** Whether the grader marked a writer's example the way the writer did: the same points hit. */
export const agrees = (g: Graded, hits: boolean[]) => !g.cant && g.points.length === hits.length && g.points.every((p, i) => (p.hit && !p.contra) === hits[i]);
