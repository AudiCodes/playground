import {useCallback} from 'react';

function ms(token: string) {
  const v = parseFloat(token);
  return Number.isNaN(v) ? 175 : token.trim().endsWith('ms') ? v : v * 1000;
}

// A short settle for content that appears because of something the student did (a grade, an opened panel).
// Web Animations API on Astryx's motion tokens: no CSS file, retuned with the theme, off under reduced motion.
export function useEnter<T extends HTMLElement>() {
  return useCallback((el: T | null) => {
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const css = getComputedStyle(el);
    el.animate(
      [{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}],
      {duration: ms(css.getPropertyValue('--duration-fast')), easing: css.getPropertyValue('--ease-standard').trim() || 'ease-out'},
    );
  }, []);
}
