import {useId, useState, type FormEvent, type ReactNode} from 'react';

export type AuthMode = 'signUp' | 'signIn';
export type AuthPageProps = {
  onSubmit: (v: {email: string; password: string; mode: AuthMode}) => void;
  error?: string | null;
  busy?: boolean;
  /** Shows the Google button. True only when the Google provider is configured. */
  googleEnabled?: boolean;
  onGoogle?: () => void;
  /** "Continue with email" sends a sign-in link. Without it, the email goes on to a password. */
  magicLinkEnabled?: boolean;
  onMagicLink?: (email: string) => void;
  /** The link went out: the page says so instead of showing the form. */
  linkSentTo?: string | null;
  initialMode?: AuthMode;
  /** Shown under the form (the local build's "sign in with a code"). */
  extra?: ReactNode;
};

export function AuthPage({onSubmit, error, busy, googleEnabled, onGoogle, magicLinkEnabled, onMagicLink, linkSentTo, initialMode = 'signUp', extra}: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [withPassword, setWithPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const id = useId();
  const up = mode === 'signUp';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !email.trim()) return;
    if (withPassword) { if (password) onSubmit({email: email.trim(), password, mode}); return; }
    if (magicLinkEnabled) onMagicLink?.(email.trim()); else setWithPassword(true);
  };

  return (
    <main className="u-auth">
      <section className="u-auth-side">
        <p className="u-auth-brand">Playground</p>
        <div className="u-auth-body">
          <h1 className="u-auth-title">Learn anything, one whiteboard at a time</h1>
          <p className="u-auth-sub">Read the papers and watch the videos of any field, with a tutor beside you. Hop on when you're motivated.</p>
          {linkSentTo ? <p className="u-auth-sent" role="status">Check {linkSentTo} for a sign-in link.</p> :
          <form className="u-auth-form" onSubmit={submit} noValidate>
            {googleEnabled && <>
              <button type="button" className="p-btn u-btn-lg" onClick={onGoogle} disabled={busy}>
                <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
                  <path fill="#4285F4" d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5z" />
                  <path fill="#34A853" d="M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.5-1.8.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8H.9v2.3A9 9 0 0 0 9 18z" />
                  <path fill="#FBBC05" d="M3.9 10.7a5.4 5.4 0 0 1 0-3.4V5H.9a9 9 0 0 0 0 8l3-2.3z" />
                  <path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.4 1.4l2.6-2.6A9 9 0 0 0 .9 5l3 2.3C4.6 5.2 6.6 3.6 9 3.6z" />
                </svg>
                Continue with Google
              </button>
              <div className="u-or" role="separator"><span>or</span></div>
            </>}
            <input id={`${id}-email`} className="u-input" type="email" autoComplete="email" required value={email}
              placeholder="Enter your email" aria-label="Email"
              onChange={e => setEmail(e.target.value)} aria-invalid={!!error || undefined} />
            {withPassword && <>
              <input id={`${id}-pw`} className="u-input" type="password" required minLength={8} autoFocus
                placeholder={up ? 'Choose a password, 8 or more characters' : 'Password'} aria-label="Password"
                autoComplete={up ? 'new-password' : 'current-password'} value={password}
                onChange={e => setPassword(e.target.value)} aria-invalid={!!error || undefined} />
            </>}
            {error && <p className="u-error" role="alert">{error}</p>}
            <button type="submit" className="p-btn p-btn-primary u-btn-lg" disabled={busy || !email || (withPassword && !password)}>
              {!withPassword ? (busy ? 'Sending link…' : 'Continue with email')
                : busy ? (up ? 'Creating account…' : 'Signing in…') : up ? 'Create account' : 'Sign in'}
            </button>
            {withPassword
              ? <p className="u-auth-alt">{up ? 'Already have an account?' : 'New here?'}{' '}
                  <button type="button" className="u-link" onClick={() => setMode(up ? 'signIn' : 'signUp')}>{up ? 'Sign in' : 'Create an account'}</button>
                </p>
              : <button type="button" className="u-link u-auth-alt" onClick={() => setWithPassword(true)}>Use a password instead</button>}
          </form>}
          {extra}
          <p className="u-auth-legal">By continuing, you agree to how we handle your data in our <a href="/privacy.html">Privacy policy</a>. <a href="/about.html">About Playground</a></p>
        </div>
      </section>
      <figure className="u-auth-shot" aria-hidden="true">
        <img className="u-auth-img u-auth-img-dark" src="/signin/board-dark.jpg" alt="" />
        <img className="u-auth-img u-auth-img-light" src="/signin/board-light.jpg" alt="" />
      </figure>
    </main>
  );
}
