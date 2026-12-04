import {useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

const RM = '(prefers-reduced-motion: reduce)';
export function useReducedMotion() {
  return useSyncExternalStore(
    cb => { const m = matchMedia(RM); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => matchMedia(RM).matches,
  );
}

const ENTER = {duration: 180, easing: 'cubic-bezier(.32,.72,0,1)'};
const EXIT = {duration: 120, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' as const};
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export type PopupProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  /** The element that opened it: the dialog scales out of it and focus returns to it. */
  trigger?: HTMLElement | null;
  /** Renders in place (inside a chat thread) with no scrim and no focus trap. */
  inline?: boolean;
};

// Focus lands on [data-autofocus] inside the popup, else the first focusable element.
export function Popup({open, onClose, title, children, actions, trigger, inline}: PopupProps) {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const box = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const reduce = useReducedMotion();
  const id = useId();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !shown) return;
    if (open) {
      returnTo.current = trigger ?? (document.activeElement as HTMLElement | null);
      if (trigger) {
        const t = trigger.getBoundingClientRect(), b = el.getBoundingClientRect();
        el.style.transformOrigin = `${t.left + t.width / 2 - b.left}px ${t.top + t.height / 2 - b.top}px`;
      }
      if (!reduce) {
        el.animate([{opacity: 0, transform: 'scale(.96)'}, {opacity: 1, transform: 'none'}], ENTER);
        scrim.current?.animate([{opacity: 0}, {opacity: 1}], ENTER);
      }
      // a popup opens at its top: the focus target can be taller than a scrolling popup, and scrolling it into view hides the title
      (el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus({preventScroll: true});
      return;
    }
    const done = () => { setShown(false); returnTo.current?.focus(); };
    if (reduce) return done();
    const a = el.animate([{opacity: 1, transform: 'none'}, {opacity: 0, transform: 'scale(.98)'}], EXIT);
    const s = scrim.current?.animate([{opacity: 1}, {opacity: 0}], EXIT);
    a.onfinish = done;
    return () => { a.cancel(); s?.cancel(); };
  }, [open, shown]);

  useLayoutEffect(() => {
    if (!open || inline) return;
    const guard = (e: FocusEvent) => {
      const el = box.current;
      if (el && !el.contains(e.target as Node)) (el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    };
    document.addEventListener('focusin', guard);
    return () => document.removeEventListener('focusin', guard);
  }, [open, inline]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || inline) return;
    const items = [...box.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === box.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || at === box.current)) { e.preventDefault(); first.focus(); }
  };

  if (!shown) return null;
  const dialog = (
    <div ref={box} role={inline ? 'group' : 'dialog'} aria-modal={inline ? undefined : true} aria-labelledby={id}
      className="u-popup" data-inline={inline || undefined} tabIndex={-1} onKeyDown={onKeyDown}>
      <h2 id={id} className="u-popup-title">{title}</h2>
      {children && <div className="u-popup-body">{children}</div>}
      {actions && <div className="u-popup-actions">{actions}</div>}
    </div>
  );
  if (inline) return dialog;
  return createPortal(
    <div ref={scrim} className="u-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>{dialog}</div>,
    document.body,
  );
}

export type AskPopupProps = Omit<PopupProps, 'onClose' | 'actions' | 'children'> & {
  body?: ReactNode;
  yes?: string;
  no?: string;
  onYes: () => void;
  /** Also fires on Escape and on a click outside. */
  onNo: () => void;
  /** data-tour value for the Yes button, so a coach mark can point at it. */
  yesTour?: string;
};

// The two-button ask: "Tell me your background..." (Yes / Skip) and "Open <x> as a new panel?" (Yes / No).
export function AskPopup({body, yes = 'Yes', no = 'No', onYes, onNo, yesTour, ...rest}: AskPopupProps) {
  return (
    <Popup {...rest} onClose={onNo} actions={<>
      <button type="button" className="p-btn" onClick={onNo}>{no}</button>
      <button type="button" className="p-btn p-btn-primary" data-autofocus data-tour={yesTour} onClick={onYes}>{yes}</button>
    </>}>{body}</Popup>
  );
}
