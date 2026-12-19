import {useId,useLayoutEffect,useRef,useState} from 'react';
import {StaggeredRadialMenu} from '../../../src/components/ui/radial/StaggeredRadialMenu';
import type {RadialController,RadialKey} from '../../../src/components/ui/radial/StaggeredRadialMenuEngine.js';
import {NewScheduleTodo} from '../ScheduleTodoComposer';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import './radial.css';

const actions={mail:'research',photos:'photo',notifications:'progress',messages:'flow',calendar:'calendar',compose:'card'} as const;
export type WritingTool=typeof actions[RadialKey];
export const toolNames:Record<WritingTool,string>={
 research:'找资料',photo:'配图',flow:'流程图',progress:'写进展',calendar:'添加待办',card:'一句话成卡'
};
type Props={seed?:string;pick:(a:Exclude<WritingTool,'calendar'|'card'>)=>void;card:()=>void;calendar?:()=>void};

export function Radial(props:Props){
 const {toast}=useWorkdeck();
 if(props.calendar)return <Tools {...props} calendar={props.calendar} trip/>;
 return <NewScheduleTodo seed={props.seed||''} zone={Intl.DateTimeFormat().resolvedOptions().timeZone}
   onSaved={()=>toast('已加入日程')} launcher={open=><Tools {...props} calendar={open}/>}/>;
}

function Tools({pick,calendar,card,trip}:Props&{calendar:()=>void;trip?:boolean}){
 const id=useId(),button=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
 const control=useRef<RadialController>(null);
 const [visible,setVisible]=useState(false),[open,setOpen]=useState(false);
 const labels=Object.fromEntries(Object.entries(actions).map(([key,value])=>[key,trip&&value==='calendar'?'查看行程日历':toolNames[value]]));
 function place(){
   const rect=button.current!.getBoundingClientRect(),el=panel.current!;
   const size=Math.min(344,innerWidth-20,innerHeight-20,Math.max(232,Math.max(rect.top,innerHeight-rect.bottom)-16));
   el.style.width=size+'px';
   el.style.left=Math.min(innerWidth-size-10,Math.max(10,rect.left+rect.width/2-size/2))+'px';
   el.style.top=Math.max(10,Math.min(innerHeight-size-10,rect.top>innerHeight-rect.bottom?rect.top-size-7:rect.bottom+7))+'px';
 }
 function toggle(next:boolean,index=-1){
   const el=panel.current,engine=control.current;
   if(!el||!engine)return;
   if(next){
     if(!el.matches(':popover-open'))el.showPopover();
     place();setVisible(true);engine.focus();
   }
   engine.setOpen(next,index);
 }
 useLayoutEffect(()=>{
   if(!visible)return;
   const c=new AbortController(),signal=c.signal;
   const outside=(e:Event)=>{
     const tree=e.composedPath();
     if(!tree.includes(button.current!)&&!tree.includes(panel.current!))toggle(false);
   };
   document.addEventListener('pointerdown',outside,{signal,capture:true});
   document.addEventListener('focusin',outside,{signal,capture:true});
   document.addEventListener('keydown',e=>{
     if(e.key==='Escape'){
       e.stopPropagation();e.preventDefault();toggle(false);button.current?.focus({preventScroll:true});
     }
   },{signal,capture:true});
   window.addEventListener('resize',place,{signal});
   return ()=>c.abort();
 },[visible]);
 function choose(key:RadialKey){
    const value=actions[key];
    button.current?.focus({preventScroll:true});
    if(value==='calendar')calendar();else if(value==='card')card();else pick(value);
 }
 return <div className="qd-tool-orbit">
  <button type="button" aria-controls={id} aria-haspopup="menu" aria-expanded={open} ref={button} className="qd-tools-button"
    onPointerDown={e=>{if(open&&e.pointerType==='mouse')e.preventDefault()}}
    onClick={e=>toggle(!open,e.detail===0?0:-1)} onKeyDown={e=>{
      if(['ArrowRight','ArrowUp','ArrowLeft','ArrowDown'].includes(e.key)){e.preventDefault();toggle(true,['ArrowLeft','ArrowUp'].includes(e.key)?5:0)}
    }}><span aria-hidden="true"/>写作工具</button>
  <div ref={panel} popover="manual" className="qd-orbit-panel" id={id}>
    <StaggeredRadialMenu control={control} labels={labels} onSelect={choose} onToggle={setOpen}
      onSettled={active=>{
       if(active)return;
       const el=panel.current;
       const restore=el?.contains(document.activeElement);
       if(el?.matches(':popover-open'))el.hidePopover();
       setVisible(false);if(restore)button.current?.focus({preventScroll:true});
      }}/>
  </div>
 </div>
}
