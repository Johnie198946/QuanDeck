import { useEffect, useState, type RefObject } from 'react';
import type { NoteSelection } from '../../data/knowledgeNotes';
import { writerBody } from './NoteWriter';
import {RewriteReview} from '../ui/ai/RewriteDiff';

export interface NoteRevisionTarget {
  selection: NoteSelection;
  apply: (selection: NoteSelection, replacement: string) => Promise<void>;
}

export function selectedMarkdown(root: HTMLElement, options?:{includeReplyPhotos:boolean}) {
  const selection = root.ownerDocument.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return '';
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return '';
  let fragment: Node = range.cloneContents();
  const parent = range.commonAncestorContainer;
  // cloneContents omits the shared parent, e.g. a selection inside one bold link.
  for (let node = parent instanceof Element ? parent : parent.parentElement;
       node && node !== root; node = node.parentElement) {
    if (/^(?:STRONG|EM|DEL|A|CODE|PRE|LI|OL|UL)$/.test(node.tagName)) {
      const wrapper = node.cloneNode(false);
      wrapper.appendChild(fragment);
      fragment = wrapper;
    }
  }
  const wrapper = document.createElement('div');
  wrapper.append(fragment);
  if (options?.includeReplyPhotos) {
    // The rendered image is a zoom button. Freeze its source before discarding UI controls,
    // including a failed thumbnail whose retry button still represents that same photo.
    for (const photo of wrapper.querySelectorAll<HTMLElement>('.qd-reply-photo[data-clip-photo]')) {
      const url=photo.dataset.clipPhoto;
      if (!url?.startsWith('https://')) continue;
      const image=document.createElement('span');
      image.dataset.noteRemoteImage=url;
      image.dataset.alt=photo.dataset.clipAlt;
      photo.replaceWith(image);
    }
  }
  wrapper.querySelectorAll('button,iframe,[aria-hidden=true]').forEach(node => node.remove());
  if (!wrapper.textContent?.trim()) return '';
  // When a selection spans cells but not the whole table, Range returns bare
  // td/tr nodes. Restore a table so the serializer retains the cell boundaries.
  if (!wrapper.querySelector('table') && wrapper.querySelector('td,th')) {
    const table = document.createElement('table');
    if (wrapper.querySelector('tr')) table.append(...wrapper.childNodes);
    else table.insertRow().append(...wrapper.childNodes);
    wrapper.append(table);
  }
  return writerBody(wrapper);
}

export function NoteRevisionActions({ target, markdown, content, selectionFirst = false }: {
  target: NoteRevisionTarget; markdown: string; content: RefObject<HTMLDivElement | null>; selectionFirst?: boolean;
}) {
  const [selected, setSelected] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const root = content.current;
    if (!root) return;
    const inspect = () => setSelected(selectedMarkdown(root));
    document.addEventListener('selectionchange', inspect);
    return () => document.removeEventListener('selectionchange', inspect);
  }, [content, markdown]);
  async function apply(value: string) {
    if (pending || !value) return;
    setPending(true); setError('');
    try { await target.apply(target.selection, value); }
    catch (e) { setError(e instanceof Error ? e.message : '替换未保存，请重试。'); }
    finally { setPending(false); }
  }
  const fullButton = <button type="button" className="qnr-replace-full" disabled={pending}
    onClick={() => void apply(markdown)}>全文替换原选段</button>;
  const selectedButton = <button type="button" disabled={!selected || pending} title="在建议中划选要采纳的文字"
    onMouseDown={event => event.preventDefault()} onClick={() => void apply(selected)}>用所选内容替换</button>;
  return <>
    <RewriteReview answerVisible original={target.selection.quote} suggestion={markdown} busy={pending} onApply={value=>void apply(value)}/>
    <div className="qnr-revision-actions">
      {selectionFirst ? selectedButton : fullButton}
      {selectionFirst ? fullButton : selectedButton}
      {error && <span role="alert">{error}</span>}
    </div>
  </>;
}
