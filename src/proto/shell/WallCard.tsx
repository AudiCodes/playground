// The card on the page (wall.ts): sits over the Browser panel's page with his choices. Every button ends it, and
// the owner remembers the answer for the site.
import {ArrowTopRightOnSquareIcon} from '@heroicons/react/24/outline';
import {cardOf, siteOf, type Wall} from './wall';

export function WallCard({wall, url, why, onAnswer, extra}: {wall: Wall; url: string; why?: string;
  /** a button was pressed. here: he signs in on the page himself */
  onAnswer: (id: 'open' | 'here' | 'no') => void;
  /** under the buttons: a quiet way past a wrong call */
  extra?: React.ReactNode}) {
  const card = cardOf(wall, siteOf(url), why);
  return (
    <div className="wb-card" role="group" aria-labelledby="wb-card-title" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onAnswer('no'); } }}>
      <h3 id="wb-card-title">{card.title}</h3>
      <p>{card.body}</p>
      <div className="wb-card-acts">
        {card.buttons.map((b, i) => b.id === 'open'
          ? <a key={b.id} className={`p-btn${i === 0 ? ' p-btn-primary' : ''}`} href={url} target="_blank" rel="noreferrer" onClick={() => onAnswer('open')}>{b.label}<ArrowTopRightOnSquareIcon aria-hidden="true" /></a>
          : <button key={b.id} type="button" className={`p-btn${i === 0 ? ' p-btn-primary' : b.id === 'no' ? ' wb-card-quiet' : ''}`} onClick={() => onAnswer(b.id)}>{b.label}</button>)}
      </div>
      {extra}
    </div>
  );
}
