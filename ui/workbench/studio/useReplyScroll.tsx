import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {revealLatest,type Assistant} from '../../../src/components/chat/WorkspaceAssistant';
import {Icon} from '../../../src/components/ui/Icon';

// A late web result can grow an earlier reply by hundreds of pixels.
// Only upward navigation pauses following. Extra height is not user input.
export function useReplyScroll(turn:string|undefined,hidden?:boolean,inline?:Assistant['turns']){
  const thread=useRef<HTMLDivElement>(null);
  const paused=useRef(false),previous=useRef(0);
  const pinned=useRef(false);
  const [away,setAway]=useState(false);
  const follow=useCallback(()=>{
    const box=thread.current;
    if(!box?.clientHeight)return;
    if(!paused.current){
      const last=box.firstElementChild?.lastElementChild;
      const result=last?.querySelector('.qfc-travel-list')?.closest('.qds-progress,.qds-answer');
      // A flight list grows in stages. Keep its first option and recommendation
      // visible until the reader starts scrolling, even if the list gets taller.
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
  const last=inline?.at(-1);
  const answer=last?.after===turn?last:undefined;
  useLayoutEffect(latest,[turn,latest,answer?.id]);
  useLayoutEffect(()=>{
    const box=thread.current;
    if(hidden||!answer?.reply||!box?.clientHeight||paused.current)return;
    revealLatest(box);
    previous.current=box.scrollTop;
    if(box.scrollHeight-box.clientHeight-box.scrollTop>=18)paused.current=true;
    follow();
  },[answer?.reply,follow,hidden]);
  useLayoutEffect(()=>{
    const box=thread.current,body=box?.firstElementChild;
    if(!box||!body||hidden)return;
    function scroll(){
      if(!box?.clientHeight)return;
      if(box.scrollTop<previous.current-1||pinned.current&&box.scrollTop>previous.current+1)paused.current=true;
      follow();
    }
    box.addEventListener('scroll',scroll,{passive:true});
    follow();
    const resize=typeof ResizeObserver!=='undefined'?new ResizeObserver(follow):undefined;
    resize?.observe(body);
    resize?.observe(box);
    return ()=>{box.removeEventListener('scroll',scroll);resize?.disconnect()};
  },[follow,hidden]);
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
