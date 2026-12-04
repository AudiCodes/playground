import {useCallback, useEffect, useRef, useState} from 'react';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Layout, LayoutHeader, LayoutContent, LayoutPanel, VStack, HStack, StackItem, Card} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Grid} from '@astryxdesign/core/Grid';
import {List, ListItem} from '@astryxdesign/core/List';
import {Banner} from '@astryxdesign/core/Banner';
import {Rail, NowLine, StepView, GradedCard, AskBox, type Turn} from './views';
import {RecordButton} from './RecordButton';
import type {Graded, LessonAnswer, Ready, Step, TopicData} from './types';

export const T = new URLSearchParams(location.search).get('t') || 'world-models';
// inside the app shell the shell already shows the subject and its tasks, so the drill shows only the step
const EMBED = new URLSearchParams(location.search).has('embed');

export type Pick = {a?: string; b?: string; one?: string};

async function postJSON(path: string, body: unknown) {
  return fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
}

export function App({modeSwitch, active = true}: {modeSwitch?: React.ReactNode; active?: boolean}) {
  const [data, setData] = useState<TopicData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fails, setFails] = useState(0);
  const [graded, setGraded] = useState<Graded | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Pick>({});
  const left = useRef(false);
  const focusNext = useRef(false);
  const isNarrow = useMediaQuery('(max-width: 900px)');

  const step: Step | null = data && !data.lint ? data.next : null;
  const cold = Boolean(step?.cold);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`/topic?t=${T}`, {cache: 'no-store'});
      if (!r.ok) throw new Error(`Server said ${r.status}.`);
      const d: TopicData = await r.json();
      setData(d);
      setLoadError(null);
      setGraded(null);
      setPick({});
      left.current = false;
      window.scrollTo(0, 0);
    } catch (e) {
      setFails(f => f + 1);
      setLoadError(e instanceof Error && e.message.startsWith('Server') ? e.message : 'Could not reach server.py. Is it running on port 8790?');
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const latest = useRef({cold, graded, busy, refresh});
  latest.current = {cold, graded, busy, refresh};

  useEffect(() => {
    const onVis = () => {
      const s = latest.current;
      if (document.hidden && s.cold && !s.graded) left.current = true;
    };
    const onKey = (e: KeyboardEvent) => {
      const s = latest.current;
      const inText = e.target instanceof Element && e.target.matches('textarea, button, a'); // a focused control's own Enter is its click
      if (e.key === 'Enter' && s.graded && s.graded.result !== 'error' && !s.busy && !inText) {
        e.preventDefault();
        s.refresh();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (focusNext.current && graded) {
      focusNext.current = false;
      document.getElementById('next')?.focus();
    }
  }, [graded]);

  useEffect(() => {
    if (step?.kind !== 'checking' && step?.kind !== 'split') return;  // both unblock on their own once Claude's fix lands
    const id = setTimeout(refresh, 5000);
    return () => clearTimeout(id);
  }, [step, refresh, fails]);

  useEffect(() => {
    document.title = !data ? 'Study' : data.lint ? 'Topic fails lint' : data.topic.title;
  }, [data]);

  async function send(answer: string | LessonAnswer) {
    if (busy || !step || (typeof answer === 'string' && !answer.trim())) return;
    setBusy(true);
    let g: Graded;
    try {
      let r = await postJSON('/answer', {t: T, key: step.key, answer, left_page: left.current});
      if (r.status === 409) {  // a fix or a voided answer elsewhere moved the key; the same item still takes this answer
        const now: TopicData = await (await fetch(`/topic?t=${T}`, {cache: 'no-store'})).json();
        const n = !now.lint ? now.next : null;
        if (n && n.set === step.set && n.item === step.item && n.phase === step.phase)
          r = await postJSON('/answer', {t: T, key: n.key, answer, left_page: left.current});
      }
      g = r.status === 409 ? {result: 'error', feedback: (await r.json()).error}
        : r.ok ? await r.json() : {result: 'error', feedback: `Server said ${r.status}.`};
    } catch {
      g = {result: 'error', feedback: 'Could not reach server.py. Is it running on port 8790?'};
    }
    setBusy(false);
    focusNext.current = true;
    setGraded(g);
  }

  async function appeal() {
    if (busy || !graded) return;
    setBusy(true);
    setGraded({...graded, feedback: 'Getting a second opinion…', appealed: true});
    let g: Graded;
    try {
      const r = await postJSON('/appeal', {t: T});
      const out = await r.json();
      g = r.ok ? {...out, appealed: true} : {result: 'error', feedback: out.error || `Server said ${r.status}.`};
    } catch {
      g = {result: 'error', feedback: 'Could not reach server.py.'};
    }
    setBusy(false);
    setGraded(g);
  }

  async function ask(question: string, history: Turn[]) {
    if (!step) return '';
    const feedback = [graded?.feedback, graded?.explain, ...(graded?.points ?? []).map(p => `${p.hit ? 'hit' : 'missed'}: ${p.point}`)];
    try {
      const r = await postJSON('/explain', {t: T, atom: step.atom, item: step.item, screen: screenText(step),
        feedback: feedback.filter(Boolean).join('\n'), question, history});
      return r.ok ? (await r.json()).answer : `Server said ${r.status}.`;
    } catch {
      return 'Could not reach server.py.';
    }
  }

  function pickSide(side: 'a' | 'b', c: string) {
    const next = {...pick, [side]: c};
    setPick(next);
    if (side === 'b' && next.a) send({a: next.a, b: c});
  }

  function pickOne(o: string) {
    setPick({one: o});
    send(o);
  }

  const scrawlContext = () => ({
    url: location.href,
    topic: T,
    step: step && {key: step.key, atom: step.atom, kind: step.kind, item: step.item, phase: step.phase},
    screen_text: step ? screenText(step) : null,
    graded: graded && {result: graded.result, feedback: graded.feedback, score: graded.score},
    error: loadError ?? (graded?.result === 'error' ? graded.feedback : null) ?? (data?.lint ? data.lint.join('\n') : null),
    viewport: `${innerWidth}x${innerHeight}`,
  });

  return (
    <>
      {loadError && !data ? (
        <LayoutContent padding={6}>
          <Banner status="error" title="The study page could not load" description={loadError} />
        </LayoutContent>
      ) : !data ? (
        <LayoutContent padding={6}>
          <Text type="supporting">Loading…</Text>
        </LayoutContent>
      ) : data.lint ? (
        <LintView lint={data.lint} />
      ) : (
        <StudyPage
          data={data}
          loadError={loadError}
          isNarrow={isNarrow}
          modeSwitch={modeSwitch}
          main={
            <>
              <NowLine data={data} n={data.next} />
              <StepView data={data} n={data.next} graded={graded} busy={busy} pick={pick}
                onSend={send} onPickSide={pickSide} onPickOne={pickOne} />
              {graded && (
                <GradedCard g={graded} busy={busy} kind={data.next.kind} onContinue={refresh} onAppeal={appeal}>
                  <AskBox key={data.next.key} onAsk={ask} />
                </GradedCard>
              )}
            </>
          }
        />
      )}
      {active && <RecordButton getContext={scrawlContext} />}
    </>
  );
}

function screenText(n: Step): string {
  switch (n.kind) {
    case 'lesson': return `Rule: ${n.rule}\n${n.subject}\nA. ${n.a}\nB. ${n.b}`;
    case 'question': return [n.rule && `Rule: ${n.rule}`, n.model && `Model: ${n.model}`, n.q].filter(Boolean).join('\n');
    case 'reason': case 'exam': return `${n.q}\nOptions: ${n.options.join(' | ')}`;
    case 'practice': case 'review': return n.options ? `${n.q}\nOptions: ${n.options.join(' | ')}` : n.q;
    case 'memo': return `${n.text}\n${n.template}`;
    case 'split': case 'checking': return n.title;
    case 'done': return 'done';
  }
}

function useStored(key: string): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => localStorage.getItem(key) === '1');
  return [v, (x: boolean) => { setV(x); localStorage.setItem(key, x ? '1' : '0'); }];
}

function StudyPage({data, loadError, isNarrow, modeSwitch, main}: {
  data: Ready; loadError: string | null; isNarrow: boolean; modeSwitch?: React.ReactNode; main: React.ReactNode;
}) {
  const t = data.topic;
  const cold = Boolean(data.next.cold);
  const [atomsOpen, setAtomsOpen] = useStored('study.atoms');
  const showRail = atomsOpen && !cold && !EMBED;
  const rail = <Rail data={data} />;
  return (
    <Layout
      height="auto"
      contentWidth={showRail && !isNarrow ? 1240 : 860}
      header={EMBED ? undefined :
        <LayoutHeader hasDivider padding={6}>
          <VStack gap={3}>
            <HStack gap={3} vAlign="center">
              <StackItem size="fill"><Text type="supporting" weight="semibold">{t.title}</Text></StackItem>
              {!cold && (
                <StackItem size="static">
                  <Button size="sm" variant={atomsOpen ? 'secondary' : 'ghost'} label="Outline"
                    aria-pressed={atomsOpen} onClick={() => setAtomsOpen(!atomsOpen)} />
                </StackItem>
              )}
              {!cold && <StackItem size="static">{modeSwitch}</StackItem>}
            </HStack>
            <Collapsible trigger={<Text type="supporting">About this quiz</Text>} defaultIsOpen={false} chevronPosition="start">
              <VStack gap={3}>
                <Text weight="semibold" textWrap="pretty">{t.terminal_test.text}</Text>
                <Grid columns={isNarrow ? 1 : 2} gap={3}>
                  {Object.entries(t.terminal_test.questions).map(([k, q]) => (
                    <HStack key={k} gap={2} vAlign="start">
                      <Text weight="semibold" color="accent">{k}</Text>
                      <Text textWrap="pretty">{q}</Text>
                    </HStack>
                  ))}
                </Grid>
                <Text type="supporting">Stuck? Start here: <Text weight="semibold" color="primary">{t.fallback}</Text></Text>
              </VStack>
            </Collapsible>
          </VStack>
        </LayoutHeader>
      }
      start={showRail && !isNarrow ? <LayoutPanel width={300} padding={6} label="Atoms">{rail}</LayoutPanel> : undefined}
      content={
        <LayoutContent padding={6} role="main">
          <VStack gap={5}>
            {loadError && <Banner status="error" title="Reload failed" description={loadError} />}
            {showRail && isNarrow && rail}
            {main}
          </VStack>
        </LayoutContent>
      }
    />
  );
}

function LintView({lint}: {lint: string[]}) {
  return (
    <Layout
      height="auto"
      contentWidth={1240}
      header={
        <LayoutHeader hasDivider padding={6}>
          <VStack gap={1}>
            <Text type="supporting" weight="semibold">{T}</Text>
            <Heading level={1} textWrap="balance">This topic fails the protocol lint, so it is not served</Heading>
          </VStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={6} role="main">
          <Card>
            <VStack gap={3}>
              <Text>Fix topic.json, then reload. Each line names the spec rule it breaks (R1 to R6).</Text>
              <List listStyle="disc">
                {lint.map(e => <ListItem key={e} label={<Text type="code">{e}</Text>} />)}
              </List>
            </VStack>
          </Card>
        </LayoutContent>
      }
    />
  );
}
