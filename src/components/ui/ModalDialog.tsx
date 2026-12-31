import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type RefObject } from 'react';
import { Icon } from './Icon';

type DialogName =
  | { 'aria-label': string; 'aria-labelledby'?: never }
  | { 'aria-labelledby': string; 'aria-label'?: never };
type DialogProps = DialogName & Pick<ComponentPropsWithoutRef<'dialog'>,
  'id' | 'children' | 'style' | 'aria-describedby' | 'onKeyDown' | 'onPaste' | 'onDragOver' | 'onDrop' | 'onAnimationEnd' | 'tabIndex'
> & {
  className: string;
  onDismiss: () => void;
  busy?: boolean;
  dismissOnBackdrop?: boolean;
  onBackdropDismiss?: () => void;
  initialFocus?: string | RefObject<HTMLElement | null>;
  fallbackFocus?: string;
  returnFocus?: RefObject<HTMLElement | null>;
  dialogRef?: RefObject<HTMLDialogElement | null>;
  /** Hide a persistent panel without discarding its children and drafts. */
  open?: boolean;
};

function canFocus(node: Element | null | undefined): node is HTMLElement {
  return node instanceof HTMLElement && node.isConnected && !!node.getClientRects().length &&
    !node.matches(':disabled') && !node.closest('[inert], [hidden], dialog:not([open])');
}

function outside(dialog: HTMLDialogElement, x: number, y: number) {
  const box = dialog.getBoundingClientRect();
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
}

export function ModalDialog({
  children, onDismiss, busy, dismissOnBackdrop, onBackdropDismiss, initialFocus, fallbackFocus, returnFocus,
  dialogRef, open = true, onKeyDown, ...attributes
}: DialogProps) {
  const local = useRef<HTMLDialogElement>(null);
  const ref = dialogRef ?? local;
  const focusTarget = useRef(initialFocus);
  useLayoutEffect(() => { focusTarget.current = initialFocus; }, [initialFocus]);
  const startedInside = useRef(false);

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current!;
    const opener = document.activeElement === document.body ? null : document.activeElement;
    if (canFocus(opener)) {
      const {left, top, width, height} = opener.getBoundingClientRect();
      const origin = (value: number) => Math.round(Math.min(.95, Math.max(.05, value)) * 100) + '%';
      dialog.style.setProperty('--qd-dialog-origin',
        origin((left + width / 2) / innerWidth) + ' ' + origin((top + height / 2) / innerHeight));
    }
    startedInside.current = false;
    dialog.showModal();
    const target = focusTarget.current;
    const first = typeof target === 'string' ? dialog.querySelector<HTMLElement>(target) : target?.current;
    if (first && dialog.contains(first)) first.focus({preventScroll:true});
    return () => {
      dialog.close();
      const restore = () => {
        const target = canFocus(returnFocus?.current) ? returnFocus.current : canFocus(opener) ? opener :
          fallbackFocus ? document.querySelector<HTMLElement>(fallbackFocus) : null;
        if (canFocus(target)) target.focus({preventScroll:true});
        return target === document.activeElement;
      };
      // An expanded reader can replace its own trigger. Let React reinsert it first.
      if (!restore() && (returnFocus || fallbackFocus)) requestAnimationFrame(() => {
        if (document.activeElement === document.body && !dialog.open) restore();
      });
    };
  }, [open, ref]);

  return <dialog ref={ref} {...attributes}
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onDismiss();
    }}
    onKeyDown={event => {
      // Forward only keys originating in this dialog. React also bubbles portal events.
      if (!(event.target instanceof Element) || event.target.closest('dialog') !== event.currentTarget) return;
      if (event.key === 'Escape' && event.nativeEvent.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      onKeyDown?.(event);
      if (event.key === 'Escape' && event.defaultPrevented) event.stopPropagation();
    }}
    onPointerDownCapture={event => {
      if (dismissOnBackdrop && event.currentTarget.contains(event.target as Node)) {
        startedInside.current = !outside(event.currentTarget, event.clientX, event.clientY);
      }
    }}
    onClick={event => {
      // A double click that opened a smaller dialog can land its second click on the new backdrop.
      if (!dismissOnBackdrop || busy || event.detail > 1 || event.target !== event.currentTarget || startedInside.current) return;
      if (outside(event.currentTarget, event.clientX, event.clientY)) (onBackdropDismiss ?? onDismiss)();
    }}>
    {children}
  </dialog>;
}

export function DialogCloseButton({ label, onClick, disabled, autoFocus, className, size = 18 }: {
  label: string; onClick: () => void; disabled?: boolean; autoFocus?: boolean; className?: string; size?: number;
}) {
  return <button data-qd-dismiss type="button" aria-label={label} title={label} className={className}
    onClick={onClick} disabled={disabled} autoFocus={autoFocus}><Icon name="close" size={size}/></button>;
}
