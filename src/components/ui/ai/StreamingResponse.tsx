// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {useReducedEffects} from '../useReducedEffects';
import {LiveInk} from './LiveInk';
import {tailStart, words} from './streamWords';
import {boundedReplyChunk, replyWordEnds} from './streamPacing';
import './streaming-response.css';

const SHARPEN_MS = 260
const DEVELOP_MS = 520
const GLIDE_MS = 180
const STAGGER_MS = 16
const MAX_STAGGER_MS = 60

// Pace a fresh single-shot answer, without a second queue in front of provider
// deltas. Stop, retry, hidden windows and saved replies stay synchronous.
export function useVisibleReply(text:string, singleShot:boolean, paused=false) {
  const reduced=useReducedEffects();
  // Avoid repeatedly parsing very large Markdown documents and ensure that
  // toggling reduced motion back off does not replay an existing message.
  const pace=singleShot && !reduced && text.length<=16000;
  const [shown,show]=useState(()=>pace?'':text);
  const segments=useMemo(()=>pace?replyWordEnds(text):[],[text,pace]);
  const visible=pace ? (text.startsWith(shown)?shown:'') : text;
  const started=useRef(0);
  const settled=shown===text;
  useEffect(()=>{
    if (!singleShot || paused || settled) return;
    started.current=performance.now();
    if (!pace || document.hidden) { show(text); return; }
    const finish=()=>{if (document.hidden) show(text);};
    document.addEventListener('visibilitychange',finish);
    return ()=>document.removeEventListener('visibilitychange',finish);
  },[singleShot,paused,text,pace,settled]);
  useEffect(()=>{
    if (!pace || paused || visible===text) return;
    const chunk=boundedReplyChunk(text,segments,visible.length,performance.now()-started.current);
    const timer=window.setTimeout(()=>show(text.slice(0,chunk.end)),chunk.delay);
    return ()=>window.clearTimeout(timer);
  },[pace,paused,visible,text,segments]);
  return visible;
}

type Track = {x:number;y:number;glide?:Animation};
function follow(dot:HTMLElement, last?:Track):Track {
  const rect=dot.getBoundingClientRect();
  const same=last?.glide?.effect && (last.glide.effect as KeyframeEffect).target===dot;
  const offset=same ? parseFloat(getComputedStyle(dot).translate)||0 : 0;
  const x=rect.left-offset, y=rect.top;
  if (last && same && last.x===x && last.y===y) return last;
  last?.glide?.cancel();
  const from=last?last.x+offset-x:0;
  const glide=last && Math.abs(last.y-y)<=2 && from<0 ? dot.animate(
    [{translate:from+'px 0'},{translate:'0 0'}],{duration:GLIDE_MS,easing:'cubic-bezier(.25,.8,.3,1)'}
  ):undefined;
  return {x,y,glide};
}

type Props = {text:string; active?:boolean; className?:string; children?:ReactNode; animateInitial?:boolean};
export function StreamingResponse({text,active=true,className,children,animateInitial=true}:Props) {
  const host=useRef<HTMLDivElement>(null);
  const previous=useRef(animateInitial?'':text);
  const track=useRef<Track|undefined>(undefined);
  const reduced=useReducedEffects();
  const live=active && !reduced;
  useLayoutEffect(()=>{
    const el=host.current;
    const from=text.startsWith(previous.current)?previous.current.length:0;
    previous.current=text;
    if (!el || !live || document.hidden) {track.current=undefined;return;}
    const fresh=Array.from(el.querySelectorAll<HTMLElement>('[data-qd-token]'))
      .filter(item=>Number(item.dataset.qdToken)>from).slice(-50);
    const ink=getComputedStyle(el).getPropertyValue('--qr-sienna').trim()||'#aa5028';
    fresh.forEach((item,i)=>{
      const delay=Math.min(i*STAGGER_MS,MAX_STAGGER_MS);
      item.animate([{filter:'blur(5px)'},{filter:'blur(0px)'}],{
        duration:SHARPEN_MS,delay,easing:'cubic-bezier(.2,.7,.3,1)',fill:'backwards'
      });
      item.animate([{opacity:0,color:ink},{opacity:1}],{
        duration:DEVELOP_MS,delay,easing:'cubic-bezier(.25,.6,.35,1)',fill:'backwards'
      });
    });
    const dot=el.querySelector<HTMLElement>('[data-slot=streaming-response-caret]');
    if (dot) track.current=follow(dot,track.current);
  },[text,live]);
  return <div ref={host} className={className} data-slot="streaming-response" data-status={active?'streaming':'done'} aria-busy={active}>
    <LiveInk.Provider value={live}>
      {children??(live?<>{words(text,0,tailStart(text.length)).map(part=>part.ink
        ? <span data-qd-token={part.end} key={part.end}>{part.text}</span>:part.text)}
        <span data-slot="streaming-response-caret" aria-hidden="true"/></>:text)}
    </LiveInk.Provider>
  </div>;
}
