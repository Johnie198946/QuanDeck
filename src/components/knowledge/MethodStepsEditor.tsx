import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { MAX_METHOD_STEPS } from '../../data/canvasMethod';
import { Icon } from '../ui/Icon';

type SortPreview = {from:number; to:number; dy:number; stride:number};
type Props = {steps:string[]; onChange:(steps:string[])=>void};

function reordered<T>(values:T[], from:number, to:number) {
  const result=[...values];
  result.splice(to,0,result.splice(from,1)[0]);
  return result;
}

function scrollContainer(element:HTMLElement) {
  for(let parent=element.parentElement;parent;parent=parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight>parent.clientHeight) return parent;
  }
  return null;
}

export function MethodStepsEditor({steps,onChange}:Props) {
  const list=useRef<HTMLDivElement>(null);
  const addButton=useRef<HTMLButtonElement>(null);
  // Persisted methods store strings and may contain identical or empty steps.
  // Local keys keep each textarea, its selection and its manual size with its row.
  const [keys,setKeys]=useState(()=>steps.map((_,i)=>i));
  const serial=useRef(steps.length);
  const nextFocus=useRef<{index:number; selector:string; preventScroll?:boolean} | null>(null);
  const cancel=useRef<null | (()=>void)>(null);
  const gestureSteps=useRef<string[] | null>(null);
  const [preview,setPreview]=useState<SortPreview | null>(null);

  useLayoutEffect(()=>{
    if(keys.length!==steps.length) {
      setKeys(existing=>Array.from({length:steps.length},(_,i)=>existing[i] ?? serial.current++));
    }
    if(gestureSteps.current?.some((value,i)=>value!==steps[i]) || (gestureSteps.current && gestureSteps.current.length!==steps.length)) cancel.current?.();
    if(nextFocus.current) {
      const {index,selector,preventScroll}=nextFocus.current;
      const target=list.current?.children[index]?.querySelector<HTMLElement>(selector) ?? addButton.current;
      target?.focus({preventScroll});
      nextFocus.current=null;
    }
  },[keys,steps]);
  useEffect(()=>()=>cancel.current?.(),[]);

  function move(from:number,to:number,byPointer=false) {
    if(to===from || to<0 || to>=steps.length) return;
    nextFocus.current={index:to,selector:'.qd-step-grip',preventScroll:byPointer};
    setKeys(reordered(keys,from,to));
    onChange(reordered(steps,from,to));
  }

  function grab(e:ReactPointerEvent<HTMLButtonElement>,from:number) {
    const panel=list.current;
    if(!panel || steps.length<2 || e.button!==0 || !e.isPrimary || cancel.current) return;
    e.stopPropagation();
    e.preventDefault();
    const handle=e.currentTarget, pointer=e.pointerId;
    handle.focus({preventScroll:true});
    handle.setPointerCapture(pointer);
    const bounds=panel.getBoundingClientRect();
    const scale=bounds.height/parseFloat(getComputedStyle(panel).height);
    const boxes=Array.from(panel.children,el=>el.getBoundingClientRect());
    const active=boxes[from], gap=parseFloat(getComputedStyle(panel).rowGap) || 0;
    const stride=active.height/scale+gap;
    const startY=e.clientY;
    const scroller=scrollContainer(panel);
    let y=startY, destination=from, dragging=false, frame=0;
    gestureSteps.current=steps;

    function update() {
      const delta=y-startY+bounds.top-panel!.getBoundingClientRect().top;
      const lower=boxes[0].top-active.top, upper=boxes[boxes.length-1].bottom-active.bottom;
      const dy=Math.max(lower,Math.min(upper,delta));
      // Compare the positions where this particular card would land, accounting for unequal row heights.
      let best=Infinity;
      for(let i=0;i<boxes.length;i++) {
        const offset=i<from ? boxes[i].top-active.top : boxes[i].bottom-active.bottom;
        const distance=Math.abs(dy-offset);
        if(distance<best) {best=distance;destination=i;}
      }
      setPreview({from,to:destination,dy:dy/scale,stride});
    }

    function autoScroll() {
      frame=0;
      if(!scroller) return;
      const rect=scroller.getBoundingClientRect();
      const edge=Math.min(44,rect.height/4);
      const bottom=Math.min(rect.bottom,window.innerHeight), top=Math.max(0,rect.top);
      const distance=y>bottom-edge ? y-(bottom-edge) : Math.min(0,y-top-edge);
      const before=scroller.scrollTop;
      scroller.scrollTop+=Math.sign(distance)*Math.min(12,Math.ceil(Math.abs(distance)/4));
      if(before!==scroller.scrollTop) {
        update();
        frame=requestAnimationFrame(autoScroll);
      }
    }
    function pointerMove(event:PointerEvent) {
      if(event.pointerId!==pointer) return;
      y=event.clientY;
      if(!dragging && Math.abs(y-startY)<4) return;
      dragging=true;
      event.preventDefault();
      update();
      if(!frame) frame=requestAnimationFrame(autoScroll);
    }
    function end() {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove',pointerMove,true);
      window.removeEventListener('pointerup',drop,true);
      window.removeEventListener('pointercancel',abort,true);
      window.removeEventListener('keydown',escape,true);
      window.removeEventListener('blur',end);
      handle.removeEventListener('lostpointercapture',abort);
      if(handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      gestureSteps.current=null;
      cancel.current=null;
      setPreview(null);
    }
    function drop(event:PointerEvent) {
      if(event.pointerId!==pointer) return;
      if(dragging) {y=event.clientY;update();}
      end();
      if(dragging) move(from,destination,true);
    }
    function abort(event:PointerEvent) {if(event.pointerId===pointer) end();}
    function escape(event:KeyboardEvent) {
      if(event.key==='Escape') {event.preventDefault();event.stopPropagation();end();}
    }
    cancel.current=end;
    window.addEventListener('pointermove',pointerMove,{capture:true,passive:false});
    window.addEventListener('pointerup',drop,true);
    window.addEventListener('pointercancel',abort,true);
    window.addEventListener('keydown',escape,true);
    window.addEventListener('blur',end);
    handle.addEventListener('lostpointercapture',abort);
  }

  function offset(i:number) {
    if(!preview) return 0;
    const {from,to,dy,stride}=preview;
    if(i===from) return dy;
    if(i>=to && i<from) return stride;
    if(i>from && i<=to) return -stride;
    return 0;
  }

  return <div className="qd-method-steps" role="group" aria-label="执行步骤">
    <span className="qd-step-heading">执行步骤</span>
    <div ref={list} className="qd-step-list" data-sorting={preview ? true : undefined}>
      {steps.map((step,i)=><div key={keys[i] ?? 'new-'+i} className="qd-method-step"
        data-dragging={preview?.from===i || undefined}
        style={preview ? {transform:'translateY('+offset(i)+'px)'} : undefined}>
        <button type="button" className="qd-step-grip" disabled={steps.length===1}
          title={steps.length>1?'拖动或用上下方向键调整顺序':undefined} aria-keyshortcuts="ArrowUp ArrowDown" aria-label={'拖动步骤 '+(i+1)}
          onPointerDown={e=>grab(e,i)} onKeyDown={e=>{
            if(e.key!=='ArrowUp' && e.key!=='ArrowDown') return;
            e.preventDefault();e.stopPropagation();
            if(!cancel.current) move(i,i+(e.key==='ArrowUp'?-1:1));
          }}><Icon name="grip" size={18}/></button>
        <label><span>步骤 {i+1}</span><textarea aria-label={'步骤 '+(i+1)} rows={2} maxLength={2000} value={step}
          onChange={e=>onChange(steps.map((value,index)=>index===i?e.target.value:value))}/></label>
        <div className="qd-step-tools">
          <button type="button" disabled={i===0} aria-label={'上移步骤 '+(i+1)} title="上移" onClick={()=>move(i,i-1)}><span className="qd-step-raise-icon"><Icon name="chevron-down" size={14}/></span></button>
          <button type="button" disabled={i+1===steps.length} aria-label={'下移步骤 '+(i+1)} title="下移" onClick={()=>move(i,i+1)}><Icon name="chevron-down" size={14}/></button>
          <button type="button" aria-label={'删除步骤 '+(i+1)} title="删除" onClick={()=>{
            nextFocus.current={index:Math.max(0,i-1),selector:'textarea'};
            setKeys(keys.filter((_,j)=>j!==i));
            onChange(steps.filter((_,j)=>j!==i));
          }}><Icon name="trash" size={14}/></button>
        </div>
      </div>)}
    </div>
    <button ref={addButton} className="qd-method-add-step" type="button" disabled={steps.length>=MAX_METHOD_STEPS} onClick={()=>{
      nextFocus.current={index:steps.length,selector:'textarea'};
      setKeys([...keys,serial.current++]);
      onChange([...steps,'']);
    }}><Icon name="plus" size={14}/>添加步骤</button>
  </div>;
}
