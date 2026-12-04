// What the UI calls for AI: Convex HTTP actions at VITE_CONVEX_SITE_URL/ai/*, signed in with the Convex Auth token,
// paying with the key in this browser (src/lib/keys.ts).
import {useAuthToken} from '@convex-dev/auth/react';
import {useMemo} from 'react';
import {credsFor, getKeys, PROVIDERS, type ProviderId} from './keys';
import {claimTrial, throwIfOutOfCredit, throwIfTrialOver, trialAvailable} from './trial';
import {readChat} from './chatlines';
import type {ChatMsg, OpenIntent, Plan, PlanInput, Prereq, Board, Explainer} from '../../convex/ai/core';
import {trialGraphChoice} from '../../convex/ai/models';
import type {Written} from '../../convex/ai/brief';

export type {ChatMsg, OpenIntent, Plan, PlanInput, Prereq, Board};
export type ModelChoice = {provider?: ProviderId; model?: string};

export class NoKeyError extends Error {
  constructor() { super('Turn on the tutor in Settings to chat.'); }
}

const SITE = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)
  ?? (import.meta.env.VITE_CONVEX_URL as string).replace(/\.cloud$/, '.site').replace(/:3210$/, ':3211');

// quiet: a request the learner did not make, so running out of credit on it shows nothing
async function call(token: string | null, path: string, body: unknown, choice?: ModelChoice, signal?: AbortSignal, quiet = false) {
  const c = credsFor(choice);
  if (!c) throw new NoKeyError();
  const r = await fetch(`${SITE}${path}`, {
    method: 'POST', signal, body: JSON.stringify(body),
    headers: {'Content-Type': 'application/json', ...(token && {Authorization: `Bearer ${token}`}), 'x-pg-provider': c.provider, 'x-pg-key': c.key, 'x-pg-model': c.chosen ? c.model : ''},
  }).catch(e => { if (signal?.aborted) throw e; throw new Error('We could not reach the server. Check your connection and try again.'); });
  if (!quiet) await throwIfOutOfCredit(r);
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as {error?: string} | null)?.error ?? `Something went wrong (${r.status}). Try again.`);
  return r;
}

const json = async <T>(r: Promise<Response>) => (await r).json() as Promise<T>;

// "open a paper / a YouTube video / a document" needs a model call to resolve; most messages can skip it
export const mightOpen = (text: string) => /\b(open|show|pull up|find|play|watch|load|video|youtube|paper|pdf|arxiv|article|doc(ument)?)\b|https?:\/\//i.test(text);

export function createAi(token: string | null) {
  return {
    // NDJSON {delta}... then {done, id} (the stored AI message) or {error}. Abort = Stop: the server stores what came, marked stopped.
    // A request or stream that stays silent past STALL_MS ends in an error the chat shows with Retry.
    chat: (a: {panelId: string; msgs: ChatMsg[]; graph?: boolean; effort?: 'low' | 'medium' | 'high'; cleared?: number}, onPiece: (s: string) => void, signal: AbortSignal, choice?: ModelChoice) => readChat({
      open: s => call(token, '/ai/chat', {...a, msgs: a.msgs.filter(m => m.text.trim() || m.images?.length)}, trialGraphChoice(getKeys(), a.graph, choice), s),
      onPiece, signal, onError: throwIfTrialOver,
    }),
    // writes a test on what was studied on a whiteboard; it answers when every lesson is written (minutes), and the sidebar follows meanwhile
    fixTest: (a: {subjectId: string; tasks: number[]; complaint: string}) => json<{done: number[]; failed: {task: number; why: string}[]}>(call(token, '/ai/test/fix', a)),
    test: (a: {boardId: string; source: string; about: string; focus?: string; count?: number; mode?: 'easy' | 'normal'; make?: 'both' | 'test' | 'tasks'}) => json<{id: string; title: string; lessons: number}>(call(token, '/ai/test', a)),
    // a test made in a builder chat, written by the server from the sources saved on that whiteboard (convex/gathered.ts)
    buildTest: (a: {boardId: string; title: string; goal?: string; count?: number; mode?: 'easy' | 'normal'; make?: 'both' | 'test' | 'tasks'; sources?: string[]}) =>
      json<{id: string; title: string; lessons: number; sources: number; papers: number; cut: number}>(call(token, '/ai/test/gathered', a)),
    // a test's mock test: a new sitting is written (about a minute), and a sitting handed in is graded, every answer at once
    mock: (subjectId: string) => json<{id: string}>(call(token, '/ai/mock', {subjectId})),
    gradeMock: (a: {mockId: string; answers: string[]}) => json<{right: number; total: number}>(call(token, '/ai/mock/grade', a)),
    // the plan under a pin, drawn from its conversation without a message being sent (convex/plans.ts): null when none was asked for
    title: (text: string) => json<{title: string}>(call(token, '/ai/title', {text})).then(r => r.title),
    // a whiteboard's field brief, written and stored by the server (convex/briefs.ts); with too little on the whiteboard it says what is missing instead
    brief: (boardId: string) => json<Written>(call(token, '/ai/brief', {boardId})),
    context: (goal: string, background?: string) => json<{prereqs: Prereq[]}>(call(token, '/ai/context', {goal, background})).then(r => r.prereqs),
    plan: (input: PlanInput) => json<{plan: Plan}>(call(token, '/ai/plan', input)).then(r => r.plan),
    // force: the tutor's last message offered to open something, so a message with no "open" word in it can still be a yes to that
    intent: async (text: string, recent?: ChatMsg[], force = false) =>
      force || mightOpen(text) ? (await json<{intent: OpenIntent | null}>(call(token, '/ai/intent', {text, recent}))).intent : null,
    explain: (taskId: string) => json<{explainer: Explainer; paper: {title: string; src: string} | null}>(call(token, '/ai/explain', {taskId})),
    board: (taskId: string) => json<{board: Board}>(call(token, '/ai/board', {taskId})).then(r => r.board),
  };
}

export type Ai = ReturnType<typeof createAi>;

// Dictate's server path: an OpenAI key first (its transcription endpoint), else OpenRouter. Anthropic takes no audio.
const transcribeChoice = (): ModelChoice | null =>
  credsFor({provider: 'openai'}) ? {provider: 'openai'} : credsFor({provider: 'openrouter'}) ? {provider: 'openrouter'} : null;
export const canTranscribe = () => transcribeChoice() !== null;

// A new user dictating before onboarding's key step has no key yet: the free trial they would get a step later
// (an OpenRouter key) is claimed now instead. Someone with a key of their own, even one that cannot take audio, is left alone.
let claiming: Promise<boolean> | null = null;
export const trialClaimInFlight = () => claiming;
export async function ensureTranscriber(): Promise<boolean> {
  if (canTranscribe()) return true;
  if (Object.values(getKeys().keys).some(Boolean)) return false;
  claiming ??= trialAvailable().then(async ok => { if (ok) await claimTrial(); return canTranscribe(); }).catch(() => false).finally(() => { claiming = null; });
  return claiming;
}

export async function transcribe(token: string | null, wavBase64: string, signal?: AbortSignal): Promise<string> {
  const choice = transcribeChoice();
  if (!choice) throw new Error('Dictation isn\'t available in this browser yet.');
  return json<{text: string}>(call(token, '/ai/transcribe', {audio: wavBase64}, choice, signal)).then(r => r.text);
}

export function useAi(): Ai {
  const token = useAuthToken();
  return useMemo(() => createAi(token), [token]);
}

export const modelLabel = (provider: ProviderId, model: string) =>
  PROVIDERS[provider].models.find(m => m.id === model)?.label ?? model;
