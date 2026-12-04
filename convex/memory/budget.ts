// Pure: fit the memory sections into a token budget, highest priority first.

export const DEFAULT_CONTEXT_TOKENS = 2000;

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

export type Section = {title: string; body: string};

export const renderSections = (sections: Section[]) => sections.map((s) => `## ${s.title}\n${s.body}`).join('\n\n');

// Sections arrive in priority order. A section that does not fit is cut at a line boundary; later ones are dropped.
export function fitSections(sections: Section[], budgetTokens = DEFAULT_CONTEXT_TOKENS): Section[] {
  let left = budgetTokens * 4;
  const out: Section[] = [];
  for (const {title, body} of sections) {
    if (!body.trim()) continue;
    const head = `## ${title}\n`;
    if (left <= head.length) break;
    let text = body.trim();
    if (head.length + text.length > left) {
      const kept: string[] = [];
      let used = head.length;
      for (const line of text.split('\n')) {
        if (used + line.length + 1 > left) break;
        kept.push(line);
        used += line.length + 1;
      }
      if (!kept.length) break;
      text = kept.join('\n');
    }
    out.push({title, body: text});
    left -= head.length + text.length + 2;
  }
  return out;
}

// Relevance without embeddings: how many question words a node's name, aliases and statement share.
export function keywordScore(question: string, n: {name: string; aliases: string[]; statement: string}): number {
  const words = new Set(question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const hay = [n.name, ...n.aliases, n.statement].join(' ').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return new Set(hay.filter((w) => words.has(w))).size;
}
