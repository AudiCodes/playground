// The user's provider keys, in this browser only (localStorage pg.keys.<userId>). The server gets one per request in x-pg-* headers.
import {useSyncExternalStore} from 'react';
import {isProvider, LOCAL_KEY, LOCAL_PROVIDER, PROVIDERS, type ProviderId} from '../../convex/ai/models';

export {LOCAL_PROVIDER, PROVIDERS, PROVIDER_IDS, type ProviderId} from '../../convex/ai/models';

// This Mac only: VITE_LOCAL_CLAUDE=1 in .env.local offers the Claude subscription (local/claude-bridge.mjs) as a provider
// and picks it once per account. A hosted build never sets it, and the server refuses the provider without the bridge.
// DEV: `vite build` reads .env.local too, and a built bundle must never carry the flag to the hosted site.
export const LOCAL_CLAUDE = import.meta.env.DEV && import.meta.env.VITE_LOCAL_CLAUDE === '1';
export const offered = (id: ProviderId) => id !== LOCAL_PROVIDER || LOCAL_CLAUDE;

export type KeyStore = {
  provider: ProviderId | null;  // the one chat uses
  keys: Partial<Record<ProviderId, string>>;
  models: Partial<Record<ProviderId, string>>;  // default model per provider; the composer may override per message
  trial?: ProviderId | null;  // that provider's key is the free trial's (convex/trial.ts), not one the user brought
};

const EMPTY: KeyStore = {provider: null, keys: {}, models: {}};
const listeners = new Set<() => void>();
let cached: {raw: string | null; value: KeyStore} | null = null;
// keyed by the signed-in user, so the next account in this browser never sees or spends the last one's keys
let store: string | null = null;
let ownerKnown: () => void;
const ownerReady = new Promise<void>(r => { ownerKnown = r; });

export function setKeyOwner(userId: string) {
  if (store === `pg.keys.${userId}`) return;
  store = `pg.keys.${userId}`;
  // the shared slot from before keys were per user has no owner, so it is dropped rather than handed to whoever signs in
  localStorage.removeItem('pg.keys');
  // a ?fresh replay (main.tsx) gets no dev key, so it meets the free trial like a real new user
  if (import.meta.env.DEV && !sessionStorage.getItem('pg.dev.replay') && typeof __PG_DEV_KEY__ === 'string' && __PG_DEV_KEY__ && !read().keys.openrouter) {
    write(s => ({...s, provider: s.provider ?? 'openrouter', keys: {...s.keys, openrouter: __PG_DEV_KEY__}, models: {openrouter: PROVIDERS.openrouter.fast, ...s.models}}));
  }
  // picked once: after that the account keeps whichever provider it last chose
  if (LOCAL_CLAUDE && !sessionStorage.getItem('pg.dev.replay') && read().keys[LOCAL_PROVIDER] !== LOCAL_KEY) {
    write(s => ({...s, provider: LOCAL_PROVIDER, keys: {...s.keys, [LOCAL_PROVIDER]: LOCAL_KEY}}));
  }
  listeners.forEach(l => l());
  ownerKnown();
}

// Delete account: the keys go with it
export const forgetKeys = () => { if (store) localStorage.removeItem(store); listeners.forEach(l => l()); };

function read(): KeyStore {
  const raw = store && localStorage.getItem(store);
  if (cached?.raw !== raw) {
    let value = EMPTY;
    try { value = raw ? {...EMPTY, ...JSON.parse(raw)} : EMPTY; } catch { /* a hand-edited value; start over */ }
    cached = {raw, value};
  }
  return cached.value;
}

function write(f: (s: KeyStore) => KeyStore) {
  if (!store) throw new Error('Sign in before adding an API key.');
  localStorage.setItem(store, JSON.stringify(f(read())));
  listeners.forEach(l => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === store) l(); };
  addEventListener('storage', onStorage);
  return () => { listeners.delete(l); removeEventListener('storage', onStorage); };
};

export const getKeys = read;
export const useKeys = () => useSyncExternalStore(subscribe, read);

export const setKey = (provider: ProviderId, key: string) =>
  write(s => ({...s, provider: s.provider && s.keys[s.provider] && s.provider !== s.trial ? s.provider : provider, keys: {...s.keys, [provider]: key.trim()},
    trial: s.trial === provider ? null : s.trial}));
export const setTrialKey = ({provider, key, model}: {provider: ProviderId; key: string; model: string}) =>
  write(s => ({...s, provider, keys: {...s.keys, [provider]: key}, models: {...s.models, [provider]: model}, trial: provider}));
export const onTrial = (s: KeyStore) => !!s.trial && s.provider === s.trial;
export const removeKey = (provider: ProviderId) => write(s => {
  const {[provider]: _, ...keys} = s.keys;
  return {...s, keys, provider: s.provider === provider ? (Object.keys(keys).find(isProvider) ?? null) : s.provider, trial: s.trial === provider ? null : s.trial};
});
export const selectProvider = (provider: ProviderId) => write(s => ({...s, provider}));
/** An empty model: Playground picks again (convex/ai/models.ts pickModel). */
export const setDefaultModel = (provider: ProviderId, model: string) => write(s => { const {[provider]: _, ...rest} = s.models; return {...s, models: model ? {...rest, [provider]: model} : rest}; });

/** chosen: the person picked this model (their key's one choice in Settings, the trial's model, or this call's); else
 *  the server picks by job (convex/ai/models.ts pickModel) and `model` is only what chat would answer on. */
export type Creds = {provider: ProviderId; key: string; model: string; chosen: boolean};

// What one call uses: the active provider and its default model, unless this message picked another model.
export function credsFor(override?: {provider?: ProviderId; model?: string}): Creds | null {
  const s = read();
  const provider = override?.provider ?? s.provider;
  const key = provider && s.keys[provider];
  if (!provider || !key) return null;
  const chosen = override?.model ?? s.models[provider];
  return {provider, key, model: chosen ?? PROVIDERS[provider].chat, chosen: !!chosen};
}

// Dev only: `npm run dev` with VITE_DEV_TEST_KEY_FROM_ENV=1 prefills the OpenRouter test key per user (vite.config.ts defines it as '' otherwise).
declare const __PG_DEV_KEY__: string;

// Sign in with OpenRouter: OAuth PKCE (openrouter.ai/docs/guides/overview/auth/oauth). The key it yields is stored like a pasted one.
const PKCE = 'pg.openrouter.pkce';

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function startOpenRouterSignIn(callbackUrl = location.origin + location.pathname) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem(PKCE, JSON.stringify({verifier, state, back: location.href}));
  const q = new URLSearchParams({callback_url: callbackUrl, code_challenge: challenge, code_challenge_method: 'S256', state, key_label: 'Playground'});
  location.assign(`https://openrouter.ai/auth?${q}`);
}

// Call once on load. Returns 'none' when this page is not an OpenRouter callback.
export async function finishOpenRouterSignIn(): Promise<'none' | 'signed-in' | {error: string}> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  const saved = sessionStorage.getItem(PKCE);
  if (!code || !saved) return 'none';
  sessionStorage.removeItem(PKCE);
  let pkce: {verifier: string; state: string; back: string};
  try { pkce = JSON.parse(saved); } catch { return {error: 'The OpenRouter sign-in was interrupted. Try again.'}; }
  const {verifier, state, back} = pkce;
  history.replaceState(null, '', back);
  if (q.get('state') !== state) return {error: 'The OpenRouter sign-in did not match. Try again.'};
  const r = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code, code_verifier: verifier, code_challenge_method: 'S256'}),
  }).catch(() => null);
  const key = r?.ok ? ((await r.json().catch(() => null)) as {key?: string} | null)?.key : undefined;
  if (!key) return {error: `OpenRouter did not hand over an API key${r ? ` (${r.status})` : ''}. Try again.`};
  await ownerReady;
  setKey('openrouter', key);
  selectProvider('openrouter');
  return 'signed-in';
}
