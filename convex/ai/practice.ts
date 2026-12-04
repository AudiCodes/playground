// Pure: what the chat tutor is told about the question he has open (a kept test's, or a lesson's beside the chat), and
// the check that holds back a reply that gives its answer away (as codeStep.ts guardReply does for a code step). No
// Convex imports, so the rules are tested under plain node. The reads are convex/practice.ts.

/** A question on screen while he chats. answered: he has picked or typed something for it (a test lets him change it
 *  until he finishes). key: the right choice's index, or the accepted answers of a typed fact. */
export type OpenQuestion = {
  kind: 'test' | 'lesson';
  stem: string;
  choices?: string[];
  right?: number;
  accept?: string[];
  answered: boolean;
  /** the idea it asks, by name */
  idea?: string;
};

/** How long a question stays "open" after it was put on screen with no answer: past this, a message is not about it. */
export const OPEN_FOR = 2 * 60 * 60 * 1000;

const LETTERS = ['A', 'B', 'C', 'D'];
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const flat = (s: string, max = 300) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

/** The lines the tutor reads in <now>: the question, its choices, whether he has tried it. Never the key. */
export function openNotes(q: OpenQuestion): string {
  const where = q.kind === 'test' ? 'a question of a test he is taking' : 'a question in the lesson beside this chat';
  return [`Open now: ${where}${q.idea ? `, on ${flat(q.idea, 80)}` : ''}. ${q.answered ? 'He has answered it and can still change his answer.' : 'He has not tried it yet.'}`,
    `Question: "${flat(q.stem)}"`,
    ...(q.choices?.length ? [`Choices: ${q.choices.map((c, i) => `${LETTERS[i]}) ${flat(c, 160)}`).join(' ')}`] : q.accept ? ['He types a short answer.'] : []),
    'While it is open, follow "A question he has open" in your rules.'].join('\n');
}

/** What in this reply gives the open question's answer away, or null: the right choice's words, its letter or number
 *  named as the answer, or a typed fact's accepted answer. */
export function leakOf(text: string, q: OpenQuestion): string | null {
  const said = ` ${squash(text)} `;
  if (q.choices && q.right !== undefined) {
    const key = squash(q.choices[q.right] ?? '');
    // (a short choice, "Yes" or "4", is too common to find in prose: only its letter named as the answer counts then)
    if (key.split(' ').length >= 3 && said.includes(` ${key} `)) return q.choices[q.right];
    if (namesChoice(text, q.right)) return `${LETTERS[q.right]}) ${q.choices[q.right]}`;
  }
  for (const a of q.accept ?? []) { const k = squash(a); if (k.length >= 2 && said.includes(` ${k} `)) return a; }
  return null;
}

const ORDINAL = ['first', 'second', 'third', 'fourth'];
const ANSWERISH = /\b(?:answer|correct|right one|it'?s|pick|choose|go with|option|choice|yes|yep|is)\W*$/i;
const ISANSWER = /^\W*(?:is|it is|'s)\s+(?:the\s+)?(?:answer|right|correct|one)\b/i;
/** The right choice named by its place: its capital letter standing alone ("B", "(B)", "B)") with answer words before it,
 *  "is the answer" after it, or alone in its sentence; "option 2" or "answer is 2"; "the second one" as the answer. A
 *  lowercase "a" and a stray digit never count. */
export function namesChoice(text: string, right: number): boolean {
  const L = LETTERS[right], n = right + 1;
  for (const m of text.matchAll(new RegExp(`(?<![\\w'’])\\(?${L}\\)?(?![\\w'’-])`, 'g'))) {
    const before = text.slice(Math.max(0, m.index - 24), m.index), after = text.slice(m.index + m[0].length, m.index + m[0].length + 30);
    const sentenceBefore = before.split(/[.!?\n]/).at(-1)!.trim(), sentenceAfter = after.split(/[.!?\n]/)[0].trim();
    if (ANSWERISH.test(before) || ISANSWER.test(after) || (!sentenceBefore.replace(/^(?:yes|yep|so|then)\W*/i, '') && !sentenceAfter)) return true;
  }
  if (new RegExp(`\\b(?:option|choice|number|answer is|answer's)\\s*#?${n}\\b`, 'i').test(text)) return true;
  return new RegExp(`\\b(?:answer is|it'?s|go with|pick|choose)\\s+(?:the\\s+)?${ORDINAL[right]}\\b|^\\W*the ${ORDINAL[right]} (?:one|choice|option)\\W*$`, 'im').test(text);
}

export const HELD_ANSWER = 'That reply gave away the answer to the question you have open, so I held it back: it is yours to find. Ask me for a hint, or tell me what you think and I will say how close it is. If you would rather just see it, "I don\'t know" shows the answer and why at the end.';

/** The tutor's reply made safe before he sees it: unchanged, or the answer held back with a plain word on why. The
 *  app's own markers (<pg-action>) are kept so a card it raised still shows. Nothing is held once he has answered a
 *  lesson's question (it is no longer open) or when nothing is open. */
export function guardAnswer(text: string, q: OpenQuestion | null): {text: string; held: string | null} {
  if (!q) return {text, held: null};
  const words = text.replace(/<pg-action>[\s\S]*?<\/pg-action>/g, ''), held = leakOf(words, q);
  if (!held) return {text, held: null};
  return {text: [HELD_ANSWER, ...(text.match(/<pg-action>[\s\S]*?<\/pg-action>/g) ?? [])].join('\n'), held};
}

// ---- what he holds on the line he is on (item 3): the line's ideas and their things, each with its mark

export type LineIdea = {name: string; mark: 'not' | 'once' | 'holding'; due?: boolean; things: {name: string; mark: 'not' | 'once' | 'holding'; due?: boolean}[]};
const MARK = {not: 'not yet', once: 'right once', holding: 'holding'} as const;
const markWords = (m: {mark: LineIdea['mark']; due?: boolean}) => `${MARK[m.mark]}${m.due ? ', due' : ''}`;

/** The line's ideas as the tutor reads them, or '' when there are none. */
export function lineLines(ideas: LineIdea[], max = 8): string {
  if (!ideas.length) return '';
  return `This line's ideas and the marks he sees on his map (explain from what he holds: lean on "holding" and "right once", build up "not yet"):\n${ideas.slice(0, max).map(i =>
    [`- ${flat(i.name, 80)}: ${markWords(i)}`, ...i.things.slice(0, 4).map(t => `  - ${flat(t.name, 80)}: ${markWords(t)}`)].join('\n')).join('\n')}`;
}

/** The rule for "with help": he sent a chat message while this question was the one on screen, and gave his answer
 *  after that message. helpedAt: the newest such message. answeredAt: when his final answer was saved (an answer kept
 *  before this field existed has none, and counts as after). */
export const withHelp = (helpedAt: number | undefined, answeredAt: number | undefined) => helpedAt !== undefined && (answeredAt === undefined || answeredAt >= helpedAt);

/** The tutor's note_taught tool, in its words (local/board-tools.mjs keeps the same; practice.test.ts holds them together). */
export const NOTE_TAUGHT = {
  description: 'Note, for the learner\'s next test, an idea you just explained to them, or a wrong idea of theirs you just corrected. Call it after an answer that explains an idea they asked about, or that corrects something wrong they said or picked; not for a passing mention, a casual one-line answer, or an idea you only named. Nothing is shown to them and you say nothing about it: their next test on this source asks a question on the idea, and a corrected wrong idea is offered there as one of the choices.',
  idea: 'The idea, named in a few plain words as you would title it ("Why noise limits circuit depth"), not a sentence.',
  wrong: 'Only when you corrected a wrong idea: that wrong idea, in a few words, as they held it, written as a claim someone could pick ("Adding qubits always lowers the error rate"). Leave out otherwise.',
};

/** Two wordings of one claim: most of the shorter one's words are in the other. */
export function sameClaim(a: string, b: string): boolean {
  const words = (s: string) => new Set(squash(s).split(' ').filter(w => w.length > 2));
  const x = words(a), y = words(b), [small, big] = x.size <= y.size ? [x, y] : [y, x];
  return small.size > 0 && [...small].filter(w => big.has(w)).length / small.size >= 0.6;
}
