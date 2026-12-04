import {useEffect, useRef, useState, type ReactNode} from 'react';
import {useMutation} from 'convex/react';
import {useAuthToken} from '@convex-dev/auth/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {AboutYou, KeyStep, storedEntry, type EntryPage} from '../../onboarding';
import {setKey, selectProvider, startOpenRouterSignIn, useKeys, PROVIDERS} from '../../lib/keys';
import {track} from '../../lib/analytics';
import {claimTrial, trialAvailable} from '../../lib/trial';
import {trialClaimInFlight} from '../../lib/ai';
import {useUpdateProfile} from '../../lib/convex';
import {buildChoice, keyed} from './keyed';
import type {Plan} from './data';

// an approved plan becomes a subject and its build starts; one at a time, so a double click makes one subject
export function useApproveSubject() {
  const create = useMutation(api.subjects.create);
  const token = useAuthToken();
  const busy = useRef(false);
  return async (plan: Plan, planMd: string, o: {category?: string; from?: string} = {}) => {
    if (busy.current) throw new Error('Already starting this course.');
    busy.current = true;
    try {
      const r = await create({title: plan.title, goal: plan.goal, category: o.category, plan, planMd,
        tasks: plan.tasks.map(t => ({title: t.title, question: t.question})), fromBoard: o.from as Id<'whiteboards'> | undefined});
      track('subject_created');
      const started = await keyed<{ok: boolean; error?: string}>(token, '/builds/start', {subjectId: r.subjectId}, buildChoice()).catch(e => ({ok: false, error: (e as Error).message}));
      if (started.ok) track('build_started');
      return {...r, buildError: started.ok ? undefined : started.error};
    } finally { busy.current = false; }
  };
}

export function Onboarding({at}: {at: EntryPage}) {
  const update = useUpdateProfile();
  const [keyErr, setKeyErr] = useState<string | null>(null);
  const keys = useKeys();
  const savedKey = keys.provider && keys.keys[keys.provider];
  // with the key in hand the pages are over: the walk-through, then the app opens on a new whiteboard
  const next = () => { update({onboarding: storedEntry('walk')}); };

  if (at === 'about') return <AboutYou onDone={r => update({learnerMd: r.learnerMd, onboarding: storedEntry('key')})} onSkip={() => update({onboarding: storedEntry('key')})} />;
  const keyStep = <KeyStep error={keyErr}
    saved={keys.provider && savedKey ? {label: PROVIDERS[keys.provider].label, last4: savedKey.slice(-4), use: next} : undefined}
    onSaveKey={({provider, key}) => { if (key.length < 12) return setKeyErr('That API key looks too short.'); setKeyErr(null); setKey(provider, key); selectProvider(provider); next(); }}
    onOpenRouter={() => startOpenRouterSignIn().catch(() => setKeyErr('Could not reach OpenRouter. Try again.'))}
    onSkip={next} />;
  return <TrialOrKey next={next} keyStep={keyStep} hasKey={!!savedKey && keys.trial !== keys.provider} trialed={keys.trial === keys.provider && !!savedKey} />;
}

// with a free trial on offer and no key of their own yet, the trial key is claimed and the key step never shows
// trialed: Dictate already claimed the trial on the about-you step (src/lib/ai.ts ensureTranscriber), so this step just passes
function TrialOrKey({next, keyStep, hasKey, trialed}: {next: () => void; keyStep: ReactNode; hasKey: boolean; trialed?: boolean}) {
  const [trial, setTrial] = useState<'checking' | 'none'>(hasKey ? 'none' : 'checking');
  useEffect(() => {
    if (hasKey) return;
    if (trialed) { next(); return; }
    let live = true;
    // a claim Dictate started on the about-you step finishes first, so it is not read as someone else's trial
    const inFlight = trialClaimInFlight();
    if (inFlight) { inFlight.then(got => { if (live) got ? next() : setTrial('none'); }); return () => { live = false; }; }
    trialAvailable().then(async ok => {
      if (!ok) return live && setTrial('none');
      try { await claimTrial(); if (live) next(); }
      catch (e) { console.error('trial claim failed', e); if (live) setTrial('none'); }
    });
    return () => { live = false; };
  }, []);
  return trial === 'checking' ? <main className="u-onb" aria-busy="true"><p className="p-muted">Getting things ready…</p></main> : keyStep;
}
