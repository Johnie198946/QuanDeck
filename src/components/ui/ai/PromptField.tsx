// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
import {hasSecret} from '../../../data/chat/privacy';
import {motion} from 'motion/react';
import {useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type ComponentProps} from 'react';
import {useReducedEffects} from '../useReducedEffects';
import {replyWordEnds} from './streamPacing';
import './prompt-box.css';

const PLACEHOLDER_MS = 3200
const CARET_IDLE_MS = 8000
// past this many words the text fades as one block instead of flying word by word
const MAX_WORDS = 80

const GROW_MS = 400

const LIFT = [0.32, 0.72, 0, 1] as const
// the words rise toward the thread above the box, where the sent message lands
const RISE = 32

type Props=ComponentProps<'textarea'> & {hints?:readonly string[];grow?:boolean;nativeDraft?:boolean};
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

// Blinking alone keeps the compositor active, even when React is idle.
// Only the focused input needs a deadline. The native caret stays visible.
function watchCaret(el: HTMLTextAreaElement) {
  if (!CSS.supports('caret-animation:manual')) return;
  const events=new AbortController();
  const {signal}=events;
  let timer:number|undefined, composing=false;
  function cancel(){
    clearTimeout(timer);
    el.removeAttribute('data-steady-caret');
  }
  function active(){
    cancel();
    if(composing || document.hidden || !document.hasFocus() || document.activeElement!==el)return;
    timer=window.setTimeout(()=>el.setAttribute('data-steady-caret',''),CARET_IDLE_MS);
  }
  for(const name of ['pointerdown','keydown','input','selectionchange'])el.addEventListener(name,active,{signal});
  el.addEventListener('compositionstart',()=>{composing=true;cancel();},{signal});
  el.addEventListener('compositionend',()=>{composing=false;active();},{signal});
  window.addEventListener('blur',cancel,{signal});
  window.addEventListener('focus',active,{signal});
  document.addEventListener('visibilitychange',active,{signal});
  active();
  return ()=>{events.abort();cancel();};
}

// Keep the native textarea as the actual editing surface. The presentation
// layer has no selectable content, form value, focus or pointer handling.
export function PromptField({ref,hints,placeholder,value,grow=true,nativeDraft=false,onFocus,onBlur,onKeyDown,...field}:Props) {
  const input=useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref,()=>input.current!,[]);
  const reduced=useReducedEffects();
  const [index,rotate]=useState(0);
  const [focused,focus]=useState(false);
  const [layer,place]=useState<Layer>();
  const [ghost,show]=useState<ReturnType<typeof fly>>();
  const pending=useRef<ReturnType<typeof fly>|undefined>(undefined);
  const text=typeof value==='string'?value:'';
  // In long notes React's controlled textarea also replaces the default text
  // node on every keystroke. That invalidates distant :has() styles. Keep the
  // browser's live value and only write back a restore, preset or clear.
  const sizeInJS=grow&&!(nativeDraft&&CSS.supports('field-sizing','content'));
  const hintCount=!reduced && !text && !focused && !field.disabled && placeholder ? hints?.length ?? 0 : 0;
  const hint=hintCount && index ? hints?.[index-1] : undefined;
  const showingHint=!!hint;
  const measured=useRef(false);
  useEffect(()=>{
    if(focused && input.current)return watchCaret(input.current);
  },[focused]);
  useLayoutEffect(()=>{
    const el=input.current;
    if (!el) return;
    if (nativeDraft && el.value!==text) el.value=text;
    if (!text && pending.current && !reduced) show(pending.current);
    else if (text||reduced) show(undefined);
    pending.current=undefined;
    if (!sizeInJS) return;
    // Empty single-line composers already have a CSS minimum. Measuring
    // one during startup would synchronously lay out the entire dashboard.
    if (text || el.rows !== 1 || el.style.height) fitInput(el,measured.current && !reduced);
    measured.current=true;
  },[text,nativeDraft,sizeInJS,reduced]);
  useLayoutEffect(()=>{
    const el=input.current;
    if(!el || !sizeInJS)return;
    let width:number|undefined, frame=0;
    const observer=new ResizeObserver(([entry])=>{
      const next=entry.contentRect.width;
      if(width===next)return;
      const first=width===undefined;
      width=next;
      cancelAnimationFrame(frame);
      if (!next || (first && el.style.height)) return;
      // Let a wrapped placeholder grow after the browser's initial layout.
      if (!el.value && !el.style.height && el.scrollHeight<=el.clientHeight) return;
      frame=requestAnimationFrame(()=>fitInput(el,false));
    });
    observer.observe(el);
    return ()=>{observer.disconnect();cancelAnimationFrame(frame);};
  },[sizeInJS]);
  useLayoutEffect(()=>{
    const el=input.current;
    if (!el||!showingHint) return;
    const update=()=>place(measure(el));
    update();
    const observer=new ResizeObserver(update);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    return ()=>observer.disconnect();
  },[showingHint,placeholder]);
  useEffect(()=>{
    const el=input.current;
    rotate(0);
    if(!el || !hintCount) return;
    // Wait for the first visible, focused view. Once a round starts, leaving
    // the composer ends it instead of replaying stale hints on window restore.
    let near=false, step=0, timer:number|undefined;
    const events=new AbortController();
    const observer=new IntersectionObserver(([entry])=>{
      near=entry.isIntersecting;
      schedule();
    });
    function stop(){
      clearTimeout(timer);
      events.abort();
      observer.disconnect();
    }
    function finish(){
      if(timer===undefined)return;
      rotate(0);
      stop();
    }
    const visible=()=>near && !document.hidden && document.hasFocus();
    function schedule(){
      if(events.signal.aborted)return;
      if(!visible())return finish();
      if(timer!==undefined)return;
      timer=window.setTimeout(()=>{
        if(!visible() || ++step>hintCount)return finish();
        timer=undefined;
        rotate(step);
        schedule();
      },PLACEHOLDER_MS);
    }
    const {signal}=events;
    window.addEventListener('focus',schedule,{signal});
    window.addEventListener('blur',finish,{signal});
    document.addEventListener('visibilitychange',schedule,{signal});
    observer.observe(el);
    return stop;
  },[hintCount,placeholder]);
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
  return <>
    <textarea {...field} ref={input} data-slot="prompt-box-input" value={nativeDraft?undefined:value} placeholder={placeholder}
      data-hint={hint && layer && !ghost ? true:undefined}
      onInput={e=>{pending.current=undefined;field.onInput?.(e)}}
      onFocus={e=>{focus(true);onFocus?.(e)}}
      onBlur={e=>{focus(false);onBlur?.(e)}}
      onKeyDown={e=>{
        if (e.key==='Enter' && !e.shiftKey && !e.repeat && !e.nativeEvent.isComposing && e.keyCode!==229)remember();
        onKeyDown?.(e);
      }}/>
    {hint && layer && !ghost && <span className="qd-prompt-overlay qd-prompt-hint" aria-hidden style={layer.box}>
      <span className="qd-prompt-ink" style={layer.copy}>
        <span key={hint}>{hint}</span>
      </span>
    </span>}
    {ghost && !reduced && <PromptFlight ghost={ghost} done={()=>show(undefined)}/>}
  </>;
}
