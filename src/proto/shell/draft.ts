// When a whiteboard counts as used. Until then it is a draft: it has no row in any list, and leaving it removes it.
// Pure, and run on both sides: the server answers it from what is stored (convex/whiteboards.ts), never from a title or
// a time, because a title is named by the first question and the times of older rows moved when a panel was only opened.

import {HOME} from './browse';

/** The row's own facts. made: the tests, videos and gathered sources that hang off it. */
export type BoardFacts = {
  named?: boolean; archived?: boolean; tier?: string; groupId?: unknown; purpose?: string; subjectId?: unknown;
  contextMd?: string; claudeSession?: unknown; plan?: unknown; extractedAt?: number; made?: number;
};
export type PanelFacts = {type: string; state: unknown};

/** Used: the learner did something on it that is worth keeping. Any one of these is enough.
 *  - a message is stored in any chat on it
 *  - a panel holds something (holds, below)
 *  - it was renamed by hand, archived, pinned or finished, merged into a group, or it belongs to a test (it sits inside one, its
 *    chat makes one, or one was made from it)
 *  - it has a Context note or a Claude Code session, a plan, a video the tutor made, or ideas saved from it
 *  Opening the tile picker, picking a tile, an empty chat, an empty reader, an empty sketch, an empty code panel and a
 *  browser on its start page are none of these. */
export function used(board: BoardFacts, panels: readonly PanelFacts[], messages: number): boolean {
  if (board.named || board.archived || board.tier || board.groupId || board.purpose || board.subjectId) return true;
  if (board.contextMd?.trim() || board.claudeSession || board.plan || (board.extractedAt ?? 0) > 0 || (board.made ?? 0) > 0) return true;
  return messages > 0 || panels.some(p => holds(p));
}

// what a panel's state carries that is not content: where it sits, how it is looked at, and what the server keeps beside it
const INERT = new Set(['key', 'view', 'effort', 'under', 'tab', 'live', 'read', 'at', 'inkAt', 'panelId']);

const nothing = (v: unknown) => v === undefined || v === null || v === '' || v === false || v === 0
  || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' && Object.keys(v as object).length === 0);

const home = new URL(HOME);
/** The browser panel's start page, whatever the site added to its address on the way in. */
function isStart(src: unknown): boolean {
  if (nothing(src)) return true;
  if (typeof src !== 'string') return false;
  try { const u = new URL(src); return u.origin === home.origin && u.pathname === '/'; } catch { return false; }
}

/** Whether a panel holds something. A sketch with nothing on it stores no scene at all (sketchScene.ts savedPane), so a
 *  stored scene always counts, one with no element in it too: that is a pasted picture still on its way to file storage.
 *  Every field of its state counts unless it is known to be nothing, so a field added
 *  later makes a whiteboard used until this file says otherwise: the mistake that is safe to make. */
export function holds({type, state}: PanelFacts): boolean {
  if (!state || typeof state !== 'object') return false;
  const s = state as Record<string, unknown>;
  const tabs = Array.isArray(s.tabs) ? s.tabs as {src?: unknown}[] : null;
  const atStart = type === 'web' && isStart(s.src) && (tabs ?? []).every(t => isStart(t?.src)) && (tabs !== null || nothing(s.tabs));
  return Object.entries(s).some(([k, v]) => {
    if (INERT.has(k) || nothing(v)) return false;
    if (atStart && (k === 'src' || k === 'title' || k === 'tabs')) return false;  // the start page's own address and name
    return true;
  });
}
