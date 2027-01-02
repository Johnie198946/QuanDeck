import {useEffect,useRef,type PointerEvent,type KeyboardEvent} from 'react';
import {flushSync} from 'react-dom';

type Drag={id:number;top:number;active:boolean;closed:boolean;button:HTMLButtonElement;x:number;y:number;frame?:number};

// Capture only on the capsule. A tap remains a normal click. A press followed
// by a downward stroke can inspect several choices without acknowledging any.
export function useTaskScrub(open:boolean,show:()=>void,close:()=>void){
  const drag=useRef<Drag|null>(null);
  const skip=useRef(false);
  useEffect(()=>()=>{
    if(drag.current?.frame!==undefined)cancelAnimationFrame(drag.current.frame);
  },[]);
  function hit({button,x,y}:Drag){
    const root=button.parentElement!;
    const list=root.querySelector<HTMLElement>('.qd-task-choices');
    const node=document.elementFromPoint(x,y);
    if(!node||!root.contains(node))return;
    if(!list&&node.closest('.qd-chat-task'))return root.querySelector<HTMLButtonElement>('button.qd-chat-task-preview');
    if(!list)return;
    const bounds=list.getBoundingClientRect();
    const trigger=button.getBoundingClientRect();
    if(y<bounds.top||y>bounds.bottom||x<Math.min(bounds.left,trigger.left)||x>Math.max(bounds.right,trigger.right))return;
    const chips=list.querySelectorAll<HTMLButtonElement>('.qd-task-chip');
    return Array.from(chips).find((el,i)=>{
      const r=el.getBoundingClientRect();
      return (i===0||y>=r.top-2)&&(i===chips.length-1||y<=r.bottom+2);
    });
  }
  // Keep following the pointer even when more rows are initially offscreen.
  // Stop as soon as it leaves the edge, the list ends or capture is lost.
  function follow(d:Drag){
    if(drag.current!==d||!d.button.isConnected)return;
    if(d.frame!==undefined)cancelAnimationFrame(d.frame);
    const next=hit(d);
    if(!next?.classList.contains('qd-task-chip'))return;
    if(next!==document.activeElement)next.focus({preventScroll:true});
    const list=next.parentElement!,box=list.getBoundingClientRect();
    const direction=d.y<box.top+18?-1:d.y>box.bottom-18?1:0;
    if(!direction||list.scrollHeight<=list.clientHeight)return;
    const start=performance.now();
    d.frame=requestAnimationFrame(now=>{
      const top=list.scrollTop;
      list.scrollTop+=direction*Math.min(12,Math.max(2,(now-start)*.25));
      if(top!==list.scrollTop)follow(d);
    });
  }
  function finish(abort:boolean){
    const d=drag.current;
    drag.current=null;
    if(!d)return;
    const {button,id,active,closed}=d;
    if(d.frame!==undefined)cancelAnimationFrame(d.frame);
    delete button.parentElement?.dataset.scrubbing;
    if(button.hasPointerCapture(id))button.releasePointerCapture(id);
    skip.current=active;
    if(active&&abort&&closed)close();
  }
  return {
    skipClick:()=>skip.current,
    cancel:(e:KeyboardEvent)=>{
      if(e.key==='Escape'&&drag.current?.active){
        e.preventDefault();e.stopPropagation();finish(true);close();
      }
    },
    handlers:{
      onPointerDown(e:PointerEvent<HTMLButtonElement>){
        if(!e.isPrimary||e.button!==0)return;
        skip.current=false;
        const button=e.currentTarget;
        button.setPointerCapture(e.pointerId);
        drag.current={button,id:e.pointerId,top:e.clientY,x:e.clientX,y:e.clientY,active:false,closed:!open};
      },
      onPointerMove(e:PointerEvent<HTMLButtonElement>){
        const d=drag.current;
        if(!d||e.pointerId!==d.id)return;
        if(!d.active){
          if(e.clientY-d.top<8)return;
          d.active=true;
          d.button.parentElement!.dataset.scrubbing='true';
          if(d.closed)flushSync(show);
        }
        d.x=e.clientX;d.y=e.clientY;follow(d);
      },
      onPointerUp(e:PointerEvent<HTMLButtonElement>){
        if(e.pointerId!==drag.current?.id)return;
        const next=drag.current.active&&hit({...drag.current,x:e.clientX,y:e.clientY});
        finish(!next);
        if(next)next.click();
      },
      onLostPointerCapture(e:PointerEvent<HTMLButtonElement>){
        if(drag.current?.id===e.pointerId)finish(true);
      },
    },
  };
}
