// Dev-only harness: /drill-harness.html?email=<test account>&pw=<password>&theme=light|dark
// Signs in (creating the account on first run), then mounts the drill on the subject imported as world-models.
import '../proto/shell/proto.css';
import '../ui/ui.css';
import {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useAuthActions} from '@convex-dev/auth/react';
import {useConvexAuth, useQuery} from 'convex/react';
import {api} from '../../convex/_generated/api';
import {convex, ConvexClientProvider} from '../lib/convex';
import {Dictate} from '../ui/Dictate';
import {Drill} from './Drill';

const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') ?? 'dark';
const calls: unknown[] = [];
// the page's own client, so a check can run queries and mutations as the signed-in test user
Object.assign(window, {drillCalls: calls, convex, api});

function Harness() {
  const {isAuthenticated, isLoading} = useConvexAuth();
  const {signIn} = useAuthActions();
  const [err, setErr] = useState('');
  useEffect(() => {
    if (isLoading || isAuthenticated) return;
    const creds = {email: q.get('email') ?? '', password: q.get('pw') ?? ''};
    signIn('password', {...creds, flow: 'signIn'}).catch(() => signIn('password', {...creds, flow: 'signUp'})).catch(e => setErr(String(e)));
  }, [isLoading, isAuthenticated]);
  const subjects = useQuery(api.subjects.list, isAuthenticated ? {} : 'skip');
  if (err) return <p>{err}</p>;
  if (!subjects) return <p className="p-muted">Signing in…</p>;
  const s = subjects.find(x => x.plan?.source?.slug === (q.get('slug') ?? 'world-models'));
  if (!s) return <p>No world-models subject on this account. Import it first.</p>;
  return (
    <Drill subjectId={s._id}
      onWorkItThrough={(taskId, item) => { calls.push({workItThrough: taskId, item}); console.log('[drill] workItThrough', taskId, item); }}
      onMakeBoard={taskId => { calls.push({makeBoard: taskId}); console.log('[drill] makeBoard', taskId); }}
      dictate={target => <Dictate target={target} />} />
  );
}

createRoot(document.getElementById('root')!).render(<ConvexClientProvider><Harness /></ConvexClientProvider>);
