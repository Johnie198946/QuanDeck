import {useLayoutEffect,useRef} from 'react';
import {useReducedEffects} from '../../src/components/ui/useReducedEffects';
import {projectFolderColor} from './projectCoverColors';
import {Icon} from '../../src/components/ui/Icon';
import {deskDue,type ProjectStep} from '../../src/data/projections/projectDesk';

export function ProjectFolder({id,cover,color,complete=false}:{id:string;cover?:string;color?:string;complete?:boolean}){
  if(cover)return <img className="qdesk-thumb" src={cover} alt=""/>;
  return <svg className="qdesk-folder" style={{color:projectFolderColor(id,color)}} width="48" height="48" viewBox="0 0 56 54" aria-hidden="true" fill="none">
    <path d="M5 14a4 4 0 0 1 4-4h11l6 5h19a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4Z" fill="currentColor"/>
    <g className="qdesk-paper">
      <rect x="11" y="12" width="33" height="25" rx="2.7" transform="rotate(-8 28 24)" fill="var(--qr-surface)" stroke="currentColor" strokeWidth="1.3"/>
      <path d="m15 18 14-2m-13 6 19-2.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".58"/>
    </g>
    <g className="qdesk-flap">
      <path d="M8 25a3 3 0 0 1 3-2.6l38-3a3 3 0 0 1 3 3.6l-3 18a5 5 0 0 1-5 4H9a4 4 0 0 1-4-4Z" fill="var(--qr-surface)"/>
      <path d="M8 25a3 3 0 0 1 3-2.6l38-3a3 3 0 0 1 3 3.6l-3 18a5 5 0 0 1-5 4H9a4 4 0 0 1-4-4Z" fill="currentColor" fillOpacity=".34" stroke="currentColor" strokeWidth="1.2"/>
      <path d={complete?'m34 33 3 3 6-7':'m33 36 9-.5'} strokeWidth="2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
  </svg>;
}

export function ProjectProgressMark({done,total}:{done:number;total:number}){
  if(!total)return null;
  return <span className="qdesk-progress" role="progressbar" aria-label="已完成任务" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}
    aria-valuetext={`已完成 ${done} 项，共 ${total} 项`} title={`已完成 ${done} / ${total} 项任务`}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" strokeWidth="2.7" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="var(--qr-line)"/>
      <circle cx="12" cy="12" r="9" pathLength={100} stroke="currentColor" strokeDasharray={100}
        strokeDashoffset={100-100*done/total} transform="rotate(-90 12 12)" strokeLinecap={done?'round':'butt'}/>
      {total===done&&<path d="m8 12 2.5 2.5L16 9" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"/>}
    </svg>
    <span>{done}<i>/</i>{total}</span>
  </span>
}

export function ProjectWhen({step,today}:{step:ProjectStep;today:string}){
  return step.due?<time className="qdesk-date" dateTime={step.due} data-late={step.late||undefined}>
    {step.late&&'逾期 · '}{deskDue(step.due,today)}
  </time>:null;
}

export function ProjectEmptyArt(){
  return <svg aria-hidden="true" className="qdesk-sketch" viewBox="0 0 216 140" fill="none" width="216" height="140" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="108" cy="120" rx="78" ry="6" fill="var(--qr-subtle)"/>
    <circle cx="144" cy="53" r="42" fill="var(--qr-cream)"/>
    <path d="M35 119h147m5 0h8M61 110l-9-64a6 6 0 0 1 6-7h30l11 11h50a6 6 0 0 1 6 6l-2 59H68Z" stroke="currentColor" fill="var(--qr-surface)"/>
    <path d="m58 48 9 62h82V56H95L85 46H58Z" fill="var(--qr-apricot)"/>
    <g className="qdesk-sheet" stroke="currentColor">
      <rect x="83" y="20" width="69" height="85" rx="5" transform="rotate(9 117 62)" fill="var(--qr-surface)"/>
      <path d="m98 36 22 3.5M96 49l4 5 8-8m5 6 26 4m-27 6 17 3M94 69l4 5 8-8m4 7 22 3"/>
      <path d="m96 49 4 5 8-8" stroke="var(--qr-success)" strokeWidth="3"/>
    </g>
    <path d="M61 113 74 69c1-3 3-5 7-5l83-5a6 6 0 0 1 6 8l-15 46a8 8 0 0 1-8 6H67c-5 0-7-3-6-6Z" fill="var(--qr-surface)" stroke="currentColor"/>
    <path d="m66 112 13-42 87-5-16 48-84 2Z" fill="var(--qr-apricot)"/>
    <path d="M66 111c20-4 26-21 43-18s15 17 44-13" stroke="var(--qr-sienna)" strokeDasharray="3 5"/>
    <path d="m144 79 11-2-1 11M41 55l-8-4m10-6-6-11M172 41l8-9m-5 18 12-4" stroke="currentColor"/>
  </svg>
}

/** Preserve object identity on pin/filter; do not animate the list's initial paint or data refresh. */
export function useProjectReorder(keys:string[]){
  const root=useRef<HTMLUListElement>(null);
  const before=useRef(new Map<string,number>());
  const reduced=useReducedEffects();
  const order=JSON.stringify(keys);
  useLayoutEffect(()=>{
    const list=root.current;
    if(!list)return;
    const items=Array.from(list.querySelectorAll<HTMLElement>(':scope > li[data-row]'));
    const next=new Map(items.map(item=>[item.dataset.row!,item.offsetTop]));
    const animations:Animation[]=[];
    if(!reduced && list.getClientRects().length){
      for(const item of items){
        const key=item.dataset.row!,y=before.current.get(key);
        if(y===undefined||!item.animate)continue;
        const delta=y-next.get(key)!;
        if(!delta||Math.abs(delta)>list.clientHeight)continue;
        animations.push(item.animate([{transform:'translateY('+delta+'px)'},{transform:'translateY(0)'}],
          {duration:265,easing:'cubic-bezier(.22,.78,.21,1)'}));
      }
    }
    before.current=next;
    return ()=>animations.forEach(animation=>animation.cancel());
  },[order,reduced]);
  return root;
}

export function AddProjectTask({onClick,first=false}:{onClick:()=>void;first?:boolean}){
  return <button type="button" className={first?'qdesk-first':'qr-primary-action'} onClick={onClick} aria-haspopup="dialog">
    <Icon name="plus" size={16}/>{first?'添加第一项任务':'新建任务'}
  </button>;
}


/** The outline and dotted line echo the sheet in the empty project folder. */
export function ProjectFlight(){
  return <svg className="qdesk-flight" aria-hidden="true" viewBox="0 0 168 62" width="168" height="62" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path className="qdesk-route" d="M4 31c25 31 70 23 68 0-1-15-20-10-18 2 4 24 44 19 65-2" stroke="currentColor" strokeWidth="1.45" strokeDasharray="3 5"/>
    <g className="qdesk-plane" stroke="currentColor" strokeWidth="1.5">
      <path d="m111 18 50-12-21 42-8-16-8 7 1-14Z" fill="var(--qr-apricot)"/>
      <path d="m111 18 50-12-36 19Z" fill="var(--qr-cream)"/>
      <path d="m124 39 7-11 30-22-36 19Z" fill="var(--qr-surface)"/>
      <path d="m131 28 9 20 21-42Z" fill="var(--qr-apricot)"/>
      <path d="m125 37 6-8 1 3Z" fill="currentColor"/>
      <path d="M137 29l5 10 12-24Z" fill="var(--qr-sienna)" fillOpacity=".62" stroke="none"/>
    </g>
  </svg>;
}
