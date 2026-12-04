// Pure: the learner packet (learning-design-v2.md 4.1). What the tutor is told each turn about how the learner did:
// the ideas this line or message touches with where each stands, their last check answers, the wrong pictures still
// open, what is coming back, and which suggestions they waved off. Plain lines, built by code, never a model's
// opinion. It rides inside the turn's <memory> block (boardContext.ts memoryNotes), so the rules stay byte-stable.
// Four states of an idea, never folded together: never asked, in their words, asked and right, asked and missed.

import {lineLines, type LineIdea} from './practice';

export type PacketIdea = {
  name: string;
  /** when the tutor first explained it */
  met: number;
  /** their own message on it, when there is one */
  words?: string;
  asked: number; right: number; typed: number; last: 'right' | 'partial' | 'wrong' | 'dontknow' | null;
  /** when they last answered a question on it */
  lastAt?: number;
  /** after a miss: the choice they picked, and the idea it mixed this one up with */
  picked?: string; mixed?: string;
  /** whether its next check has come round */
  due?: boolean;
  /** listed because an idea of this line builds on it */
  needed?: boolean;
};
export type Attempt = {at: number; idea: string; stem: string; result: 'right' | 'partial' | 'wrong' | 'dontknow'; said?: string; form: 'tap' | 'words'; self?: boolean};
export type Packet = {ideas: PacketIdea[]; attempts: Attempt[]; wrong: {idea: string; text: string}[]; quiet: string[]; mode?: 'on' | 'fewer' | 'off';
  /** in a channel: the line's ideas and their things, each with the mark he sees (practice.ts lineLines) */
  line?: LineIdea[]};

export const PACKET_MAX = {ideas: 8, needed: 4, attempts: 5, wrong: 3, back: 3} as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (t: number) => { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const flat = (s: string, max: number) => { const t = s.replace(/\s+/g, ' ').replace(/["“”]/g, '\'').trim().replace(/\.$/, ''); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** One idea as one line, in the one state it is in. */
export function ideaLine(i: PacketIdea): string {
  const name = flat(i.name, 80), also = i.needed ? ' (an idea of this line builds on it)' : '';
  if (i.asked > 0 && (i.last === 'wrong' || i.last === 'dontknow')) {
    const how = i.last === 'dontknow' ? 'said they did not know' : 'missed';
    return `- ${name}${also}: asked ${day(i.lastAt ?? i.met)}, ${how}.${i.picked ? ` They picked: "${flat(i.picked, 140)}".` : ''}${i.mixed ? ` Mixed up with ${flat(i.mixed, 60)}.` : ''}`;
  }
  if (i.asked > 0 && i.right > 0) return `- ${name}${also}: asked ${times(i.asked)}, right ${times(i.right)}, last ${day(i.lastAt ?? i.met)}${i.typed ? `, ${times(i.typed)} in their own words` : ', by choosing an answer only'}`;
  if (i.words) return `- ${name}${also}, in their words: "${flat(i.words, 160)}"`;
  return `- ${name}${also}: you explained it on ${day(i.met)}. They have not used it.`;
}

const RESULT = {right: 'right', partial: 'partly right', wrong: 'missed', dontknow: 'did not know'} as const;

/** The packet as the lines the tutor reads, or '' when there is nothing to say. */
export function packetLines(p: Packet): string {
  const own = p.ideas.filter(i => !i.needed).slice(0, PACKET_MAX.ideas), needed = p.ideas.filter(i => i.needed).slice(0, PACKET_MAX.needed);
  const back = [...own, ...needed].filter(i => i.due).slice(0, PACKET_MAX.back);
  const parts = [
    p.line?.length ? lineLines(p.line) : '',
    own.length + needed.length ? `The ideas this line or their message touches, and where each stands with them (never asked is not the same as right or wrong):\n${[...own, ...needed].map(ideaLine).join('\n')}` : '',
    p.attempts.length ? `Their last check answers on this map, newest first (the app asked and graded these, you did not see them):\n${p.attempts.slice(0, PACKET_MAX.attempts).map(a =>
      `- ${day(a.at)}, on ${flat(a.idea, 60)}: "${flat(a.stem, 90)}" ${a.self ? 'counted right at their own call' : RESULT[a.result]}${a.said ? `. They ${a.form === 'tap' ? 'picked' : 'wrote'}: "${flat(a.said, 120)}"` : ''}`).join('\n')}` : '',
    p.wrong.length ? `Wrong pictures still open:\n${p.wrong.slice(0, PACKET_MAX.wrong).map(w => `- ${flat(w.idea, 60)}: ${flat(w.text, 200)}`).join('\n')}` : '',
    back.length ? `Coming back here (due for a check; use one in passing if the answer leans on it, never as a round of questions): ${back.map(i => flat(i.name, 60)).join('; ')}` : '',
    p.mode === 'off' ? 'They turned suggestions off: offer no exercises, checks or reviews unless they ask.'
      : p.quiet.length ? `Suggestions they keep declining, so do not make them: ${p.quiet.join(', ')}.` : '',
  ].filter(Boolean);
  return parts.join('\n\n');
}
