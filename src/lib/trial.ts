// The free trial (convex/trial.ts): a key on Aditya's account for a new user's first calls, used up at its credit limit.
import {makeFunctionReference} from 'convex/server';
import {convex} from './convex';
import {isProvider} from '../../convex/ai/models';
import {getKeys, onTrial, setTrialKey} from './keys';

const status = makeFunctionReference<'query', Record<string, never>, {available: boolean; claimed: boolean}>('trial:status');
const claim = makeFunctionReference<'action', Record<string, never>, {key: string; provider: string; model: string}>('trial:claim');

// false when the deployment has no trial to give, including one without convex/trial.ts
export const trialAvailable = () => convex.query(status, {}).then(s => s.available, () => false);

export async function claimTrial() {
  const t = await convex.action(claim, {});
  if (!isProvider(t.provider)) throw new Error(`The trial came back for an unknown provider: ${t.provider}`);
  setTrialKey({provider: t.provider, key: t.key, model: t.model});
}

// On the trial key, an AI call that fails for lack of credit (HTTP 402 or a stream line with code key_out_of_credit) or
// because OpenRouter rejected the key (code key_rejected: a revoked or expired trial; a signed-out 401 has no code)
// opens the trial dialog. A user's own key keeps the server's message.
export type TrialEnd = 'used' | 'ended';
export const OUT_OF_CREDIT = 'pg:out-of-credit';
const WHY: Record<TrialEnd, string> = {used: 'Your free trial is used up. Turn on the tutor in Settings to keep going.', ended: 'Your free trial has ended. Turn on the tutor in Settings to keep going.'};
export function throwIfTrialOver(f: {status?: number; code?: string; error?: string}) {
  if (!onTrial(getKeys())) return;
  const why: TrialEnd | null = f.status === 402 || f.code === 'key_out_of_credit' ? 'used'
    : f.code === 'key_rejected' ? 'ended' : null;
  if (!why) return;
  dispatchEvent(new CustomEvent<TrialEnd>(OUT_OF_CREDIT, {detail: why}));
  throw new Error(WHY[why]);
}
export async function throwIfOutOfCredit(r: Response) {
  if (r.ok) return;
  const d = await r.clone().json().catch(() => null) as {code?: string; error?: string} | null;
  throwIfTrialOver({status: r.status, ...d});
}
