import { useState, type RefObject } from 'react';
import { cardDocumentContext } from '../../data/documentText';
import { sentenceBlock, type SentenceFields } from '../../data/sentenceCards';
import { SentenceMaker } from './SentenceMaker';

const enclosing = (n: Node) => (n instanceof Element ? n : n.parentElement);
const protectedContent = '[contenteditable=false],img,hr,pre,code,table,ul,ol,[data-note-result-tray]';
type Draft = { paragraph?:string; range: Range; source: string; replaceable: boolean; original: string };
type Options = {
  root: RefObject<HTMLDivElement | null>;
  lastRange: RefObject<Range | undefined>;
  disabled: boolean;
  restore: (r: Range) => void;
  capture: () => Promise<void>;
  body: () => string;
};

function currentRange(root: HTMLElement, last?: Range) {
  const selection = window.getSelection();
  const live = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (live && root.contains(live.commonAncestorContainer)) return live.cloneRange();
  if (last && root.contains(last.commonAncestorContainer)) return last.cloneRange();
  const end = document.createRange();
  end.selectNodeContents(root);
  end.collapse(false);
  return end;
}
export function useWriterSentence({ root, lastRange, disabled, restore, capture, body }: Options) {
  const [draft, set] = useState<Draft>();
  function open() {
    const editor = root.current;
    if (!editor || disabled) return;
    const range = currentRange(editor, lastRange.current);
    const source = range.toString().trim();
    const replaceable =
      !!source &&
      !range.cloneContents().querySelector(protectedContent) &&
      !enclosing(range.startContainer)?.closest(protectedContent) &&
      !enclosing(range.endContainer)?.closest(protectedContent);
    const node=enclosing(range.startContainer);
    const block=node?.closest('p,h1,h2,h3,h4,h5,h6')??(editor.children.length===1?editor.firstElementChild:null);
    const paragraph=range.collapsed&&block&&editor.contains(block)&&!block.closest(protectedContent)&&!block.querySelector(protectedContent)?block.textContent?.trim():undefined;
    set({ range, source, paragraph, replaceable, original: body() });
  }
  async function insert(fields: SentenceFields, replace: boolean, dialog?: HTMLDialogElement | null) {
    const editor = root.current;
    if (
      disabled ||
      !editor ||
      !draft ||
      !editor.contains(draft.range.commonAncestorContainer) ||
      draft.original !== body() ||
      draft.source !== draft.range.toString().trim()
    )
      throw Error('正文已改变，请重新选择。');
    const range = draft.range.cloneRange();
    if (!replace || !draft.replaceable) {
      range.collapse(false);
      // A standalone card goes after the current block, never inside a list,
      // code sample or table. A selected replacement keeps both surrounding runs.
      let block: Node = range.endContainer;
      while (block !== editor && block.parentNode && block.parentNode !== editor) block = block.parentNode;
      if (block !== editor) {
        range.setStartAfter(block);
        range.collapse(true);
      }
    }
    const marker = document.createElement('div');
    const value = sentenceBlock(fields);
    marker.contentEditable = 'false';
    marker.dataset.qdBlock = JSON.stringify(value);
    marker.textContent = '\u200b';
    if (draft.original.length + marker.dataset.qdBlock.length + 28 - (replace ? draft.source.length : 0) > 50000)
      throw Error('笔记长度不足，请先缩短正文。');
    // Release inert synchronously. A background/occluded Electron window can
    // suspend animation frames indefinitely. Never dismiss on a silent no-op.
    const resume = dialog?.open;
    if (resume) dialog.close();
    try {
      const find = () => [...editor.querySelectorAll<HTMLElement>('[data-qd-block]')]
        .find(n => n.dataset.qdBlock === marker.dataset.qdBlock);
      const anchor = range.cloneRange();
      restore(range);
      document.execCommand('insertHTML', false, marker.outerHTML + '<p><br></p>');
      let inserted = find();
      // Chromium can return true and write nothing at the edge of a
      // non-editable table or portal. Do not retry over a changed selection.
      if (!inserted && body() === draft.original && editor.contains(anchor.commonAncestorContainer) &&
          anchor.collapsed && anchor.startContainer === editor) {
        anchor.insertNode(marker);
        if (!marker.nextSibling) marker.insertAdjacentHTML('afterend','<p><br></p>');
        inserted = marker;
      }
      if (!inserted || !body().includes(value.id)) throw Error('卡片未写入，请重新选择插入位置。');
      await capture();
      if(inserted.isConnected) inserted.scrollIntoView({ block: 'start' });
    } catch(error) {
      if (resume && dialog.isConnected && !dialog.open) dialog.showModal();
      throw error;
    }
  }
  return {
    open,
    maker: draft && (
      <SentenceMaker
        close={() => set(undefined)}
        selection={draft.source}
        paragraph={draft.paragraph}
        reference={cardDocumentContext(draft.original,draft.source)}
        replaceable={draft.replaceable}
        insert={insert}
      />
    ),
  };
}
