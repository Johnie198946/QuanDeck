import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NoteExpansion, NoteSelection } from '../../data/knowledgeNotes';
import { locateSelection, makeSelection } from '../../data/knowledgeNotes';
import { ExperienceSaveAction } from './ExperienceSaveAction';

const answerRegion = '[data-experience-answer][data-experience-note]';
type Picked = { answerId: string; selection: NoteSelection; left: number; top: number; container: Element };
function pick(noteId: string, answers: readonly NoteExpansion[]): Picked | undefined {
  const selected = window.getSelection();
  if (!selected || selected.rangeCount !== 1 || selected.isCollapsed) return;
  const range = selected.getRangeAt(0);
  const root = (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement)?.closest<HTMLElement>(answerRegion);
  if (!root || root.dataset.experienceNote !== noteId || !root.contains(range.endContainer)) return;
  const answerId = root.dataset.experienceAnswer;
  if (!answerId || !answers.some(a => a.id === answerId)) return;
  if (Array.from(root.querySelectorAll('button,input,textarea,summary')).some(el => range.intersectsNode(el))) return;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const text = root.textContent ?? '';
  const quote = range.toString();
  if (!quote.trim()) return;
  const offset = prefix.toString().length;
  if (text.slice(offset, offset + quote.length) !== quote) return;
  const rect = Array.from(range.getClientRects()).find(r => r.width && r.height && r.bottom > 0 && r.top < innerHeight);
  if (!rect) return;
  return {answerId, selection: makeSelection(text, offset, offset+quote.length), left: Math.max(4, Math.min(innerWidth-40, rect.left)),
    top: rect.top > 40 ? rect.top-38 : Math.max(4, Math.min(innerHeight-38, rect.bottom+3)), container: root.closest('dialog[open]') ?? document.body};
}

/** Reconnect the passage to the rendered answer, whose Markdown may differ from its visible text. */
function showSource(root: HTMLElement, selection: NoteSelection) {
  const start = locateSelection(root.textContent ?? '', selection);
  if (start === undefined) return;
  const end = start + selection.quote.length;
  const nodes = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0, began = false;
  while (nodes.nextNode()) {
    const node = nodes.currentNode as Text;
    if (!began && offset+node.length > start) {range.setStart(node,start-offset); began = true;}
    if (began && offset+node.length >= end) {
      range.setEnd(node,end-offset);
      node.parentElement?.scrollIntoView({block:'nearest'});
      if (typeof Highlight === 'function') {
        CSS.highlights.set('qd-experience-source',new Highlight(range));
        return () => CSS.highlights.delete('qd-experience-source');
      }
      return;
    }
    offset += node.length;
  }
}

export function AnswerExperienceSelection({noteId, answers, onSave, target}: {
  noteId: string; answers: readonly NoteExpansion[]; onSave: (answerId: string, selection: NoteSelection) => void;
  target?: {answerId: string; selection: NoteSelection};
}) {
  const [picked, setPicked] = useState<Picked>();
  const toolbar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!target) return;
    // The existing answer dialog opens after the editor mounts.
    const frame = requestAnimationFrame(() => {
      for (const root of document.querySelectorAll<HTMLElement>(answerRegion)) {
        if (root.dataset.experienceNote === noteId && root.dataset.experienceAnswer === target.answerId && root.checkVisibility()) {
          showSource(root,target.selection); break;
        }
      }
    });
    return () => {cancelAnimationFrame(frame); if (typeof Highlight === 'function') CSS.highlights.delete('qd-experience-source');};
  }, [target, noteId]);
  useEffect(() => {
    let frame = 0;
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!toolbar.current?.contains(document.activeElement)) setPicked(pick(noteId, answers));
      });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !toolbar.current?.contains(event.target)) setPicked(undefined);
    };
    const key = (event: KeyboardEvent) => {
      const bar = toolbar.current;
      if (!bar) return;
      if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); setPicked(undefined); window.getSelection()?.removeAllRanges();}
      if (event.key === 'Tab' && !event.shiftKey && !bar.contains(document.activeElement)) {event.preventDefault(); bar.querySelector('button')?.focus({preventScroll:true});}
    };
    document.addEventListener('selectionchange',queue);
    document.addEventListener('scroll',queue,true);
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',key,true);
    window.addEventListener('resize',queue);
    return () => {cancelAnimationFrame(frame); document.removeEventListener('selectionchange',queue); document.removeEventListener('scroll',queue,true);
      document.removeEventListener('pointerdown',outside); document.removeEventListener('keydown',key,true); window.removeEventListener('resize',queue);};
  }, [noteId, answers]);
  if (!picked) return null;
  return createPortal(<div className="qd-exp-answer-action" ref={toolbar} style={{left:picked.left, top:picked.top}}>
    <ExperienceSaveAction onClick={() => {onSave(picked.answerId, picked.selection); setPicked(undefined); window.getSelection()?.removeAllRanges();}}/>
  </div>, picked.container);
}
