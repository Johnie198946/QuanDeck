import {useLayoutEffect,useRef} from 'react';
import {effectsReduced,useReducedEffects} from '../../src/components/ui/useReducedEffects';

const easing='cubic-bezier(.22,.75,.3,1)';

// Read only on an actual move. Follow the same splice as the rows, including
// repeated destinations, without using a place name as a persistent identity.
export function useTripReorder(){
  const list=useRef<HTMLOListElement>(null);
  const before=useRef<number[]>([]);
  const animations=useRef<Animation[]>([]);
  const reduced=useReducedEffects();
  function capture(from:number,to:number){
    const root=list.current;
    if(!root||from===to||from<0||to<0||effectsReduced())return;
    const top=root.getBoundingClientRect().top;
    const offsets=Array.from(root.children,row=>row.getBoundingClientRect().top-top);
    offsets.splice(to,0,...offsets.splice(from,1));
    before.current=offsets;
  }
  function stop(){
    animations.current.forEach(run=>run.cancel());
    animations.current=[];
  }
  useLayoutEffect(()=>stop,[reduced]);
  useLayoutEffect(()=>{
    const offsets=before.current,root=list.current;
    if(!offsets.length)return;
    before.current=[];
    stop();
    if(!root||reduced||offsets.length!==root.children.length)return;
    const top=root.getBoundingClientRect().top;
    const rows=Array.from(root.children,row=>({row,offset:row.getBoundingClientRect().top-top}));
    rows.forEach(({row,offset},i)=>{
      const dy=offsets[i]-offset;
      if(Math.abs(dy)<1||row.hasAttribute('data-dragging'))return;
      const run=row.animate([{translate:'0 '+dy+'px'},{translate:'0 0'}],{duration:195,easing});
      run.id='qd-trip-reorder';
      animations.current.push(run);
    });
  });
  return {list,capture};
}

// Only called after an accepted edit. The ring never obscures the pointer,
// moves a drop target or delays saving, undo, focus or the next gesture.
export function useTripLanding(){
  const current=useRef<Animation>(undefined);
  const reduced=useReducedEffects();
  useLayoutEffect(()=>()=>current.current?.cancel(),[reduced]);
  return (row:Element|null|undefined)=>{
    current.current?.cancel();
    if(!row||effectsReduced()||!row.getClientRects().length)return;
    current.current=row.animate([
      {boxShadow:'0 0 0 2px var(--qd-blue-light)'},
      {boxShadow:'0 0 0 5px transparent'},
    ],{duration:530,easing:'ease-out'});
    current.current.id='qd-trip-landing';
  };
}
