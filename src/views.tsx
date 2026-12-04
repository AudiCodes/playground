import {useState, type ReactNode} from 'react';
import {VStack, HStack, StackItem, Card} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Divider} from '@astryxdesign/core/Divider';
import {Icon} from '@astryxdesign/core/Icon';
import {Kbd} from '@astryxdesign/core/Kbd';
import {Spinner} from '@astryxdesign/core/Spinner';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {T, type Pick} from './App';
import {useEnter} from './motion';
import type {Graded, LessonAnswer, Media, Ready, Step, StepOf} from './types';

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl';
const IS_TOUCH = 'ontouchstart' in window;

const STATUS = {locked: 'Locked', teaching: 'Learning', split: 'Split', firm: 'Firm'} as const;
const PHASE: Record<string, string> = {
  first: '', retry: 'Correction: read the rule, then answer again',
  replay: 'Quick replay of an earlier question', again: 'Back to the one you missed',
  model: 'Read the model answer, then say it in your own words', variant: 'New scenario, same rule',
  practice: 'Practice', mixed: 'Practice mixed with an earlier atom: which rule decides it?', review: 'Cold review, no notes',
  fix: 'One hint: read the rule, then answer the same question again', exam: 'Real quiz question, cold', exam_again: 'A question you missed earlier, cold',
};
// One color per state across rail chips, log results and graded feedback.
const TONE = {
  firm: 'green', right: 'green', pass: 'green', teaching: 'blue', locked: 'gray', split: 'red', miss: 'red', error: 'red', fail: 'red',
} as const;
const tone = (s: string) => TONE[s as keyof typeof TONE] ?? 'blue';

const READING = '65ch';

type StepProps = {
  data: Ready; n: Step; graded: Graded | null; busy: boolean; pick: Pick;
  onSend: (a: string | LessonAnswer) => void; onPickSide: (s: 'a' | 'b', c: string) => void;
  onPickOne: (o: string) => void;
};

function Eyebrow({children}: {children: ReactNode}) {
  return <Text type="supporting" weight="semibold">{children}</Text>;
}

function Prose({children, size}: {children: ReactNode; size?: 'lg' | 'xl'}) {
  return (
    <VStack maxWidth={READING}>
      <Text as="p" size={size} textWrap="pretty">{children}</Text>
    </VStack>
  );
}

export function NowLine({data, n}: {data: Ready; n: Step}) {
  const all = data.topic.atoms;
  const atoms = all.filter(a => a.kind !== 'memo-prep');
  const firm = atoms.filter(a => a.status === 'firm').length;
  const a = atoms.find(x => x.id === n.atom);
  const what: Record<Step['kind'], string> = {
    lesson: 'Learn the rule: pick both verdicts in each example pair.',
    question: 'Answer from memory in your own words. No notes.',
    reason: 'Say how you know.',
    practice: n.kind === 'practice' && n.mode === 'text' ? 'Quick practice: write the verdict and why.' : 'Quick practice: tap the answer.',
    review: 'Cold review of earlier atoms, so they stick.',
    exam: 'Real Connect question. Pass mark 70% on first tries; a miss comes back at the end.',
    split: 'Blocked while Claude rebuilds this atom.',
    checking: n.kind === 'checking' && n.gaps ? 'Blocked while Claude fixes gaps a dry run found.' : 'A student agent is test-driving this lesson. About a minute.',
    memo: 'Write the memo.',
    done: n.kind === 'done' && n.exam ? 'You passed every Connect set. You are ready for the quiz.' : 'Nothing to do right now.',
  };
  const where = n.kind === 'exam' ? n.title : a ? `Atom ${atoms.indexOf(a) + 1} of ${atoms.length}: ${a.title}` : '';
  return (
    <Card>
      <VStack gap={1}>
        <Eyebrow>Now · {firm} of {atoms.length} atoms firm, then {data.topic.exam.length ? `${data.topic.exam.length} Connect sets` : 'the memo'}</Eyebrow>
        <Heading level={2} textWrap="balance">{what[n.kind]}</Heading>
        {where && <Text type="supporting">{where}</Text>}
        {n.bars && Object.entries(n.bars).map(([part, [done, total]]) => (
          <ProgressBar key={part} label={`${part === 'lesson' ? 'Lesson · not graded' : part[0].toUpperCase() + part.slice(1)} · ${total - done} left`} value={done} max={total}
            hasValueLabel formatValueLabel={(v, m) => `${v} of ${m} done`} />
        ))}
      </VStack>
    </Card>
  );
}

function Sources({data, ids}: {data: Ready; ids: string[]}) {
  return (
    <VStack gap={0.5}>
      {ids.map(id => {
        const s = data.topic.sources[id];
        if (!s) return <Text key={id} type="supporting">{id}</Text>;
        return (
          <HStack key={id} gap={1} vAlign="center" wrap="wrap">
            <Link href={s.url} target="_blank" rel="noopener" isExternalLink>{s.cite}</Link>
            {s.kind === 'skeptic' && <Badge variant="red" label="Skeptic" />}
          </HStack>
        );
      })}
    </VStack>
  );
}

function AtomCard({a, i, cur, cold}: {a: Ready['topic']['atoms'][number]; i: number; cur: boolean; cold: boolean}) {
  const [notes, setNotes] = useState(false);
  const canNotes = a.status === 'firm' && !cold;  // a refresher for a learned atom, never during a cold step
  return (
    <Card role="listitem" padding={3} variant={cur ? 'blue' : a.status === 'locked' ? 'transparent' : 'default'}
      aria-current={cur ? 'step' : undefined}>
      <VStack gap={2}>
        <VStack gap={1}>
          <HStack gap={2} vAlign="center">
            <Text type="supporting">{i + 1}</Text>
            <Badge variant={tone(a.status)} label={STATUS[a.status]} />
          </HStack>
          <Text weight="semibold" textWrap="pretty" color={a.status === 'locked' ? 'secondary' : 'primary'}>{a.title}</Text>
        </VStack>
        {canNotes && (
          <HStack gap={2}>
            <Button size="sm" variant="secondary" label="Open notes" tooltip="This atom's lesson board" onClick={() => setNotes(true)} />
          </HStack>
        )}
        {notes && (
          <Dialog isOpen onOpenChange={setNotes} purpose="info" width={1000}>
            <VStack gap={3} padding={4}>
              <DialogHeader title={`${i + 1}. ${a.title}`} subtitle="Lesson board, read-only" onOpenChange={setNotes} />
              <Board src={`/notes.html?t=${T}&b=${a.id}&ro=1&v=all`} />
            </VStack>
          </Dialog>
        )}
      </VStack>
    </Card>
  );
}

export function Rail({data}: {data: Ready}) {
  const cur = data.next.atom;
  const cold = Boolean(data.next.cold);
  const exam = data.topic.exam;
  return (
    <VStack gap={3}>
      <Eyebrow>Atoms, in order</Eyebrow>
      <VStack gap={2} role="list" aria-label="Atoms, in order">
        {data.topic.atoms.map((a, i) => <AtomCard key={a.id} a={a} i={i} cur={a.id === cur} cold={cold} />)}
      </VStack>
      {exam.length > 0 && (
        <>
          <Eyebrow>Then the real quiz questions</Eyebrow>
          <VStack gap={2} role="list" aria-label="Real quiz questions">
            {exam.map(x => {
              const now = cur === `exam-${x.id}`;
              const st = data.passed.includes(`exam-${x.id}`) ? 'firm' : now ? 'teaching' : 'locked';
              return (
                <Card key={x.id} role="listitem" padding={3} variant={now ? 'blue' : st === 'locked' ? 'transparent' : 'default'}
                  aria-current={now ? 'step' : undefined}>
                  <HStack gap={2} vAlign="start">
                    <StackItem size="fill">
                      <Text weight="semibold" color={st === 'locked' ? 'secondary' : 'primary'}>{x.title}, {x.n} questions</Text>
                    </StackItem>
                    <StackItem size="static"><Badge variant={tone(st)} label={{firm: 'Passed', teaching: 'Now', locked: 'Later'}[st]} /></StackItem>
                  </HStack>
                </Card>
              );
            })}
          </VStack>
        </>
      )}
    </VStack>
  );
}

function StepLabel({n}: {n: Step}) {
  const text = n.phase && PHASE[n.phase];
  return text ? <Text type="supporting">{text}</Text> : null;
}

function Question({q}: {q: string}) {
  return <Prose size="xl">{q}</Prose>;
}

function TextAnswer({n, graded, busy, onSend}: {n: Step; graded: Graded | null; busy: boolean; onSend: (a: string) => void}) {
  const [value, setValue] = useState('');
  const locked = Boolean(graded && graded.result !== 'error');
  const memo = n.kind === 'memo';
  const go = () => onSend(value);
  return (
    <VStack gap={3} onKeyDown={(e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); }
    }}>
      <TextArea
        label={n.phase === 'model' ? 'The answer, in your own words' : n.kind === 'practice' ? 'Your verdict and why' : 'Your answer, in your own words'}
        value={value}
        onChange={setValue}
        rows={memo ? 18 : 5}
        isDisabled={locked}
        hasAutoFocus={!IS_TOUCH && !graded}
        controlStyle={{fontSize: 'var(--font-size-lg)'}}
      />
      <HStack gap={3} vAlign="center">
        <Button id="go" variant="primary" label={busy && !graded ? 'Grading…' : memo ? 'Submit memo' : 'Check answer'}
          icon={busy && !graded ? <Spinner size="sm" shade="inherit" /> : undefined} isDisabled={locked || busy} onClick={go} />
        {!IS_TOUCH && <Kbd keys={`${MOD}+Enter`} />}
      </HStack>
    </VStack>
  );
}

function Options({list, col, graded, busy, pick, onPick}: {
  list: string[]; col?: boolean; graded: Graded | null; busy: boolean; pick: Pick; onPick: (o: string) => void;
}) {
  const done = Boolean(graded) && graded?.result !== 'error';
  const right = graded?.reveal?.right;
  const check = <Icon icon="check" color="success" />;
  if (col) {
    return (
      <VStack gap={2} role="group" aria-label="Answer options">
        {list.map(o => {
          const isRight = done && o === right;
          const isWrongPick = done && pick.one === o && !isRight;
          // Once graded, the options become a readable answer key rather than dimmed disabled controls.
          if (done) {
            return (
              <Card key={o} padding={3} variant={isRight ? 'green' : isWrongPick ? 'red' : 'transparent'}>
                <HStack gap={2} vAlign="start">
                  <StackItem size="fill"><Text textWrap="pretty" color={isRight || isWrongPick ? 'primary' : 'secondary'}>{o}</Text></StackItem>
                  {isRight && check}
                  {isWrongPick && <Icon icon="close" color="error" label="Your pick" />}
                </HStack>
              </Card>
            );
          }
          return (
            <ClickableCard key={o} label={o} padding={3} isDisabled={done || busy} aria-pressed={pick.one === o}
              variant={isRight ? 'green' : isWrongPick ? 'red' : pick.one === o ? 'blue' : 'default'}
              onClick={() => onPick(o)}>
              <HStack gap={2} vAlign="start">
                <StackItem size="fill"><Text textWrap="pretty">{o}</Text></StackItem>
                {isRight && check}
              </HStack>
            </ClickableCard>
          );
        })}
      </VStack>
    );
  }
  return (
    <HStack gap={2} wrap="wrap" role="group" aria-label="Answer options">
      {list.map(o => (
        <Button key={o} label={o} size="lg" aria-pressed={pick.one === o} isDisabled={done || busy}
          variant={pick.one === o ? 'primary' : 'secondary'}
          icon={done && o === right ? check : undefined} onClick={() => onPick(o)} />
      ))}
    </HStack>
  );
}

const DARK = new URLSearchParams(location.search).get('theme') === 'dark';

function Board({src}: {src: string}) {
  return (
    <Card padding={0} height={520}>
      <iframe src={DARK ? `${src}&theme=dark` : src} title="Lesson board, read-only" width="100%" height="100%"
        style={{border: 0, borderRadius: 'var(--radius-container)', display: 'block'}} />
    </Card>
  );
}

const mediaUrl = (src: string) => `/media?t=${T}&f=${encodeURIComponent(src)}`;

function Figure({m, eager}: {m: Media; eager: boolean}) {
  // the box holds its shape before the file loads, so nothing below it jumps
  const style = {display: 'block', width: '100%', maxWidth: m.width, height: 'auto', aspectRatio: m.width && m.height ? `${m.width} / ${m.height}` : '16 / 9',
    objectFit: 'contain', borderRadius: 'var(--radius-container)'} as const;
  return m.kind === 'image'
    ? <img src={mediaUrl(m.src)} alt={m.alt} width={m.width} height={m.height} loading={eager ? 'eager' : 'lazy'} decoding="async" style={style} />
    : <video src={mediaUrl(m.src)} poster={m.poster && mediaUrl(m.poster)} aria-label={m.alt} controls playsInline preload="metadata" style={style} />;
}

function RuleCard({eyebrow, text, terms = {}, variant = 'blue'}: {eyebrow: string; text: string; terms?: Record<string, string>; variant?: 'blue' | 'yellow'}) {
  return (
    <Card variant={variant}>
      <VStack gap={1}>
        <Eyebrow>{eyebrow}</Eyebrow>
        <Prose size="lg">{text}</Prose>
        {Object.entries(terms).map(([t, m]) => (
          <Text key={t}><Text weight="bold">{t}</Text>: {m}</Text>
        ))}
      </VStack>
    </Card>
  );
}

function LookUp({terms}: {terms?: Record<string, string>}) {
  const list = Object.entries(terms ?? {});
  if (!list.length) return null;
  return (
    <Card>
      <VStack gap={1} maxWidth={READING}>
        <Eyebrow>Look up, nothing to learn</Eyebrow>
        {list.map(([t, m]) => <Text key={t} type="supporting"><Text weight="bold" type="supporting">{t}</Text>: {m}</Text>)}
      </VStack>
    </Card>
  );
}

function Lesson({data, n, graded, busy, pick, onPickSide}: StepProps & {n: StepOf<'lesson'>}) {
  const rv = graded?.reveal;
  const atom = data.topic.atoms.find(a => a.id === n.atom);
  const media = n.media ?? [];  // a server started before media existed sends none
  const figures = (pair: boolean) => media.filter(m => (m.pair != null) === pair)
    .map(m => <Figure key={m.src} m={m} eager={m === media[0]} />);
  const side = (s: 'a' | 'b') => {
    const ok = rv && pick[s] === rv[s];
    return (
      <VStack gap={2}>
        <Divider />
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill">
            <VStack maxWidth={READING}><Text><Text weight="bold">{s.toUpperCase()}.</Text> {n[s]}</Text></VStack>
          </StackItem>
          {rv ? (
            <HStack gap={1} vAlign="center">
              <Icon icon={ok ? 'check' : 'close'} color={ok ? 'success' : 'error'} />
              <Text weight="semibold" >{rv[s]}{ok ? '' : ` (you said ${pick[s]})`}</Text>
            </HStack>
          ) : (
            <HStack gap={2} wrap="wrap" role="group" aria-label={`Verdict for ${s.toUpperCase()}`}>
              {n.classes.map(c => (
                <Button key={c} label={c} aria-pressed={pick[s] === c} isDisabled={busy || (s === 'b' && !pick.a)}
                  variant={pick[s] === c ? 'primary' : 'secondary'} onClick={() => onPickSide(s, c)} />
              ))}
            </HStack>
          )}
        </HStack>
      </VStack>
    );
  };
  return (
    <>
      <RuleCard eyebrow="Rule" text={n.rule} terms={n.terms} />
      {figures(false)}
      {!!n.rubric?.length && (
        <Card variant="blue">
          <VStack gap={1} maxWidth={READING}>
            <Eyebrow>The rubric you grade against</Eyebrow>
            {n.rubric.map((p, i) => <Text key={i}>{i + 1}. {p}</Text>)}
          </VStack>
        </Card>
      )}
      {n.samples?.map(m => (
        <Card key={m.id}>
          <VStack gap={2} maxWidth={READING}>
            <Eyebrow>Sample to grade: {m.id}</Eyebrow>
            {Object.entries(m.sections).map(([h, t]) => <Text key={h}><Text weight="bold">{h}.</Text> {t}</Text>)}
          </VStack>
        </Card>
      ))}
      <Card>
        <VStack gap={3}>
          <VStack gap={1}>
            <Eyebrow>Pair {(n.idx ?? 0) + 1} of {n.of}: pick each verdict</Eyebrow>
            <Heading level={2} textWrap="balance">{n.subject}</Heading>
          </VStack>
          {figures(true)}
          {side('a')}
          {side('b')}
          {rv && <Text type="supporting">Only {rv.differs_in} changes. Source: {rv.where?.join('; ')}</Text>}
        </VStack>
      </Card>
      <Board src={`/notes.html?t=${T}&b=${n.atom}&ro=1&v=${(n.idx ?? 0) + (rv ? 1 : 0)}`} />
      <Card>
        <VStack gap={2}>
          <Eyebrow>Original sources</Eyebrow>
          <Sources data={data} ids={atom?.sources ?? []} />
        </VStack>
      </Card>
    </>
  );
}

export function StepView(p: StepProps) {
  const {n, graded, busy, pick, onSend, onPickOne} = p;
  const answer = <TextAnswer key={n.key} n={n} graded={graded} busy={busy} onSend={onSend} />;
  const opts = (list: string[], col?: boolean) =>
    <Options list={list} col={col} graded={graded} busy={busy} pick={pick} onPick={onPickOne} />;
  switch (n.kind) {
    case 'lesson':
      return <Lesson {...p} n={n} />;
    case 'question':
      return (
        <>
          {n.rule && <RuleCard eyebrow="The rule for this question" text={n.rule} />}
          {n.model && <RuleCard eyebrow="Model answer" text={n.model} variant="yellow" />}
          <Card><VStack gap={4}><VStack gap={2}><StepLabel n={n} /><Question q={n.q} /></VStack>{answer}</VStack></Card>
          <LookUp terms={n.terms} />
        </>
      );
    case 'reason':  // no longer served; kept for steps already in flight
    case 'exam':
    case 'practice':
      return (
        <>
        <Card>
          <VStack gap={4}>
            <VStack gap={2}><StepLabel n={n} /><Question q={n.q} /></VStack>
            {n.kind === 'practice' && n.mode === 'text' ? answer : opts(n.options ?? [], n.kind !== 'practice')}
          </VStack>
        </Card>
        <LookUp terms={n.terms} />
        </>
      );
    case 'review':
      return (
        <>
        <Card>
          <VStack gap={4}>
            {n.rule && <RuleCard eyebrow="Hint: the rule" text={n.rule} />}
            <VStack gap={2}><StepLabel n={n} /><Question q={n.q} /></VStack>
            {n.mode === 'pick' ? opts(n.options ?? []) : answer}
          </VStack>
        </Card>
        <LookUp terms={n.terms} />
        </>
      );
    case 'memo':
      return (
        <>
          <Card variant="blue">
            <VStack gap={2}>
              <Eyebrow>{n.draft ? 'Guided draft, rubric on screen' : 'Mastery gate, cold'}</Eyebrow>
              <Heading level={2} textWrap="balance">{n.text}</Heading>
              <Text>{n.draft ? 'Write a full draft with the rubric below in view. It is graded on the same points. Then the cold memo follows.' : 'No notes, no sources open. Answer A and B inside this structure:'}</Text>
              <Prose size="lg">{n.template}</Prose>
              {n.draft && n.rubric && <VStack gap={1}>{n.rubric.map((p, i) => <Text key={i}>{i + 1}. {p}</Text>)}</VStack>}
              {n.last && (
                <Text type="supporting">
                  Last memo scored {Math.round(n.last.score * 100)}%. Still missing: {n.last.missed.join('; ')}. Revise and resubmit.
                </Text>
              )}
            </VStack>
          </Card>
          <Card>{answer}</Card>
        </>
      );
    case 'split':
      return (
        <Card variant="yellow">
          <VStack gap={3}>
            <VStack gap={1}>
              <Eyebrow>This atom split</Eyebrow>
              <Heading level={2} textWrap="balance">{n.title}</Heading>
            </VStack>
            <Text>{n.why ? `Why: ${n.why}.` : ''}{n.first_try != null ? ` First-try ${Math.round(n.first_try * 100)}%.` : ''}</Text>
            {n.misses.length > 0 && (
              <List listStyle="disc">
                {n.misses.map((m, i) => <ListItem key={i} label={`${m.item} (${m.phase}): ${m.given || 'no answer'}`} />)}
              </List>
            )}
            <Text>That's on the lesson, not you. The fix takes a few minutes and this page picks it up by itself.</Text>
          </VStack>
        </Card>
      );
    case 'checking':
      return (
        <Card>
          <VStack gap={3}>
            <Heading level={2} textWrap="balance">{n.title}</Heading>
            {n.gaps ? (
              <List listStyle="disc">
                {n.gaps.map((g, i) => (
                  <ListItem key={`${g.id}-${i}`} label={`${g.id}: ${g.no_evidence ? 'the lesson gives no basis to answer' : g.id.includes(':') || g.id === 'word-match' ? g.missing.join('; ') : 'the lesson never shows ' + g.missing.join('; ')}`} />
                ))}
              </List>
            ) : (
              <Text type="supporting">This page refreshes itself.</Text>
            )}
          </VStack>
        </Card>
      );
    case 'done':
      return (
        <Card variant="green">
          <Heading level={2}>
            {n.exam ? 'Every Connect set passed at 70%+ first try.' : n.score === 1 ? 'Memo passed with full marks.' : 'Nothing to study right now.'}
          </Heading>
        </Card>
      );
    default:  // a step kind this build does not know: a newer server
      return (
        <Card>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Text>This step needs a newer page.</Text>
            <Button variant="primary" label="Reload" onClick={() => location.reload()} />
          </HStack>
        </Card>
      );
  }
}

export function GradedCard({g, busy, kind, onContinue, onAppeal, children}: {
  g: Graded; busy: boolean; kind: Step['kind']; onContinue: () => void; onAppeal: () => void; children?: ReactNode;
}) {
  const title = {right: 'Right', miss: 'Missed', error: 'Not graded'}[g.result];
  const canAppeal = g.result === 'miss' && g.points && !g.appealed && kind !== 'memo';
  const enter = useEnter<HTMLDivElement>();
  return (
    <Card ref={enter}>
      <VStack gap={4}>
        <Banner
          status={g.result === 'right' ? 'success' : g.result === 'miss' ? 'warning' : 'error'}
          container="section"
          role="status"
          title={g.score != null ? `${title} · ${Math.round(g.score * 100)}%` : title}
          description={
            <VStack gap={2}>
              <Prose>{g.feedback}</Prose>
              {g.explain && <Text type="supporting">{g.explain}</Text>}
              {g.points && (
                <VStack gap={1} as="ul" aria-label="Required points">
                  {g.points.map(p => (
                    <HStack key={p.point} as="li" gap={2} vAlign="start">
                      <Icon icon={p.hit ? 'check' : 'close'} color={p.hit ? 'success' : 'error'} label={p.hit ? 'Hit' : 'Missed'} />
                      <Text>{p.point}</Text>
                    </HStack>
                  ))}
                </VStack>
              )}
            </VStack>
          }
        />
        {g.result !== 'error' && (
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Button id="next" variant="primary" label="Continue" isDisabled={busy} onClick={onContinue} />
            {!IS_TOUCH && <Kbd keys="Enter" />}
            {canAppeal && <Button variant="ghost" label="I think I'm right" onClick={onAppeal} />}
          </HStack>
        )}
        {g.result !== 'error' && children}
      </VStack>
    </Card>
  );
}

export type Turn = {role: 'student' | 'tutor'; text: string};

/** A question about the item just graded. The thread lives here, so Continue (a new step key) starts a fresh one. */
export function AskBox({onAsk}: {onAsk: (question: string, history: Turn[]) => Promise<string>}) {
  const [value, setValue] = useState('');
  const [thread, setThread] = useState<Turn[]>([]);
  const [asking, setAsking] = useState(false);
  const go = async () => {
    const q = value.trim();
    if (!q || asking) return;
    setAsking(true);
    const a = await onAsk(q, thread);
    setThread(t => [...t, {role: 'student', text: q}, {role: 'tutor', text: a}]);
    setValue('');
    setAsking(false);
  };
  return (
    <VStack gap={3}>
      <Divider />
      {thread.map((m, i) => m.role === 'student'
        ? <Text key={i} weight="bold">{m.text}</Text>
        : <Prose key={i}>{m.text}</Prose>)}
      <VStack gap={2} onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); }
      }}>
        <TextArea label={thread.length ? 'Ask a follow-up' : 'Ask about this question'} value={value} onChange={setValue} rows={2} />
        <HStack gap={3} vAlign="center">
          <Button variant="secondary" label={asking ? 'Thinking…' : 'Ask'} icon={asking ? <Spinner size="sm" shade="inherit" /> : undefined}
            isDisabled={asking || !value.trim()} onClick={go} />
          {!IS_TOUCH && <Kbd keys={`${MOD}+Enter`} />}
        </HStack>
      </VStack>
    </VStack>
  );
}
