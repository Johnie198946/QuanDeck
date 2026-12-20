import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {revealLatest,type Assistant} from '../../../src/components/chat/WorkspaceAssistant';
import {Icon} from '../../../src/components/ui/Icon';

// A late web result can grow an earlier reply by hundreds of pixels.
// Only upward navigation pauses following. Extra height is not user input.
export function useReplyScroll(turn:string|undefined,hidden?:boolean,inline?:Assistant['turns']){
  const thread=useRef<HTMLDivElement>(null);
  const paused=useRef(false),previous=useRef(0);
  const [away,setAway]=useState(false);
  const follow=useCallback(()=>{
    const box=thread.current;
    if(!box?.clientHeight)return;
    if(!paused.current)box.scrollTop=box.scrollHeight;
    previous.current=box.scrollTop;
    const gap=box.scrollHeight-box.clientHeight-box.scrollTop;
    if(gap<18)paused.current=false;
    setAway(gap>56);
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
      if(box.scrollTop<previous.current-1)paused.current=true;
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
    latest();
    thread.current?.focus({preventScroll:true});
  }}><Icon name="chevron-down" size={14}/>回到最新</button>;
  return {thread,latest,jump};
}
