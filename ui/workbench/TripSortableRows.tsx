import {useRef,useState,type ReactNode} from 'react';
import {useTripLanding,useTripReorder} from './tripRowMotion';
import './trip-gestures.css';
import type {TripItem} from '../../src/data/tripPlan';

type Props = {
  items: TripItem[];
  busy: boolean;
  expanded?: string;
  onMove: (id:string, beforeId:string | undefined)=>Promise<boolean>;
  children: (item:TripItem, index:number)=>ReactNode;
};

export function TripSortableRows({items,busy,expanded,onMove,children}:Props) {
  const {list,capture}=useTripReorder();
  const landed=useTripLanding();
  const active = useRef<string | undefined>(undefined);
  const [preview,setPreview] = useState<string[]>();
  const ids = items.map(item=>item.id);
  const byId = new Map(items.map(item=>[item.id,item]));
  const order = preview && preview.length===ids.length && preview.every(id=>byId.has(id)) ? preview : ids;

  function updateOrder(id:string,next:string[]) {
    const from=order.indexOf(id),to=next.indexOf(id);
    if(from===to)return;
    capture(from,to);
    setPreview(next);
  }

  function cancel() {
    if(active.current)capture(order.indexOf(active.current),ids.indexOf(active.current));
    active.current=undefined;
    setPreview(undefined);
  }

  async function finish(id:string,next:string[]) {
    active.current=undefined;
    const from=ids.indexOf(id),to=next.indexOf(id);
    let saved=false;
    try {
      if(from!==to)saved=await onMove(id,next[to+1]);
    } finally {
      if(saved)landed(list.current?.querySelector('[data-trip-row="'+CSS.escape(id)+'"] > .qtrip-card'));
      else capture(to,from);
      setPreview(undefined);
    }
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
      updateOrder(id,next);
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
          updateOrder(id,next);
          void finish(id,next);
        }}>
        {children(item,index)}
      </li>;
    })}
  </ol>;
}
