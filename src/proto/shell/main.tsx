import './proto.css';
import '../../ui/ui.css';
import {Component, useEffect, useRef, useState, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import {ConvexClientProvider, useUpdateProfile} from '../../lib/convex';
import {finishOpenRouterSignIn, setKeyOwner, LOCAL_CLAUDE} from '../../lib/keys';
import {initAnalytics} from '../../lib/analytics';
import {App} from './App';
import {SignIn} from './SignIn';
import {Onboarding} from './Onboarding';
import {Walkthrough, WALK_AGAIN} from './walk/Walkthrough';
import {Settings} from './Settings';
import {Cog6ToothIcon} from '@heroicons/react/24/outline';
import {entryOf, storedEntry} from '../../onboarding';
import {readTheme} from '../../lib/theme';
import {decodePlan, PLAN_KEY} from './planLink';
import {AppProblem, LastBoundary} from './Boundary';

// dev only: ?fresh wipes this browser's session and drafts, and SignIn makes a brand-new account, so onboarding can be replayed
if (import.meta.env.DEV && new URLSearchParams(location.search).has('fresh')) {
  const theme = localStorage.getItem('pg.theme');
  localStorage.clear();
  if (theme) localStorage.setItem('pg.theme', theme);
  sessionStorage.setItem('pg.dev.fresh', '1');
  sessionStorage.setItem('pg.dev.replay', '1');
  history.replaceState(null, '', location.pathname);
}
// a plan handed over in a link (#plan=...): kept through sign-in, taken off the address bar
{
  const handed = decodePlan(location.hash);
  if (handed) { sessionStorage.setItem(PLAN_KEY, JSON.stringify(handed)); history.replaceState(null, '', location.pathname + location.search); }
}
initAnalytics();
document.documentElement.dataset.theme = readTheme();
const openRouter = finishOpenRouterSignIn();

// onboarding drafts on this device belong to one account: any other account, or an unowned device from before
// per-user storage, starts clean (the server copy in profiles.drafts restores the user's own draft)
function claimDevice(userId: string) {
  setKeyOwner(userId);
  const owner = localStorage.getItem('pg.user');
  if (owner === userId) return;
  for (const k of Object.keys(localStorage)) if (/^pg\.(onb|intake)\./.test(k)) localStorage.removeItem(k);
  localStorage.setItem('pg.user', userId);
}

// about-you and the key are whole pages; after them the app opens, on a new whiteboard the first time (onboarding/entry.ts)
function Gate() {
  const me = useQuery(api.profiles.get);
  const subjects = useQuery(api.subjects.list);
  const ensure = useMutation(api.profiles.ensure);
  const update = useUpdateProfile();
  const [orErr, setOrErr] = useState<string | null>(null);
  const [orOk, setOrOk] = useState(false);
  const setTimezone = useMutation(api.memory.review.setTimezone);
  useEffect(() => { ensure().then(() => setTimezone({timezone: Intl.DateTimeFormat().resolvedOptions().timeZone})).catch(() => undefined); }, []);
  const entry = me?.profile && subjects ? entryOf(me.profile.onboarding, subjects.length > 0) : undefined;
  useEffect(() => {
    if (entry === undefined) return;
    openRouter.then(r => {
      if (typeof r === 'object') setOrErr(r.error);
      else if (r === 'signed-in') {
        setOrOk(true);
        setTimeout(() => setOrOk(false), 6000);
        if (entry === 'key') update({onboarding: storedEntry('walk')});
      }
    });
  }, [entry === undefined]);
  // an account that skipped the pages because it already had a course is marked as in, so removing that course later
  // does not send it back to them
  const unmarked = entry === 'done' && !!me?.profile && !me.profile.onboarding.done;
  useEffect(() => { if (unmarked) update({onboarding: storedEntry('done')}); }, [unmarked]);
  // this Mac's own build (the Claude subscription is the provider, so there is no key to ask for) goes straight to the
  // app. A ?fresh replay still walks the pages.
  const skip = LOCAL_CLAUDE && !sessionStorage.getItem('pg.dev.replay') && (entry === 'about' || entry === 'key');
  useEffect(() => { if (skip) update({onboarding: storedEntry('walk')}); }, [skip]);
  // Settings' "See how lessons and tests work" opens the walk-through again, over the app
  const [again, setAgain] = useState(false);
  // (only once the app is open: a press on the pages before it must not leave a replay waiting for the first box)
  const inApp = entry === 'board' || entry === 'done';
  useEffect(() => { if (!inApp) return; const on = () => setAgain(true); addEventListener(WALK_AGAIN, on); return () => removeEventListener(WALK_AGAIN, on); }, [inApp]);
  if (!me?.profile || entry === undefined || skip) return <div className="p-app" />;
  claimDevice(me.profile.userId);
  if (entry === 'about' || entry === 'key') return (
    <div className="p-app p-onb-shell">
      {orErr && <p className="p-err u-onb-banner" role="alert">{orErr}</p>}
      {orOk && <p className="u-ok u-onb-banner" role="status">Connected to OpenRouter</p>}
      <Onboarding at={entry} />
      <OnboardingSettings />
    </div>
  );
  // finished or skipped, it is never shown again: the next step is the first box
  if (entry === 'walk') return <div className="p-app"><Walkthrough onDone={() => update({onboarding: storedEntry('board')})} /></div>;
  return <>
    <App firstBoard={entry === 'board'} />
    {again && <Walkthrough replay onDone={() => setAgain(false)} />}
  </>;
}

function OnboardingSettings() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={button} type="button" className="p-btn pg-onb-settings" onClick={() => setOpen(true)}><Cog6ToothIcon aria-hidden="true" />Settings</button>
    <Settings open={open} onClose={() => setOpen(false)} trigger={button.current} />
  </>;
}

// a deleted account (or a session that ended elsewhere) fails its queries before the sign-out lands: show the sign-in page
class SignedOut extends Component<{children: ReactNode}, {gone: boolean}> {
  state = {gone: false};
  static getDerivedStateFromError(e: Error) { if (/Not signed in/.test(e.message)) return {gone: true}; throw e; }
  render() { return this.state.gone ? <SignIn /> : this.props.children; }
}

// whatever nothing nearer held (Boundary.tsx) stops here, so the window always says something
createRoot(document.getElementById('root')!).render(
  <LastBoundary what="app" fallback={() => <AppProblem />}>
  <ConvexClientProvider>
    <AuthLoading><div className="p-app" /></AuthLoading>
    <Unauthenticated><SignIn /></Unauthenticated>
    <Authenticated><SignedOut><Gate /></SignedOut></Authenticated>
  </ConvexClientProvider>
  </LastBoundary>,
);
