// The one AI call the drill makes: POST {site}/drill/grade, signed in, paying with the key in this browser.
import {credsFor} from '../lib/keys';
import {throwIfOutOfCredit} from '../lib/trial';

const SITE = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)
  ?? (import.meta.env.VITE_CONVEX_URL as string).replace(/\.cloud$/, '.site').replace(/:3210$/, ':3211');

export type Graded = {points: {point: string; hit: boolean}[]; wrong: string};

export async function gradeText(token: string | null, body: {taskId: string; item: string; answer: string}): Promise<Graded> {
  const c = credsFor();
  if (!c) throw new Error('Turn on the tutor in Settings to get answers graded.');
  const r = await fetch(`${SITE}/drill/grade`, {
    method: 'POST', body: JSON.stringify(body),
    headers: {'Content-Type': 'application/json', ...(token && {Authorization: `Bearer ${token}`}), 'x-pg-provider': c.provider, 'x-pg-key': c.key, 'x-pg-model': c.chosen ? c.model : ''},
  }).catch(() => { throw new Error('Grading is not answering. Check your connection.'); });
  await throwIfOutOfCredit(r);
  const out = await r.json().catch(() => null) as (Graded & {error?: string}) | null;
  if (!r.ok || !out) throw new Error(out?.error ?? 'Grading failed. Try again.');
  return out;
}
