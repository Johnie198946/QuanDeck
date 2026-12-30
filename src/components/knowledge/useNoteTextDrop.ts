import { useEffect, useEffectEvent, type RefObject } from 'react';
import { makeSelection, type NoteSelection } from '../../data/knowledgeNotes';
import type { DraftSession } from './noteDraft';
import { noteCaretOffset, resolveNoteRange } from './noteSelectionRange';
import { selectedMarkdown } from './NoteRevisionActions';
import { dropVisual, landText, revealDrop } from './noteTextDropVisual';

type Apply = (selection:NoteSelection, markdown:string, options:{expectedBody:string})=>Promise<void>;
type Point = {x:number;y:number};
function inside(range:Range,x:number,y:number) {
  return Array.from(range.getClientRects()).some(r=>r.width && x>=r.left-1 && x<=r.right+1 && y>=r.top && y<=r.bottom);
}
const editableElement=(node:Node)=>node instanceof Element?node:node.parentElement;
function span(from:Range,to:Range) {
  const range=from.cloneRange(),forward=from.compareBoundaryPoints(Range.START_TO_START,to)<=0;
  if(forward)range.setEnd(to.startContainer,to.startOffset);
  else range.setStart(to.startContainer,to.startOffset);
  return range;
}
function editorPoint(editor:HTMLElement,x:number,y:number) {
  const hit=document.elementFromPoint(x,y);
  if(!editor.contains(hit) || hit?.closest('[contenteditable=false],button,input,textarea,iframe'))return;
  const range=document.caretRangeFromPoint(x,y);
  if(!range || !editor.contains(range.startContainer) || editableElement(range.startContainer)?.closest('[contenteditable=false]'))return;
  return range;
}

export function useNoteTextDrop(shell:RefObject<HTMLElement|null>, session:DraftSession, apply:Apply, notify:(text:string)=>void,
  revealEditor:()=>void,showTextDrop?:(visible:boolean)=>void) {
  const revealDestination=useEffectEvent(revealEditor);
  useEffect(()=>{
    const layout=shell.current?.closest<HTMLElement>('.qr-reading-layout');
    const editor=shell.current?.querySelector<HTMLElement>('.qd-writer-content');
    const seed=shell.current?.querySelector<HTMLElement>('[data-note-source]');
    if(!layout || !editor || !seed)return;
    // In the unified workspace the work panel is a sibling of the editor.
    // The older reading layout still owns its own work panel.
    const workspace=layout.closest<HTMLElement>('.qds-desk')??layout;
    let remembered:{range:Range;body:string}|undefined;
    let selectingEditor=false;
    let cancel: (()=>void)|undefined;
    let mounted=true;
    let interaction=0;
    let dropped:Range|undefined;
    function touched() {interaction++;}
    function remember() {
      if(dropped) {
        const selection=editor!.ownerDocument.getSelection();
        if(!selection?.rangeCount || selection.isCollapsed || selection.getRangeAt(0)!==dropped) {
          dropped=undefined;delete editor!.dataset.dropSelection;
        }
      }
      if(cancel || !selectingEditor)return;
      const sel=getSelection(),r=sel?.rangeCount?sel.getRangeAt(0):undefined;
      if(!r || !editor!.contains(r.commonAncestorContainer))return;
      remembered=!r.collapsed && !editableElement(r.startContainer)?.closest('[contenteditable=false]')
        ? {range:r.cloneRange(),body:session.view.body}:undefined;
    }
    function press(e:PointerEvent) {
      if(e.button!==0 || !e.isPrimary || cancel || !(e.target instanceof Element))return;
      selectingEditor=editor!.contains(e.target);
      if(selectingEditor){remembered=undefined;return;}
      const surface=e.target.closest<HTMLElement>('.qd-answer-content,.qd-result-prose');
      if(surface?.closest('dialog[open]'))return;
      const origin=surface?.closest<HTMLElement>('.qn-work-text');
      if(!surface || origin?.dataset.workNote!==session.noteId || editor!.getAttribute('aria-readonly')==='true')return;
      const selection=getSelection();
      if(!selection?.rangeCount || selection.isCollapsed)return;
      const source=selection.getRangeAt(0).cloneRange();
      if(!surface.contains(source.commonAncestorContainer) || !inside(source,e.clientX,e.clientY))return;
      const markdown=selectedMarkdown(surface);
      if(!markdown.trim())return;
      const owner=interaction;
      const body=session.view.body,pre=remembered?.body===body?remembered.range:undefined;
      const sourceStart={x:e.clientX,y:e.clientY},pointerId=e.pointerId;
      const main=editor!.closest<HTMLElement>('.qr-reading-main');
      const compact=!!editor!.closest('.qds-paper[hidden]');
      const overlay=compact||main&&getComputedStyle(main).visibility==='hidden';
      let cursor=sourceStart, dwell:Point|undefined, anchor:Range|undefined, current:Range|undefined, replace:Range|undefined;
      let visual:ReturnType<typeof dropVisual>|undefined, timer:number|undefined, frame:number|undefined;
      // Keep the source selection when its text is pressed a second time.
      e.preventDefault();
      surface.setPointerCapture(pointerId);
      function disarm() { window.clearTimeout(timer);timer=undefined;dwell=undefined;anchor=undefined; }
      function update(shift:boolean) {
        if(!visual)return;
        const {x,y}=cursor,previous=current;
        current=editorPoint(editor!,x,y);replace=undefined;
        if(!current){disarm();visual.move(x,y,'拖至正文');return;}
        if(pre && editor!.contains(pre.commonAncestorContainer) && inside(pre,x,y)){
          disarm();replace=pre;
        }else{
          if(!anchor && shift)anchor=(previous??current).cloneRange();
          if(!anchor && (!dwell || Math.hypot(x-dwell.x,y-dwell.y)>5)){
            disarm();dwell={x,y};
            timer=window.setTimeout(()=>{
              if(!current || !visual)return;
              anchor=current.cloneRange();visual.move(cursor.x,cursor.y,'拖过要替换的原文',current);
            },450);
          }
          if(anchor) {const selected=span(anchor,current);if(!selected.collapsed && selected.toString().length)replace=selected;}
        }
        visual.move(x,y,replace?'松手替换':anchor?'拖过要替换的原文':'松手插入 · 稍停可划选',current,replace);
      }
      function autoScroll() {
        if(!visual)return;
        const scroll=layout!.querySelector<HTMLElement>('.qr-reading-main');
        if(scroll && current && scroll.scrollHeight>scroll.clientHeight) {
          const box=scroll.getBoundingClientRect();
          const dy=cursor.y<box.top+28?-8:cursor.y>box.bottom-28?8:0;
          if(dy){const before=scroll.scrollTop;scroll.scrollTop+=dy;if(before!==scroll.scrollTop)update(false);}
        }
        frame=requestAnimationFrame(autoScroll);
      }
      function move(event:PointerEvent){
        if(event.pointerId!==pointerId)return;
        cursor={x:event.clientX,y:event.clientY};
        if(!visual){
          if(Math.hypot(cursor.x-sourceStart.x,cursor.y-sourceStart.y)<5)return;
          visual=dropVisual(source,sourceStart.x,sourceStart.y);
          selection!.removeAllRanges();
          layout!.dataset.textDrop='true';
          if(compact)showTextDrop?.(true);
          frame=requestAnimationFrame(autoScroll);
        }
        if(event.cancelable)event.preventDefault();
        update(event.shiftKey);
      }
      function end() {
        if(visual && source.startContainer.isConnected && !selection!.rangeCount)selection!.addRange(source);
        disarm();if(frame!==undefined)cancelAnimationFrame(frame);
        visual?.close();delete layout!.dataset.textDrop;
        if(compact&&visual)showTextDrop?.(false);
        window.removeEventListener('pointermove',move,true);
        window.removeEventListener('pointerup',release,true);
        window.removeEventListener('pointercancel',end,true);
        window.removeEventListener('blur',end);
        window.removeEventListener('keydown',keys,true);
        surface!.removeEventListener('lostpointercapture',end);
        if(surface!.hasPointerCapture(pointerId))surface!.releasePointerCapture(pointerId);
        cancel=undefined;
      }
      function keys(event:KeyboardEvent){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();end();}}
      function release(event:PointerEvent) {
        if(event.pointerId!==pointerId)return;
        cursor={x:event.clientX,y:event.clientY};
        update(event.shiftKey);
        const target=replace??current;
        const moved=!!visual;
        end();
        if(!moved){selection!.collapseToEnd();return;}
        if(!target || !current || !surface!.isConnected || !source.startContainer.isConnected)return;
        event.preventDefault();event.stopPropagation();
        if(session.view.body!==body || session.view.conflict || editor!.getAttribute('aria-readonly')==='true'){
          notify('正文已更新，请重新选择落点。');return;
        }
        const atStart=target.cloneRange();atStart.collapse(true);
        const atEnd=target.cloneRange();atEnd.collapse(false);
        const start=noteCaretOffset(editor!,seed!,body,atStart);
        const finish=noteCaretOffset(editor!,seed!,body,atEnd);
        if(start===undefined || finish===undefined || start>finish || (!target.collapsed && start===finish)){
          notify('无法定位这段正文，请重新选择文字。');return;
        }
        remembered=undefined;
        const replacing=!target.collapsed;
        if(overlay)revealDestination();
        landText(current,cursor.x,cursor.y,replacing);
        const oldBody=body;
        void apply(makeSelection(body,start,finish),markdown,{expectedBody:body}).then(()=>{
          const after=session.view.body;
          const insertedEnd=after.length-(oldBody.length-finish);
          // Wait for the editable Markdown to hydrate and, in narrow windows,
          // for the stacked editor to be visible again.
          requestAnimationFrame(()=>{
            if(!mounted || owner!==interaction || session.view.body!==after)return;
            const range=resolveNoteRange(editor!,seed!,after,makeSelection(after,start,insertedEnd));
            if(!range)return;
            editor!.focus({preventScroll:true});
            const sel=editor!.ownerDocument.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
            if(sel?.rangeCount) {
              dropped=sel.getRangeAt(0);editor!.dataset.dropSelection='true';
            }
            if(replacing)revealDrop(range);
          });
        }).catch((error:unknown)=>{if(mounted)notify(error instanceof Error?error.message:'这次拖入未保存，请重试。');});
      }
      cancel=end;
      window.addEventListener('pointermove',move,{capture:true,passive:false});
      window.addEventListener('pointerup',release,true);
      window.addEventListener('pointercancel',end,true);
      window.addEventListener('blur',end);
      window.addEventListener('keydown',keys,true);
      surface.addEventListener('lostpointercapture',end);
    }
    function keySelection(e:KeyboardEvent) { selectingEditor=editor!.contains(e.target as Node); }
    document.addEventListener('pointerdown',touched,true);
    document.addEventListener('keydown',touched,true);
    workspace.addEventListener('keydown',keySelection,true);
    workspace.addEventListener('pointerdown',press,true);
    document.addEventListener('selectionchange',remember);
    return ()=>{
      mounted=false;cancel?.();delete editor.dataset.dropSelection;
      document.removeEventListener('pointerdown',touched,true);
      document.removeEventListener('keydown',touched,true);
      workspace.removeEventListener('keydown',keySelection,true);
      workspace.removeEventListener('pointerdown',press,true);
      document.removeEventListener('selectionchange',remember);
    };
  },[shell,session,apply,notify,showTextDrop]);
}
