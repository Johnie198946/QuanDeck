import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import type { ProjectResultCard } from '../../src/components/projects/projectResultCards';
import { OutcomeIndexRows } from './OutcomeIndexRows';
import { formatProjectActivityTime } from './projectDetailData';
import { ReviewSearch } from './ReviewSearch';
import './outcome-review.css';
import './project-views.css';

type ReviewCard=ProjectResultCard & {round?:string};
type Cards = {cards:ReviewCard[]; active?:ReviewCard; timeZone?:string; pick:(key:string,history:boolean)=>void};
const cardId = (card:ProjectResultCard) => JSON.stringify([card.history,card.key]);
function pickCard(id:string,props:Cards) {
  const card=props.cards.find(row=>cardId(row)===id);
  if(card)props.pick(card.key,card.history);
}
export function ProjectOutcomeSearch(props:Cards & {query:string; onQuery:(value:string)=>void; focusReader:()=>void}) {
  const [open,setOpen]=useState(false);
  return <ReviewSearch title="搜索成果" inputLabel="搜索成果" placeholder="搜索任务或成果…"
    empty="当前筛选下没有成果。" noMatches="没有找到匹配的成果。"
    query={props.query} onQuery={props.onQuery} open={open} onOpen={setOpen}
    selectedId={props.active && cardId(props.active)} entries={open ? props.cards.map(card=>({
      id:cardId(card),title:card.title,meta:card.kind,excerpt:[card.task,card.summary].filter(Boolean).join(' · '),
    })):[]} onSelect={id=>{pickCard(id,props);requestAnimationFrame(props.focusReader);}}/>;
}
export function ProjectOutcomeIndex(props:Cards & {controls:string;quickReview?:ReactNode}) {
  const list=useRef<HTMLUListElement>(null);
  const selected=props.active && cardId(props.active);
  useLayoutEffect(()=>{
    const node=list.current?.querySelector('button[aria-current=true]');
    if(!node || !list.current)return;
    const box=list.current.getBoundingClientRect(),position=node.getBoundingClientRect();
    if(position.top<box.top)list.current.scrollTop+=position.top-box.top;
    else if(position.bottom>box.bottom)list.current.scrollTop+=position.bottom-box.bottom;
  },[selected]);
  return <nav className="qr-outcome-index" aria-label="项目成果索引"><OutcomeIndexRows controls={props.controls} listRef={list} activeAction={props.quickReview}
    rows={props.cards.map(card=>({id:cardId(card),title:card.title,context:[card.kind,card.task].filter(Boolean).join(' · '),
      detail:[card.round,card.state,card.author].filter(Boolean).join(' · '), date:card.at,
      dateLabel:card.at ? formatProjectActivityTime(card.at,props.timeZone).split(' ')[0] : undefined}))}
    active={selected} select={id=>pickCard(id,props)}/></nav>;
}
export function ProjectOutcomeEmpty({filtered,clear}:{filtered:boolean;clear:()=>void}) {
  return <div className="qr-outcome-columns" data-empty="true">
    <div className="qr-outcome-index"><div className="qr-outcome-none" role="status"><Icon name="folder" size={23}/>
      <strong>{filtered?'没有匹配的成果':'暂无成果'}</strong>
      {filtered && <button type="button" className="qd-link" onClick={clear}>清除筛选</button>}</div></div>
    <div className="qr-outcome-reader"><div className="qr-outcome-reader-empty"><Icon name="box" size={23}/>
      <strong>暂无预览</strong><p>选中一份成果即可查看详情。</p></div></div>
  </div>;
}
