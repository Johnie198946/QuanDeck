import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { HomeDeletion } from '../../data/homeDeletion';
import { HomeDeleteOverlay } from './HomeDeleteOverlay';

type Selection = { button: HTMLButtonElement; target: HomeDeletion };
const Reveal = createContext<((selection: Selection) => void) | null>(null);
const holdTime = 480;

/** The overlay outlives its row so an acknowledged removal can finish the check animation. */
export function HomeDeleteProvider({ children }: { children: ReactNode }) {
  const [selection, select] = useState<Selection>();
  const reveal = useCallback((next: Selection) => select(current => current ?? next), []);
  const dismiss = useCallback(() => select(undefined), []);
  return <Reveal.Provider value={reveal}>
    {children}
    {selection && createPortal(<HomeDeleteOverlay selection={selection} dismiss={dismiss}/>, document.body)}
  </Reveal.Provider>;
}

export function HomeCardButton({ deletion, onClick, ...props }: ComponentProps<'button'> & { deletion?: HomeDeletion }) {
  const reveal = useContext(Reveal);
  const press = useRef<{ pointer: number; x: number; y: number; started: number; timer: number; abort: AbortController } | null>(null);
  const suppressClick = useRef(false);
  const clear = useCallback(() => {
    if (press.current) {
      window.clearTimeout(press.current.timer);
      press.current.abort.abort();
    }
    press.current = null;
  }, []);
  useEffect(() => clear, [clear]);
  if (!reveal || !deletion) return <button {...props} onClick={onClick}/>;

  function cancel() {
    if (press.current) suppressClick.current = true;
    clear();
  }
  const show = (button: HTMLButtonElement) => {
    suppressClick.current = true;
    if (button.isConnected && !button.closest('[inert]')) reveal({button, target: deletion});
  };
  return <button {...props} data-home-deletable="" aria-keyshortcuts="Delete Backspace Shift+F10"
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return cancel();
      clear();
      const button = event.currentTarget;
      suppressClick.current = false;
      button.setPointerCapture(event.pointerId);
      const abort = new AbortController();
      window.addEventListener('blur', cancel, {signal:abort.signal});
      document.addEventListener('scroll', e => {
        if (e.target instanceof Node && e.target.contains(button)) cancel();
      }, {capture:true, signal:abort.signal});
      const timer = window.setTimeout(() => show(button), holdTime);
      press.current = {pointer: event.pointerId, x: event.clientX, y: event.clientY, started: event.timeStamp, timer, abort};
    }}
    onPointerMove={event => {
      const held = press.current;
      if (held && (held.pointer !== event.pointerId || Math.hypot(event.clientX - held.x, event.clientY - held.y) > 9)) cancel();
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}
    onPointerUp={event => {
      const held = press.current;
      // Input can be queued ahead of timers while a large workbench is rendering.
      if (held && event.pointerId === held.pointer && !suppressClick.current && event.timeStamp - held.started >= holdTime) {
        if (Math.hypot(event.clientX - held.x, event.clientY - held.y) > 9) return cancel();
        show(event.currentTarget);
      }
      clear();
    }}
    onContextMenu={event => { if (press.current || suppressClick.current) event.preventDefault(); }}
    onClick={event => {
      if (event.detail && suppressClick.current) {
        event.preventDefault();
        event.stopPropagation();
        suppressClick.current = false;
      } else onClick?.(event);
    }}
    onKeyDown={event => {
      if (event.metaKey || event.altKey || event.ctrlKey || event.repeat) return;
      if (event.key === 'Delete' || event.key === 'Backspace' || (event.key === 'F10' && event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
        reveal({button: event.currentTarget, target: deletion});
      }
    }}
  />;
}
