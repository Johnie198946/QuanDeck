import {useEffect, useRef, useState, type PointerEvent, type RefObject} from 'react';
import {createPortal} from 'react-dom';
import type {IdeaConnection,IdeaPorts as PortSelection,IdeaSide} from '../../data/noteIdeaFlow';
import './note-idea-flow.css';

const sides = ['top','right','bottom','left'] as const;

export function IdeaPorts({id, active, choose, connect}:{
  id:string;
  active:boolean;
  choose:()=>void;
  connect:(to?:string,ports?:PortSelection)=>void;
}) {
  const start = useRef<{x:number;y:number}>(undefined);
  const dragged=useRef(false);
  const [preview,setPreview]=useState<{x:number;y:number;toX:number;toY:number;snapped:boolean}>();
  const target=useRef<HTMLElement>(undefined);
  function clearTarget() {
    if(target.current)delete target.current.dataset.magnetic;
    target.current=undefined;
  }
  useEffect(()=>()=>{if(target.current)delete target.current.dataset.magnetic;},[]);
  function nearest(event:PointerEvent<HTMLButtonElement>) {
    const host=event.currentTarget.closest('.qd-note-edit');
    if(!host)return;
    const hit=document.elementFromPoint(event.clientX,event.clientY);
    if(!host.closest('.qr-reading-main')?.contains(hit) && !host.contains(hit))return;
    const hitCard=hit?.closest<HTMLElement>('[data-idea-card]');
    let best:{port:HTMLElement;id:string;side:IdeaSide;x:number;y:number;distance:number}|undefined;
    for(const port of host.querySelectorAll<HTMLElement>('[data-idea-port]')) {
      const card=port.closest<HTMLElement>('[data-idea-card]');
      const candidate=card?.dataset.ideaCard;
      if(!candidate || candidate===id)continue;
      const rect=port.getBoundingClientRect();
      const scroll=host.closest('.qr-reading-main')?.getBoundingClientRect();
      const x=(rect.left+rect.right)/2,y=(rect.top+rect.bottom)/2;
      if(!rect.width || scroll && (x<scroll.left || x>scroll.right || y<scroll.top || y>scroll.bottom))continue;
      const distance=Math.hypot(event.clientX-x,event.clientY-y);
      if(distance>28 && card!==hitCard)continue;
      if(!best || distance<best.distance)best={port,id:candidate,side:port.dataset.ideaPort as IdeaSide,x,y,distance};
    }
    return best;
  }
  function move(event:PointerEvent<HTMLButtonElement>) {
    const origin=start.current;
    if(!origin || !dragged.current && Math.hypot(event.clientX-origin.x,event.clientY-origin.y)<6)return;
    dragged.current=true;
    const snap=nearest(event);
    if(target.current!==snap?.port) {
      clearTarget();
      if(snap){target.current=snap.port;snap.port.dataset.magnetic='true';}
    }
    setPreview({...origin,toX:snap?.x ?? event.clientX,toY:snap?.y ?? event.clientY,snapped:!!snap});
  }
  function finish(event:PointerEvent<HTMLButtonElement>,fromSide:IdeaSide) {
    const origin=start.current;
    const moved=dragged.current || !!origin && Math.hypot(event.clientX-origin.x,event.clientY-origin.y)>=6;
    const snap=moved ? nearest(event) : undefined;
    start.current=undefined;
    dragged.current=moved;
    setPreview(undefined);
    clearTarget();
    if(snap)connect(snap.id,{fromSide,toSide:snap.side});
  }
  return <div className="qn-idea-ports" data-connecting={active || undefined}>
    {sides.map((side,index)=><button key={side} type="button" className={'qn-idea-port '+side} data-idea-port={side} tabIndex={index===1?0:-1}
      aria-label="从这张卡连接思路" aria-pressed={active} title="拖到另一张卡片"
      onPointerDown={event=>{
        if(event.button!==0)return;
        dragged.current=false;
        const rect=event.currentTarget.getBoundingClientRect();
        start.current={x:(rect.left+rect.right)/2,y:(rect.top+rect.bottom)/2};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={event=>finish(event,side)}
      onPointerCancel={()=>{start.current=undefined;dragged.current=false;setPreview(undefined);clearTarget();}}
      onClick={event=>{if(!dragged.current || !event.detail)choose();dragged.current=false;}}/>)}
    {preview && createPortal(<svg className="qn-idea-drag-line" data-snapped={preview.snapped || undefined} aria-hidden="true">
      <line x1={preview.x} y1={preview.y} x2={preview.toX} y2={preview.toY}/>
      {preview.snapped && <circle className="qn-idea-snap-ring" cx={preview.toX} cy={preview.toY} r="10"/>}
    </svg>,document.body)}
  </div>;
}

function wirePoint(card:DOMRect, side:IdeaSide, bounds:DOMRect, scale:number) {
  const dx=side==='left'?-1:side==='right'?1:0;
  const dy=side==='top'?-1:side==='bottom'?1:0;
  return {
    x:(card.left+card.width*(1+dx)/2-bounds.left)/scale,
    y:(card.top+card.height*(1+dy)/2-bounds.top)/scale,
    dx,dy,
  };
}

export function IdeaWires({root,connections}:{root:RefObject<HTMLElement|null>;connections:IdeaConnection[]}) {
  const layer=useRef<SVGSVGElement>(null);
  const [paths,setPaths]=useState<{key:string;path:string;tip:string;pending:boolean}[]>([]);
  useEffect(()=>{
    const host=root.current;
    const svg=layer.current;
    if(!host || !svg)return;
    let frame=0;
    const resize=new ResizeObserver(queue);
    const observed=new Set<HTMLElement>();
    function queue() {
      if(frame)return;
      frame=requestAnimationFrame(()=>{
        frame=0;
        const bounds=svg!.getBoundingClientRect(), scale=bounds.width / svg!.clientWidth || 1;
        const cards=new Map<string,DOMRect>();
        const visible=new Set(host!.querySelectorAll<HTMLElement>('[data-idea-card]'));
        for(const card of observed)if(!visible.has(card)){resize.unobserve(card);observed.delete(card);}
        for(const card of visible) {
          if(!observed.has(card)){resize.observe(card);observed.add(card);}
          cards.set(card.dataset.ideaCard!,card.getBoundingClientRect());
        }
        const next=connections.flatMap(edge=>{
          const from=cards.get(edge.from), to=cards.get(edge.to);
          if(!from?.width || !to?.width)return [];
          const a=wirePoint(from,edge.fromSide ?? 'right',bounds,scale);
          const b=wirePoint(to,edge.toSide ?? 'right',bounds,scale);
          const length=Math.min(45,Math.max(14,Math.hypot(a.x-b.x,a.y-b.y)/4));
          const x=b.x+b.dx*2,y=b.y+b.dy*2;
          const path=a.dx===1 && b.dx===1
            ? `M ${a.x} ${a.y} H ${Math.max(a.x,b.x)+14} V ${b.y} H ${x}`
            : `M ${a.x} ${a.y} C ${a.x+a.dx*length} ${a.y+a.dy*length}, ${x+b.dx*length} ${y+b.dy*length}, ${x} ${y}`;
          const tip=`M ${x+b.dx*5-b.dy*3} ${y+b.dy*5+b.dx*3} L ${x} ${y} L ${x+b.dx*5+b.dy*3} ${y+b.dy*5-b.dx*3}`;
          return [{key:JSON.stringify([edge.from,edge.to,edge.input?.id]),path,tip,pending:!edge.input}];
        });
        setPaths(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
      });
    }
    const mutations=new MutationObserver(records=>{
      if(records.some(record=>!svg.contains(record.target)))queue();
    });
    mutations.observe(host,{childList:true,subtree:true});
    resize.observe(host);
    host.addEventListener('scroll',queue,true);
    queue();
    return ()=>{cancelAnimationFrame(frame);resize.disconnect();mutations.disconnect();host.removeEventListener('scroll',queue,true);};
  },[root,connections]);
  return <svg ref={layer} className="qn-idea-wires" aria-hidden="true">{paths.map(path=><g key={path.key} data-pending={path.pending || undefined}><path d={path.path}/><path d={path.tip}/></g>)}</svg>;
}
