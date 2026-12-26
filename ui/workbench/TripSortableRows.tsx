import { effectsReduced } from '../../src/components/ui/useReducedEffects';
import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import type {TripItem} from '../../src/data/tripPlan';

type Props = {
  items: TripItem[];
  busy: boolean;
  expanded?: string;
  onMove: (id:string, beforeId:string | undefined)=>Promise<boolean>;
  children: (item:TripItem, index:number)=>ReactNode;
};

export function TripSortableRows({items,busy,expanded,onMove,children}:Props) {
  const list = useRef<HTMLOListElement>(null);
  const active = useRef<string | undefined>(undefined);
  const previous = useRef(new Map<string,number>());
  const [preview,setPreview] = useState<string[]>();
  const ids = items.map(item=>item.id);
  const byId = new Map(items.map(item=>[item.id,item]));
  const order = preview && preview.length===ids.length && preview.every(id=>byId.has(id)) ? preview : ids;

  function updateOrder(next:string[]) {
    if (order.every((id,index)=>id===next[index])) return;
    previous.current.clear();
    for (const row of list.current?.children ?? []) {
      const el = row as HTMLElement;
      previous.current.set(el.dataset.tripRow!,el.getBoundingClientRect().top);
    }
    setPreview(next);
  }

  useLayoutEffect(()=>{
    if (!list.current || !previous.current.size) return;
    const animate = !effectsReduced();
    for (const row of list.current.children) {
      const el = row as HTMLElement;
      const old = previous.current.get(el.dataset.tripRow!);
      el.getAnimations().forEach(animation=>animation.cancel());
      if (animate && old!==undefined && el.dataset.tripRow!==active.current) {
        const dy = old-el.getBoundingClientRect().top;
        if (Math.abs(dy)>1) el.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],
          {duration:185,easing:'cubic-bezier(.2,.75,.25,1)'});
      }
    }
    previous.current.clear();
  },[preview]);

  function cancel() {
    active.current=undefined;
    setPreview(undefined);
    previous.current.clear();
  }

  async function finish(id:string,next:string[]) {
    active.current=undefined;
    try {
      if (!ids.every((value,index)=>value===next[index])) await onMove(id,next[next.indexOf(id)+1]);
    } finally { cancel(); }
  }

  return <ol className="qtrip-sortable" ref={list}
    onDragOver={event=>{
      const id=active.current, container=list.current;
      if (!id || !container) return;
      event.preventDefault();
      event.dataTransfer.dropEffect='move';
      const others=order.filter(value=>value!==id);
      const rows=new Map(Array.from(container.children,child=>[(child as HTMLElement).dataset.tripRow,child as HTMLElement]));
      // Use layout positions, so the animated neighbours cannot move the insertion boundary under the pointer.
      const top=container.getBoundingClientRect().top;
      const slot=others.findIndex(value=>{
        const row=rows.get(value)!;
        return event.clientY < top+row.offsetTop+row.offsetHeight/2;
      });
      const next=[...others];
      next.splice(slot<0?others.length:slot,0,id);
      updateOrder(next);
    }}
    onDrop={event=>{
      if(!active.current)return;
      event.preventDefault();
      event.stopPropagation();
      void finish(active.current,order);
    }}>
    {order.map((id,index)=>{
      const item=byId.get(id)!;
      return <li key={id} data-trip-row={id} data-expanded={expanded===id}
        data-dragging={active.current===id || undefined} draggable={!busy && order.length>1}
        onDragStart={event=>{
          if(busy || !(event.target instanceof Element) || event.target.closest('.qtrip-detail,input,textarea,[contenteditable=true],iframe,a')){
            event.preventDefault();return;
          }
          active.current=id;
          event.dataTransfer.effectAllowed='move';
          event.dataTransfer.setData('application/x-quandeck-trip-item',id);
          setPreview([...ids]);
        }} onDragEnd={()=>{if(active.current)cancel();}}
        onKeyDown={event=>{
          if(!event.altKey || !['ArrowUp','ArrowDown'].includes(event.key) || !(event.target instanceof Element) || !event.target.closest('.qtrip-row'))return;
          event.preventDefault();
          if(busy)return;
          const to=index+(event.key==='ArrowUp'?-1:1);
          if(to<0 || to>=order.length)return;
          const next=[...order];next.splice(index,1);next.splice(to,0,id);
          updateOrder(next);
          void finish(id,next);
        }}>
        {children(item,index)}
      </li>;
    })}
  </ol>;
}
