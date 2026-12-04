// A plan carried in a link: <site>/#plan=<base64url of JSON {title, md}>. The part after # never reaches a server.
// Opening it makes a whiteboard and offers the plan as its Context note. scripts/plan-link.mjs writes these links.
export type PlanLink = {title: string; md: string; session?: string};  // session: a Claude Code session id the board should continue (local only)
export const PLAN_MAX = 6000;  // the Context note's cap (convex/ai/boardContext.ts)
export const PLAN_KEY = 'pg.plan';

export const titleOf = (md: string) => {
  const line = md.split('\n').map(l => l.trim()).find(Boolean) ?? '';
  const t = line.replace(/^#+\s*/, '').replace(/[*_`]/g, '').trim() || 'Plan';
  return t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t;
};

export function encodePlan(p: PlanLink) {
  const bytes = new TextEncoder().encode(JSON.stringify({title: p.title, md: p.md, ...(p.session && {session: p.session})}));
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodePlan(hash: string): PlanLink | null {
  const raw = /^#?plan=([A-Za-z0-9_-]+)$/.exec(hash)?.[1];
  if (!raw) return null;
  try {
    const bin = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))) as Partial<PlanLink>;
    const md = typeof p.md === 'string' ? p.md.replace(/\r\n/g, '\n').trim().slice(0, PLAN_MAX) : '';
    if (!md) return null;
    const session = typeof p.session === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(p.session) ? p.session : undefined;
    return {title: typeof p.title === 'string' && p.title.trim() ? titleOf(p.title) : titleOf(md), md, ...(session && {session})};
  } catch { return null; }
}
