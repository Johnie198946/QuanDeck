// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
import {AnimatePresence, motion, type Transition, type Variants} from 'motion/react';
import {useEffect, useRef, useState, type ComponentProps} from 'react';
import {Icon, type IconName} from '../Icon';
import {useReducedEffects} from '../useReducedEffects';
import './prompt-box.css';

const HOLD_DELAY = 180
const LEVEL_MS = 650
const SWAP: Transition = { type: 'spring', duration: 0.45, bounce: 0.15 }
const INSTANT: Transition = { duration: 0 }
const iconVariants: Variants = {
    enter: { scale: 0.4, opacity: 0, filter: 'blur(4px)' },
    center: { scale: 1, opacity: 1, filter: 'blur(0px)' },
    exit: { scale: 0.4, opacity: 0, filter: 'blur(4px)' },
}

type Props=ComponentProps<'button'> & {stopping?:boolean; glyph?:IconName; size?:number};

// The liquid is press feedback. A normal click remains the sole activation
// path, with the caller's provider, permissions, effort and submit behaviour.
export function PromptButton({stopping=false,glyph='send',size=18,children,...button}:Props) {
  const reduced=useReducedEffects();
  const [charging,charge]=useState(false);
  const aborted=useRef(false);
  const release=useRef<()=>void>(undefined);
  useEffect(()=>{
    function cancel(){release.current?.();}
    cancel();
    return cancel;
  },[stopping,button.disabled,reduced]);
  function start() {
    release.current?.();
    aborted.current=false;
    if (button.disabled || stopping) return;
    const timer=reduced?undefined:window.setTimeout(()=>charge(true),HOLD_DELAY);
    const listeners=new AbortController();
    const options={signal:listeners.signal,capture:true};
    const finish=()=>{
      clearTimeout(timer);
      listeners.abort();
      release.current=undefined;
      charge(false);
    };
    const cancel=()=>{aborted.current=true;finish();};
    window.addEventListener('pointerup',finish,options);
    window.addEventListener('pointercancel',cancel,options);
    window.addEventListener('blur',cancel,options);
    window.addEventListener('keydown',e=>{if(e.key==='Escape')cancel()},options);
    release.current=finish;
  }
  return <button {...button} data-slot="prompt-box-button" data-qd-press="off"
    data-charging={charging||undefined} data-stopping={stopping||undefined}
    onPointerDown={event=>{
      button.onPointerDown?.(event);
      if(event.isPrimary && event.button===0 && !event.defaultPrevented)start();
    }}
    onClick={event=>{
      if (aborted.current && event.detail) {aborted.current=false;event.preventDefault();return;}
      button.onClick?.(event);
    }}>
    {!reduced && <motion.span className="qd-ai-liquid" aria-hidden="true" initial={false}
      animate={charging?{y:'0%',opacity:1}:{y:'120%',opacity:0}}
      transition={charging?{duration:LEVEL_MS/1000,ease:'linear'}:{duration:.23,ease:'easeOut'}}>
      <motion.svg viewBox="0 0 72 6" preserveAspectRatio="none"
        animate={charging?{x:['0%','-50%']}:{x:'0%'}}
        transition={charging?{duration:1.6,ease:'linear',repeat:Infinity}:INSTANT}>
        <path d="M0 3 Q4.5 0.5 9 3 T18 3 T27 3 T36 3 T45 3 T54 3 T63 3 T72 3 V6 H0 Z" fill="currentColor"/>
      </motion.svg>
    </motion.span>}
    {children&&<span className="qd-ai-button-label">{children}</span>}
    <span className="qd-ai-send-icon" aria-hidden>
      <AnimatePresence initial={false}>
        <motion.span key={stopping?'stop':glyph} variants={iconVariants} initial="enter" animate="center" exit="exit"
          transition={reduced?INSTANT:SWAP}>
          {stopping?<motion.span className="qd-ai-stop" animate={reduced?undefined:{scale:[1,.8,1]}}
            transition={{duration:1.8,ease:'easeInOut',repeat:Infinity}}/>:<Icon name={glyph} size={size}/>}
        </motion.span>
      </AnimatePresence>
    </span>
  </button>;
}
