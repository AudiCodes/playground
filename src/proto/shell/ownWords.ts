// The first thing the learner said in a thread in their own words: what a whiteboard or a chat is named from.
// Not theirs: a message the app wrote for the tutor (quiet), a slash command, and the bubble that only labels a press
// ("/test", "I'll try", the choice of an offer), which is always followed at once by the app's quiet message.
// Theirs: a message they typed, and an answer they typed to a question of the tutor's (the topic asked for by /map).
import {ADD_LINKS} from './asks';

type Row = {who: 'me' | 'ai'; text: string; quiet?: boolean; asked?: {asks: {id: string}[]; answers: ({id: string; picked: string[]; other?: string} | {id: string; skipped: true})[]}};

export function ownWords(msgs: Row[]): string | null {
  for (const [i, m] of msgs.entries()) {
    const typed = m.asked?.answers.flatMap(a => ('other' in a && a.other?.trim() ? [a.other.trim()] : []))[0];
    if (typed) return typed;
    const next = msgs[i + 1];
    if (m.who === 'me' && m.text && !m.quiet && !/^\/[a-z-]+( .*)?$/.test(m.text) && !(next?.who === 'me' && next.quiet)) return hostsOf(m.text.startsWith(ADD_LINKS) ? m.text.slice(ADD_LINKS.length) : m.text) ?? m.text;
  }
  return null;
}

/** Two or more links and nothing else: where they are from ("arxiv.org, youtube.com"), which reads as a name. */
function hostsOf(text: string): string | null {
  const parts = text.trim().split(/\s+/);
  if (parts.length < 2 || !parts.every(p => /^https?:\/\/\S+$/.test(p))) return null;
  const hosts = parts.flatMap(p => { try { return [new URL(p).hostname.replace(/^www\./, '')]; } catch { return []; } });
  return hosts.length === parts.length ? [...new Set(hosts)].join(', ') : null;
}
