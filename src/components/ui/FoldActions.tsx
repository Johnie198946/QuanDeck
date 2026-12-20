import {motion, useReducedMotion} from 'motion/react';
import {useEffect, useId, useRef, useState} from 'react';
import {Icon, type IconName} from './Icon';
import './fold-actions.css';

type Action={label:string; icon:IconName; run:()=>void};
type Props={label:string; icon:IconName; actions:readonly Action[]; compact?:boolean; disabled?:boolean};

const ease=[0.32,0.72,0,1] as const;
const press={type:'spring', stiffness:520,damping:18,mass:.5} as const;
const instant={duration:0};

// Both launchers use the same recessed strip and a single focus/selection model.
// Invoke the command synchronously so file dialogs keep the original gesture.
export function FoldActions({label,icon,actions,compact,disabled}:Props){
  const id=useId(),host=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const [open,toggle]=useState(false),[picked,pick]=useState('');
  const reduce=!!useReducedMotion();
  const refs=useRef<(HTMLButtonElement|null)[]>([]);
  const next=useRef(-1);
  useEffect(()=>{
    if(!picked)return;
    const timer=window.setTimeout(()=>pick(''),610);
    return ()=>clearTimeout(timer);
  },[picked]);
  useEffect(()=>{
    if(!open)return;
    if(disabled){toggle(false);return}
    if(next.current>=0)refs.current[next.current]?.focus({preventScroll:true});
    const controller=new AbortController();
    const outside=(e:Event)=>{if(host.current&&!e.composedPath().includes(host.current))toggle(false)};
    const options={capture:true,signal:controller.signal};
    document.addEventListener('pointerdown',outside,options);
    document.addEventListener('focusin',outside,options);
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();toggle(false);
        trigger.current?.focus({preventScroll:true});
      }
    },options);
    return ()=>controller.abort();
  },[open,disabled]);
  const expand=(i=-1)=>{next.current=i;pick('');toggle(true)};
  const choose=(item:Action)=>{
    if(!open||disabled)return;
    trigger.current?.focus({preventScroll:true});toggle(false);pick(item.label);item.run();
  };
  return <motion.div ref={host} className="qd-fold" data-compact={!!compact} data-expanded={open}
      initial={false} animate={{scale:picked&&!reduce?[1,.91,1]:1}} transition={reduce?instant:{duration:.45,ease}}
      onKeyDown={e=>{
        const key=e.key;
        if(!['ArrowDown','ArrowUp','ArrowRight','ArrowLeft','Home','End'].includes(key))return;
        e.preventDefault();e.stopPropagation();
        const i=refs.current.findIndex(x=>x===document.activeElement),n=actions.length;
        const prev=['ArrowLeft','ArrowUp'].includes(key);
        const to=key==='Home'?0:key==='End'?n-1:i<0?(prev?n-1:0):(i+n+(prev?-1:1))%n;
        if(!open)expand(to);else refs.current[to]?.focus({preventScroll:true});
      }}>
    <motion.button type="button" className="qd-fold-trigger" aria-label={label} title={label}
      aria-expanded={open} aria-controls={id} disabled={disabled} ref={trigger}
      whileTap={reduce?undefined:{scale:.94}} transition={press}
      onClick={e=>open?toggle(false):expand(e.detail===0?0:-1)}>
      <motion.span className="qd-fold-symbol" initial={false} animate={{rotate:open?45:0}} transition={reduce?instant:press}>
        {picked?<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <motion.path d="m4 12 5 5L20 6" initial={{pathLength:reduce?1:0}} animate={{pathLength:1}} transition={reduce?instant:{duration:.36,ease}}/>
        </svg>:<Icon name={open?'plus':icon} size={17}/>}
      </motion.span>
      {!compact&&<span className="qd-fold-label">{label}</span>}
    </motion.button>
    <motion.div className="qd-fold-track" role="group" id={id} aria-label={label+'选项'} inert={!open}
      initial={false} animate={{width:open?actions.length*36+4:0}} transition={reduce?instant:{duration:.62,ease}}>
      {actions.map((item,i)=><motion.button type="button" className="qd-fold-item" key={item.label}
        ref={b=>{refs.current[i]=b}} aria-label={item.label} title={item.label} disabled={!open||disabled}
        initial={false} animate={{x:open?0:-6,opacity:open?1:0,scale:open?1:.88}}
        transition={reduce?instant:{duration:open?.44:.3,ease,delay:open?.14+i*.07:0,scale:open?{...press,delay:.14+i*.07}:{duration:.24,ease}}}
        whileTap={reduce?undefined:{scale:.84,transition:press}} onClick={()=>choose(item)}>
        <Icon name={item.icon} size={16}/>
      </motion.button>)}
    </motion.div>
  </motion.div>;
}
