import {useLayoutEffect,useRef} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {expandingIdeas,loadMoreIdeas,prepareTravelIdeas} from '../../../src/data/studioStore';
import {useStudio,message} from './context';

export function IdeaText(){
  const {job,studio}=useStudio();
  const turn=studio.turns.at(-1);
  const rows=job?.progress.ideas;
  // Keep the lines mounted while the validated receipt is being saved. A
  // blank frame here shrinks the thread and looks like a manual scroll up.
  if(!job||!rows?.length||turn?.mode!=='ideas'||turn.id!==job.id||job.cancelled||turn.candidates||turn.result)return null;
  return <ul className="qds-idea-text" aria-label="正在推荐的地点">
    {rows.map(([id,name,region,summary])=><li key={id}>
      <strong>{name}</strong>{region&&<small>{region}</small>}{summary&&<p>{summary}</p>}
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
  panel.scrollBy({top:delta,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
export function MoreIdeas(){
  const {note,studio,job,notify,places}=useStudio();
  const waiting=expandingIdeas(note)||job&&studio.turns.at(-1)?.mode==='ideas';
  const button=useRef<HTMLButtonElement>(null);
  const before=useRef<Set<string>|undefined>(undefined);
  useLayoutEffect(()=>{
    const section=button.current?.closest('.qds-ideas');
    if(!section||!before.current)return;
    const targets=Array.from(section.querySelectorAll<HTMLElement>('[data-idea-key]'));
    const first=targets.find(el=>!before.current!.has(el.dataset.ideaKey!));
    if(!first)return;
    before.current=undefined;
    centerNewRow(first);
  },[places]);
  return <button ref={button} type="button" className="qds-more qds-action qds-more-ideas"
    disabled={!!job||!!waiting}
    onPointerEnter={job?undefined:prepareTravelIdeas} onFocus={prepareTravelIdeas}
    onClick={()=>{
      before.current=new Set(places.map(p=>p.key));
      void loadMoreIdeas(note).catch(e=>{before.current=undefined;notify(message(e),true)});
    }}>
    <Icon name="plus" size={14}/>{waiting?'正在推荐…':'更多'}
  </button>;
}
