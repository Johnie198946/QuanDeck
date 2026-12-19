import {useEffect,useRef,useState,useId} from 'react';
import {AnimatePresence,motion,useReducedMotion} from 'motion/react';
import {I} from './common';
import type {WorkAction} from '../../../src/data/workNote';

const items=[
 ['research','globe','找资料'],['photo','picture','配图'],['flow','flow','流程图'],['progress','pencil','写进展']
] as const;
const open={type:'spring',stiffness:250,damping:18} as const;
const close={type:'spring',stiffness:300,damping:30} as const;
export function Radial({pick}:{pick:(a:WorkAction)=>void}){
 const [on,show]=useState(false),id=useId(),reduced=useReducedMotion();
 const menu=useRef<HTMLDivElement>(null),launcher=useRef<HTMLButtonElement>(null);
 function focus(i:number){menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]')[(i+4)%4]?.focus({preventScroll:true})}
 function dismiss(){show(false);launcher.current?.focus({preventScroll:true})}
 useEffect(()=>{
   if(!on)return;
   function cancel(e:PointerEvent){
    if(e.target instanceof Node&&!menu.current?.contains(e.target)&&!launcher.current?.contains(e.target))show(false);
   }
   function key(e:KeyboardEvent){
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss()}
   }
   document.addEventListener('pointerdown',cancel,true);document.addEventListener('keydown',key,true);
   return ()=>{document.removeEventListener('pointerdown',cancel,true);document.removeEventListener('keydown',key,true)};
 },[on]);
 return <>
  <button type="button" className="work-launch" ref={launcher} aria-haspopup="menu" aria-controls={on?id:undefined} aria-expanded={on} aria-label="写作工具"
    onClick={e=>{show(!on);if(!on&&!e.detail)requestAnimationFrame(()=>focus(0))}} onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();show(true);requestAnimationFrame(()=>focus(0))}}}>
    <motion.span animate={{rotate:on?45:0}} transition={reduced?{duration:0}:open}><I n="plus" size={18}/></motion.span>写作工具<span style={{rotate:on?'0deg':'180deg'}}><I n="chevron-down" size={12}/></span>
  </button>
  <AnimatePresence>{on&&<motion.div key="ring" className="write-ring" ref={menu} role="menu" id={id} aria-label="选择写作工具"
   initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0,pointerEvents:'none'}} transition={{duration:reduced?0:.14}}
   onKeyDown={e=>{
     const el=e.target as HTMLElement,i=Number(el.dataset.item||0);
     if(['ArrowUp','ArrowRight','ArrowDown','ArrowLeft','Home','End'].includes(e.key)){
       e.preventDefault();focus(e.key==='Home'?0:e.key==='End'?3:i+(e.key==='ArrowRight'||e.key==='ArrowDown'?1:-1));
     }else if(e.key==='Tab')dismiss();
   }}>
   <button type="button" aria-label="关闭写作工具" className="work-hub" onClick={dismiss}><motion.span initial={{rotate:0}} animate={{rotate:45}} exit={{rotate:0}} transition={reduced?{duration:0}:open}><I n="plus" size={22}/></motion.span></button>
   {items.map(([key,icon,label],i)=>{
    const angle=(i-1)*Math.PI/2,position=(distance:number)=>({x:Math.round(Math.cos(angle)*distance),y:Math.round(Math.sin(angle)*distance)});
    const delay=i*.05,leaveDelay=(items.length-1-i)*.025;
    return <motion.button key={key} type="button" role="menuitem" className="work-petal" data-item={i}
      initial={reduced?false:{...position(153),scale:.67,opacity:0,filter:'blur(24px)'}}
      animate={{...position(80),scale:1,opacity:1,filter:'blur(0px)'}}
      transition={reduced?{duration:0}:{...open,delay,opacity:{duration:.15,delay},filter:{duration:.15,delay}}}
      exit={reduced?{opacity:0,transition:{duration:0}}:{...position(10),scale:.36,opacity:0,transition:{...close,delay:leaveDelay,opacity:{delay:leaveDelay,duration:.1}}}}
      whileHover={reduced?undefined:{scale:1.075,transition:open}} whileTap={reduced?undefined:{scale:.94}}
      onClick={()=>{show(false);pick(key)}}><I n={icon} size={18}/><span>{label}</span></motion.button>;
   })}
  </motion.div>}</AnimatePresence>
 </>;
}
