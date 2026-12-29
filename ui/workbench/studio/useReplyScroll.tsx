import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';

// A late web result can grow an earlier reply by hundreds of pixels.
// Only upward navigation pauses following. Extra height is not user input.
export function useReplyScroll(turn:string|undefined,hidden?:boolean){
  const thread=useRef<HTMLDivElement>(null);
  const lastTurn=useRef(turn);
  const paused=useRef(false),previous=useRef(0);
  const pinned=useRef(false);
  const [away,setAway]=useState(false);
  const follow=useCallback(()=>{
    const box=thread.current;
    if(!box?.clientHeight)return;
    if(!paused.current){
      const body=box.firstElementChild;
      // A project choice or task summary may follow the latest reply.
      // Follow the open question even when it isn't in the last child.
      const result=body?.querySelector('.qd-studio-question-slot:not(:empty)') ??
        body?.lastElementChild?.querySelector('.qfc-travel-list')?.closest('.qds-progress,.qds-answer');
      // Keep the question or the first flight visible as the reply grows.
      // Once the reader scrolls, leave the viewport in their control.
      const top=result?box.scrollTop+result.getBoundingClientRect().top-box.getBoundingClientRect().top-8:Infinity;
      const bottom=box.scrollHeight-box.clientHeight;
      pinned.current=top<bottom-1;
      box.scrollTop=Math.min(top,bottom);
    }
    previous.current=box.scrollTop;
    const gap=box.scrollHeight-box.clientHeight-box.scrollTop;
    if(gap<18&&!pinned.current)paused.current=false;
    setAway(gap>56&&(!pinned.current||paused.current));
  },[]);
  const latest=useCallback(()=>{
    paused.current=false;
    follow();
  },[follow]);
  useLayoutEffect(()=>{
    if(lastTurn.current!==turn){
      lastTurn.current=turn;
      paused.current=false;
    }
    const box=thread.current,body=box?.firstElementChild;
    if(!box||!body||hidden)return;
    function scroll(){
      if(!box?.clientHeight)return;
      if(box.scrollTop<previous.current-1||pinned.current&&box.scrollTop>previous.current+1)paused.current=true;
      follow();
    }
    box.addEventListener('scroll',scroll,{passive:true});
    // The first resize delivery runs after the adjacent editor has filled in
    // its paragraphs. Reading clientHeight earlier lays out both panes twice.
    const resize=typeof ResizeObserver!=='undefined'?new ResizeObserver(follow):undefined;
    if(!resize)follow();
    resize?.observe(body);
    resize?.observe(box);
    return ()=>{box.removeEventListener('scroll',scroll);resize?.disconnect()};
  },[follow,hidden,turn]);
  const jump=!hidden&&away&&<button type="button" className="qds-reply-end" onClick={()=>{
    const box=thread.current;
    if(box&&pinned.current){
      box.scrollTop=box.scrollHeight;
      previous.current=box.scrollTop;
      paused.current=true;
      setAway(false);
    }else latest();
    thread.current?.focus({preventScroll:true});
  }}><Icon name="chevron-down" size={14}/>回到最新</button>;
  return {thread,latest,jump};
}
