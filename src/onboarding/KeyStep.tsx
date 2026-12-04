import {useId, useState, type FormEvent} from 'react';

export type Provider = 'openrouter' | 'anthropic' | 'openai';
const PROVIDERS: {value: Provider; label: string; hint: string}[] = [
  {value: 'openrouter', label: 'OpenRouter', hint: 'sk-or-…'},
  {value: 'anthropic', label: 'Anthropic', hint: 'sk-ant-…'},
  {value: 'openai', label: 'OpenAI', hint: 'sk-…'},
];

export type KeyStepProps = {
  onSaveKey: (v: {provider: Provider; key: string}) => void;
  onOpenRouter: () => void;
  onSkip: () => void;
  busy?: boolean;
  error?: string | null;
  /** A key already in this browser: offered as the way on, so the step never looks empty. */
  saved?: {label: string; last4: string; use: () => void};
};

export function KeyStep({onSaveKey, onOpenRouter, onSkip, busy, error, saved}: KeyStepProps) {
  const [provider, setProvider] = useState<Provider>('openrouter');
  const [key, setKey] = useState('');
  const [own, setOwn] = useState(false);  // the paste form stays folded until asked for: most learners sign in instead
  const id = useId();
  const submit = (e: FormEvent) => { e.preventDefault(); if (key.trim() && !busy) onSaveKey({provider, key: key.trim()}); };

  return (
    <main className="u-onb">
      <div className="u-onb-head">
        <h1>Turn on the tutor</h1>
        <p className="p-muted">Sign in with OpenRouter, a pay-as-you-go AI account. Nothing is saved on our side.</p>
      </div>
      <form className="u-card u-stack" onSubmit={submit}>
        {saved && <>
          <p className="u-hint" role="status">Saved in this browser: {saved.label} API key ending {saved.last4}</p>
          <button type="button" className="p-btn p-btn-primary u-btn-lg" onClick={saved.use} disabled={busy}>Continue with this API key</button>
          <div className="u-or" role="separator"><span>or use another</span></div>
        </>}
        <button type="button" className={`p-btn u-btn-lg${saved ? '' : ' p-btn-primary'}`} onClick={onOpenRouter} disabled={busy}>Sign in with OpenRouter</button>
        {!own && !error && <button type="button" className="u-link" onClick={() => setOwn(true)}>I have my own API key</button>}
        {(own || !!error) && <>
        <div className="u-or" role="separator"><span>or paste an API key</span></div>
        <div className="u-field">
          <label htmlFor={`${id}-p`}>Provider</label>
          <select id={`${id}-p`} className="u-input u-select" value={provider} onChange={e => setProvider(e.target.value as Provider)}>
            {PROVIDERS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
        <div className="u-field">
          <label htmlFor={`${id}-k`}>API key</label>
          <input id={`${id}-k`} className="u-input u-mono" type="password" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            placeholder={PROVIDERS.find(p => p.value === provider)!.hint} value={key} onChange={e => setKey(e.target.value)}
            aria-invalid={!!error || undefined} />
        </div>
        {error && <p className="u-error" role="alert">{error}</p>}
        <button type="submit" className="p-btn u-btn-lg" disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Use this API key'}</button>
        </>}
      </form>
      <div className="u-onb-foot u-skip">
        <button type="button" className="u-link" onClick={onSkip}>Skip for now</button>
        <p className="u-hint">The tutor needs this to answer. You can turn it on later in Settings.</p>
      </div>
    </main>
  );
}
