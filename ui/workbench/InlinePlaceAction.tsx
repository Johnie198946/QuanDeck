import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

interface Anchor { range:Range; left:number; top:number }
interface Props { components:(range:Range,source:HTMLElement)=>void; content:RefObject<HTMLDivElement|null>; disabled:boolean; insert:(range:Range)=>void }

function activeCaret(editor:HTMLElement) {
  if (document.activeElement!==editor) return;
  const selection=window.getSelection();
  if (!selection?.isCollapsed || !selection.rangeCount) return;
  const range=selection.getRangeAt(0);
  return editor.contains(range.startContainer) ? range.cloneRange() : undefined;
}

function caretAtPoint(x:number,y:number) {
  const point=document.caretPositionFromPoint?.(x,y);
  if(!point)return document.caretRangeFromPoint?.(x,y);
  const range=document.createRange();
  range.setStart(point.offsetNode,point.offset);
  range.collapse(true);
  return range;
}

function inlinePosition(editor:HTMLElement,range:Range) {
  const sheet=editor.parentElement;
  if (!sheet || !editor.contains(range.startContainer)) return;
  const owner=range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  if (!owner || owner.closest('a,button,[contenteditable=false],pre,code')) return;
  const block=owner.closest<HTMLElement>('p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,div') ?? editor;
  const style=getComputedStyle(block);
  const font=parseFloat(style.fontSize), line=parseFloat(style.lineHeight) || font*1.5;
  let rect=Array.from(range.getClientRects()).find(r=>r.height);
  if (!rect && range.startContainer instanceof Element) {
    const el=range.startContainer;
    const nearby=el.childNodes[range.startOffset] || el.childNodes[range.startOffset-1];
    if(nearby) {
      const tail=document.createRange();tail.selectNodeContents(nearby);tail.collapse(!range.startOffset);
      rect=Array.from(tail.getClientRects()).find(r=>r.height);
      if(!rect && nearby instanceof HTMLBRElement)rect=nearby.getBoundingClientRect();
    }
  }
  const box=block.getBoundingClientRect();
  if (!rect?.height) rect=new DOMRect(box.left+parseFloat(style.paddingLeft),box.top+parseFloat(style.paddingTop),0,line);
  const baseline=rect.top+rect.height/2;
  const viewport=window.visualViewport;
  const header=editor.closest('.qr-reading-layout')?.querySelector('.qr-reading-page-head')?.getBoundingClientRect();
  const topEdge=Math.max(header?.bottom??0,viewport?.offsetTop??0);
  const column=editor.closest('.qr-editor-columns > .qr-reading-main')?.getBoundingClientRect();
  const bottomEdge=Math.min((viewport?.offsetTop??0)+(viewport?.height??innerHeight), column?.bottom ?? Infinity);
  if (baseline<topEdge || baseline>bottomEdge) return;

  // Measure text fragments on this visual line. The insertion Range remains at the
  // hovered character even when the action sits in the clear space after that line.
  const rtl=style.direction==='rtl';
  let end=rtl?rect.left:rect.right;
  const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()) {
    const run=document.createRange();run.selectNodeContents(node);
    for(const r of run.getClientRects()) {
      if(r.top<=baseline && r.bottom>=baseline)end=rtl?Math.min(end,r.left):Math.max(end,r.right);
    }
  }
  const bounds=sheet.getBoundingClientRect(), size=24;
  const ideal=rtl ? end - 2*font - size : end + 2*font;
  const minX=Math.max(bounds.left,viewport?.offsetLeft??0)+2;
  const maxX=Math.min(bounds.right,(viewport?.offsetLeft??0)+(viewport?.width??innerWidth))-size-2;
  const x=Math.max(minX,Math.min(ideal,maxX));
  // A fully occupied line can end at the pane edge; move beneath its last glyph
  // instead of obscuring the insertion point or opening horizontal scroll.
  const overlaps=rtl ? x+size>end : x<end;
  const y=overlaps?baseline+line/2+size/2:baseline;
  return {left:x-bounds.left,top:Math.max(topEdge+size/2,Math.min(y,bottomEdge-size/2))-bounds.top};
}

export function InlinePlaceAction({content,disabled,insert,components}:Props) {
  const button=useRef<HTMLButtonElement>(null);
  const active=useRef<Anchor|undefined>(undefined);
  const [anchor,setAnchor]=useState<Anchor>();
  useLayoutEffect(()=>{
    const editor=content.current, sheet=editor?.parentElement;
    if(!editor || !sheet || disabled){active.current=undefined;setAnchor(undefined);return;}
    let timer=0,frame=0,dragging=false,composing=false;
    const stop=()=>{clearTimeout(timer);timer=0;};
    function hide(){stop();active.current=undefined;setAnchor(undefined);}
    function blocked(){
      const s=getSelection();
      return dragging || composing || editor!.closest('[inert]') || !!(s?.rangeCount && !s.isCollapsed && editor!.contains(s.getRangeAt(0).commonAncestorContainer)) ||
        !!document.querySelector('dialog[open],.qd-writer-bar[data-floating],.qd-passage-popover,.qr-answer-panel[open]');
    }
    function place(range:Range) {
      if(blocked())return hide();
      const pos=inlinePosition(editor!,range);
      if(!pos)return hide();
      const value={range,...pos};
      active.current=value;setAnchor(value);
    }
    function arm(range?:Range) {
      stop();
      // The popover check scans the whole document. Check it in place()
      // after the caret settles, not on every input and pointer movement.
      if(!range || dragging || composing)return hide();
      const candidate=range.cloneRange();
      timer=window.setTimeout(()=>{timer=0;place(candidate);},1000);
    }
    function caret(){
      if(document.activeElement===button.current)return;
      hide();arm(activeCaret(editor!));
    }
    function move(e:PointerEvent) {
      if(e.pointerType==='touch' || dragging || e.buttons || composing)return;
      if(e.target instanceof Element && e.target.closest('button,a,img,[contenteditable=false]'))return hide();
      const range=caretAtPoint(e.clientX,e.clientY);
      if(!range || !editor!.contains(range.startContainer))return hide();
      if(active.current){
        const same=inlinePosition(editor!,range);
        if(!same || Math.abs(same.top-active.current.top)>3)hide();
      }
      arm(range);
    }
    function leave(e:PointerEvent) {
      if(e.relatedTarget instanceof Node && button.current?.contains(e.relatedTarget)){stop();return;}
      if(e.relatedTarget===sheet && active.current){stop();return;}
      if(document.activeElement===editor && active.current) {
        arm(activeCaret(editor!));
      } else hide();
    }
    function enterAction(e:PointerEvent) {
      if(e.target instanceof Node && button.current?.contains(e.target))stop();
    }
    function pointerDown(e:PointerEvent) {
      if(e.target instanceof Element && e.target.closest(".qr-place-insert,.qnb-popover")){stop();return;}
      dragging=true;hide();
    }
    function pointerUp() { if(dragging){dragging=false;caret();} }
    function keyDown(e:KeyboardEvent) {
      if(e.key==='Escape'){hide();return;}
      if(e.key==='Tab' && active.current && !e.shiftKey && document.activeElement===editor && !editor!.querySelector('td:focus,th:focus')) {
        const origin=active.current.range.startContainer;
        const el=origin instanceof Element?origin:origin.parentElement;
        if(!el?.closest('td,th')) {e.preventDefault();button.current?.focus({preventScroll:true});return;}
      }
      if(document.activeElement===editor)hide();
    }
    const keyUp=(e:KeyboardEvent)=>{
      if(!['Escape','Tab','Alt','Control','Meta','Shift','F10'].includes(e.key) && !e.isComposing && !composing)caret();
    };
    const beginIme=()=>{composing=true;hide();};
    const endIme=()=>{composing=false;caret();};
    const scroll=()=>{if(active.current&&!frame)frame=requestAnimationFrame(()=>{frame=0;if(active.current)place(active.current.range);});};
    const resize=new ResizeObserver(scroll);resize.observe(editor);
    const focus=(e:FocusEvent)=>{
      if(e.target===button.current){stop();return;}
      if(e.target===editor)caret();else hide();
    };
    editor.addEventListener('pointermove',move);
    sheet.addEventListener('pointerleave',leave);sheet.addEventListener('pointerover',enterAction);
    document.addEventListener('pointerdown',pointerDown,true);document.addEventListener('pointerup',pointerUp,true);
    document.addEventListener('pointercancel',pointerUp,true);
    document.addEventListener('selectionchange',caret);document.addEventListener('focusin',focus);
    editor.addEventListener('beforeinput',hide);editor.addEventListener('input',caret);
    editor.addEventListener('compositionstart',beginIme);editor.addEventListener('compositionend',endIme);
    editor.addEventListener('keydown',keyDown);editor.addEventListener('keyup',keyUp);
    document.addEventListener('scroll',scroll,true);window.addEventListener('resize',scroll);
    window.visualViewport?.addEventListener('resize',scroll);
    caret();
    return ()=>{
      stop();cancelAnimationFrame(frame);resize.disconnect();
      editor.removeEventListener('pointermove',move);sheet.removeEventListener('pointerleave',leave);sheet.removeEventListener('pointerover',enterAction);
      document.removeEventListener('pointerdown',pointerDown,true);document.removeEventListener('pointerup',pointerUp,true);
      document.removeEventListener('pointercancel',pointerUp,true);
      document.removeEventListener('selectionchange',caret);document.removeEventListener('focusin',focus);
      editor.removeEventListener('beforeinput',hide);editor.removeEventListener('input',caret);
      editor.removeEventListener('compositionstart',beginIme);editor.removeEventListener('compositionend',endIme);
      editor.removeEventListener('keydown',keyDown);editor.removeEventListener('keyup',keyUp);document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',scroll);
      window.visualViewport?.removeEventListener('resize',scroll);
    };
  },[content,disabled]);
  // Keep these controls mounted. Inserting and removing their SVG subtree
  // when typing resumes would trigger document-wide style invalidation.
  const visible=anchor&&!disabled;
  return <><button ref={button} type="button" className="qr-place-insert" aria-label="插入地址" title="插入地址"
    style={visible?{left:anchor.left,top:anchor.top}:{display:'none'}} onPointerDown={e=>{if(e.pointerType==='mouse')e.preventDefault();}}
    onClick={()=>{if(visible)insert(anchor.range.cloneRange())}}>
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/>
    </svg>
  </button><button type="button" className="qr-place-insert qnb-inline-plus" aria-label="在此处添加组件" title="添加组件"
    style={visible?{left:Math.min(anchor.left+27,(content.current?.clientWidth??200)-28),top:anchor.top}:{display:'none'}}
    onPointerDown={e=>e.preventDefault()} onClick={e=>{if(visible)components(anchor.range,e.currentTarget)}}>＋</button></>;
}
