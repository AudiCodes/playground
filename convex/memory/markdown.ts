// Pure: the generated and authored halves of learner.md and plan.md.
// Code owns the text between a block's markers; everything outside them is authored.

export type Block = 'generated' | 'status';

const start = (b: Block) => `<!-- pg:${b}:start -->`;
const end = (b: Block) => `<!-- pg:${b}:end -->`;

function locate(md: string, b: Block) {
  const s = md.indexOf(start(b));
  const e = md.indexOf(end(b));
  return s >= 0 && e > s ? {s, e: e + end(b).length} : null;
}

export function authoredOf(md: string, b: Block): string {
  const at = locate(md, b);
  return (at ? md.slice(0, at.s) + md.slice(at.e) : md).trim();
}

// learner.md keeps the generated block on top, plan.md keeps the status block at the bottom.
export function withBlock(md: string, b: Block, body: string): string {
  const block = `${start(b)}\n${body.trim()}\n${end(b)}`;
  const authored = authoredOf(md, b);
  if (!authored) return `${block}\n`;
  return b === 'generated' ? `${block}\n\n${authored}\n` : `${authored}\n\n${block}\n`;
}

export function blockOf(md: string, b: Block): string {
  const at = locate(md, b);
  return at ? md.slice(at.s + start(b).length, at.e - end(b).length).trim() : '';
}

export const MAX_LINE = 200;

// Text a model or curator may write into a marker file: one line, no comment markers, at most MAX_LINE chars.
export const isOneLine = (s: string) => s.length <= MAX_LINE && !/[\r\n]|<!--|-->/.test(s);

// Collapses whitespace and strips comment markers, so a label can never open or close a block.
export function inline(s: string): string {
  let out = s.replace(/\s+/g, ' ');
  while (/<!--|-->/.test(out)) out = out.replace(/<!--|-->/g, '');
  return out.replace(/\s+/g, ' ').trim();
}

export const withAuthored = (md: string, b: Block, authored: string) => withBlock(authored, b, blockOf(md, b));

export type Labeled<R> = R & {label: string};

type MasteryLike = {coldRight: number; coldWrong: number; streak: number; lastAt: number};
type MisconceptionLike = {text: string; evidenceIds: unknown[]; resolved: boolean};

const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join('\n') : '- None yet.');

export const LEARNER_MAX = 8;
/** The rows learner.md lists as strengths and as weak spots, each in the order it lists them (before its cut to `max`). */
export const strengthsOrder = <R extends MasteryLike>(rows: R[]) => rows.filter((r) => r.streak >= 1).sort((a, b) => b.streak - a.streak || b.coldRight - a.coldRight || b.lastAt - a.lastAt);
export const weakOrder = <R extends MasteryLike>(rows: R[]) => rows.filter((r) => r.streak === 0 && r.coldWrong > 0).sort((a, b) => b.coldWrong - a.coldWrong || b.lastAt - a.lastAt);

/** The rows renderLearnerGenerated can list, labelled: a label is read only for a row it may list, in its own order, until
 *  each list has `max` rows whose idea or lesson still has one (a label read is a whole node or task). */
export async function labelLearnerRows<R extends MasteryLike>(all: R[], labelOf: (r: R) => Promise<string | undefined>, max = LEARNER_MAX) {
  const rows: Labeled<R>[] = [];
  for (const ordered of [strengthsOrder(all), weakOrder(all)]) {
    let kept = 0;
    for (const r of ordered) {
      if (kept === max) break;
      const label = await labelOf(r);
      if (label) { rows.push({...r, label}); kept++; }
    }
  }
  return rows;
}

export function renderLearnerGenerated(rows: Labeled<MasteryLike>[], misconceptions: MisconceptionLike[], max = LEARNER_MAX): string {
  const strengths = strengthsOrder(rows).slice(0, max).map((r) => `${inline(r.label)} (${r.coldRight} cold right, streak ${r.streak})`);
  const weak = weakOrder(rows).slice(0, max).map((r) => `${inline(r.label)} (missed ${r.coldWrong} of ${r.coldRight + r.coldWrong} cold checks)`);
  const mistakes = misconceptions
    .filter((m) => !m.resolved)
    .sort((a, b) => b.evidenceIds.length - a.evidenceIds.length)
    .slice(0, max)
    
    .map((m) => `${inline(m.text)} (seen ${m.evidenceIds.length} ${m.evidenceIds.length === 1 ? 'time' : 'times'})`);
  return ['## Strengths', list(strengths), '', '## Weak spots', list(weak), '', '## Recurring mistakes', list(mistakes)].join('\n');
}

export function renderPlanStatus(tasks: {order: number; title: string; state: string}[], due: {label: string}[]): string {
  const ordered = [...tasks].sort((a, b) => a.order - b.order).map((t) => `${t.order}. ${t.title} (${t.state})`);
  return ['## Status', ordered.length ? ordered.join('\n') : '- No lessons yet.', '', '## Due reviews', list(due.map((d) => d.label))].join('\n');
}
