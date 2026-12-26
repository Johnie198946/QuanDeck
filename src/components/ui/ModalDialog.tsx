import { useLayoutEffect, useRef, type KeyboardEventHandler, type ReactNode } from 'react';
import { Icon } from './Icon';

type DialogName = { 'aria-label': string; 'aria-labelledby'?: never } | { 'aria-labelledby': string; 'aria-label'?: never };
type DialogProps = DialogName & {
  children: ReactNode;
  className: string;
  'aria-describedby'?: string;
  onDismiss: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLDialogElement>;
  busy?: boolean;
  dismissOnBackdrop?: boolean;
  initialFocus?: string;
  fallbackFocus?: string;
};

export function ModalDialog({
  children, onDismiss, busy, dismissOnBackdrop, initialFocus, fallbackFocus, ...attributes
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const focusSelector = useRef(initialFocus);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    if (opener instanceof HTMLElement && opener !== document.body) {
      const {left, top, width, height} = opener.getBoundingClientRect();
      const origin = (value: number) => Math.round(Math.min(.95, Math.max(.05, value)) * 100) + '%';
      if (width && height) dialog.style.setProperty('--qd-dialog-origin',
        origin((left + width / 2) / innerWidth) + ' ' + origin((top + height / 2) / innerHeight));
    }
    dialog.showModal();
    if (focusSelector.current) dialog.querySelector<HTMLElement>(focusSelector.current)?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
      else if (fallbackFocus) document.querySelector<HTMLElement>(fallbackFocus)?.focus({preventScroll:true});
    };
  }, []);

  return <dialog ref={ref} {...attributes}
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onDismiss();
    }}
    onClick={event => {
      if (!dismissOnBackdrop || busy || event.target !== event.currentTarget) return;
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onDismiss();
    }}>
    {children}
  </dialog>;
}

export function DialogCloseButton({ label, onClick, disabled, autoFocus, className, size = 18 }: {
  label: string; onClick: () => void; disabled?: boolean; autoFocus?: boolean; className?: string; size?: number;
}) {
  return <button data-qd-dismiss type="button" aria-label={label} className={className}
    onClick={onClick} disabled={disabled} autoFocus={autoFocus}><Icon name="close" size={size}/></button>;
}
