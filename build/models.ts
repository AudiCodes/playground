import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import type { Provider } from "./types";

// @openrouter/ai-sdk-provider ignores the AI SDK's `reasoning` call option, so the low effort agent.ts asks for reaches
// OpenRouter only as its own field. Without it Claude Sonnet 5.5 thought through all 12,000 output tokens of an atom
// call and wrote no answer (measured 2026-11-09; with it: no thinking, lint-clean in 2 rounds). It goes only to the
// families whose own providers honor that option: on DeepSeek V4 Flash the field turns thinking on (0 to about 3.7k
// thinking tokens and 3x the time per call), so DeepSeek and the rest keep their default.
const THINKS_BY_DEFAULT = /^(anthropic|openai)\//;

export const MODELS: Record<Provider, (apiKey: string, id: string) => LanguageModel> = {
  anthropic: (apiKey, id) => createAnthropic({ apiKey })(id),
  openai: (apiKey, id) => createOpenAI({ apiKey })(id),
  // The Claude subscription through local/claude-bridge.mjs; the key is the bridge token. CLAUDE_BRIDGE_URL reaches the
  // runner through the local host's env (hosts.ts keeps every variable not named like a secret).
  claude: (apiKey, id) => createOpenAI({ baseURL: process.env.CLAUDE_BRIDGE_URL, apiKey, name: "claude-bridge" }).chat(id),
  openrouter: (apiKey, id) => createOpenRouter({ apiKey })(id, THINKS_BY_DEFAULT.test(id) ? { reasoning: { effort: "low" } } : {}),
};
