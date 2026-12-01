import { useEffect, type RefObject } from 'react';

/** Close the open progress editor without clearing its existing draft. */
export function useProgressDismiss(
  enabled: boolean,
  trigger: RefObject<HTMLButtonElement | null>,
  dismiss: () => void,
) {
  useEffect(() => {
    if (!enabled) return;
    const editor = trigger.current?.closest('.qh-log');
    if (!editor) return;

    function clickOutside(event: MouseEvent) {
      if (editor?.contains(event.target as Node) || document.querySelector('dialog:modal')) return;
      dismiss();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing || document.querySelector('dialog:modal')) return;
      if (!editor?.contains(document.activeElement)) return;
      event.preventDefault();
      dismiss();
      trigger.current?.focus();
    }
    document.addEventListener('click', clickOutside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', clickOutside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [enabled, trigger, dismiss]);
}
