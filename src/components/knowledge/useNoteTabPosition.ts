import { useLayoutEffect, useRef, type RefObject } from 'react';

type Point = {block: number; offset: number};

function bookmark(editor: HTMLElement, node: Node, offset: number): Point {
  let block=node;
  while (block!==editor && block.parentNode!==editor && block.parentNode) block=block.parentNode;
  const range=document.createRange();
  range.selectNodeContents(block);
  range.setEnd(node,offset);
  return {block:block===editor ? -1 : Array.from<Node>(editor.childNodes).indexOf(block),offset:range.toString().length};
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

export function useNoteTabPosition(shell:RefObject<HTMLElement|null>,enabled:boolean) {
  const position=useRef<{
    offsets:Map<Element,number>;
    caret?:{range:Range;backward:boolean;anchor:Point;focus:Point};
    field?:{input:HTMLInputElement;start:number;end:number;direction:'forward'|'backward'|'none'};
  }>({offsets:new Map()});

  useLayoutEffect(()=>{
    if(!enabled)return;
    const root=shell.current?.closest<HTMLElement>('.qr-reading-layout');
    const editor=root?.querySelector<HTMLElement>('.qd-writer-content');
    if(!root||!editor)return;
    const saved=position.current;
    let restoring=true;
    const captureCaret=(event?:Event)=>{
      if(restoring)return;
      const field=event?.type==='focusout'?event.target:document.activeElement;
      if(field instanceof HTMLInputElement && field.matches('.qd-note-title') && root.contains(field)){
        saved.field={input:field,start:field.selectionStart??0,end:field.selectionEnd??0,direction:field.selectionDirection??'none'};
        delete saved.caret;
        return;
      }
      if(field!==editor)return;
      const selection=window.getSelection();
      if(!selection?.rangeCount||!selection.anchorNode||!selection.focusNode)return;
      const range=selection.getRangeAt(0);
      if(!editor.contains(range.commonAncestorContainer))return;
      saved.caret={range:range.cloneRange(),backward:selection.anchorNode===range.endContainer&&selection.anchorOffset===range.endOffset,
        anchor:bookmark(editor,selection.anchorNode,selection.anchorOffset),focus:bookmark(editor,selection.focusNode,selection.focusOffset)};
      delete saved.field;
    };
    const captureScroll=(event:Event)=>{
      const area=event.target===document?document.scrollingElement:event.target;
      if(!restoring && area instanceof Element && (area===document.scrollingElement||root.contains(area)))
        saved.offsets.set(area,area.scrollTop);
    };

    const frame=requestAnimationFrame(()=>{
      const {field,caret}=saved;
      if(field && root.contains(field.input)){
        field.input.focus({preventScroll:true});
        field.input.setSelectionRange(field.start,field.end,field.direction);
      }else if(caret){
        const range=caret.range;
        // React Activity can rebuild the editor DOM during reveal. In that
        // case the old live Range may have collapsed onto the editor container.
        const intact=editor.contains(range.commonAncestorContainer)&&range.startContainer!==editor&&range.endContainer!==editor&&
          JSON.stringify(bookmark(editor,range.startContainer,range.startOffset))===JSON.stringify(caret.backward?caret.focus:caret.anchor);
        const start:[Node,number]=[range.startContainer,range.startOffset], end:[Node,number]=[range.endContainer,range.endOffset];
        const anchor=intact?(caret.backward?end:start):findPoint(editor,caret.anchor);
        const focus=intact?(caret.backward?start:end):findPoint(editor,caret.focus);
        editor.focus({preventScroll:true});
        window.getSelection()?.setBaseAndExtent(...anchor,...focus);
      }
      for(const [area,top] of saved.offsets)if(area.isConnected)area.scrollTop=top;
      restoring=false;
    });
    document.addEventListener('selectionchange',captureCaret);
    root.addEventListener('focusout',captureCaret,true);
    root.addEventListener('input',captureCaret);
    root.addEventListener('keyup',captureCaret);
    document.addEventListener('pointerdown',captureCaret,true);
    document.addEventListener('scroll',captureScroll,true);
    return ()=>{
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange',captureCaret);
      root.removeEventListener('focusout',captureCaret,true);
      root.removeEventListener('input',captureCaret);
      root.removeEventListener('keyup',captureCaret);
      document.removeEventListener('pointerdown',captureCaret,true);
      document.removeEventListener('scroll',captureScroll,true);
    };
  },[shell,enabled]);
}
