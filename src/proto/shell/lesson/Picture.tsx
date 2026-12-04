// A step's drawing, inline in the lesson. It holds its place while it is drawn, so the text under it never jumps.
import {useEffect, useRef, useState} from 'react';
import {useTheme} from '../../../lib/theme';
import type {Pic} from '../../../../convex/memory/figures';

export function Picture({spec, label}: {spec: Pic; label: string}) {
  const box = useRef<HTMLDivElement>(null), dark = useTheme() !== 'light';
  const [state, setState] = useState<'drawing' | 'drawn' | 'failed'>('drawing');
  const key = JSON.stringify(spec);
  useEffect(() => {
    let off = false;
    setState('drawing');
    void import('./pictureEngine').then(m => m.svgOf(spec, dark)).then(svg => {
      if (off || !box.current) return;
      if (!svg) return setState('failed');
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
      box.current.replaceChildren(svg);
      setState('drawn');
    }, () => { if (!off) setState('failed'); });
    return () => { off = true; };
  }, [key, dark]);
  if (state === 'failed') return null;
  return <div className="l-pic" data-state={state} ref={box} />;
}
