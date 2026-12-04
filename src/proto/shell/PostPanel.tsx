// A post on X the learner handed in, as a panel: its author and its words with a link out. x.com shows a post to no one
// inside another page, so what is drawn is what X's public embed gave the backend (convex/http.ts /handin): the words
// only. The post is kept on the pane; a panel opened with only its address reads it once.
import {useEffect, useState} from 'react';
import {useAuthToken} from '@convex-dev/auth/react';
import {ArrowTopRightOnSquareIcon} from '@heroicons/react/24/outline';
import {handInTitle, type HandIn, type Post} from '../../../convex/ai/handIn';
import {linkOf, type Link} from './links';
import './post.css';

const SITE = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)
  ?? (import.meta.env.VITE_CONVEX_URL as string).replace(/\.cloud$/, '.site').replace(/:3210$/, ':3211');

/** What the backend could read of a link. When it does not answer in time the link comes back alone: opened, unread. */
export async function readHandIn(token: string | null, link: Link): Promise<HandIn> {
  try {
    const r = await fetch(`${SITE}/handin`, {method: 'POST', signal: AbortSignal.timeout(12_000), headers: {'Content-Type': 'application/json', ...(token && {Authorization: `Bearer ${token}`})}, body: JSON.stringify({url: link.url})});
    const j = r.ok ? await r.json() as HandIn : null;
    return j?.link?.url === link.url ? j : {link};
  } catch { return {link}; }
}

export function PostPanel({src, post, set}: {src?: string; post?: Post; set: (p: {post: Post; title: string}) => void}) {
  const token = useAuthToken();
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    const link = !post && src ? linkOf(src) : null;
    if (!link || !token) return;  // (asked once the sign-in is known: without it the backend refuses, which is not "X would not hand it over")
    let on = true;
    void readHandIn(token, link).then(h => { if (!on) return; if (h.post) set({post: h.post, title: handInTitle(h)}); else setUnread(true); });
    return () => { on = false; };
  }, [src, !post, token]);
  const out = src && <a className="p-post-out" href={src} target="_blank" rel="noreferrer noopener">Open on X<ArrowTopRightOnSquareIcon aria-hidden="true" /></a>;
  if (!post) return (
    <div className="p-post">
      <p className="p-muted" role="status">{unread || !src ? 'This post could not be read here: X did not hand over its words. Open it on X, then paste its text into the chat.' : 'Reading the post…'}</p>
      {out}
    </div>
  );
  return (
    <article className="p-post" aria-label={`Post on X by ${post.by}`}>
      <header className="p-post-head"><strong>{post.by}</strong>{post.handle && <span>@{post.handle}</span>}{post.date && <span>{post.date}</span>}</header>
      <p className="p-post-text">{post.text}</p>
      <footer className="p-post-foot">{out}<span>The words only, as X's public embed gives them. Pictures, the thread and replies are not shown.</span></footer>
    </article>
  );
}
