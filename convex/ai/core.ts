// The AI layer with no Convex in it: provider per request, prompt filling, reply parsing, the NDJSON chat stream.
import {modelAnswer} from './shownImages';
import {Passage, withReferent} from './passage';
import {APICallError, generateText, RetryError, stepCountIs, streamText, type LanguageModel, type ModelMessage, type ToolSet} from 'ai';
import {createAnthropic} from '@ai-sdk/anthropic';
import {createOpenAI} from '@ai-sdk/openai';
import {createOpenRouter} from '@openrouter/ai-sdk-provider';
import {z} from 'zod';
import {parsePlot} from 'ari-plot';
import {PROMPTS, type PromptName} from './prompts.gen';
import {sourceLines} from '../gatherRules';
import {imageTrouble} from './imageBytes';
import {papersOf, type Paper} from './reading';
import {isProvider, LOCAL_PROVIDER, pickModel, PROVIDERS, TRIAL_GRAPH_MODEL, type Job, type ProviderId} from './models';

export class AiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** model: what chat answers on. chosen: the model the person picked, when they did (pickModel). */
export type Creds = {provider: ProviderId; key: string; model: string; chosen?: string};

// The Claude-subscription provider answers only where the deployment's env names the bridge (a local backend on the
// owner's Mac). Its key is the bridge token from that env; whatever the browser sent in x-pg-key is ignored.
function bridgeToken() {
  const {CLAUDE_BRIDGE_URL: url, CLAUDE_BRIDGE_TOKEN: token} = process.env;
  if (!url || !token) throw new AiError(400, 'The Claude subscription is not available here. Pick another provider in Settings.');
  return token;
}

export function credsFrom(headers: Headers): Creds {
  const provider = headers.get('x-pg-provider');
  if (!isProvider(provider)) throw new AiError(400, 'Pick a provider in Settings.');
  const key = provider === LOCAL_PROVIDER ? bridgeToken() : headers.get('x-pg-key')?.trim();
  if (!key) throw new AiError(401, 'Turn on the tutor in Settings to chat.');
  // (an empty x-pg-model: nobody picked, so the app does. No query: the chat route alone adds a session suffix)
  const chosen = headers.get('x-pg-model')?.trim().split('?')[0] || undefined;
  return {provider, key, model: pickModel(provider, 'chat', chosen), ...(chosen && {chosen})};
}

// Whether DeepSeek V4 Flash thinks depends on which OpenRouter provider serves it: measured 2026-11-09 on the graph-mode
// tour prompt, Relace thought for 7,380 tokens (57 s before the first word) while Wafer did not think at all. Turning it
// off says the same thing to every provider: first word in about 0.5 s, and the plot repair calls stop thinking too.
// (An effort field instead turns DeepSeek's thinking on, build/models.ts has the measurement; the SDK's own `reasoning`
// type requires one, so the switch goes through extraBody, which reaches OpenRouter as is.)
// The default routing also spreads calls over 14 providers, some writing at a third of the speed of others (the plot
// closed 2.3 to 13.7 s in); sorting by throughput closed it in 2.3 to 5.8 s, at under $0.001 an answer either way.
// GPT-6 Luna (the trial's graph model, models.ts) at low effort: with reasoning off it wrote each answer twice.
export const openrouterSettings = (id: string) => /^deepseek\//.test(id) ? {extraBody: {reasoning: {enabled: false}, provider: {sort: 'throughput'}}}
  : id === TRIAL_GRAPH_MODEL ? {extraBody: {reasoning: {effort: 'low'}}} : {};

const MAKERS: Record<ProviderId, (apiKey: string) => (model: string) => LanguageModel> = {
  anthropic: apiKey => createAnthropic({apiKey}),
  openai: apiKey => createOpenAI({apiKey}),
  openrouter: apiKey => {
    const or = createOpenRouter({apiKey});
    return id => or(id, openrouterSettings(id));
  },
  // .chat: the bridge speaks chat completions, and the provider's default is the Responses API
  claude: apiKey => id => createOpenAI({baseURL: process.env.CLAUDE_BRIDGE_URL, apiKey, name: 'claude-bridge'}).chat(id),
};

// chat: the chat's model (with its session suffix, when the route added one); make and fast: pickModel
export const modelFor = (c: Creds, tier: Job = 'chat') =>
  MAKERS[c.provider](c.key)(tier === 'chat' ? c.model : pickModel(c.provider, tier, c.chosen));

// Provider errors sometimes echo part of the key ("Incorrect API key provided: sk-abc***wxyz").
export function redact(text: string, key?: string) {
  const s = key ? text.split(key).join('[key]') : text;
  return s.replace(/\bsk-[\w*.-]{3,}/g, '[key]').replace(/\bBearer\s+\S+/gi, 'Bearer [key]');
}

// A key with no credit left, or past its own spending limit (OpenRouter answers that one 403 before the provider):
// HTTP 402 with this code, so the client can offer another key or Sign in with OpenRouter.
export type KeyErrorCode = 'key_out_of_credit' | 'key_rejected';
const outOfCredit = (e: APICallError, c?: Creds) => e.statusCode === 402
  || (c?.provider === 'openrouter' && e.statusCode === 403 && /"limit_source"|key limit exceeded/i.test(e.responseBody ?? ''));

export function describe(e: unknown, c?: Creds): {status: number; message: string; code?: KeyErrorCode} {
  const label = c ? PROVIDERS[c.provider].label : 'The provider';
  let status = 500, message: string, code: KeyErrorCode | undefined;
  if (RetryError.isInstance(e)) e = e.lastError;
  if (APICallError.isInstance(e) && outOfCredit(e, c))
    return {status: 402, code: 'key_out_of_credit', message: `Your ${label} account is out of credit. Add credit, or use another account in Settings.`};
  if (e instanceof AiError) ({status, message} = e);
  else if (APICallError.isInstance(e)) {
    status = e.statusCode ?? 502;
    if (status === 401) code = 'key_rejected';
    message = status === 401 ? `Your ${label} key was rejected. Check it in Settings.`
      : status === 403 ? `${label} refused this request. Try rewording it, or pick another model.`
      : status === 404 ? `${label} does not know the model "${c?.model}". Pick another in Settings.`
      : status === 429 ? `${label} is rate limiting this key. Wait a moment and try again.`
      : `${label} said ${status}: ${e.message}`;
    if (status < 400 || status >= 500) status = 502;
  } else message = e instanceof Error ? e.message : String(e);
  return code ? {status, code, message: redact(message, c?.key)} : {status, message: redact(message, c?.key)};
}

export function fill(name: PromptName, vars: Record<string, string>) {
  return PROMPTS[name].replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`prompts/${name}.md needs {{${k}}}`);
    return vars[k];
  }).replace(/\n{3,}/g, '\n\n').trim();
}

const orNone = (s?: string | null) => s?.trim() || '(none yet)';

// The first balanced {...} that parses: replies wrap JSON in fences or prose, and prose after it may hold braces too.
function firstObject(raw: string): unknown {
  for (let start = raw.indexOf('{'); start >= 0; start = raw.indexOf('{', start + 1)) {
    let depth = 0, inString = false;
    for (let i = start; i < raw.length; i++) {
      const ch = raw[i];
      if (inString) {
        if (ch === '\\') i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try { return JSON.parse(raw.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return undefined;
}

export function parseJson<T>(raw: string, schema: z.ZodType<T>): T {
  const value = firstObject(raw);
  if (value === undefined) throw new AiError(502, 'The model did not reply with JSON. Try again.');
  const r = schema.safeParse(value);
  if (!r.success) throw new AiError(502, 'The model replied in an unexpected shape. Try again.');
  return r.data;
}

export const ask = async <T>(model: LanguageModel, prompt: string, schema: z.ZodType<T>) =>
  parseJson((await generateText({model, prompt, maxRetries: 1})).text, schema);

// Chat

// images: the storage ids of pictures the learner attached to this message (files.claimImage)
// quote: a passage the learner highlighted in a paper and is asking about (passage.ts)
export const ChatMsg = z.object({who: z.enum(['me', 'ai']), text: z.string(), images: z.array(z.string().max(64)).max(4).optional(), quote: Passage.optional()});
export type ChatMsg = z.infer<typeof ChatMsg>;
/** builder: the chat makes a test (a whiteboard whose purpose is 'test'): the learner's connected school site, and what is saved so far.
 *  outlineMd: the plan of the course or test the whiteboard belongs to; absent on a whiteboard that belongs to none, which
 *  is then told nothing about courses. boardMd: what is on the whiteboard itself (boardContext.ts boardNotes). */
export type ChatContext = {kind: 'wander' | 'guided'; graph: boolean; outlineMd?: string; boardMd?: string;
  /** where the learner is in what is open, as of this turn (boardContext.ts nowNotes): it rides in the turn, not the rules */
  nowMd?: string;
  /** what changes between sittings (boardContext.ts memoryNotes: learner.md, the map, ideas, where the board left off): it rides
   *  in the turn too, after nowMd */
  memoryMd?: string;
  /** a main session that has a Map: only then is it told how to offer a source for that map (prompts/map-sources.md) */
  mapped?: boolean;
  /** where the whiteboard sits (convex/maps.ts roleOf): a main session, which plans with its Map, or a channel of one */
  role?: 'main' | 'channel';
  builder?: {school?: string; sources: Parameters<typeof sourceLines>[0]}};

/** The kind of chat, as the local bridge is told it (x-pg-chat): it decides which whiteboard tools the chat is given
 *  (local/board-tools.mjs GETS). */
export const chatKind = (c: Pick<ChatContext, 'role' | 'builder'>) => c.builder ? 'builder' : c.role ?? 'plain';

const builderRules = (b: NonNullable<ChatContext['builder']>) => fill('chat-builder', {
  school: b.school ? `The learner's connected school site: ${b.school} . When they name a course and no other place, start there.` : 'The learner has not connected a school site (Connections in the sidebar).',
  sources: sourceLines(b.sources),
});

export const chatInstructions = (c: ChatContext) => fill('chat', {
  mode: c.builder ? builderRules(c.builder) : [PROMPTS[c.kind === 'guided' ? 'chat-guided' : 'chat-wander'], c.role === 'main' ? PROMPTS['map-main'] : c.role === 'channel' ? PROMPTS['map-channel'] : '', c.role === 'main' && c.mapped ? PROMPTS['map-sources'] : '', PROMPTS.reading, c.role ? PROMPTS.practice : '']
    .map(s => s.trim()).filter(Boolean).join('\n\n'),
  graph: c.graph ? PROMPTS.graph.trim() : '',
  outline: c.outlineMd === undefined ? '' : fill('chat-outline', {plan: orNone(c.outlineMd)}), board: c.boardMd?.trim() ?? '',
});

// words that ask for depth: a short message with one of these is not a casual question
const DEPTH = /\b(explain|properly|walk me through|in detail|detailed|say more|step by step|in full|deep(?:er|ly)?|everything|teach me|elaborate|break (?:it|this) down)\b/i;
/** The length the newest message calls for, said in the turn (chat.md "Length" reads it): a casual question of a line or
 *  less gets a word budget, counted here rather than left to the model's reading of "short". Nothing for a longer message,
 *  one that asks for depth, a link, a picture or a highlighted passage. */
export function lengthLine(m?: ChatMsg): string {
  if (!m || m.who !== 'me' || m.images?.length || m.quote) return '';
  const words = m.text.replace(/^>.*$/gm, '').trim();
  if (!words || /https?:\/\/|www\./i.test(words) || DEPTH.test(words) || words.split(/\s+/).length > 14) return '';
  return 'Length for this answer: their message is a casual question of a line or less, so answer it in about 40 words, 70 at most.';
}

/** What the newest message opens with: where the learner is right now (with the length this answer calls for), then what
 *  changed since earlier sittings. */
export function turnHead(c: Pick<ChatContext, 'nowMd' | 'memoryMd'>, newest?: ChatMsg): string {
  const length = lengthLine(newest), now = c.nowMd?.trim() ?? '';
  const head = !length ? now : now ? now.replace(/\n<\/now>$/, `\n${length}\n</now>`) : `<now>\n${length}\n</now>`;
  return [head, c.memoryMd].filter(s => s?.trim()).join('\n\n');
}

const PLAN = /^\s*<plan>[\s\S]*?<\/plan>\s*/;

// The last 30 turns; a thread must open on the learner's turn, and the folded plan of an old answer is noise.
// A learner's message may carry images. The newest MAX_SENT_IMAGES of the thread go to the model as pictures; an older one
// is a line of text saying a picture was there, so a long thread does not resend every screenshot on every turn.
export const MAX_SENT_IMAGES = 4;
export type Loaded = Map<string, {data: Uint8Array; mediaType: string}>;
const sent = (msgs: ChatMsg[]) => msgs.filter(m => m.text.trim() || (m.who === 'me' && m.images?.length)).slice(-30);

/** The storage ids of the images this thread sends: the newest ones, at most MAX_SENT_IMAGES. */
export function imagesToSend(msgs: ChatMsg[]): string[] {
  return sent(msgs).flatMap(m => (m.who === 'me' ? m.images ?? [] : [])).slice(-MAX_SENT_IMAGES);
}

/** unread: the pictures were refused by this model (the retry without them), so each is noted as one it could not read. */
export function toMessages(msgs: ChatMsg[], loaded: Loaded = new Map(), unread = false): ModelMessage[] {
  const recent = sent(msgs);
  const start = recent.findIndex(m => m.who === 'me');
  return (start < 0 ? [] : recent.slice(start)).map((m): ModelMessage => {
    if (m.who !== 'me') return {role: 'assistant', content: modelAnswer(m.text.replace(PLAN, ''))};  // image rows read back as a line saying what was shown
    // a highlighted passage rides in the words themselves, so it reaches every provider (and the one message the local session is sent)
    if (!m.images?.length) return {role: 'user', content: withReferent(m.text, m.quote)};
    const pics = m.images.flatMap(id => { const p = loaded.get(id); return p ? [{type: 'image' as const, image: p.data, mediaType: p.mediaType}] : []; });
    const gone = m.images.length - pics.length;
    const note = !gone ? '' : unread ? `[${gone === 1 ? 'An image was' : `${gone} images were`} attached here, but this model could not read ${gone === 1 ? 'it' : 'them'}. Say so, and answer from the words.]`
      : `[${gone === 1 ? 'An image was' : `${gone} images were`} attached here; ${pics.length ? 'not all are' : 'it is not'} shown to you again.]`;
    const text = [withReferent(m.text, m.quote).trim(), note].filter(Boolean).join('\n\n');
    return pics.length ? {role: 'user', content: [...(text ? [{type: 'text' as const, text}] : []), ...pics]} : {role: 'user', content: text};
  });
}

/** The thread with this turn's <now> block (boardContext.ts nowNotes) at the top of its newest learner message. It sits in the
 *  turn and not in the instructions so that the instructions, and the prompt cache behind them, stay the same from turn to
 *  turn while a video plays. Only the newest message carries one: the app never stores it. */
export function withNow(messages: ModelMessage[], now?: string): ModelMessage[] {
  const at = messages.map(m => m.role).lastIndexOf('user');
  if (!now?.trim() || at < 0) return messages;
  const m = messages[at] as Extract<ModelMessage, {role: 'user'}>;
  const content = typeof m.content === 'string' ? `${now}\n\n${m.content}`
    : m.content[0]?.type === 'text' ? [{...m.content[0], text: `${now}\n\n${m.content[0].text}`}, ...m.content.slice(1)] : [{type: 'text' as const, text: `${now}\n\n`}, ...m.content];
  return messages.map((x, i) => (i === at ? {...m, content} as ModelMessage : x));
}

export type Line = {delta: string} | {wait: true} | {done: true; id?: string} | {error: string; code?: KeyErrorCode};

const plotErrors = (source: string) => parsePlot(source).errors;

// Last resort: drop the lines that still fail (and any line that leaned on them) so what is left renders clean.
function pruneBroken(source: string) {
  let lines = source.split('\n');
  for (let errors = plotErrors(source); errors.length; errors = plotErrors(lines.join('\n'))) {
    const bad = new Set(errors.map(e => e.line - 1));
    lines = lines.filter((_, i) => !bad.has(i));
  }
  return lines.join('\n').trim();
}

// Both repair calls share this budget, since the plot (and the tour step waiting on it) is held until they end. Measured
// 2026-11-09 on DeepSeek V4 Flash with thinking off: a repair call takes 1.1 to 9.4 s, two together at most 11.8 s.
const REPAIR_MS = 12_000;

// A plot block that does not parse gets up to two silent repair calls, each shown the latest errors, all cut off
// `repairMs` after the first began; whatever still fails is pruned. `repairs` collects each call's duration.
export async function checkPlot(model: LanguageModel, source: string, abortSignal?: AbortSignal, repairMs = REPAIR_MS, repairs?: number[]) {
  let best = source, errors = plotErrors(source);
  const deadline = Date.now() + repairMs;
  for (let attempt = 0; errors.length && attempt < 2 && Date.now() < deadline; attempt++) {
    const began = Date.now();
    const prompt = fill('plot-repair', {source: best, errors: errors.map(e => `line ${e.line}: ${e.message}`).join('\n'), reference: PROMPTS.graph.trim()});
    const call = new AbortController();
    const cut = setTimeout(() => call.abort(), deadline - began);
    const leave = () => call.abort();
    abortSignal?.addEventListener('abort', leave, {once: true});
    let text: string;
    try { ({text} = await generateText({model, prompt, abortSignal: call.signal, maxRetries: 1})); } catch (e) {
      if (abortSignal?.aborted) throw e;
      break;  // a failed or hung repair call must not cost the answer: prune what is there
    } finally {
      clearTimeout(cut);
      abortSignal?.removeEventListener('abort', leave);
      repairs?.push(Date.now() - began);
    }
    const fixed = (text.match(/```plot[^\n]*\n([\s\S]*?)\n?```/)?.[1] ?? text).trim();
    const left = plotErrors(fixed);
    if (left.length < errors.length) [best, errors] = [fixed, left];
  }
  return errors.length ? pruneBroken(best) : best;
}

const OPEN = '```plot';
// the closing fence may be indented, as inside a list item
const BLOCK = /^```plot[^\n]*\n([\s\S]*?)\n[ \t]*```/;
// the longest end of `s` that could still grow into an opening ```plot fence
const fenceTail = (s: string) => {
  for (let k = Math.min(s.length, OPEN.length - 1); k > 0; k--) if (OPEN.startsWith(s.slice(-k))) return k;
  return 0;
};

// Per-answer timings, ms from the request: logged as one [chat] line so a slow or hung answer shows where the time went.
export type ChatTrace = {
  model?: string; firstReasoningMs?: number; firstTextMs?: number; plotOpenMs?: number; plotCloseMs?: number; plotSentMs?: number;
  doneMs?: number; reasoningChars: number; plotChars: number; plotLines: number; plotErrors: number; repairsMs: number[];
  inputTokens?: number; outputTokens?: number; reasoningTokens?: number; finish?: string; servedBy?: string;
};

export const MODEL_STALLED = 'The model stopped answering. Try again.';
const TIMING = {pingMs: 10_000, stallMs: 90_000};

// NDJSON: {delta} pieces, then {done, id} once `onEnd` has stored the answer, or {error}.
// Prose streams as it comes; a ```plot block is held until it closes, checked and repaired, then sent whole.
// {wait} goes out every `pingMs` so the browser can tell a held plot or a thinking model from a dead request;
// a model that sends nothing for `stallMs` is halted and the answer ends in {error}.
// The browser letting go of the request (the reader cancels, or `signal` fires) is a reload or a closed tab as often as it
// is Stop, and the two look the same from here. So with `stopAsked` the answer goes on unheard and is stored whole, unless
// the learner asked for Stop (asked again every `leftMs` while no one is listening): then the model is halted and what
// came is stored as stopped. Without `stopAsked` letting go is Stop, as it always was.
export function chatStream(o: {
  model: LanguageModel; instructions: string; messages: ModelMessage[]; signal?: AbortSignal;
  fallback?: ModelMessage[];  // the same thread without its pictures, tried once when the model refuses them
  tools?: ToolSet;  // what the tutor may call before it answers; it gets a few rounds of them
  headers?: Record<string, string>;  // extra request headers for the provider (the local bridge reads x-pg-chat)
  onEnd: (text: string, stopped: boolean) => Promise<string | undefined>;
  describe: (e: unknown) => {message: string; code?: KeyErrorCode};
  timing?: {pingMs: number; stallMs: number; leftMs?: number};
  onTrace?: (t: ChatTrace) => void;
  /** whether the learner pressed Stop on this answer */
  stopAsked?: () => Promise<boolean>;
  /** the answer is over, however it ended (stored, stopped or failed) */
  onClose?: () => Promise<unknown>;
  /** set: nothing is shown while it is written; the whole answer goes through this first and is shown as it returns it
   *  (a code step's guard, convex/code.ts: a reply that writes the learner's line is held back) */
  hold?: (text: string) => Promise<string>;
}): ReadableStream<Uint8Array> {
  const {pingMs, stallMs, leftMs = 1500}: {pingMs: number; stallMs: number; leftMs?: number} = o.timing ?? TIMING;
  const t0 = Date.now(), since = () => Date.now() - t0;
  const trace: ChatTrace = {reasoningChars: 0, plotChars: 0, plotLines: 0, plotErrors: 0, repairsMs: []};
  const enc = new TextEncoder();
  const line = (l: Line) => enc.encode(`${JSON.stringify(l)}\n`);
  const abort = new AbortController();
  let text = '', pending = '', ended = false, stalled = false, heard = Date.now(), saved: Promise<unknown> = Promise.resolve();
  let ping: ReturnType<typeof setInterval> | undefined, watch: ReturnType<typeof setInterval> | undefined, away = false;
  const stop = () => {
    clearInterval(ping); clearInterval(watch);
    if (ended) return;
    ended = true;
    abort.abort();
    // the panel may be gone by now; a lost partial answer is all that fails
    if ((text + pending).trim()) saved = (o.hold ? o.hold(text + pending) : Promise.resolve(text + pending)).then(t => o.onEnd(t, true)).catch(() => undefined);
  };
  const left = () => {
    if (ended || away) return;
    if (!o.stopAsked) return stop();
    away = true;
    const check = () => void o.stopAsked!().then(yes => { if (yes) stop(); }).catch(() => undefined);
    check(); watch = setInterval(check, leftMs);
  };
  o.signal?.addEventListener('abort', left, {once: true});
  return new ReadableStream({
    async start(ctrl) {
      // (no one is reading once the browser has let go: the answer is only kept)
      const send = (l: Line) => { if (!away) ctrl.enqueue(line(l)); };
      const emit = (s: string) => {
        if (!s || ended) return;
        text += s;
        if (!o.hold) send({delta: s});
      };
      const flush = async (final: boolean) => {
        for (;;) {
          const at = pending.indexOf(OPEN);
          if (at < 0) {
            const keep = final ? 0 : fenceTail(pending);
            emit(pending.slice(0, pending.length - keep));
            pending = pending.slice(pending.length - keep);
            return;
          }
          emit(pending.slice(0, at));
          pending = pending.slice(at);
          trace.plotOpenMs ??= since();
          const m = BLOCK.exec(pending);
          if (!m) {
            if (final) emit(pending), pending = '';
            return;
          }
          trace.plotCloseMs ??= since();
          trace.plotChars += m[1].length;
          trace.plotLines += m[1].split('\n').length;
          trace.plotErrors += plotErrors(m[1]).length;
          const fixed = await checkPlot(o.model, m[1], abort.signal, REPAIR_MS, trace.repairsMs);
          pending = pending.slice(m[0].length);
          if (fixed) emit(`${OPEN}\n${fixed}\n\`\`\``), trace.plotSentMs ??= since();
        }
      };
      ping = setInterval(() => {
        if (ended) return;
        if (Date.now() - heard > stallMs) { stalled = true; abort.abort(); return; }
        send({wait: true});
      }, pingMs);
      try {
        if (!o.messages.length) throw new AiError(400, 'Nothing to answer yet.');
        // onError replaces the SDK's console logging of provider errors
        const pump = async (messages: ModelMessage[]) => {
        const r = streamText({model: o.model, instructions: o.instructions, messages, abortSignal: abort.signal, maxRetries: 1, onError: () => {}, ...(o.headers && {headers: o.headers}), ...(o.tools && {tools: o.tools, stopWhen: stepCountIs(4)})});
        for await (const part of r.stream) {
          heard = Date.now();
          if (part.type === 'error') throw part.error;
          if (part.type === 'reasoning-delta' && part.text) {
            trace.firstReasoningMs ??= since();
            trace.reasoningChars += part.text.length;
          }
          // words written before a tool call and the words after it are separate paragraphs
          if (part.type === 'tool-result' && (text || pending) && !/\n\s*$/.test(text + pending)) pending += '\n\n';
          if (part.type === 'finish-step') {
            const served = (part.providerMetadata?.openrouter as {provider?: unknown} | undefined)?.provider;
            if (typeof served === 'string') trace.servedBy = served;
          }
          if (part.type === 'finish') {
            const u = part.totalUsage;
            Object.assign(trace, {inputTokens: u.inputTokens, outputTokens: u.outputTokens, reasoningTokens: u.outputTokenDetails?.reasoningTokens, finish: part.finishReason});
          }
          if (part.type === 'text-delta' && part.text) {
            trace.firstTextMs ??= since();
            pending += part.text;
            await flush(false);
            heard = Date.now();  // a plot repair is not silence from the model
          }
        }
        };
        try { await pump(o.messages); }
        catch (e) {
          // only before a word was written, and only a refusal of the pictures themselves
          if (!o.fallback || text || pending || ended || abort.signal.aborted || !imageTrouble(e)) throw e;
          heard = Date.now();
          await pump(o.fallback);
        }
        // the SDK ends an aborted stream quietly, so a stall has to be raised here
        if (stalled) throw new Error(MODEL_STALLED);
        if (!ended) await flush(true);
        if (ended) return void await saved;
        ended = true;
        if (!text.trim()) throw new AiError(502, 'The model sent an empty answer. Ask again.');
        if (o.hold) { text = await o.hold(text); send({delta: text}); }
        send({done: true, id: await o.onEnd(text, false)});
      } catch (e) {
        if (abort.signal.aborted && !stalled) return void await saved;
        ended = true;  // a later disconnect must not store the partial answer of a failed one
        const {message, code} = stalled ? {message: MODEL_STALLED} : o.describe(e);
        // (no one is there to be told it failed: what it had written is kept as a stopped answer, so the chat shows it with Retry)
        if (away && (text + pending).trim()) await o.onEnd(o.hold ? await o.hold(text + pending).catch(() => text + pending) : text + pending, true).catch(() => undefined);
        send({error: message, code});
      } finally {
        clearInterval(ping); clearInterval(watch);
        await o.onClose?.().catch(() => undefined);
      }
      trace.doneMs = since();
      o.onTrace?.(trace);
      if (!away) ctrl.close();
    },
    async cancel() {
      left();
      if (!away) await saved;
    },
  });
}

// Title

export async function title(model: LanguageModel, text: string) {
  const {text: raw} = await generateText({model, prompt: fill('title', {text: text.slice(0, 1000)}), maxRetries: 1});
  const t = raw.trim().split('\n')[0].replace(/^["'“‘]+|["'”’.]+$/g, '').replace(/\s*—\s*/g, ', ').trim();
  if (!t) throw new AiError(502, 'The model did not name the chat.');
  return t.length > 60 ? `${t.slice(0, 57).trimEnd()}...` : t;
}

// Context: prerequisite chips for a goal

export const Prereq = z.object({name: z.string().min(1), why: z.string()});
export type Prereq = z.infer<typeof Prereq>;

export const context = async (model: LanguageModel, a: {goal: string; background?: string; learnerMd?: string}) =>
  (await ask(model, fill('context', {goal: a.goal, background: orNone(a.background), learner: orNone(a.learnerMd)}),
    z.object({prereqs: z.array(Prereq).min(1)}))).prereqs.slice(0, 5);

// Plan

export const MARKS = {know: 'Know it', shaky: 'Shaky', new: 'New'} as const;
export const PlanInput = z.object({
  goal: z.string().min(1),
  background: z.string().optional(),
  prereqs: z.array(Prereq.extend({mark: z.enum(['know', 'shaky', 'new']).optional()})).default([]),
  plan: z.unknown().optional(),
  change: z.string().optional(),
});
export type PlanInput = z.infer<typeof PlanInput>;

export const Plan = z.object({
  title: z.string(), slug: z.string(), goal: z.string(),
  gate: z.enum(['exam', 'memo', 'artifact', 'performance', 'explanation']),
  terminal: z.string(),
  where: z.array(z.object({name: z.string(), level: z.enum(['solid', 'shaky', 'missing']), why: z.string()})).default([]),
  tasks: z.array(z.object({title: z.string(), question: z.string()})).min(1),
  sources: z.array(z.object({title: z.string(), role: z.enum(['original', 'skeptic', 'guide']), why: z.string()})).default([]),
});
export type Plan = z.infer<typeof Plan>;

export function planPrompt(a: PlanInput & {learnerMd?: string}) {
  const prereqs = a.prereqs.map(p => `- ${p.name}: ${p.mark ? MARKS[p.mark] : '(no mark)'}`).join('\n');
  const change = a.plan && a.change ? fill('plan-change', {change: a.change, plan: JSON.stringify(a.plan)}) : '';
  return fill('plan', {
    goal: a.goal, background: orNone(a.background), learner: orNone(a.learnerMd), prereqs: orNone(prereqs),
    gate: PROMPTS.gate.trim(), change: change && `\n\n${change}`,
  });
}

export const plan = (model: LanguageModel, a: PlanInput & {learnerMd?: string}) => ask(model, planPrompt(a), Plan);

// Intent: does this message ask to open a paper, a video or a document?

export const Intent = z.discriminatedUnion('open', [
  z.object({open: z.literal(false)}),
  z.object({open: z.literal(true), kind: z.enum(['paper', 'youtube', 'doc']), title: z.string(), query: z.string().optional(), url: z.string().optional(),
    speaker: z.string().nullish(), topic: z.string().nullish()}),  // the part of a video that was asked for
]);
export type OpenIntent = {kind: 'paper' | 'youtube' | 'doc'; title: string; query?: string; url?: string; speaker?: string; topic?: string};

export async function intent(model: LanguageModel, a: {text: string; recent?: ChatMsg[]}): Promise<OpenIntent | null> {
  const recent = (a.recent ?? []).slice(-4).map(m => `${m.who === 'me' ? 'Learner' : 'Tutor'}: ${m.text.replace(PLAN, '').slice(0, 600)}`).join('\n\n');
  const r = await ask(model, fill('intent', {text: a.text, recent: orNone(recent)}), Intent);
  if (!r.open || !(r.query?.trim() || r.url?.trim())) return null;
  const {open: _, speaker, topic, ...found} = r;
  const rest: OpenIntent = found;
  if (rest.kind === 'youtube') { if (speaker?.trim()) rest.speaker = speaker.trim(); if (topic?.trim()) rest.topic = topic.trim(); }
  // a paper asked for by name opens on its arXiv page, not on the paste-a-link form
  if (rest.kind === 'paper' && !rest.url?.trim() && rest.query) rest.url = (await findPaper({title: rest.query, query: rest.query}))?.url;
  return rest;
}

// Board builder: a task's paper, video search and seeded chat

export const Board = z.object({
  paper: z.object({title: z.string(), query: z.string(), why: z.string(), url: z.string().optional()}),
  youtube: z.object({query: z.string()}),
  seed: z.string().min(1),
});
export type Board = z.infer<typeof Board>;

// arXiv's answer to a search query (export.arxiv.org syntax), most relevant first: at most n papers, and none when it
// does not answer in time. failed tells "arXiv found nothing" from "arXiv did not answer".
// arXiv allows an address one request every three seconds. Past that it answers "Rate exceeded" (429) at once, or holds
// the request for ten seconds and more before saying so: a refused search waits out the three seconds and asks once more.
export async function arxivSearch(search: string, n: number): Promise<{papers: Paper[]; failed: boolean}> {
  const ask = (): Promise<{xml: string} | {limited: boolean}> => fetch(`https://export.arxiv.org/api/query?search_query=${encodeURIComponent(search)}&max_results=${n}&sortBy=relevance&sortOrder=descending`, {signal: AbortSignal.timeout(12_000)})
    .then(async r => r.ok ? {xml: await r.text()} : {limited: r.status === 429}).catch(() => ({limited: false}));
  let got = await ask();
  if ('limited' in got && got.limited) { await new Promise(r => setTimeout(r, 3200)); got = await ask(); }
  return 'xml' in got ? {papers: papersOf(got.xml), failed: false} : {papers: [], failed: true};
}

// The first arXiv hit for a search query, or null when none answers.
async function arxivFirst(search: string): Promise<{url: string; title: string} | null> {
  const hit = (await arxivSearch(search, 1)).papers[0];
  return hit ? {url: `https://arxiv.org/abs/${hit.arxivId}`, title: hit.title} : null;
}

// The model names a paper; arXiv turns it into a link: the exact title first, then every word of the query.
export async function findPaper(p: {title: string; query: string}) {
  const phrase = p.title.replace(/["\\]/g, ' ').trim();
  const words = p.query.match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return (phrase ? await arxivFirst(`ti:"${phrase}"`) : null)
    ?? (words.length ? await arxivFirst(words.map(w => `all:${w}`).join(' AND ')) : null);
}

// A whiteboard that explains one lesson, already drawn: the parts the app lays out as boxes and arrows (src/proto/shell/explainer.ts)
export const Explainer = z.object({
  title: z.string().min(1), stuck: z.string().min(1), picture: z.string().min(1),
  steps: z.array(z.object({ask: z.string().min(1), then: z.string().min(1)})).min(1).max(5),
  cases: z.array(z.object({case: z.string().min(1), verdict: z.string().min(1), because: z.string().min(1)})).min(2).max(2),
  differs: z.string().default(''), rule: z.string().min(1), check: z.string().min(1), where: z.string().default(''),
});
export type Explainer = z.infer<typeof Explainer>;

export const explainer = (model: LanguageModel, a: {goal: string; title: string; question: string; atom: unknown; misses: {item: string; thinking?: string}[]}) =>
  ask(model, fill('board-explainer', {
    goal: a.goal, title: a.title, question: a.question,
    atom: a.atom ? JSON.stringify(a.atom).slice(0, 12000) : '(none yet)',
    misses: orNone(a.misses.map(m => `- ${m.item}${m.thinking ? ` (they answered: ${m.thinking})` : ''}`).join('\n')),
  }), Explainer);

export async function board(model: LanguageModel, a: {goal: string; title: string; question: string; atom: unknown; misses: {item: string; thinking?: string}[]}): Promise<Board> {
  const b = await ask(model, fill('board-builder', {
    goal: a.goal, title: a.title, question: a.question,
    atom: a.atom ? JSON.stringify(a.atom).slice(0, 12000) : '(none yet)',
    misses: orNone(a.misses.map(m => `- ${m.item}${m.thinking ? ` (they answered: ${m.thinking})` : ''}`).join('\n')),
  }), Board);
  const hit = await findPaper(b.paper);
  return hit ? {...b, paper: {...b.paper, ...hit}} : b;
}
