// A row of web images inside a tutor's answer (the session's show_images tool; shownImages.ts). Each thumbnail is captioned
// with its title and source site; a click opens it larger, with the arrow keys moving along the row and a link to its page.
import {useRef, useState} from 'react';
import {ArrowTopRightOnSquareIcon, ChevronLeftIcon, ChevronRightIcon} from '@heroicons/react/24/outline';
import {Popup} from '../../ui/Popup';
import type {ImageRow} from '../../../convex/ai/shownImages';

export function Shots({row}: {row: ImageRow}) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());  // thumbnails that did not load: dropped, with no broken frame left behind
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [plain, setPlain] = useState<ReadonlySet<string>>(new Set());  // full images that did not load: the larger view shows the thumbnail
  const from = useRef<HTMLElement | null>(null);
  const images = row.images.filter(i => !gone.has(i.thumb));
  if (!images.length) return <p className="p-shots-none" role="note">No images found for “{row.query}”.</p>;
  const big = images[Math.min(at, images.length - 1)], n = images.length;
  const step = (d: number) => setAt(i => (Math.min(i, n - 1) + d + n) % n);
  return (
    <figure className="p-shots">
      <figcaption className="p-shots-q">{row.query}</figcaption>
      <ul className="p-shots-row">
        {images.map((im, k) => (
          <li key={im.thumb} className="p-shot">
            <button type="button" className="p-shot-btn" aria-label={`Enlarge image: ${im.title || row.query}`}
              onClick={e => { from.current = e.currentTarget; setAt(k); setOpen(true); }}>
              <img src={im.thumb} alt={im.title || row.query} loading="lazy" decoding="async" referrerPolicy="no-referrer"
                onError={() => setGone(g => new Set(g).add(im.thumb))} />
            </button>
            <span className="p-shot-cap">{im.title || row.query}</span>
            <span className="p-shot-site">{im.site}</span>
          </li>
        ))}
      </ul>
      <Popup open={open} onClose={() => setOpen(false)} trigger={from.current} title={big.title || row.query}>
        <div className="p-shot-big" onKeyDown={e => { if (n > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); } }}>
          <img key={big.url} src={plain.has(big.url) ? big.thumb : big.url} alt={big.title || row.query} referrerPolicy="no-referrer"
            onError={() => setPlain(p => new Set(p).add(big.url))} />
          <div className="p-shot-bar">
            {n > 1 && <button type="button" className="p-icon-btn" aria-label="Previous image" onClick={() => step(-1)}><ChevronLeftIcon /></button>}
            {n > 1 && <span className="p-shot-count" aria-live="polite">{Math.min(at, n - 1) + 1} of {n}</span>}
            {n > 1 && <button type="button" className="p-icon-btn" aria-label="Next image" data-autofocus onClick={() => step(1)}><ChevronRightIcon /></button>}
            <a className="p-shot-src" href={big.page} target="_blank" rel="noreferrer noopener"><span className="p-trunc">{big.site}</span><ArrowTopRightOnSquareIcon aria-hidden="true" /></a>
            <button type="button" className="p-btn" data-autofocus={n === 1 || undefined} onClick={() => setOpen(false)}>Close</button>
          </div>
        </div>
      </Popup>
    </figure>
  );
}
