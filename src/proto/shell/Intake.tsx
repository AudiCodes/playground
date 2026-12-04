import {useEffect, useRef, useState} from 'react';
import {ArrowUpIcon, ArrowPathIcon, XMarkIcon, PlusIcon} from '@heroicons/react/24/outline';
import {useMutation, useQuery} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import {ContextStep, type ContextResult} from '../../onboarding';
import {useAi, type Prereq} from '../../lib/ai';
import {onTrial, useKeys} from '../../lib/keys';
import {estimateCost, fetchPrice, type Estimate} from '../../../build/cost';
import {BUILD_MODEL} from '../../../build/types';
import {Dictate} from '../../ui/Dictate';
import type {Plan} from './data';
import './plan.css';

// New subject: the goal, prerequisite chips from the goal (Know it / Shaky / New) with a background note,
// a plan memo you can change by chat, then Approve with a cost estimate.
type Draft = {goal: string; skipContext?: boolean; prereqs?: Prereq[]; ctx?: ContextResult; plan?: Plan};
type Busy = '' | 'context' | 'plan' | 'change' | 'approve';

function Ask({id, placeholder, label, onSend, disabled, initial = '', submit, rows = 2, focus = true}: {id: string; placeholder: string; label: string; onSend: (t: string) => void; disabled?: boolean; initial?: string; submit?: string; rows?: number; focus?: boolean}) {
  const [t, setT] = useState(initial);
  const box = useRef<HTMLTextAreaElement>(null);
  const send = () => { if (!t.trim() || disabled) return; onSend(t.trim()); setT(''); };
  return (
    <form className={`p-composer p-composer-page${submit ? ' p-composer-labeled' : ''}`} onSubmit={e => { e.preventDefault(); send(); }}>
      <label className="p-sr" htmlFor={id}>{label}</label>
      <textarea ref={box} id={id} rows={rows} value={t} onChange={e => setT(e.target.value)} placeholder={placeholder} autoFocus={focus && !matchMedia('(pointer: coarse)').matches}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      <div className="p-composer-tools"><Dictate target={box} />{submit
        ? <button type="submit" className="p-btn p-update" disabled={!t.trim() || disabled}>{submit}<ArrowUpIcon aria-hidden="true" /></button>
        : <button type="submit" className="p-send" aria-label="Send" disabled={!t.trim() || disabled}><ArrowUpIcon /></button>}</div>
    </form>
  );
}

// the plan's levels in the chips' words, so the memo says what the learner picked
const LEVEL: Record<string, string> = {solid: 'Know it', shaky: 'Shaky', missing: 'New'};
const GATE: Record<string, string> = {exam: 'Pass a test', memo: 'Write it up', artifact: 'Build something', performance: 'Perform it', explanation: 'Explain it'};

// the gate kinds the plan schema allows (convex/ai/core.ts), in the words the learner picks from
const GATE_CHOICES = [
  {kind: 'exam', label: 'Pass a test'},
  {kind: 'explanation', label: 'Explain it'},
  {kind: 'artifact', label: 'Build something'},
  {kind: 'memo', label: 'Write it up'},
  {kind: 'performance', label: 'Perform it'},
] as const;

/** On a draft plan: the learner shapes it in place. `pending` names the control whose change is running. */
export type PlanEdit = {
  busy: boolean;
  pending?: string;
  onGate: (kind: string, label: string) => void;
  onSwapSource: (s: Plan['sources'][number]) => void;
  onRemoveSource: (s: Plan['sources'][number]) => void;
  onAddSource: () => void;
};

export function PlanMemo({plan, edit}: {plan: Plan; edit?: PlanEdit}) {
  return <>
    <section className="p-plan-sec">
      <h3>Goal</h3><p>{plan.goal}</p>
      {edit ? <>
        <h3 id="p-gate-h">How you’ll know you’re done</h3>
        <div className="p-gate" role="radiogroup" aria-labelledby="p-gate-h">
          {GATE_CHOICES.map(g => {
            const on = edit.pending ? edit.pending === `gate:${g.kind}` : plan.gate === g.kind;
            return <button key={g.kind} type="button" role="radio" aria-checked={on} data-pending={edit.pending === `gate:${g.kind}` || undefined}
              disabled={edit.busy && !on} onClick={() => { if (!on && !edit.busy) edit.onGate(g.kind, g.label); }}>{g.label}</button>;
          })}
        </div>
        <p data-stale={edit.pending?.startsWith('gate:') || undefined}>{plan.terminal}</p>
      </> : <>
        <h3>How you’ll know you’re done <span className="p-plan-tag">{GATE[plan.gate] ?? plan.gate}</span></h3><p>{plan.terminal}</p>
      </>}
    </section>
    {plan.where?.length > 0 && <section className="p-plan-sec">
      <h3>What you already know</h3>
      <ul className="p-where">{plan.where.map(w => <li key={w.name}><span className="p-pill" data-level={w.level}>{LEVEL[w.level] ?? w.level}</span><div><strong>{w.name}</strong><p className="p-muted">{w.why}</p></div></li>)}</ul>
    </section>}
    <section className="p-plan-sec">
      <h3>Tasks ({plan.tasks.length})</h3>
      <ol className="p-plan-tasks">{plan.tasks.map((t, i) => (
        <li key={i}><span className="p-num">{i + 1}</span><div className="p-plan-task"><div className="p-plan-title"><span>{t.title}</span></div><p className="p-plan-why">{t.question}</p></div></li>
      ))}</ol>
    </section>
    {plan.sources?.length > 0 && <section className="p-plan-sec">
      <h3>Sources</h3>
      <ul className="p-where p-sources">{plan.sources.map(s => (
        <li key={s.title} data-stale={edit?.pending === `source:${s.title}` || undefined}>
          <span className="p-plan-tag">{s.role}</span>
          <div><strong>{s.title}</strong><p className="p-muted">{s.why}</p></div>
          {edit && <div className="p-source-actions">
            <button type="button" className="p-btn p-btn-sm" disabled={edit.busy} onClick={() => edit.onSwapSource(s)}>
              <ArrowPathIcon aria-hidden="true" />{edit.pending === `source:${s.title}` ? 'Finding another…' : 'Swap'}
            </button>
            <button type="button" className="p-icon-btn" aria-label={`Remove ${s.title}`} disabled={edit.busy} onClick={() => edit.onRemoveSource(s)}><XMarkIcon /></button>
          </div>}
        </li>
      ))}</ul>
      {edit && <button type="button" className="p-btn p-btn-sm p-add-source" disabled={edit.busy} onClick={edit.onAddSource}>
        <PlusIcon aria-hidden="true" />{edit.pending === 'source:add' ? 'Finding a source…' : 'Suggest another source'}
      </button>}
    </section>}
    {edit && !plan.sources?.length && <section className="p-plan-sec">
      <h3>Sources</h3>
      <p className="p-muted">No sources yet.</p>
      <button type="button" className="p-btn p-btn-sm p-add-source" disabled={edit.busy} onClick={edit.onAddSource}><PlusIcon aria-hidden="true" />{edit.pending === 'source:add' ? 'Finding a source…' : 'Suggest a source'}</button>
    </section>}
  </>;
}

// plan.md: the authored prose half; code adds the status block on its first refresh
export const planToMd = (p: Plan) => [
  `# ${p.title}`, '', '## Goal', '', p.goal, '', `## Gate: ${GATE[p.gate] ?? p.gate}`, '', p.terminal, '',
  '## Where you are', '', ...(p.where.length ? p.where.map(w => `- ${w.name} (${LEVEL[w.level] ?? w.level}): ${w.why}`) : ['- Not placed yet']), '',
  '## Tasks', '', ...p.tasks.map((t, i) => `${i + 1}. ${t.title}: ${t.question}`), '',
  '## Sources', '', ...(p.sources.length ? p.sources.map(s => `- ${s.title} (${s.role}): ${s.why}`) : ['- None yet']), '',
].join('\n');

// the build cost on the user's own key; the free trial shows none
function useEstimate(tasks: number | undefined) {
  const keys = useKeys();
  const [est, setEst] = useState<Estimate | null | undefined>(undefined);
  const trial = onTrial(keys);
  const p = keys.provider, model = p && !trial ? keys.models[p] ?? BUILD_MODEL[p].id : null;
  useEffect(() => {
    if (!tasks || !p || !model) return setEst(null);
    let on = true;
    setEst(undefined);
    fetchPrice(p, model).then(pr => { if (on) setEst(pr ? estimateCost(tasks, pr) : null); }, () => { if (on) setEst(null); });
    return () => { on = false; };
  }, [tasks, p, model]);
  return est;
}

// a slow call: elapsed seconds and a bar that eases toward the typical length, never claiming done
function Waiting({title, doing, typical}: {title: string; doing: string; typical: number}) {
  const [s, setS] = useState(0);
  useEffect(() => { const t = setInterval(() => setS(x => x + 1), 1000); return () => clearInterval(t); }, []);
  return (
    <div className="u-wait" role="status">
      <p className="u-wait-title">{title}</p>
      <div className="u-wait-bar"><span style={{width: `${Math.round(95 * (1 - Math.exp(-s / typical)))}%`}} /></div>
      <p className="u-wait-meta"><span>{doing}</span><span>{s}s, usually about {typical}s</span></p>
    </div>
  );
}

const usd = (n: number) => `$${n.toFixed(2)}`;

// one-tap changes on a draft plan, sent through the same path as a typed change
const TWEAKS = [
  {label: 'Make it shorter', change: 'Make it shorter: cut to the fewest tasks that still reach the gate.'},
  {label: 'Go deeper', change: 'Go deeper: add tasks on the harder parts of this subject.'},
  {label: 'More practice', change: 'Make the tasks more hands-on, with more practice problems.'},
  {label: 'Start easier', change: 'Start easier: add a gentler first task and slow the early ramp.'},
];

export type IntakeProps = {
  draftKey: string;
  from?: string;
  goal?: string;
  /** Onboarding's "Skip" on the background popup: no chips, straight to the plan. */
  skipContext?: boolean;
  onApprove: (plan: Plan, planMd: string) => Promise<void>;
  /** Shown beside an error about the key, so a rejected or missing key is never a dead end. */
  onChangeKey?: () => void;
};

export function Intake({draftKey, from, goal: seedGoal, skipContext, onApprove, onChangeKey}: IntakeProps) {
  const key = `pg.intake.${draftKey}`;
  const ai = useAi();
  const append = useMutation(api.memory.evidence.append);
  const saveDraft = useMutation(api.profiles.saveDraft);
  // the server copy outlives this browser's storage: a reload, a cleared device or another device resumes the plan
  const server = useQuery(api.profiles.get)?.profile?.drafts?.[draftKey] as Draft | undefined;
  const [d, setD] = useState<Draft>(() => {
    let saved: Draft = server ?? {goal: ''};
    try { saved = JSON.parse(localStorage.getItem(key) ?? '') as Draft; } catch { /* no local draft */ }
    if (server?.plan && !saved.plan && server.goal === saved.goal) saved = server;
    return seedGoal && seedGoal !== saved.goal ? {goal: seedGoal, skipContext} : saved;  // a newly typed goal starts over; no goal resumes the draft
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(d));
    if (d.goal && JSON.stringify(d) !== JSON.stringify(server)) saveDraft({key: draftKey, draft: d}).catch(() => undefined);
  }, [key, d]);
  const [busy, setBusy] = useState<Busy>('');
  const [err, setErr] = useState('');
  const run = async (b: Busy, f: () => Promise<void>) => { setBusy(b); setErr(''); try { await f(); } catch (e) { setErr((e as Error).message); } setBusy(''); };
  const est = useEstimate(d.plan?.tasks.length);

  const makePlan = (goal: string, ctx?: ContextResult, prereqs: Prereq[] = []) => run('plan', async () => {
    const plan = await ai.plan({goal, background: ctx?.background || undefined, prereqs: prereqs.map(p => ({...p, mark: ctx?.levels[p.name]}))}) as Plan;
    setD(x => ({...x, plan}));
  });
  const loadChips = (goal: string) => run('context', async () => {
    const prereqs = await ai.context(goal);
    setD(x => ({...x, prereqs}));
  });
  // a goal with no chips yet loads them; a skipped background goes straight to the plan
  useEffect(() => {
    if (!d.goal || d.plan || busy || err) return;
    if (d.skipContext) makePlan(d.goal);
    else if (!d.prereqs) loadChips(d.goal);
  }, [d.goal, d.skipContext, !!d.prereqs, !!d.plan]);
  const placed = (ctx: ContextResult) => {
    setD(x => ({...x, ctx}));
    for (const [item, level] of Object.entries(ctx.levels)) append({item, source: 'onboarding', result: level === 'know' ? 'right' : 'skip'}).catch(() => undefined);
    makePlan(d.goal, ctx, d.prereqs);
  };
  // every edit to the plan, typed or tapped, goes through the plan prompt's change path; `fix` pins what the learner picked
  const [pending, setPending] = useState<string | undefined>();
  const change = (c: string, o: {pending?: string; fix?: (p: Plan) => Plan} = {}) => { setPending(o.pending); return run('change', async () => {
    try {
      const plan = await ai.plan({goal: d.goal, background: d.ctx?.background || undefined, prereqs: (d.prereqs ?? []).map(p => ({...p, mark: d.ctx?.levels[p.name]})), plan: d.plan, change: c}) as Plan;
      setD(x => ({...x, plan: o.fix ? o.fix(plan) : plan}));
    } finally { setPending(undefined); }
  }); };
  const edit: PlanEdit = {
    busy: !!busy,
    pending,
    onGate: (kind, label) => change(`The learner chose how they will prove it: gate "${kind}" (${label}). This choice overrides the rule that the goal decides the gate. Set "gate" to "${kind}", rewrite "terminal" and the final gate task to fit it, and adjust earlier tasks only where the new gate needs it.`,
      {pending: `gate:${kind}`, fix: p => ({...p, gate: kind})}),
    onSwapSource: s => change(`Replace the source "${s.title}" with a different real, well-known source in the same role (${s.role}) that is not already listed. Keep everything else.`, {pending: `source:${s.title}`}),
    onAddSource: () => change('Add one more real, well-known source that covers something the current sources miss. Keep everything else.', {pending: 'source:add'}),
    onRemoveSource: s => setD(x => x.plan ? {...x, plan: {...x.plan, sources: x.plan.sources.filter(o => o.title !== s.title)}} : x),
  };
  // the draft clears only once the subject exists, so a failed approve keeps everything
  const approve = () => run('approve', async () => {
    await onApprove(d.plan!, planToMd(d.plan!));
    localStorage.removeItem(key);
    saveDraft({key: draftKey, draft: null}).catch(() => undefined);
  });
  const error = err && <div className="p-ask-row"><p className="p-err" role="alert">{err}</p>{!busy && !d.plan && d.goal && <button className="p-btn" onClick={() => { setErr(''); setD(x => ({...x})); if (d.skipContext || d.prereqs) makePlan(d.goal, d.ctx, d.prereqs); else loadChips(d.goal); }}>Try again</button>}{onChangeKey && /\bkey\b|AI account|out of credit|Turn on the tutor/i.test(err) && <button className="p-btn" onClick={onChangeKey}>Change API key</button>}</div>;

  if (!d.goal) return (
    <div className="p-hero">
      <h1>What’s the goal?</h1>
      <p className="p-muted">{from ? 'This whiteboard moves into the new course. ' : ''}Describe what you want to be able to do.</p>
      <Ask id="intake-goal" label="Goal" placeholder="Pass my AP Biology unit test on cell respiration" initial={seedGoal} onSend={goal => setD({goal})} />
    </div>
  );

  if (!d.plan) {
    if (busy === 'plan') return <div className="p-hero"><Waiting title={`Writing your outline for “${d.goal}”`} doing="Ordering lessons and picking sources" typical={22} /></div>;
    if (!d.prereqs || d.skipContext) return (
      <div className="p-hero">
        {busy && <Waiting title={`Working out what you need to know first for “${d.goal}”`} doing="Listing what comes first" typical={8} />}
        {error}
      </div>
    );
    return <><ContextStep chips={d.prereqs.map(p => p.name)} goal={d.goal} onDone={placed} busy={!!busy} />{error}</>;
  }

  return (
    <div className="p-page p-plan">
      <article className="p-memo">
        <div className="p-page-head"><h1>{d.plan.title}</h1><span className="p-meta">Draft outline</span></div>
        <PlanMemo plan={d.plan} edit={edit} />
        <section className="p-shape" aria-labelledby="p-shape-h">
          <div className="p-shape-head">
            <h2 id="p-shape-h">Change anything</h2>
            <p>Tap a change or describe your own. Nothing is written until you say go.</p>
          </div>
          {busy === 'change' ? <Waiting title="Updating your outline" doing="Applying your change" typical={22} /> : <>
            <div className="p-chips p-shape-chips">{TWEAKS.map(t => <button key={t.label} type="button" className="p-chip" disabled={!!busy} onClick={() => change(t.change)}>{t.label}</button>)}</div>
            <Ask id="plan-change" label="Change the outline" placeholder="Add a lesson, cut one, reorder, or ask for a different angle" disabled={!!busy} onSend={c => change(c)} submit="Update outline" rows={1} focus={false} />
          </>}
        </section>
        {error}
      </article>
      <div className="p-plan-composer">
        <div className="p-approve-bar">
          <button className="p-btn p-btn-quiet" disabled={!!busy} onClick={() => setD(x => ({...x, plan: undefined, skipContext: false}))}>Back</button>
          {est !== null && <p className="p-approve-cost" role="status">{est === undefined ? 'Estimating cost…' : `About ${usd(est.usd[0])} to ${usd(est.usd[1])} from your AI account`}</p>}
          <button className="p-btn p-btn-primary p-approve-btn" disabled={!!busy} onClick={approve}>{busy === 'approve' ? 'Starting…' : `Write ${d.plan.tasks.length} ${d.plan.tasks.length === 1 ? 'lesson' : 'lessons'}`}</button>
        </div>
      </div>
    </div>
  );
}
