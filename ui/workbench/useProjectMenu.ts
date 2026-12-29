import {useId, useRef, useState, type ToggleEvent} from 'react';
import {flushSync} from 'react-dom';

// Keep a native target for keyboard, pointer and programmatic activation.
// Fill it before the browser positions the menu. Keep it mounted afterwards
// so closing the popover cannot cancel a pending action or its confirmation.
export function useProjectMenu() {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  function onBeforeToggle(event:ToggleEvent<HTMLDivElement>) {
    if (!mounted && event.newState === 'open') flushSync(() => setMounted(true));
  }
  return {
    panel: {id,ref,popover:'auto' as const,onBeforeToggle},
    mounted,
    close: () => ref.current?.hidePopover(),
  };
}
