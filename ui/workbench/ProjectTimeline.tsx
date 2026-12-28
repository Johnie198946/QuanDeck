import {useRef,useState,type PointerEvent} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {dayText} from '../../src/data/projectPlanning';
import {visiblePlan,calendarLinks} from '../../src/data/projections/projectTimeline';
import {shiftedPlan,type WorkItem} from '../../src/data/projections/projectWork';
import type {WorkActions} from './ProjectWorkActions';
import './project-timeline.css';

const short=(day:number)=>dayText(day).slice(5).replace('-','/');
const dayPart=(n:number,count:number)=>(100*n/count)+'%';
export type GanttPlanning={byCard:Map<string,WorkItem>;actions:WorkActions};
type BarProps={item:WorkItem;actions:WorkActions;first:number;count:number;go:(day:number)=>void};

// The same Gantt grid renders Home and project dates. Only a real task plan
// can be dragged. Meetings and linked reminders open the calendar instead.
export function ScheduleBar({item,actions,first,count,go}:BarProps){
  const home=useRef<HTMLSpanElement>(null);
  const grip=useRef<{id:number;x:number;scroll:number;size:number}|undefined>(undefined);
  const suppress=useRef(false);
  const [change,preview]=useState(0);
  const shifted=shiftedPlan(item,change);
  const range=visiblePlan(shifted??item,first,count);
  const locked=!item.active||!item.task;
  const edit=()=>locked?actions.open(item):actions.plan(item);
  const title=item.card.title;
  const caption=[item.start,item.end].filter(Boolean).join(' – ');
  function reset(){grip.current=undefined;preview(0);}
  function begin(e:PointerEvent<HTMLButtonElement>){
    if(locked||e.button!==0||!e.isPrimary||!home.current)return;
    suppress.current=false;
    const scroll=home.current.closest('.qhg-scroll')?.scrollLeft??0;
    grip.current={id:e.pointerId,x:e.clientX,scroll,size:home.current.getBoundingClientRect().width/count};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function delta(e:PointerEvent<HTMLButtonElement>){
    const anchor=grip.current;
    if(!anchor||anchor.id!==e.pointerId)return 0;
    const scroll=home.current?.closest('.qhg-scroll')?.scrollLeft??0;
    const steps=Math.round((e.clientX-anchor.x+scroll-anchor.scroll)/anchor.size);
    return Math.max(1-count,Math.min(count-1,steps));
  }
  function end(e:PointerEvent<HTMLButtonElement>){
    if(!grip.current)return;
    const days=delta(e);
    reset();
    if(days){
      suppress.current=true;
      actions.plan(item,shiftedPlan(item,days));
    }
  }
  const text=range&&(range.onlyDay?short(range.end):short(range.start)+' – '+short(range.end));
  return <span className="qgt-lane qpt-track" ref={home}>
    {!range?<button type="button" className="qpt-unscheduled" aria-label={'设置日期 · '+title} onClick={edit}>
      <Icon name="plus" size={13}/>设置日期</button>:
      range.edge&&!change?<button type="button" className="qpt-offscreen" data-side={range.edge} title={caption} aria-label={'定位排期 · '+title}
        onClick={()=>go(range.edge==='before'?range.end:range.start)}>
        {range.edge==='before'&&<Icon name="chevron-left" size={13}/>}{short(range.edge==='before'?range.end:range.start)}
        {range.edge==='after'&&<Icon name="chevron-right" size={13}/>}
      </button>:<button type="button" className="qgt-band qpt-bar" data-state={item.card.state} data-drag={change||undefined}
        data-type={item.plan.milestone||!item.start||!item.end?'calendar':'planned'}
        data-tight={(range.right-range.left)/count<.12||undefined} data-align-end={range.right>count*.76||undefined}
        data-late={item.step.late||undefined} data-locked={locked||undefined} data-milestone={item.plan.milestone||undefined}
        aria-label={(locked?'查看计划 · ':'调整时间线 · ')+title+'，'+caption} title={caption+(locked?'':' · 拖动改期，点击编辑')}
        style={{left:dayPart(Math.max(0,Math.min(count-1,range.left)),count),width:dayPart(Math.max(1,range.right-range.left),count)}}
        onPointerDown={begin} onPointerMove={e=>{if(grip.current)preview(delta(e));}} onPointerUp={end}
        onPointerCancel={reset} onLostPointerCapture={reset}
        onClick={e=>{if(!suppress.current||e.detail===0)edit();suppress.current=false;}}>
        <span className="qgt-band-text">{item.plan.milestone?'◆ 里程碑 ':!item.start?'截止 ':!item.end?'开始 ':''}{text}</span>
      </button>}
  </span>;
}

export function Connections({rows,first,count}:{rows:(WorkItem|undefined)[];first:number;count:number}){
  const links=calendarLinks(rows,first,count);
  if(!links.length)return null;
  return <svg className="qpt-links" aria-hidden="true" viewBox={'0 0 '+count*56+' '+rows.length*56} preserveAspectRatio="none">
    {links.map((link,i)=>{
      const x1=link.from*56-4,x2=link.to*56+4,y1=link.row*56+28,y2=link.next*56+28;
      const mid=x1+(x2-x1)/2,around=y1+(y2>y1?28:-28);
      const path=x1<x2?'H'+mid+'V'+y2:'h3 V'+around+'H'+(x2-3)+'V'+y2;
      return <g key={i} data-conflict={link.conflict||undefined}>
        <path d={'M'+x1+' '+y1+path+'H'+x2} vectorEffect="non-scaling-stroke"/>
        <path d={'M'+(x2-5)+' '+(y2-4)+'l5 4-5 4'} vectorEffect="non-scaling-stroke"/>
      </g>;
    })}
  </svg>;
}
