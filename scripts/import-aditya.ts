// npx tsx scripts/import-aditya.ts --email <email> [--dry-run]
// Reads ~/learning/*/ and the prototype sidebar data at run time (read-only) and writes them into one
// account's rows through convex/importer.ts. Nothing it reads is copied into the repo.
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const LEARNING = join(homedir(), 'learning');
const SIDEBAR = join(homedir(), 'video-tutor/web/src/proto/shell/data.ts');
const SCHOOL = /^(school-)/i;
const DRILL_KINDS = new Set(['q', 'practice', 'pair', 'variant', 'review']);
const CHUNK_BYTES = 120_000;

type Atom = {id: string; title: string; status?: string; rule?: string; questions?: {q?: string}[]};
type Topic = {title: string; terminal_test?: {text?: string}; atoms?: Atom[]};
type Sidebar = {id: string; title: string; goal: string; category: string; archived?: boolean; topic?: string;
  tasks: {title: string}[]; boards: {title: string; archived?: boolean}[]};
type Task = {order: number; title: string; question: string; atom: unknown; state: 'locked' | 'now' | 'firm'};
type Plan = {
  slug: string; title: string; goal: string; category: 'work' | 'school'; archived: boolean; planMd: string; plan: unknown;
  tasks: Task[]; boards: {title: string; archived: boolean}[];
  evidence: {order?: number; item: string; result: 'right' | 'wrong'; at: number}[];
  asks: {question: string; answer: string; at: number}[];
};

const jsonl = (path: string): Record<string, unknown>[] =>
  existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const text = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const at = (ts: unknown) => Date.parse(String(ts));

async function loadSidebar(): Promise<Sidebar[]> {
  if (!existsSync(SIDEBAR)) return [];
  return (await import(pathToFileURL(SIDEBAR).href)).subjects;
}

function tasksOf(atoms: Atom[]): Task[] {
  let nowTaken = false;
  return atoms.map((a, order) => {
    const firm = a.status === 'firm';
    const state = firm ? 'firm' : nowTaken ? 'locked' : 'now';
    if (!firm) nowTaken = true;
    return {order, title: a.title, question: a.questions?.[0]?.q ?? a.rule ?? '', atom: a, state};
  });
}

function fromCourse(dir: string, side: Sidebar | undefined): Plan {
  const topic: Topic = JSON.parse(readFileSync(join(dir, 'topic.json'), 'utf8'));
  const atoms = topic.atoms ?? [];
  const orderOf = new Map(atoms.map((a, i) => [a.id, i]));
  const title = side?.title ?? topic.title;
  const goal = side?.goal ?? topic.terminal_test?.text ?? '';
  const map = text(join(dir, 'src/MAP.md'));
  const planJson = existsSync(join(dir, 'plan.json')) ? JSON.parse(text(join(dir, 'plan.json'))) : null;
  const planMd = [map || `# ${title}\n\n${goal}`, planJson ? `## Plan\n\n\`\`\`json\n${JSON.stringify(planJson, null, 2)}\n\`\`\`` : '']
    .filter(Boolean).join('\n\n');
  const evidence = jsonl(join(dir, 'review.jsonl')).filter(r => DRILL_KINDS.has(String(r.kind)) && (r.result === 'right' || r.result === 'miss'))
    .map(r => ({order: orderOf.get(String(r.atom)), item: `${r.atom}:${r.item}`, result: r.result === 'right' ? 'right' as const : 'wrong' as const, at: at(r.ts)}));
  const asks = jsonl(join(dir, 'asks.jsonl')).map(r => ({question: String(r.question), answer: String(r.answer), at: at(r.ts)}));
  return {
    slug: dir.split('/').pop()!, title, goal, category: side ? (side.category === 'School' ? 'school' : 'work') : SCHOOL.test(dir.split('/').pop()!) ? 'school' : 'work',
    archived: side?.archived ?? false, planMd, plan: planJson ?? {}, tasks: tasksOf(atoms),
    boards: (side?.boards ?? []).map(b => ({title: b.title, archived: !!b.archived})), evidence, asks,
  };
}

function fromSidebarOnly(s: Sidebar): Plan {
  return {
    slug: s.id, title: s.title, goal: s.goal, category: s.category === 'School' ? 'school' : 'work', archived: !!s.archived,
    planMd: `# ${s.title}\n\n${s.goal}`, plan: {},
    tasks: s.tasks.map((t, order) => ({order, title: t.title, question: '', atom: null, state: order === 0 ? 'now' : 'locked'})),
    boards: s.boards.map(b => ({title: b.title, archived: !!b.archived})), evidence: [], asks: [],
  };
}

async function gather(): Promise<Plan[]> {
  const sidebar = await loadSidebar();
  const folders = readdirSync(LEARNING, {withFileTypes: true})
    .filter(d => d.isDirectory() && !d.name.startsWith('.') && existsSync(join(LEARNING, d.name, 'topic.json'))).map(d => d.name);
  const sideFor = (folder: string) => sidebar.find(s => s.topic === folder || folder.startsWith(`${s.id}-`));
  const plans = folders.map(f => fromCourse(join(LEARNING, f), sideFor(f)));
  const used = new Set(folders.map(f => sideFor(f)?.id));
  return [...plans, ...sidebar.filter(s => !used.has(s.id)).map(fromSidebarOnly)];
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const email = args[args.indexOf('--email') + 1];

function run(fn: string, payload: unknown) {
  return execFileSync('npx', ['convex', 'run', ...(flag('prod') ? ['--prod'] : []), `importer:${fn}`, JSON.stringify(payload)], {encoding: 'utf8', maxBuffer: 1 << 26});
}

function chunks<T>(rows: T[], limit: number): T[][] {
  const out: T[][] = [[]];
  let size = 0;
  for (const r of rows) {
    const n = JSON.stringify(r).length;
    if (size + n > limit && out.at(-1)!.length) { out.push([]); size = 0; }
    out.at(-1)!.push(r);
    size += n;
  }
  return out;
}

const plans = await gather();
console.log('Found:');
for (const p of plans) {
  console.log(`  ${p.slug.padEnd(14)} ${p.category.padEnd(6)} ${p.archived ? 'archived ' : ''}tasks=${p.tasks.length} firm=${p.tasks.filter(t => t.state === 'firm').length} atoms=${p.tasks.filter(t => t.atom).length} evidence=${p.evidence.length} asks=${p.asks.length} boards=${p.boards.length} planMd=${p.planMd.length}b`);
}
if (flag('dry-run')) process.exit(0);
if (!email || email.startsWith('--')) throw new Error('Pass --email <account email>');

for (const p of plans) {
  const {tasks, evidence, asks, boards, ...rest} = p;
  run('subject', {email, ...rest, boards, taskCount: tasks.length, hasAtoms: tasks.some(t => t.atom)});
  for (const batch of chunks(tasks, CHUNK_BYTES)) if (batch.length) run('tasks', {email, slug: p.slug, tasks: batch});
  let added = 0;
  for (const batch of chunks(evidence, CHUNK_BYTES)) if (batch.length) added += Number(run('evidence', {email, slug: p.slug, rows: batch}).trim().split('\n').pop());
  let msgs = 0;
  for (const batch of chunks(asks, CHUNK_BYTES)) if (batch.length) msgs += Number(run('asks', {email, slug: p.slug, boardTitle: 'Questions from drills', rows: batch}).trim().split('\n').pop());
  console.log(`imported ${p.slug}: evidence +${added}, ask pairs +${msgs}`);
}
run('finish', {email, finishOnboarding: flag('finish-onboarding')});
console.log(run('counts', {email}));
