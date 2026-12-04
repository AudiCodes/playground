// The three marks of an idea (convex/memory/ideaMark.ts): an empty ring, a half disc, a full disc, in one hue. Due is a
// small gap at the top of the full disc. The shape carries the state, so it reads in greyscale.
import type {IdeaMark} from '../../../convex/memory/ideaMark';
import {MARK_NAME} from '../../../convex/memory/ideaMark';

export function IdeaMarkDot({m}: {m: IdeaMark}) {
  const name = `${MARK_NAME[m.mark]}${m.due ? ', due' : ''}`;
  return <svg className="t-mark" data-mark={m.mark} viewBox="0 0 16 16" width="14" height="14" role="img" aria-label={name}>
    <title>{name}</title>
    <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={m.due ? '33 6.3' : undefined} transform={m.due ? 'rotate(-110 8 8)' : undefined} />
    {m.mark === 'once' && <path d="M8 3.5 A4.5 4.5 0 0 0 8 12.5 Z" fill="currentColor" />}
    {m.mark === 'holding' && <circle cx="8" cy="8" r="4.5" fill="currentColor" />}
  </svg>;
}
