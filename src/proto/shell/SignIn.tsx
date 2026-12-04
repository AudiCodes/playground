import {useEffect, useRef, useState} from 'react';
import {useQuery} from 'convex/react';
import {useAuthActions} from '@convex-dev/auth/react';
import {api} from '../../../convex/_generated/api';
import {AuthPage} from '../../onboarding';
import {track} from '../../lib/analytics';
import {convex} from '../../lib/convex';
import {comeBack, desk, stayingOut, typedCode} from '../../desktop/autoSignIn';

// a sign-in that never answers (seen in prod: no call reached the server) must not hold the button forever
const TIMEOUT_MS = 20_000;
class TimedOut extends Error {}
function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => {
    console.error(`${what} got no answer in ${TIMEOUT_MS / 1000}s`, convex.connectionState());
    track('signin_timeout', {what, ...convex.connectionState()});
    no(new TimedOut());
  }, TIMEOUT_MS); })]).finally(() => clearTimeout(t));
}
const NO_ANSWER = 'The server did not answer. Check your connection and try again.';

export function SignIn() {
  const {signIn} = useAuthActions();
  const enabled = useQuery(api.auth.providers);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  useEffect(() => {
    if (!import.meta.env.DEV || !sessionStorage.getItem('pg.dev.fresh')) return;
    sessionStorage.removeItem('pg.dev.fresh');
    const id = Date.now().toString(36);
    signIn('password', {email: `dev-${id}@playground.test`, password: `dev-${id}-${crypto.randomUUID()}`, flow: 'signUp'}).catch(e => setErr(String(e)));
  }, []);
  // local dev build only (convex/localSignIn.ts). Inside the desktop app the shell hands over a one-time code and this
  // signs in with no form; anywhere on this Mac a code from `npm run local:signin-code` can be typed in.
  const [auto, setAuto] = useState<'idle' | 'working' | {error: string}>(() => (desk() && !stayingOut() ? 'working' : 'idle'));
  const [code, setCode] = useState('');
  const again = useRef<ReturnType<typeof setTimeout>>(undefined);
  const withCode = async (c: string) => { if (!(await withTimeout(signIn('local-code', {code: c}), 'local code')).signingIn) throw new Error('code not accepted'); };  // a refused code resolves without signing in
  const selfSignIn = async () => {
    const d = desk();
    if (!d) return;
    clearTimeout(again.current);
    setAuto('working');
    const got = await d.signinCode().catch(() => ({error: 'The app did not answer.'} as {code?: string; none?: boolean; error?: string; retry?: boolean}));
    if (got.code) { try { return await withCode(got.code); } catch { return setAuto({error: 'The local backend did not accept the sign-in. Try again.'}); } }
    if (got.none) return setAuto('idle');
    setAuto({error: got.error ?? 'Could not sign you in.'});
    if (got.retry) again.current = setTimeout(selfSignIn, 20_000);  // the backend may still be starting
  };
  useEffect(() => { if (auto === 'working') void selfSignIn(); return () => clearTimeout(again.current); }, []);
  if (auto === 'working') return <div className="p-app p-onb-shell"><p className="pg-signing" role="status">Signing you in…</p></div>;
  const local = import.meta.env.DEV && (enabled?.localCode || desk()) && (
    <div className="pg-local-signin">
      {typeof auto === 'object' && <p className="u-error" role="alert">{auto.error}</p>}
      {desk() && (stayingOut() || typeof auto === 'object') && <button type="button" className="p-btn u-btn-lg" onClick={() => { comeBack(); void selfSignIn(); }}>Sign back in</button>}
      {enabled?.localCode && <form className="pg-local-code" onSubmit={async e => {
        e.preventDefault();
        const c = typedCode(code);
        if (!c || busy) return;
        setErr(null); setBusy(true);
        try { await withCode(c); } catch (x) { setErr(x instanceof TimedOut ? NO_ANSWER : 'That code did not work. Codes last a few minutes and work once: make a new one.'); }
        setBusy(false);
      }}>
        <label className="u-label" htmlFor="pg-local-code">Sign in with a code from this Mac</label>
        <div className="pg-local-code-row">
          <input id="pg-local-code" className="u-input" value={code} onChange={e => setCode(e.target.value)} placeholder="XXXXX-XXXXX" autoComplete="off" spellCheck={false} autoCapitalize="characters" maxLength={14} aria-describedby="pg-local-code-hint" />
          <button type="submit" className="p-btn" disabled={busy || !typedCode(code)}>Sign in</button>
        </div>
        <p id="pg-local-code-hint" className="u-auth-alt">In a terminal: <code>cd ~/playground && npm run local:signin-code</code></p>
      </form>}
    </div>
  );
  return (
    <div className="p-app p-onb-shell">
      <AuthPage busy={busy} error={err} linkSentTo={sentTo} extra={local || undefined}
        googleEnabled={enabled?.google} onGoogle={() => { setBusy(true); signIn('google').catch(() => { setErr('Could not reach Google. Try again.'); setBusy(false); }); }}
        magicLinkEnabled={enabled?.magicLink} onMagicLink={async email => {
          setErr(null); setBusy(true);
          try { await withTimeout(signIn('resend', {email}), 'magic link'); setSentTo(email); } catch (e) { setErr(e instanceof TimedOut ? NO_ANSWER : 'Could not send the link. Check the email.'); }
          setBusy(false);
        }}
        onSubmit={async ({email, password, mode}) => {
          setErr(null); setBusy(true);
          try {
            await withTimeout(signIn('password', {email, password, flow: mode}), `password ${mode}`);
            if (mode === 'signUp') track('signup');
          } catch (e) {
            console.error(`password ${mode} failed`, e);
            setErr(e instanceof TimedOut ? NO_ANSWER : mode === 'signUp' ? 'Could not create the account. The password needs 8 or more characters, or the email is taken.' : 'Wrong email or password.');
          }
          setBusy(false);
        }} />
    </div>
  );
}
