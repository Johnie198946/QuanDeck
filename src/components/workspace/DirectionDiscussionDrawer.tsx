import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** A view of the same discussion panel; native modal semantics keep the document inert. */
export function DirectionDiscussionDrawer({ open, onClose, trigger, children }: {
  open: boolean; onClose: () => void; trigger: RefObject<HTMLButtonElement | null>; children: ReactNode;
}) {
  return createPortal(<ModalDialog id="direction-discussion" className="qd-direction-drawer" aria-label="讨论与版本"
    onDismiss={onClose} open={open} returnFocus={trigger} dismissOnBackdrop
    onKeyDown={event => {
      if (event.key !== 'Tab' || (event.target as HTMLElement).closest('dialog') !== event.currentTarget) return;
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],select:not(:disabled),textarea:not(:disabled),input:not(:disabled),summary,[tabindex="0"]')].filter(node => node.getClientRects().length > 0);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
    }}>
    <header className="qd-direction-drawer-head"><strong>讨论与版本</strong><DialogCloseButton label="关闭讨论" onClick={onClose} autoFocus/></header>
    {children}
  </ModalDialog>, document.body);
}
