import {useLayoutEffect,useRef,type PointerEvent} from 'react';

type Gesture={
  row:HTMLButtonElement;pointer:number;rows:HTMLButtonElement[];pane:HTMLElement;
  start:number;scroll:number;y:number;top:number;bottom:number;step:number;
  frame?:number;offset:number;dragging:boolean;
};

// Pointer capture keeps a single row under the pointer. The book is never
// reordered during a drag. Neighbours just make room until the drop commits.
export function usePageDrag(version:number,query:string,move:(id:string,offset:number)=>Promise<void>){
  const gesture=useRef<Gesture>(undefined);
  const skipClick=useRef(false);
  function clear(){
    const g=gesture.current;
    if(!g)return;
    gesture.current=undefined;
    if(g.frame!==undefined)cancelAnimationFrame(g.frame);
    if(g.row.hasPointerCapture(g.pointer))g.row.releasePointerCapture(g.pointer);
    delete g.row.dataset.lifted;
    for(const row of g.rows)row.style.removeProperty('transform');
  }
  useLayoutEffect(()=>clear,[version,query]);
  function cancel(){
    const moving=!!gesture.current;
    clear();
    return moving;
  }
  function start(event:PointerEvent<HTMLButtonElement>){
    skipClick.current=false;
    const row=event.currentTarget;
    if(query||gesture.current||row.getAttribute('aria-disabled')==='true'||event.button!==0||!event.isPrimary||
      event.pointerType==='touch'&&!(event.target as Element).closest('[data-grip]'))return;
    const pane=row.parentElement!;
    const rows=Array.from(pane.querySelectorAll<HTMLButtonElement>('[data-page]'));
    if(rows.length<2)return;
    const {top,bottom}=pane.getBoundingClientRect();
    const step=rows[1].offsetTop-rows[0].offsetTop;
    if(!step)return;
    row.setPointerCapture(event.pointerId);
    gesture.current={row,pointer:event.pointerId,rows,pane,start:event.clientY,scroll:pane.scrollTop,
      y:event.clientY,top,bottom,step,offset:0,dragging:false};
  }
  function position(g:Gesture){
    const {row,pane,y,rows,step}=g;
    const index=rows.indexOf(row);
    const delta=y-g.start+pane.scrollTop-g.scroll;
    const amount=Math.max(-index*step,Math.min((rows.length-1-index)*step,delta));
    row.style.transform='translateY('+amount+'px)';
    const offset=Math.round(amount/step);
    if(offset!==g.offset){
      g.offset=offset;
      rows.forEach((other,i)=>{
        if(other===row)return;
        const shift=i>index&&i<=index+offset?-step:i<index&&i>=index+offset?step:0;
        other.style.transform=shift?'translateY('+shift+'px)':'';
      });
    }
  }
  function scroll(g:Gesture){
    const delta=Math.max(-12,Math.min(12,Math.round((Math.min(0,g.y-g.top-36)+Math.max(0,g.y-g.bottom+36))/3)));
    if(!delta||g.frame!==undefined)return;
    g.frame=requestAnimationFrame(()=>{
      g.frame=undefined;
      if(gesture.current!==g)return;
      const old=g.pane.scrollTop;
      g.pane.scrollTop+=delta;
      if(g.pane.scrollTop===old)return;
      position(g);scroll(g);
    });
  }
  function drag(event:PointerEvent<HTMLButtonElement>){
    const g=gesture.current;
    if(!g||event.pointerId!==g.pointer)return;
    g.y=event.clientY;
    if(!g.dragging){
      if(Math.abs(g.y-g.start)<5)return;
      g.dragging=skipClick.current=true;
      g.row.dataset.lifted='';
    }
    position(g);scroll(g);
  }
  function drop(event:PointerEvent<HTMLButtonElement>){
    const g=gesture.current;
    if(!g||event.pointerId!==g.pointer)return;
    if(!g.dragging){clear();return}
    g.y=event.clientY;
    position(g);
    if(g.frame!==undefined)cancelAnimationFrame(g.frame);
    if(!g.offset){clear();return}
    const id=g.row.dataset.page!;
    void move(id,g.offset).finally(()=>{if(gesture.current===g)clear()});
  }
  return {cancel,skipClick,handlers:{onPointerDown:start,onPointerMove:drag,onPointerUp:drop,onPointerCancel:clear,
    onLostPointerCapture:(e:PointerEvent)=>{if(e.buttons&&e.pointerId===gesture.current?.pointer)clear()}}};
}
