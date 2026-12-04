export type Provider = "anthropic" | "openai" | "openrouter" | "claude";

export type Job = {
  slug: string;
  title: string;
  goal: string;
  planMd?: string;
  provider: Provider;
  model: string;
};

// The build model when the user has not picked one: the cheapest model per provider that passes the gates. A failed build
// offers "Retry on a stronger model" (the provider's chat default). openai: gpt-6-luna is the cheapest current GPT
// ($0.10/M in, $0.50/M out on openrouter.ai/api/v1/models, 2026-11-08; gpt-5.4-mini is $0.75/$4.50).
export const BUILD_MODEL: Record<Provider, { id: string; label: string }> = {
  anthropic: { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  openai: { id: "gpt-6-luna", label: "GPT-6 Luna" },
  openrouter: { id: "deepseek/deepseek-v4-flash", label: "DeepSeek V4 Flash" },
  // the subscription has no price per token, so the build default is the chat model, not the cheapest one
  claude: { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
};

export type Usage = { input: number; output: number };

// One line of progress.jsonl, written by the runner and read by the host. Usage is cumulative for the run.
export type BuildEvent =
  | { type: "plan"; order: string[]; titles: string[]; usage: Usage }
  | { type: "atom"; id: string; index: number; atom: unknown; usage: Usage }
  // reason is for the learner; lint holds the raw check lines for debugging
  | { type: "atom_failed"; id: string; index: number; reason: string; lint: string[]; usage: Usage }
  | { type: "failed"; reason: string; lint?: string[]; usage: Usage }
  | { type: "done"; lint?: string[]; usage: Usage };

export const SCRIPTS = ["lint", "build", "measure", "quotecheck", "fetch", "taught_by"] as const;
export type Script = (typeof SCRIPTS)[number];

export type RunResult = { code: number; out: string };

export interface Workspace {
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  list(path: string): Promise<string[]>;
  run(script: Script, args: string[]): Promise<RunResult>;
}
