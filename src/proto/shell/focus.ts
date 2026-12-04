import {useEffect, useRef} from 'react';

// when an overlay or inline editor closes, focus goes back where it came from instead of falling to <body>;
// `back` finds the element to focus when the opener itself was replaced (a title that became an input)
export function useReturnFocus(open: boolean, back?: () => HTMLElement | null | undefined) {
  const from = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) { from.current = document.activeElement as HTMLElement | null; return; }
    if (!from.current) return;
    const el = from.current.isConnected ? from.current : back?.();
    from.current = null;
    requestAnimationFrame(() => { if (!document.activeElement || document.activeElement === document.body) el?.focus(); });
  }, [open]);
}
