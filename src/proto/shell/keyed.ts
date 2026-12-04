// Calls to Convex HTTP routes that need the user's key (builds, memory). The key rides in x-pg-* headers for that call only.
import {credsFor, getKeys, type ProviderId} from '../../lib/keys';
import {BUILD_MODEL} from '../../../build/types';
import {NoKeyError} from '../../lib/ai';
import {throwIfOutOfCredit} from '../../lib/trial';

export const SITE = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)
  ?? (import.meta.env.VITE_CONVEX_URL as string).replace(/\.cloud$/, '.site').replace(/:3210$/, ':3211');

export async function keyed<T>(token: string | null, path: string, body: unknown, choice?: {provider?: ProviderId; model?: string}): Promise<T> {
  const c = credsFor(choice);
  if (!c) throw new NoKeyError();
  const r = await fetch(`${SITE}${path}`, {
    method: 'POST', body: JSON.stringify(body),
    headers: {'Content-Type': 'application/json', ...(token && {Authorization: `Bearer ${token}`}), 'x-pg-provider': c.provider, 'x-pg-key': c.key, 'x-pg-model': c.chosen ? c.model : ''},
  }).catch(() => { throw new Error('The server is not answering. Check your connection.'); });
  await throwIfOutOfCredit(r);
  const d = await r.json().catch(() => null) as (T & {error?: string}) | null;
  if (!r.ok || !d) throw new Error(d?.error ?? `The server said ${r.status}.`);
  return d;
}

// the model a build runs on: the user's pick, else the provider's cheap build default
export function buildModel(provider: ProviderId) {
  return getKeys().models[provider] ?? BUILD_MODEL[provider].id;
}
export const buildChoice = () => { const p = getKeys().provider; return p ? {model: buildModel(p)} : undefined; };

// a stronger model than the one that failed: the provider's chat default, or its top model when that already failed
export function strongerModel(provider: ProviderId, failed: string, models: {id: string}[], chat: string) {
  return failed === chat ? (models.find(m => /opus|sol|astra/i.test(m.id))?.id ?? chat) : chat;
}
