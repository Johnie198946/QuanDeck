import {useEffect,useLayoutEffect,useRef,useState} from 'react';

// One transient palette for the focused object. Leaving it is always safe:
// changes go through the ordinary paragraph transaction as they are made.
export function useObjectTools(){
 const root=useRef<HTMLDivElement>(null);
 const [active,show]=useState(false);
 // Move the caret as part of the same commit as the inserted row. Waiting
 // for the next animation frame can send fast typing to the old field.
 const focus=useRef<((node:HTMLDivElement)=>HTMLElement|undefined)|undefined>(undefined);
 useLayoutEffect(()=>{
   const target=focus.current;
   focus.current=undefined;
   if(!target||!root.current)return;
   const next=target(root.current);
   if(next){next.focus();getSelection()?.selectAllChildren(next)}
 });
 useEffect(()=>{
   if(!active)return;
   const leave=(e:Event)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))show(false)};
   const hide=(e:KeyboardEvent)=>{
     if(e.key!=='Escape'||e.isComposing||e.defaultPrevented||!root.current?.contains(e.target as Node))return;
     e.preventDefault();show(false);
   };
   document.addEventListener('pointerdown',leave,true);
   document.addEventListener('focusin',leave,true);
   document.addEventListener('keydown',hide);
   return ()=>{
     document.removeEventListener('pointerdown',leave,true);
     document.removeEventListener('focusin',leave,true);
     document.removeEventListener('keydown',hide);
   };
 },[active]);
 return {root,active,show,focus};
}
