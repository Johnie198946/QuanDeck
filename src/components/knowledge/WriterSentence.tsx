import { useState, type RefObject } from 'react';
import { sentenceBlock, type SentenceFields } from '../../data/sentenceCards';
import { SentenceMaker } from './SentenceMaker';

const enclosing = (n: Node) => (n instanceof Element ? n : n.parentElement);
const protectedContent = '[contenteditable=false],img,hr,pre,code,table,ul,ol,[data-note-result-tray]';
type Draft = { range: Range; source: string; replaceable: boolean; original: string };
type Options = {
  root: RefObject<HTMLDivElement | null>;
  lastRange: RefObject<Range | undefined>;
  disabled: boolean;
  restore: (r: Range) => void;
  capture: () => void;
  body: () => string;
  warn: (value: string) => void;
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
export function useWriterSentence({ root, lastRange, disabled, restore, capture, body, warn }: Options) {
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
    set({ range, source, replaceable, original: body() });
  }
  function insert(fields: SentenceFields, replace: boolean) {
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
    // Wait for the modal to release its inert background before the native
    // contenteditable command. One command also means a single undo step.
    requestAnimationFrame(() => {
      if (!editor.isConnected || body() !== draft.original || !editor.contains(range.commonAncestorContainer)) {
        warn('正文已改变，未插入卡片。');
        return;
      }
      restore(range);
      if (!document.execCommand('insertHTML', false, marker.outerHTML + '<p><br></p>')) {
        warn('未插入卡片，请在正文段落内重试。');
        return;
      }
      capture();
      editor.querySelectorAll<HTMLElement>('[data-qd-block]').forEach((node) => {
        if (node.dataset.qdBlock === marker.dataset.qdBlock) node.scrollIntoView({ block: 'nearest' });
      });
    });
  }
  return {
    open,
    maker: draft && (
      <SentenceMaker
        close={() => set(undefined)}
        selection={draft.source}
        replaceable={draft.replaceable}
        insert={insert}
      />
    ),
  };
}
