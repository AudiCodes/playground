// A YouTube video played inside a tutor's answer (the session's show_video tool; shownImages.ts). It waits as its poster
// with a play button, so nothing loads from YouTube until it is asked for; a press swaps in the player, already playing.
import {useState} from 'react';
import {PlayIcon, RectangleGroupIcon} from '@heroicons/react/24/solid';
import type {ClipRow} from '../../../convex/ai/shownImages';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Clip({row, onPanel}: {row: ClipRow; onPanel?: (p: {kind: 'video'; src: string; title: string; at?: number}) => void}) {
  const [playing, setPlaying] = useState(false);
  const note = [row.secs ? clock(row.secs) : null, row.start ? `from ${clock(row.start)}` : null].filter(Boolean).join(', ');
  return (
    <figure className="p-clip">
      <div className="p-clip-frame">
        {playing
          ? <iframe src={`https://www.youtube-nocookie.com/embed/${row.clip}?autoplay=1${row.start ? `&start=${row.start}` : ''}`} title={row.title}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
          : <button type="button" className="p-clip-play" aria-label={`Play video: ${row.title}`} onClick={() => setPlaying(true)}>
              <img src={`https://i.ytimg.com/vi/${row.clip}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
              <span className="p-clip-go" aria-hidden="true"><PlayIcon /></span>
            </button>}
      </div>
      <figcaption className="p-clip-cap">
        <span className="p-clip-title p-trunc">{row.title}</span>
        {note && <span className="p-clip-note">{note}</span>}
        {onPanel && <button type="button" className="p-icon-btn" aria-label="Open this video as a panel" data-tip="Open as a panel"
          onClick={() => onPanel({kind: 'video', src: row.clip, title: row.title, ...(row.start && {at: row.start})})}><RectangleGroupIcon /></button>}
      </figcaption>
    </figure>
  );
}
