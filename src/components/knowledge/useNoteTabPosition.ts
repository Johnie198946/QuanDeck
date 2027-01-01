import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { DraftSession } from './noteDraft';

type Point = {block: number; offset: number};
type Endpoints = {anchor:Point; focus:Point; token:symbol};
// A list navigation can remount the editor. Only keep the last position in
// this workspace, with no references to the removed document or note text.
export type NotePosition = Endpoints & {scroll:number; lineTop?:number};

function bookmark(editor: HTMLElement, node: Node, offset: number): Point {
  let block=node;
  while (block!==editor && block.parentNode!==editor && block.parentNode) block=block.parentNode;
  const range=document.createRange();
  range.selectNodeContents(block);
  range.setEnd(node,offset);
  return {block:block===editor ? -1 : Array.prototype.indexOf.call(editor.childNodes,block),offset:range.toString().length};
}

function findPoint(editor:HTMLElement,{block,offset}:Point): [Node,number] {
  const root=editor.childNodes[block]??editor;
  if(root.nodeType===Node.TEXT_NODE)return [root,Math.min(offset,root.textContent?.length??0)];
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  let remaining=offset;
  let last:Node|undefined;
  for(let text=walker.nextNode();text;text=walker.nextNode()) {
    const size=text.textContent?.length??0;
    if(remaining<=size)return [text,remaining];
    remaining-=size;
    last=text;
  }
  return last ? [last,last.textContent?.length??0] : [root,root.childNodes.length];
}

export function useNoteTabPosition(shell:RefObject<HTMLElement|null>, session:DraftSession,
  last:RefObject<NotePosition|undefined> | undefined) {
  const position=useRef<{
    offsets:Map<Element,number>;
    caret?:Endpoints & {range:Range;backward:boolean};
    field?:{input:HTMLInputElement;start:number;end:number;direction:'forward'|'backward'|'none'};
  }>({offsets:new Map()});

  useLayoutEffect(()=>{
    const root=shell.current?.closest<HTMLElement>('.qr-reading-layout');
    const editor=root?.querySelector<HTMLElement>('.qd-writer-content');
    if(!root||!editor)return;
    const pane=editor.closest<HTMLElement>('.qr-reading-main');
    const saved=position.current;
    let live:{range:Range;backward:boolean}|undefined;
    const initialFocus=document.activeElement;
    let interrupted=false;
    let restoring=true;
    const captureCaret=(event?:Event)=>{
      if(restoring){
        if(event?.type==='pointerdown'||event?.type==='input'||event?.type==='keyup')interrupted=true;
        return;
      }
      const field=event?.type==='focusout'?event.target:document.activeElement;
      if(field instanceof HTMLInputElement && field.matches('.qd-note-title') && root.contains(field)){
        saved.field={input:field,start:field.selectionStart??0,end:field.selectionEnd??0,direction:field.selectionDirection??'none'};
        live=undefined;
        delete saved.caret;
        return;
      }
      if(field!==editor)return;
      const selection=window.getSelection();
      if(!selection?.rangeCount||!selection.anchorNode||!selection.focusNode)return;
      const range=selection.getRangeAt(0);
      if(!editor.contains(range.commonAncestorContainer))return;
      live={range:range.cloneRange(),backward:selection.anchorNode===range.endContainer&&selection.anchorOffset===range.endOffset};
      delete saved.field;
    };
    const captureScroll=(event:Event)=>{
      const area=event.target===document?document.scrollingElement:event.target;
      if(!restoring && area instanceof Element && (area===document.scrollingElement||root.contains(area)))
        saved.offsets.set(area,area.scrollTop);
    };

    const frame=requestAnimationFrame(()=>{
      const {field,caret}=saved;
      const prior=last?.current;
      if(last)last.current=undefined;
      // The editor can receive a new caret or selection before its first frame.
      // In that case neither the old caret nor the old scroll position applies.
      const focused=document.activeElement;
      if(interrupted || (focused!==initialFocus && root.contains(focused)) ||
        (focused===editor && !window.getSelection()?.isCollapsed)){
        restoring=false;
        saved.offsets.clear();
        captureCaret();
        return;
      }
      if(field && root.contains(field.input)){
        field.input.focus({preventScroll:true});
        field.input.setSelectionRange(field.start,field.end,field.direction);
      }else if(caret && caret.token===session.bodyBookmark){
        const range=caret.range;
        // React Activity can rebuild the editor DOM during reveal. In that
        // case the old live Range may have collapsed onto the editor container.
        const original=caret.backward?caret.focus:caret.anchor;
        const current=editor.contains(range.commonAncestorContainer)&&range.startContainer!==editor&&range.endContainer!==editor
          ? bookmark(editor,range.startContainer,range.startOffset) : undefined;
        const intact=current?.block===original.block && current.offset===original.offset;
        const start:[Node,number]=[range.startContainer,range.startOffset], end:[Node,number]=[range.endContainer,range.endOffset];
        const anchor=intact?(caret.backward?end:start):findPoint(editor,caret.anchor);
        const focus=intact?(caret.backward?start:end):findPoint(editor,caret.focus);
        editor.focus({preventScroll:true});
        window.getSelection()?.setBaseAndExtent(...anchor,...focus);
      }else if(pane && prior && prior.token===session.bodyBookmark &&
        editor.getClientRects().length && !document.querySelector('dialog[open]')){
        const anchor=findPoint(editor,prior.anchor),focus=findPoint(editor,prior.focus);
        editor.focus({preventScroll:true});
        window.getSelection()?.setBaseAndExtent(...anchor,...focus);
        const block=editor.childNodes[prior.focus.block];
        pane.scrollTop=prior.lineTop!==undefined && block instanceof Element
          ? pane.scrollTop+block.getBoundingClientRect().top-pane.getBoundingClientRect().top-prior.lineTop
          : prior.scroll;
      }
      for(const [area,top] of saved.offsets)if(area.isConnected)area.scrollTop=top;
      restoring=false;
      captureCaret();
    });
    document.addEventListener('selectionchange',captureCaret);
    root.addEventListener('focusout',captureCaret,true);
    root.addEventListener('input',captureCaret);
    root.addEventListener('keyup',captureCaret);
    document.addEventListener('pointerdown',captureCaret,true);
    document.addEventListener('scroll',captureScroll,true);
    return ()=>{
      // Resolve block indices only on departure. Walking all sibling nodes on
      // every input, keyup and selectionchange makes long notes costlier to type.
      if(live && !session.discarded && editor.contains(live.range.commonAncestorContainer)){
        const {range,backward}=live;
        const start=bookmark(editor,range.startContainer,range.startOffset);
        const end=range.collapsed?start:bookmark(editor,range.endContainer,range.endOffset);
        const anchor=backward?end:start,focus=backward?start:end;
        const token=Symbol();
        session.bodyBookmark=token;
        saved.caret={range,backward,anchor,focus,token};
        const block=editor.childNodes[focus.block];
        if(last && pane)last.current={
          token,anchor,focus,scroll:pane.scrollTop,
          lineTop:block instanceof Element && block.getClientRects().length
            ? block.getBoundingClientRect().top-pane.getBoundingClientRect().top : undefined,
        };
      }
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange',captureCaret);
      root.removeEventListener('focusout',captureCaret,true);
      root.removeEventListener('input',captureCaret);
      root.removeEventListener('keyup',captureCaret);
      document.removeEventListener('pointerdown',captureCaret,true);
      document.removeEventListener('scroll',captureScroll,true);
    };
  },[shell,session,last]);
}
