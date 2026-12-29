import { useLayoutEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { makeSelection } from '../../src/data/knowledgeNotes';
import { writerLines } from '../../src/components/knowledge/noteEditorLines';
import { resolveNoteRange } from '../../src/components/knowledge/noteSelectionRange';
import type { ReadingUpdate } from './readingUpdates';

type Pin = { key: string; ids: string[]; label: string; line: number; x: number; y: number };
type Props = {
  host: RefObject<HTMLDivElement | null>;
  surface?: {sheet:string;editor:string;source:string};
  body: string;
  updates: ReadingUpdate[];
  openKey?: string;
  open: (pin: Pin, button: HTMLElement) => void;
};

// Wrapping only text keeps links, emphasis, table cells and Markdown intact.
// Map native selection endpoints across the split, including backward selections.
function wrapText(node: Text, start: number, end: number) {
  const parent = node.parentElement;
  if (!parent) return;
  if (start === 0 && end === node.length && parent.childNodes.length === 1 && parent.hasAttribute('data-reading-fragment')) return parent;
  const selection = window.getSelection();
  const anchor = selection?.anchorNode === node ? selection.anchorOffset : undefined;
  const focus = selection?.focusNode === node ? selection.focusOffset : undefined;
  const middle = start ? node.splitText(start) : node;
  const right = end - start < middle.length ? middle.splitText(end - start) : undefined;
  const span = document.createElement('span');
  span.setAttribute('data-reading-fragment', '');
  middle.before(span);
  span.append(middle);
  if (selection && (anchor !== undefined || focus !== undefined)) {
    const endpoint = (old: number | undefined, current: Node | null, offset: number): [Node | null, number] => {
      if (old === undefined) return [current, offset];
      if (old < start) return [node, old];
      if (old > end && right) return [right, old - end];
      return [middle, old - start];
    };
    const [a, ai] = endpoint(anchor, selection.anchorNode, selection.anchorOffset);
    const [f, fi] = endpoint(focus, selection.focusNode, selection.focusOffset);
    if (a && f) selection.setBaseAndExtent(a, ai, f, fi);
  }
  return span;
}

function fragmentRange(range: Range, editor: HTMLElement) {
  const pieces: { node: Text; start: number; end: number }[] = [];
  const common = range.commonAncestorContainer;
  const collect = (node: Node) => {
    if (!(node instanceof Text) || !range.intersectsNode(node) || node.parentElement?.closest('[contenteditable=false]')) return;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (end > start) pieces.push({ node, start, end });
  };
  if (common instanceof Text) collect(common);
  else {
    const walker = document.createTreeWalker(common, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) collect(node);
  }
  const result: HTMLElement[] = [];
  for (const piece of pieces) if (editor.contains(piece.node)) {
    const span = wrapText(piece.node, piece.start, piece.end);
    if (span) result.push(span);
  }
  return result;
}

function samePins(before: Pin[], next: Pin[]) {
  return before.length === next.length && before.every((pin, i) =>
    pin.key === next[i].key && pin.label === next[i].label && pin.line === next[i].line && pin.x === next[i].x &&
    pin.y === next[i].y && pin.ids.join() === next[i].ids.join());
}

const writerSurface={sheet:'.qd-writer-sheet',editor:'.qd-writer-content',source:'[data-note-source]'};

export function ReadingUpdateMarks({ host, surface=writerSurface, body, updates, openKey, open }: Props) {
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);

  useLayoutEffect(() => {
    const area = host.current?.querySelector<HTMLElement>(surface.sheet);
    const editor = area?.querySelector<HTMLElement>(surface.editor);
    const seed = host.current?.querySelector<HTMLElement>(surface.source);
    if (!area || !editor || !seed) return;
    setSheet(area);
    const located = updates.filter(u => !u.receipt && u.line !== undefined);
    if (!located.length) { setPins(prev => prev.length ? [] : prev); return; }
    // In the editable note, mark the first changed line of a revision once in
    // the margin. Only the read-only analysis view needs word-level markup.
    const inEditor = surface === writerSurface;
    const words = new Map<number, { start: number; end: number; line: number; ids: string[] }>();
    if (!inEditor) for (const update of located) for (const mark of update.ranges ?? []) {
      const slot = words.get(mark.end);
      if (slot) {
        slot.start = Math.min(slot.start, mark.start);
        if (!slot.ids.includes(update.id)) slot.ids.push(update.id);
      } else words.set(mark.end, { ...mark, ids: [update.id] });
    }
    let frame = 0, composing = false;
    const clearStyles = () => {
      if (inEditor) return;
      for (const el of editor.querySelectorAll('[data-reading-emphasis],[data-reading-end],[data-reading-updated]')) {
        el.removeAttribute('data-reading-emphasis');
        el.removeAttribute('data-reading-end');
        el.removeAttribute('data-reading-updated');
      }
    };

    const place = () => {
      if (composing) return;
      const positions = new Map<string, { end: () => DOMRect; ids: string[]; line: number; label: string }>();
      clearStyles();
      const lineUpdates = located.filter(u => inEditor || !u.ranges);
      const rows = new Map(lineUpdates.length ? writerLines(editor, seed, body).map(row => [row.lineIndex, row]) : []);
      for (const update of lineUpdates) {
        const row = rows.get(update.line!);
        if (!row) continue;
        const key = (update.ranges ? 'edit-' : 'row-') + row.lineIndex;
        const existing = positions.get(key);
        if (existing) { existing.ids.push(update.id); continue; }
        const edge = row.range.cloneRange();
        edge.collapse(!!update.ranges);
        positions.set(key, { ids: [update.id], line: row.lineIndex, label: '', end: () => edge.getBoundingClientRect() });
      }
      for (const mark of words.values()) {
        const key = 'word-' + mark.start + '-' + mark.end;
        const range = resolveNoteRange(editor, seed, body, makeSelection(body, mark.start, mark.end));
        if (!range) continue;
        const label = Array.from(range.toString()).slice(0, 24).join('');
        const spans = fragmentRange(range, editor), last = spans[spans.length - 1];
        if (!last) continue;
        for (const span of spans) span.setAttribute('data-reading-emphasis', '');
        last.setAttribute('data-reading-end', '');
        const paragraph = last.closest<HTMLElement>('p,li,tr,pre,h1,h2,h3,h4,h5,h6,blockquote');
        paragraph?.setAttribute('data-reading-updated', '');
        positions.set(key, { ids: mark.ids, line: mark.line, label, end: () => {
          const walker = document.createTreeWalker(last, NodeFilter.SHOW_TEXT);
          let text: Text | undefined;
          for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent) text = node as Text;
          if (!text) return new DOMRect();
          const cursor = document.createRange();
          cursor.setStart(text, text.length - 1);
          cursor.setEnd(text, text.length);
          return cursor.getBoundingClientRect();
        } });
      }
      const bounds = area.getBoundingClientRect();
      const scale = bounds.width / area.offsetWidth || 1;
      const margin = Math.max(0, parseFloat(getComputedStyle(editor).paddingLeft) - 24);
      const next: Pin[] = [];
      for (const [key, mark] of positions) {
        const rect = mark.end();
        if (!rect?.height) continue;
        next.push({ key, ids: mark.ids, line: mark.line, label: mark.label, x: key.startsWith('edit-') ? margin : Math.round((rect.right - bounds.left) / scale),
          y: Math.round((rect.top - bounds.top + rect.height / 2) / scale) });
      }
      next.sort((a,b) => a.y - b.y || a.x - b.x);
      setPins(prev => samePins(prev, next) ? prev : next);
    };
    const queue = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    const startComposition = () => { composing = true; };
    const endComposition = () => { composing = false; queue(); };
    const size = new ResizeObserver(queue);
    size.observe(editor); size.observe(area);
    const edits = new MutationObserver(queue);
    edits.observe(editor, { subtree: true, childList: true, characterData: true });
    editor.addEventListener('compositionstart', startComposition);
    editor.addEventListener('compositionend', endComposition);
    area.addEventListener('load', queue, true);
    place();
    return () => {
      size.disconnect(); edits.disconnect(); cancelAnimationFrame(frame);
      editor.removeEventListener('compositionstart', startComposition);
      editor.removeEventListener('compositionend', endComposition);
      area.removeEventListener('load', queue, true);
      clearStyles();
    };
  }, [host, surface, body, updates]);

  return sheet && pins.length>0 && createPortal(<div className="qr-change-pins" aria-label="段落更新">
    {pins.map(pin => <button key={pin.key} type="button" aria-expanded={openKey === pin.key}
      aria-label={'查看第 '+(pin.line+1)+' 行更新'+(pin.label?' · '+pin.label:'')} title="查看此处更新" data-reading-pin={pin.key}
      style={{ left: pin.x, top: pin.y }} onMouseDown={event => event.preventDefault()}
      onClick={event => open(pin, event.currentTarget)}>
      <span aria-hidden="true">{!pin.key.startsWith('edit-') && <Icon name="check" size={10}/>}</span>
    </button>)}
  </div>, sheet);
}
