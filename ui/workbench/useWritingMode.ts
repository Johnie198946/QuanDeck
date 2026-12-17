import {useLayoutEffect,useRef,useState,type RefObject} from 'react';

// Change the layout around the same contenteditable. Keeping the DOM intact
// preserves the editor's native history, composition and attachment state.
export function useWritingMode(main:RefObject<HTMLElement|null>) {
  const [writing,setWriting]=useState(false);
  const anchor=useRef<{range?:Range;block?:Element;top:number;backward:boolean}|undefined>(undefined);
  function toggle(){
    const pane=main.current,editor=pane?.querySelector<HTMLElement>('.qd-writer-content');
    if(pane && editor){
      const viewport=pane.getBoundingClientRect(),sel=window.getSelection();
      const range=sel?.rangeCount?sel.getRangeAt(0).cloneRange():undefined;
      const focus=sel?.focusNode,element=focus instanceof Element?focus:focus?.parentElement;
      const rect=range?.getBoundingClientRect();
      if(range && rect && rect.height && rect.bottom>viewport.top && rect.top<viewport.bottom &&
        editor.contains(range.commonAncestorContainer) && !element?.closest('[data-note-result-tray]')){
        anchor.current={range,top:rect.top-viewport.top,backward:sel?.anchorNode===range.endContainer && sel?.anchorOffset===range.endOffset};
      }else{
        const block=Array.from(editor.children).find(el=>!el.matches('[data-note-result-tray]') && el.getBoundingClientRect().bottom>viewport.top+32);
        if(block)anchor.current={block,top:block.getBoundingClientRect().top-viewport.top,backward:false};
      }
    }
    setWriting(value=>!value);
  }
  useLayoutEffect(()=>{
    const saved=anchor.current,pane=main.current;
    anchor.current=undefined;
    if(!pane||!saved)return;
    const {range,block,top,backward}=saved;
    if(range && pane.contains(range.commonAncestorContainer)){
      pane.querySelector<HTMLElement>('.qd-writer-content')?.focus({preventScroll:true});
      const sel=window.getSelection();
      if(backward)sel?.setBaseAndExtent(range.endContainer,range.endOffset,range.startContainer,range.startOffset);
      else sel?.setBaseAndExtent(range.startContainer,range.startOffset,range.endContainer,range.endOffset);
    }
    const rect=(range??block)?.getBoundingClientRect();
    if(rect && rect.height)pane.scrollTop+=rect.top-pane.getBoundingClientRect().top-Math.min(top,pane.clientHeight-40);
  },[writing,main]);
  return {writing,toggle,exit:()=>setWriting(false)};
}
