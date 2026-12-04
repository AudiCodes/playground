// Shared by the Convex actions and the browser's model picker. Ids checked 2026-11-08 against
// @ai-sdk/anthropic 4.0.99 and @ai-sdk/openai 4.0.111 model id types and openrouter.ai/api/v1/models.
export const PROVIDER_IDS = ['anthropic', 'openai', 'openrouter', 'claude'] as const;
// `claude` is the Claude subscription of the Mac the backend runs on, reached through local/claude-bridge.mjs. It takes no
// key from the browser and exists only on a deployment whose env names the bridge (CLAUDE_BRIDGE_URL), so never on prod.
export const LOCAL_PROVIDER = 'claude';
// The value the browser sends as that provider's key; the server swaps it for the bridge token.
export const LOCAL_KEY = 'local';
export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ModelInfo = {id: string; label: string};

// `chat` answers the chat; `strong` makes what is kept (a test, a lesson, a plan, a brief); `fast` serves the small calls
// (title, intent). Which one a call gets is pickModel below: no person picks, unless they brought a key and chose one.
export const PROVIDERS: Record<ProviderId, {label: string; keyHint: string; chat: string; strong: string; fast: string; models: ModelInfo[]}> = {
  anthropic: {
    label: 'Anthropic', keyHint: 'sk-ant-', chat: 'claude-sonnet-5-5', strong: 'claude-opus-5-5', fast: 'claude-haiku-5-5',
    models: [
      {id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5'},
      {id: 'claude-opus-5-5', label: 'Claude Opus 5.5'},
      {id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5'},
    ],
  },
  openai: {
    label: 'OpenAI', keyHint: 'sk-', chat: 'gpt-6.1-sol', strong: 'gpt-6.1-sol', fast: 'gpt-6-luna',
    models: [
      {id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol'},
      {id: 'gpt-6-astra', label: 'GPT-6 Astra'},
      {id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra'},
      {id: 'gpt-6-luna', label: 'GPT-6 Luna'},
    ],
  },
  openrouter: {
    label: 'OpenRouter', keyHint: 'sk-or-', chat: 'anthropic/claude-sonnet-5.5', strong: 'anthropic/claude-opus-5.5', fast: 'anthropic/claude-haiku-5.5',
    models: [
      {id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5'},
      {id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5'},
      {id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5'},
      {id: 'openai/gpt-6.1-sol', label: 'GPT-6.1 Sol'},
      {id: 'google/gemini-3.8-flash', label: 'Gemini 3.8 Flash'},
      {id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash'},
    ],
  },
  // ids must match MODELS in local/claude-bridge.mjs
  claude: {
    label: 'Claude subscription', keyHint: '', chat: 'claude-sonnet-5-5', strong: 'claude-opus-5-5', fast: 'claude-haiku-5-5',
    models: [
      {id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5'},
      {id: 'claude-opus-5-5', label: 'Claude Opus 5.5'},
      {id: 'claude-fable-5-2', label: 'Claude Fable 5.2'},
      {id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5'},
    ],
  },
};

// Graph mode on the free trial answers on GPT-6 Luna instead of the trial's chat model. Measured 2026-11-09 on 9 learner
// graph prompts (a process, a slider, bars, a timeline, vectors, a distribution, motion, a cycle, the tour prompt) over
// OpenRouter: Luna at low reasoning effort parsed first try 25 of 26, plot on the board in 4.5 s median (7.2 s at most),
// $0.0003 an answer; DeepSeek V4 Flash parsed first try 19 of 26 (2.3 s, 9.5 s at most), $0.0005. Luna with reasoning
// off wrote every answer twice and drifted into stray words, so core.ts sends it low effort. A model the learner picked
// for the message, and every key the learner brought, keep their own model.
export const TRIAL_GRAPH_MODEL = 'openai/gpt-6-luna';

export function trialGraphChoice(
  s: {provider: ProviderId | null; trial?: ProviderId | null}, graph: boolean | undefined, choice?: {provider?: ProviderId; model?: string},
): {provider?: ProviderId; model?: string} | undefined {
  const onTrial = s.trial === 'openrouter' && s.provider === s.trial;
  if (!graph || !onTrial || choice?.model || (choice?.provider && choice.provider !== s.trial)) return choice;
  return {provider: 'openrouter', model: TRIAL_GRAPH_MODEL};
}

export const isProvider =(s: string | null): s is ProviderId => (PROVIDER_IDS as readonly string[]).includes(s ?? '');

/** The model for a job (R5-PLACE.md): chat answers on the everyday model, making something kept (a test, a lesson, a
 *  plan, a brief) on the strongest, small jobs behind the scenes on the fast one. chosen: the model the person picked
 *  (their own key's one choice in Settings, or the trial's fixed model), which stands for chat and making alike. */
export type Job = 'chat' | 'make' | 'fast';
export const pickModel = (provider: ProviderId, job: Job, chosen?: string) =>
  job === 'fast' ? PROVIDERS[provider].fast : chosen || (job === 'make' ? PROVIDERS[provider].strong : PROVIDERS[provider].chat);
