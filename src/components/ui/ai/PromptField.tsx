// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
import {hasSecret} from '../../../data/chat/privacy';
import {AnimatePresence, motion, type Transition, type Variants} from 'motion/react';
import {useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type ComponentProps} from 'react';
import {useReducedEffects} from '../useReducedEffects';
import {replyWordEnds} from './streamPacing';
import './prompt-box.css';

const PLACEHOLDER_MS = 3200
// past this many words the text fades as one block instead of flying word by word
const MAX_WORDS = 80

const SWAP: Transition = { type: 'spring', duration: 0.45, bounce: 0.15 }
const GROW_MS = 400

const LIFT = [0.32, 0.72, 0, 1] as const
// the words rise toward the thread above the box, where the sent message lands
const RISE = 32

const swapVariants: Variants = {
    enter: { y: 6, opacity: 0, filter: 'blur(4px)' },
    center: { y: 0, opacity: 1, filter: 'blur(0px)' },
    exit: { y: -6, opacity: 0, filter: 'blur(4px)' },
}

type Props=ComponentProps<'textarea'> & {hints?:readonly string[];grow?:boolean};
type Layer={box:CSSProperties;copy:CSSProperties};

function measure(field:HTMLTextAreaElement):Layer {
  const css=getComputedStyle(field);
  return {
    box:{left:field.offsetLeft,top:field.offsetTop-RISE,width:field.offsetWidth,height:field.offsetHeight+RISE},
    copy:{font:css.font,letterSpacing:css.letterSpacing,lineHeight:css.lineHeight,textAlign:css.textAlign as CSSProperties["textAlign"],
      padding:css.padding,color:css.color,top:RISE-field.scrollTop,width:field.clientWidth},
  };
}

function fly(layer:Layer,text:string) {
  const ends=text.length>800?[]:replyWordEnds(text);
  const words=ends.length>0 && ends.length<=MAX_WORDS?ends.map((end,i)=>text.slice(ends[i-1]??0,end)):[text];
  return {...layer,words};
}

function PromptFlight({ghost,done}:{ghost:ReturnType<typeof fly>;done:()=>void}) {
  const step=Math.min(.03,.3/ghost.words.length);
  return <span aria-hidden className="qd-prompt-overlay" style={ghost.box}>
    <span className="qd-prompt-ink" style={ghost.copy}>
      {ghost.words.map((word,i)=><motion.span key={i} initial={{y:0,opacity:1,filter:'blur(0px)'}}
        animate={{y:ghost.words.length===1?-8:-RISE,opacity:0,filter:'blur(4px)'}}
        transition={{duration:.4,delay:i*step,ease:LIFT}}
        onAnimationComplete={i===ghost.words.length-1?done:undefined}>{word}</motion.span>)}
    </span>
  </span>;
}

// Measure the field itself, not the window. A panel divider or a focus-mode
// change can change wrapping without firing a window resize event.
function fitInput(el:HTMLTextAreaElement, animate:boolean) {
  const width=el.offsetWidth;
  if (!width) return;
  const before=el.offsetHeight;
  const top=el.scrollTop;
  for(const run of el.getAnimations()) if(run.id==='prompt-grow') run.cancel();
  const css=getComputedStyle(el);
  const extra=css.boxSizing==='border-box'
    ? parseFloat(css.borderTopWidth)+parseFloat(css.borderBottomWidth)
    : -parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
  el.style.height='0px';
  el.style.height=Math.ceil(el.scrollHeight+extra)+'px';
  const after=el.offsetHeight;
  if(animate && before && after && before!==after) {
    el.animate([{height:before+'px'},{height:after+'px'}],{
      duration:GROW_MS,easing:'cubic-bezier(.22,.9,.26,1)',id:'prompt-grow'
    });
  }
  el.scrollTop=top;
}

// Keep the native textarea as the actual editing surface. The presentation
// layer has no selectable content, form value, focus or pointer handling.
export function PromptField({ref,hints,placeholder,value,grow=true,onFocus,onBlur,onKeyDown,...field}:Props) {
  const input=useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref,()=>input.current!,[]);
  const reduced=useReducedEffects();
  const [index,rotate]=useState(0);
  const [focused,focus]=useState(false);
  const [layer,place]=useState<Layer>();
  const [ghost,show]=useState<ReturnType<typeof fly>>();
  const pending=useRef<ReturnType<typeof fly>|undefined>(undefined);
  const text=typeof value==='string'?value:'';
  const rotating=!!hints?.length && !reduced && !text && !focused && !field.disabled && !!placeholder;
  const measured=useRef(false);
  useLayoutEffect(()=>{
    const el=input.current;
    if (!el) return;
    if (!text && pending.current && !reduced) show(pending.current);
    else if (text||reduced) show(undefined);
    pending.current=undefined;
    if (!grow) return;
    fitInput(el,measured.current && !reduced);
    measured.current=true;
  },[text,grow,reduced]);
  useLayoutEffect(()=>{
    const el=input.current;
    if(!el || !grow)return;
    let width=el.offsetWidth, frame=0;
    const observer=new ResizeObserver(()=>{
      if(width===el.offsetWidth)return;
      width=el.offsetWidth;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>fitInput(el,false));
    });
    observer.observe(el);
    return ()=>{observer.disconnect();cancelAnimationFrame(frame);};
  },[grow]);
  useLayoutEffect(()=>{
    const el=input.current;
    if (!el||!rotating) return;
    const update=()=>place(measure(el));
    update();
    const observer=new ResizeObserver(update);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    return ()=>observer.disconnect();
  },[rotating,placeholder]);
  useEffect(()=>{
    if(!rotating) return;
    const timer=window.setInterval(()=>{if(!document.hidden && input.current?.offsetWidth)rotate(i=>i+1);},PLACEHOLDER_MS);
    return ()=>window.clearInterval(timer);
  },[rotating]);
  function remember() {
    const el=input.current;
    if(!el||!el.value.trim()||reduced||el.disabled||!el.offsetWidth||hasSecret(el.value)) return;
    pending.current=fly(measure(el),el.value);
  }
  useLayoutEffect(()=>{
    const el=input.current;
    const parent=el?.closest('[data-slot=prompt-box]')??el?.form;
    if (!parent) return;
    const press=(event:Event)=>{
      if(event.target instanceof Element && event.target.closest('[data-slot=prompt-box-button]:not([data-stopping])'))remember();
    };
    const submit=()=>remember();
    parent.addEventListener('click',press,true);
    parent.addEventListener('submit',submit,true);
    return ()=>{parent.removeEventListener('click',press,true);parent.removeEventListener('submit',submit,true);};
  },[reduced]);
  const hint=rotating && hints && layer ? [placeholder,...hints][index%(hints.length+1)] : undefined;
  return <>
    <textarea {...field} ref={input} data-slot="prompt-box-input" value={value} placeholder={placeholder}
      data-hint={hint?true:undefined}
      onInput={e=>{pending.current=undefined;field.onInput?.(e)}}
      onFocus={e=>{focus(true);onFocus?.(e)}}
      onBlur={e=>{focus(false);onBlur?.(e)}}
      onKeyDown={e=>{
        if (e.key==='Enter' && !e.shiftKey && !e.repeat && !e.nativeEvent.isComposing && e.keyCode!==229)remember();
        onKeyDown?.(e);
      }}/>
    {hint && layer && !ghost && <span className="qd-prompt-overlay qd-prompt-hint" aria-hidden style={layer.box}>
      <span className="qd-prompt-ink" style={layer.copy}>
        <AnimatePresence initial={false}>
          <motion.span key={hint} variants={swapVariants} initial="enter" animate="center" exit="exit" transition={SWAP}>
            {hint}
          </motion.span>
        </AnimatePresence>
      </span>
    </span>}
    {ghost && !reduced && <PromptFlight ghost={ghost} done={()=>show(undefined)}/>}
  </>;
}
