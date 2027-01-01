import { effectsReduced } from '../../../src/components/ui/useReducedEffects';
import {useLayoutEffect,useRef} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {moreIdeasQuestion} from '../../../src/data/travelStudio';
import {PlaceIllustration} from './PlaceIllustration';
import {useStudio} from './context';
import {Refresh} from './TripUpdate';

export function IdeaText(){
  const {job,studio}=useStudio();
  const turn=studio.turns.at(-1);
  const rows=job?.progress.ideas;
  // Keep the lines mounted while the validated receipt is being saved. A
  // blank frame here shrinks the thread and looks like a manual scroll up.
  if(!job||!rows?.length||!turn||turn.mode!=='ideas'&&!turn.dialogue||turn.id!==job.id||job.cancelled||turn.candidates||turn.outline||turn.result)return null;
  return <ul className="qds-idea-text" data-stream={turn.dialogue||undefined} aria-label="正在推荐的地点">
    {rows.map(([id,name,region,summary])=><li key={id}>
      {!turn.dialogue&&<span className="qds-visual"><PlaceIllustration id={id} place={{name,kind:'',key:id+name}}/></span>}
      <div><strong>{name}</strong>{region&&<small>{region}</small>}{summary&&<p>{!turn.dialogue&&'初步建议 · '}{summary}</p>}</div>
    </li>)}
  </ul>;
}

// Scroll once per explicit “more”, in its own panel. Late covers, map
// markers, other turns and a return to this tab do not move the reader.
export function centerNewRow(element?:Element|null){
  const panel=element?.closest<HTMLElement>('.qds-scroll');
  if(!panel||!element)return;
  const item=element.getBoundingClientRect(),frame=panel.getBoundingClientRect();
  const delta=item.top-frame.top+(Math.min(item.height,frame.height)-frame.height)/2;
  panel.scrollBy({top:delta,behavior:effectsReduced()?'instant':'smooth'});
}
export function MoreIdeas({inHeader=false,gridMoving=false}:{inHeader?:boolean;gridMoving?:boolean}){
  const {studio,job,ask,places}=useStudio();
  const latest=studio.turns.at(-1);
  const waiting=job&&latest?.mode==='ideas'&&latest.expansion;
  const button=useRef<HTMLButtonElement>(null);
  // The chat button disappears when a new turn starts. The persistent
  // ideas pane observes that turn regardless of which button initiated it.
  const previous=useRef({id:latest?.id,places});
  const before=useRef<Set<string>|undefined>(undefined);
  useLayoutEffect(()=>{
    const section=button.current?.closest('.qds-ideas');
    if(!section)return;
    if(previous.current.id!==latest?.id){
      before.current=latest?.expansion?new Set(previous.current.places.map(p=>p.key)):undefined;
    }
    previous.current={id:latest?.id,places};
    if(!before.current||gridMoving)return;
    const targets=Array.from(section.querySelectorAll<HTMLElement>('[data-idea-key]'));
    const first=targets.find(el=>!before.current!.has(el.dataset.ideaKey!));
    if(!first)return;
    // A rapid save followed by “more” can finish the query before the
    // heart pulse. Let both grids restore their slots in this commit first.
    const frame=requestAnimationFrame(()=>{
      if(!section.contains(first))return;
      before.current=undefined;
      centerNewRow(first);
    });
    return ()=>cancelAnimationFrame(frame);
  },[places,latest?.id,latest?.expansion,gridMoving]);
  return <button ref={button} type="button" className={inHeader?'qds-action qds-more-ideas':'qds-more qds-action qds-more-ideas'}
    disabled={!!job}
    onClick={()=>ask('ideas',moreIdeasQuestion,undefined,{expandIdeas:true,updateView:'ideas'})}>
    {waiting||inHeader?<Refresh active={!!waiting}/>:<Icon name="plus" size={14}/>}{waiting?'正在推荐…':inHeader?'再推荐':'更多'}
  </button>;
}
