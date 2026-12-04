// Cost estimate shown on Approve, a range until a real run calibrates it.
// Basis: one structured call for the plan and one per atom, plus up to FIX_ROUNDS resends of the previous answer.
// Measured 2026-11-08, 12-atom "Learn the basics of LLMs" plan, deepseek-v4-flash, local host: plan 15k input and 5k
// output over 2 rounds; a whole run used 573k-711k input and 77k-103k output, so about 12k-60k input and 1k-9k output an
// atom (60k is an atom that used all 4 calls). Its cited sources' text (up to 16k characters each) is most of the input.
export const TOKENS = {
  plan: { input: [6_000, 40_000], output: [2_000, 12_000] },
  atom: { input: [12_000, 60_000], output: [1_000, 9_000] },
} as const;

export type Price = { inputPerM: number; outputPerM: number };
export type Estimate = { usd: [number, number]; tokens: { input: [number, number]; output: [number, number] }; basis: string };

export function estimateCost(atoms: number, price: Price): Estimate {
  const span = (k: "input" | "output") => [0, 1].map((i) => TOKENS.plan[k][i] + atoms * TOKENS.atom[k][i]) as [number, number];
  const input = span("input");
  const output = span("output");
  const usd = [0, 1].map((i) => Math.round(((input[i] * price.inputPerM + output[i] * price.outputPerM) / 1e6) * 100) / 100) as [number, number];
  return { usd, tokens: { input, output }, basis: `plan stage plus ${atoms} atoms at $${price.inputPerM}/M input and $${price.outputPerM}/M output tokens` };
}

// Live list prices from OpenRouter's public model list (no key needed). Anthropic and OpenAI ids map to their OpenRouter ids.
export async function fetchPrice(provider: string, model: string): Promise<Price | null> {
  const id = provider === "openrouter" ? model : `${provider}/${model}`;
  const res = await fetch("https://openrouter.ai/api/v1/models");
  if (!res.ok) return null;
  const { data } = (await res.json()) as { data: { id: string; pricing: { prompt: string; completion: string } }[] };
  const m = data.find((x) => x.id === id);
  return m && Number(m.pricing.prompt) >= 0 ? { inputPerM: Number(m.pricing.prompt) * 1e6, outputPerM: Number(m.pricing.completion) * 1e6 } : null;
}
