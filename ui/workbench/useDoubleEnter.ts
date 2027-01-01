import { useRef, type KeyboardEvent } from 'react';

const doubleEnterMs = 350;

export function useDoubleEnter(enabled: boolean, insertRule: () => void) {
  // Remember the caret after the browser has completed the first paragraph split.
  const first = useRef<{ at: number; node?: Node; offset?: number } | undefined>(undefined);
  function cancel() { first.current = undefined; }

  return {
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      const previous = first.current;
      cancel();
      if (!enabled || !event.nativeEvent.isTrusted || event.defaultPrevented || event.key !== 'Enter' ||
          event.repeat || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey ||
          event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      const selection = window.getSelection();
      if (!selection?.anchorNode || !selection.isCollapsed || !event.currentTarget.contains(selection.anchorNode)) return;
      // In a list, a second Enter exits the empty item. In a table or
      // code block, the editor keeps both line breaks inside the block.
      const anchor=selection.anchorNode;
      const element=anchor instanceof Element?anchor:anchor.parentElement;
      if(element?.closest('li,ol,ul,table,pre,code,[contenteditable="false"]'))return;
      const at = performance.now();
      if (previous && at - previous.at <= doubleEnterMs &&
          previous.node === selection.anchorNode && previous.offset === selection.anchorOffset) {
        event.preventDefault();
        insertRule();
        return;
      }
      first.current = { at };
    },
    onInputCapture(event: { nativeEvent: Event }) {
      const selection = window.getSelection();
      const pending = first.current;
      if (!pending || pending.node || !(event.nativeEvent instanceof InputEvent) ||
          event.nativeEvent.inputType !== 'insertParagraph' || !selection?.anchorNode || !selection.isCollapsed) {
        cancel();
        return;
      }
      pending.node = selection.anchorNode;
      pending.offset = selection.anchorOffset;
    },
    onPointerDown: cancel,
    onBlur: cancel,
    onCompositionStart: cancel,
    onCompositionEnd: cancel,
    onPasteCapture: cancel,
    onDropCapture: cancel,
  };
}
