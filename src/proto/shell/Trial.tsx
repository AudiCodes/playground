import {useEffect, useState} from 'react';
import {Popup} from '../../ui/Popup';
import {onTrial, startOpenRouterSignIn, useKeys} from '../../lib/keys';
import {OUT_OF_CREDIT, type TrialEnd} from '../../lib/trial';

// Sidebar, above the account row: shown while calls run on the free trial's key
export function TrialPill({onAddKey}: {onAddKey: () => void}) {
  if (!onTrial(useKeys())) return null;
  return <div className="pg-trial"><span className="pg-trial-pill">Free trial</span><button type="button" className="u-link" onClick={onAddKey}>Use my own API key</button></div>;
}

export function OutOfCredit({onAddKey}: {onAddKey: () => void}) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState<TrialEnd>('used');  // kept after close, so the title holds through the exit animation
  useEffect(() => {
    const on = (e: Event) => { setWhy((e as CustomEvent<TrialEnd>).detail); setOpen(true); };
    addEventListener(OUT_OF_CREDIT, on); return () => removeEventListener(OUT_OF_CREDIT, on);
  }, []);
  return <Popup open={open} onClose={() => setOpen(false)} title={why === 'ended' ? 'Your free trial has ended' : 'Your free trial is used up'}
    actions={<>
      <button type="button" className="p-btn" onClick={() => { setOpen(false); onAddKey(); }}>Use my own API key</button>
      <button type="button" className="p-btn p-btn-primary" data-autofocus onClick={() => startOpenRouterSignIn()}>Sign in with OpenRouter</button>
    </>}>
    <p className="p-muted">Sign in with OpenRouter (a pay-as-you-go AI account) or use your own API key to keep going.</p>
  </Popup>;
}
