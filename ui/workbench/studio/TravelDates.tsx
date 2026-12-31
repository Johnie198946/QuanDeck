import { effectsReduced } from '../../../src/components/ui/useReducedEffects';
import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {Icon} from '../../../src/components/ui/Icon';

// A long trip must remain reachable without a trackpad. The two paging
// controls never count as dates and never change the selected day.
export function TravelDates({active,children,paging=['查看更早的日期','查看更晚的日期']}:
  {active:number|string;children:ReactNode;paging?:[string,string]}){
  const list=useRef<HTMLDivElement>(null);
  const [edges,set]=useState(0);
  useLayoutEffect(()=>{
    const track=list.current!,outer=track.parentElement!;
    function measure(){
      const first=track.firstElementChild,last=track.lastElementChild;
      const span=first&&last?last.getBoundingClientRect().right-first.getBoundingClientRect().left:0;
      const style=getComputedStyle(outer);
      const room=outer.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      if(span<=room+1||room<1){set(0);return}
      const left=track.scrollLeft>1,right=track.scrollLeft+track.clientWidth<track.scrollWidth-1;
      set((left?1:0)|(right?2:0));
    }
    function reveal(){
      measure();
      const item=track.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      if(!item)return;
      const x=item.getBoundingClientRect().left-track.getBoundingClientRect().left;
      const spare=track.clientWidth-item.offsetWidth;
      if(x<item.offsetWidth||x>spare-item.offsetWidth)track.scrollLeft+=x-spare/2;
      measure();
    }
    const observer=new ResizeObserver(reveal);
    observer.observe(track);observer.observe(outer);
    if(track.firstElementChild)observer.observe(track.firstElementChild);
    track.addEventListener('scroll',measure,{passive:true});reveal();
    return ()=>{observer.disconnect();track.removeEventListener('scroll',measure)};
  },[active,Array.isArray(children)?children.length:0]);
  function more(by:number){
    const track=list.current!;
    track.scrollBy({left:by*Math.max(64,track.clientWidth-80),
      behavior:effectsReduced()?'instant':'smooth'});
  }
  return <>
    {!!edges&&<button type="button" className="qds-day-turn" disabled={!(edges&1)} aria-label={paging[0]}
      onClick={()=>more(-1)}><Icon name="chevron-left" size={15}/></button>}
    {/* Only the choices share one indicator. An overflowing track keeps native horizontal panning. */}
    <div className="qds-day-track" data-segment-control="" ref={list}>{children}</div>
    {!!edges&&<button type="button" className="qds-day-turn" disabled={!(edges&2)} aria-label={paging[1]}
      onClick={()=>more(1)}><Icon name="chevron-right" size={15}/></button>}
  </>;
}
