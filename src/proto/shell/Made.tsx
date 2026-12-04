// A video the tutor made for this chat (madeVideo.ts), played as motion graphics: each beat is one spoken line and one
// picture, drawn here and timed by that line's audio. It waits on its first picture with a play button; nothing loads until
// it is in the thread. Space plays and pauses, the arrow keys step a beat, and the bar under it jumps to any beat.
import {useEffect, useRef, useState} from 'react';
import {useQuery} from 'convex/react';
import {PauseIcon, PlayIcon, ArrowPathIcon} from '@heroicons/react/24/solid';
import {api} from '../../../convex/_generated/api';
import type {MadeRow} from '../../../convex/ai/shownImages';
import {asShow, type Show} from '../../../convex/ai/madeVideo';

const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function Picture({show}: {show: Show}) {
  if (show.kind === 'title') return <div className="p-mv-title"><h3>{show.text}</h3>{show.sub && <p>{show.sub}</p>}</div>;
  if (show.kind === 'number') return <div className="p-mv-number"><strong>{show.value}</strong><span>{show.label}</span></div>;
  if (show.kind === 'versus') return (
    <div className="p-mv-versus" data-pick={show.pick}>
      {(['left', 'right'] as const).map(k => <div key={k} className="p-mv-side" data-on={show.pick === k || undefined}><b>{show[k].head}</b><span>{show[k].text}</span></div>)}
    </div>
  );
  if (show.kind === 'steps') return <ol className="p-mv-steps">{show.items.map((t, i) => <li key={i} data-on={i === show.at || undefined} data-done={i < show.at || undefined}><i>{i + 1}</i><span>{t}</span></li>)}</ol>;
  if (show.kind === 'bars') {
    const top = Math.max(...show.items.map(i => i.value)) || 1;
    return <ul className="p-mv-bars">{show.items.map((b, i) => <li key={i} style={{'--n': i} as React.CSSProperties}><span>{b.label}</span><div><i style={{'--w': b.value / top} as React.CSSProperties} /></div><b>{b.value.toLocaleString()}{show.unit ? ` ${show.unit}` : ''}</b></li>)}</ul>;
  }
  const at = show.mark ? show.text.toLowerCase().indexOf(show.mark.toLowerCase()) : -1;
  return <p className="p-mv-line">{at < 0 ? show.text : <>{show.text.slice(0, at)}<mark>{show.text.slice(at, at + show.mark!.length)}</mark>{show.text.slice(at + show.mark!.length)}</>}</p>;
}

export function Made({row}: {row: MadeRow}) {
  const clip = useQuery(api.clips.get, {id: row.made});
  const [at, setAt] = useState(0);
  const [state, setState] = useState<'idle' | 'playing' | 'paused' | 'ended'>('idle');
  const [frac, setFrac] = useState(0);  // how far through the beat being spoken
  const audio = useRef<HTMLAudioElement | null>(null), box = useRef<HTMLElement>(null);
  const live = useRef({at, state}); live.current = {at, state};
  const beats = clip?.beats ?? [], total = beats.reduce((s, b) => s + b.ms, 0);

  // one audio element for the whole video: it moves to the next beat's line as each one ends
  useEffect(() => {
    const a = new Audio(); a.preload = 'auto'; audio.current = a;
    const tick = () => setFrac(a.duration ? Math.min(1, a.currentTime / a.duration) : 0);
    const next = () => {
      const n = live.current.at + 1;
      if (n < countRef.current) { setAt(n); setFrac(0); } else setState('ended');
    };
    a.addEventListener('timeupdate', tick); a.addEventListener('ended', next);
    return () => { a.removeEventListener('timeupdate', tick); a.removeEventListener('ended', next); a.pause(); a.src = ''; audio.current = null; };
  }, []);
  const countRef = useRef(0); countRef.current = beats.length;
  const src = beats[at]?.src ?? null;
  useEffect(() => {
    const a = audio.current;
    if (!a || !src) return;
    if (a.src !== src) { a.src = src; a.currentTime = 0; }
    // (a play() cut short by the next beat's line rejects with AbortError: that is not the browser refusing to play)
    if (state === 'playing') void a.play().catch(e => { if ((e as {name?: string})?.name !== 'AbortError') setState('paused'); });
    else a.pause();
    const ahead = beats[at + 1]?.src;
    if (ahead && state === 'playing') { const p = new Audio(); p.preload = 'auto'; p.src = ahead; }  // the next line is fetched while this one plays
  }, [src, state]);
  // leaving the thread's view (another chat, a scroll far away) pauses it
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(es => { if (!es[es.length - 1].isIntersecting && live.current.state === 'playing') setState('paused'); }, {threshold: 0});
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const go = (n: number) => { setAt(Math.min(Math.max(n, 0), beats.length - 1)); setFrac(0); if (state === 'ended' || state === 'idle') setState('playing'); };
  const toggle = () => { if (state === 'ended') { setAt(0); setFrac(0); setState('playing'); } else setState(state === 'playing' ? 'paused' : 'playing'); };

  if (clip === null) return <p className="p-shots-none" role="note">This video is no longer available.</p>;
  const beat = beats[at], show = beat ? asShow(beat.show, beat.say) : null;
  const done = beats.slice(0, at).reduce((s, b) => s + b.ms, 0) + (beat ? beat.ms * frac : 0);
  return (
    <figure ref={box} className="p-mv" data-state={state} tabIndex={0} aria-label={`Video: ${row.title}`}
      onKeyDown={e => {
        if (!beats.length) return;
        if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
      }}>
      <div className="p-mv-stage" onClick={() => beats.length && toggle()}>
        {show ? <div key={at} className="p-mv-pic" data-kind={show.kind}><Picture show={show} /></div> : <div className="p-mv-pic p-mv-wait"><span className="p-sr">Loading the video</span></div>}
        {state !== 'playing' && beats.length > 0 && (
          <button type="button" className="p-mv-play" aria-label={state === 'ended' ? 'Play again' : state === 'paused' ? 'Play' : `Play video: ${row.title}`} onClick={e => { e.stopPropagation(); toggle(); }}>
            {state === 'ended' ? <ArrowPathIcon /> : <PlayIcon />}
          </button>
        )}
        {beat && state !== 'idle' && <p className="p-mv-say" aria-live="off">{beat.say}</p>}
      </div>
      <div className="p-mv-bar">
        <button type="button" className="p-icon-btn" aria-label={state === 'playing' ? 'Pause' : 'Play'} disabled={!beats.length} onClick={toggle}>{state === 'playing' ? <PauseIcon /> : <PlayIcon />}</button>
        <div className="p-mv-track" role="group" aria-label="Parts">
          {beats.map((b, i) => <button key={i} type="button" className="p-mv-seg" style={{flexGrow: b.ms}} aria-label={`Part ${i + 1} of ${beats.length}`} aria-current={i === at || undefined} onClick={() => go(i)}>
            <i style={{scale: `${i < at || state === 'ended' ? 1 : i === at ? frac : 0} 1`}} />
          </button>)}
        </div>
        <span className="p-mv-time">{total ? `${clock(done)} / ${clock(total)}` : row.secs ? clock(row.secs * 1000) : ''}</span>
      </div>
      <figcaption className="p-mv-cap">{row.title}</figcaption>
    </figure>
  );
}
