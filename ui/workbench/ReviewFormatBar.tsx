import { observeSelectionGesture } from '../../src/components/ui/selectionGesture';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** Anchor the existing commands to selected content and keep their native menus mounted. */
export function ReviewFormatBar({ children }: { children: ReactNode }) {
  const toolbar = useRef<HTMLDivElement>(null);
  const design = document.documentElement.dataset.workbench === 'desktop';

  useLayoutEffect(() => {
    const bar = toolbar.current;
    const shell = bar?.closest<HTMLElement>('.qd-note-edit');
    const editor = shell?.querySelector<HTMLElement>('.qd-writer-content');
    const header = shell?.closest('.qpa-workspace')?.querySelector<HTMLElement>('.qpa-bar') ??
      shell?.closest('.qr-reading-layout')?.querySelector<HTMLElement>('.qr-reading-page-head') ?? shell?.querySelector<HTMLElement>('.qd-note-edit-head');
    if (!design || !bar || !shell || !editor || !header) return;
    if (shell.closest('.qds-format-pane')) {
      // The integrated toolbar stays put. Give keyboard users the same
      // shortcut without invoking floating positioning or hiding controls.
      let range:Range|undefined;
      const move=(event:KeyboardEvent)=>{
        if(event.defaultPrevented||event.isComposing)return;
        if(event.altKey&&event.key==='F10'&&editor.contains(document.activeElement)){
          const sel=window.getSelection();
          range=sel?.rangeCount?sel.getRangeAt(0).cloneRange():undefined;
          event.preventDefault();
          bar.querySelector<HTMLElement>('button:not(:disabled)')?.focus({preventScroll:true});
        }else if(event.key==='Escape'&&bar.contains(document.activeElement)&&!bar.querySelector(':popover-open')){
          event.preventDefault();
          event.stopPropagation();
          editor.focus({preventScroll:true});
          if(range&&editor.contains(range.commonAncestorContainer)){
            const sel=window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
          }
          range=undefined;
        }
      };
      shell.addEventListener('keydown',move);
      return ()=>shell.removeEventListener('keydown',move);
    }

    let frame = 0;
    let ownedRange: Range | undefined;
    let keyboardCaret: Range | undefined;
    function hide() {
      bar!.inert = true;
      delete bar!.dataset.floating;
      delete shell!.dataset.passageStack;
    }
    function place() {
      frame = 0;
      if (!bar || !editor || !header || !shell || drag.active()) return;
      const selection = window.getSelection();
      const live = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
      const focused = document.activeElement;
      const inCommands = bar.contains(focused) || !!bar.querySelector(':popover-open');
      const anchorNode = live?.startContainer;
      const anchorElement = anchorNode instanceof Element ? anchorNode : anchorNode?.parentElement;
      const endNode = live?.endContainer;
      const endElement = endNode instanceof Element ? endNode : endNode?.parentElement;
      if (anchorElement?.closest('[data-note-result-tray]') || endElement?.closest('[data-note-result-tray]')) {
        ownedRange = undefined;
        keyboardCaret = undefined;
        hide();
        return;
      }
      // Focusing a numeric field moves Chromium's document selection to its label.
      const cellRange = inCommands && ownedRange ? ownedRange : live;
      const cellNode = cellRange?.startContainer;
      const cellHost = cellNode instanceof Element ? cellNode : cellNode?.parentElement;
      const selectedCell = cellRange?.collapsed && editor.contains(cellNode ?? null)
        ? cellHost?.closest('td,th') : null;
      const atKeyboardCaret = !!keyboardCaret && (inCommands ||
        (live?.collapsed && live.startContainer === keyboardCaret.startContainer && live.startOffset === keyboardCaret.startOffset));
      if (live && editor.contains(live.commonAncestorContainer) && (!live.collapsed || selectedCell || atKeyboardCaret)) {
        ownedRange = live.cloneRange();
      } else if (!inCommands) {
        ownedRange = undefined;
      }
      if (!ownedRange || !editor.contains(ownedRange.commonAncestorContainer) ||
          shell.querySelector('.qd-passage-popover.is-open, .qr-answer-panel[open]') ||
          (focused !== document.body && !editor.contains(focused) && !inCommands && !focused?.closest('.qd-passage-actions'))) {
        hide();
        return;
      }

      const viewport = window.visualViewport;
      const bounds = editor.getBoundingClientRect();
      const left = Math.max(viewport?.offsetLeft ?? 0, bounds.left) + 6;
      const right = Math.min((viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth), bounds.right) - 6;
      const top = Math.max(viewport?.offsetTop ?? 0, header.getBoundingClientRect().bottom) + 3;
      const column=editor.closest('.qr-editor-columns > .qr-reading-main')?.getBoundingClientRect();
      const bottom = Math.min((viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight), column?.bottom ?? Infinity) - 6;
      const rects = selectedCell ? [selectedCell.getBoundingClientRect()] : Array.from(ownedRange.getClientRects());
      if (atKeyboardCaret && !rects.some(rect => rect.height)) {
        // An empty line at the caret may have no text rect. Anchor to the line
        // itself so focusing Insert doesn't scroll the palette out of view.
        const node = ownedRange.startContainer;
        const line = node instanceof Element ? node : node.parentElement;
        const rect = line?.getBoundingClientRect() ?? bounds;
        const padding = getComputedStyle(editor);
        const y = line === editor ? bounds.top + parseFloat(padding.paddingTop) : rect.top;
        rects.push(new DOMRect(rect.left, y, 1, parseFloat(padding.lineHeight)));
      }
      const visible = rects.filter(r => r.height && (r.width || atKeyboardCaret) && r.bottom > top && r.top < bottom && r.right > left && r.left < right);
      if (!visible.length || right <= left) { hide(); return; }

      // Keep geometry in viewport pixels. Only convert when reading or
      // assigning CSS lengths, including the app's text zoom.
      const zoom = bar.currentCSSZoom || 1;
      const px = (value:number) => value/zoom + 'px';
      bar.style.setProperty('--review-palette-width', px(right-left));
      bar.toggleAttribute('data-compact', right - left < 350 * zoom);
      bar.toggleAttribute('data-tight', right - left < 288 * zoom);
      const first = visible[0];
      const actions = shell.querySelector<HTMLElement>('.qd-passage-actions');
      const gap = 5;
      const {width,height} = bar.getBoundingClientRect();
      const actionRect = actions?.getBoundingClientRect();
      const actionWidth = actionRect?.width ?? 0, actionHeight = actionRect?.height ?? 0;
      const stacked = !!actions && width + gap + actionWidth > right - left;
      const groupWidth = stacked ? Math.max(width, actionWidth) : width + (actions ? gap + actionWidth : 0);
      // Work actions and formatting form one palette near the selected text.
      // Keep the passage row closest to the quote, above or below it.
      const joined=stacked&&!!actions?.hasAttribute('data-work-selection');
      const groupHeight = stacked ? height + (joined?0:gap) + actionHeight : Math.max(height, actionHeight);
      const x = Math.max(left, Math.min(first.left, right - groupWidth));
      // A range may include a paragraph followed by its shorter glyph rect.
      let above = visible.reduce((y,r)=>Math.min(y,r.top),first.top) - groupHeight - gap;
      let below = visible.reduce((y,r)=>Math.max(y,r.bottom),first.bottom) + gap;
      // A narrow updated paragraph can wrap below the selection. Leave its
      // trailing update button reachable alongside the formatting commands.
      for (const pin of shell.querySelectorAll('.qr-change-pins button')) {
        const rect = pin.getBoundingClientRect();
        if (rect.right <= x || rect.left >= x + groupWidth) continue;
        if (rect.bottom > above && rect.top < above + groupHeight) above = rect.top - groupHeight - gap;
        if (rect.bottom > below && rect.top < below + groupHeight) below = rect.bottom + gap;
      }
      const y = above >= top ? above : Math.max(top, Math.min(below, bottom - groupHeight));
      const barY = joined ? (above>=top?y:y+actionHeight) : stacked && above >= top ? y + actionHeight + gap : y;
      if(joined){
        shell.dataset.passageStack=above>=top?'above':'below';
        shell.style.setProperty('--review-stack-width',px(width));
      }else delete shell.dataset.passageStack;
      bar.style.left = px(x);
      bar.style.top = px(barY);
      if (actions) {
        shell.style.setProperty('--review-actions-x', px(stacked ? x : x + width + gap));
        const actionY=joined?(above>=top?y+height:y):stacked?(above>=top?y:y+height+gap):y+(groupHeight-actionHeight)/2;
        shell.style.setProperty('--review-actions-y',px(actionY));
      }
      bar.inert = false;
      bar.dataset.floating = 'true';
    }
    const drag=observeSelectionGesture({
      owns:target=>editor.contains(target) && !target.closest('button,summary,input,textarea,select'),
      onStart:hide,
      onSettle:place,
    });
    const schedule = () => { if (!frame && !drag.active()) frame = requestAnimationFrame(place); };
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.altKey && event.key === 'F10' && editor.contains(document.activeElement)) {
        event.preventDefault();
        const selection = window.getSelection();
        keyboardCaret = selection?.rangeCount && selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : undefined;
        place();
        if (!bar.dataset.floating) return;
        bar.querySelector<HTMLElement>('button:not(:disabled),select')?.focus({ preventScroll: true });
      }
      if (event.key !== 'F10' && editor.contains(document.activeElement)) keyboardCaret = undefined;
      if (bar.dataset.floating && event.key === 'Escape' && !bar.querySelector(':popover-open') &&
          (editor.contains(document.activeElement) || bar.contains(document.activeElement))) {
        if (!ownedRange) return;
        const caret = ownedRange.cloneRange();
        caret.collapse(false);
        editor.focus({ preventScroll: true });
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(caret);
        keyboardCaret = undefined;
        ownedRange = undefined;
        hide();
      }
    };
    const releaseCaret = (event: PointerEvent) => {
      if (!bar.contains(event.target as Node)) { keyboardCaret = undefined; schedule(); }
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(editor);
    resize.observe(bar);
    const changes = new MutationObserver(schedule);
    changes.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('pointerdown', releaseCaret, true);
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('keydown', keydown);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    place();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      changes.disconnect();
      drag.dispose();
      delete shell.dataset.passageStack;
      document.removeEventListener('pointerdown', releaseCaret, true);
      document.removeEventListener('selectionchange', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('keydown', keydown);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [design]);

  const commands = <div className="qd-writer-bar" role="toolbar" aria-label="笔记格式" aria-keyshortcuts={design ? 'Alt+F10' : undefined} ref={toolbar}>{children}</div>;
  return design ? <div className="qr-format-dock">{commands}</div> : commands;
}
