import {useEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {useSurfaceChange} from '../../src/components/ui/surfaceMotion';
import {dateDay,dayText} from '../../src/data/projectPlanning';
import {deskDue} from '../../src/data/projections/projectDesk';
import {planDays,visiblePlan,calendarLinks,startingDay} from '../../src/data/projections/projectTimeline';
import {planGroups,shiftedPlan,type WorkItem,type WorkScope} from '../../src/data/projections/projectWork';
import {WorkTitle,WorkIcon} from './ProjectWorkControls';
import type {WorkActions} from './ProjectWorkActions';
import './project-timeline.css';

type Props={scope:WorkScope;items:WorkItem[];actions:WorkActions};
const weekdayNames='日一二三四五六';
const short=(day:number)=>dayText(day).slice(5).replace('-','/');
const dayPart=(n:number,count:number)=>(100*n/count)+'%';
type Axis={first:number;count:number;go:(day:number)=>void};
type BarProps=Axis&{item:WorkItem;actions:WorkActions};

function ScheduleBar({item,actions,first,count,go}:BarProps){
  const home=useRef<HTMLDivElement>(null);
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
    const scroll=home.current.closest('.qpt-scroll')?.scrollLeft??0;
    grip.current={id:e.pointerId,x:e.clientX,scroll,size:home.current.getBoundingClientRect().width/count};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function delta(e:PointerEvent<HTMLButtonElement>){
    const anchor=grip.current;
    if(!anchor||anchor.id!==e.pointerId)return 0;
    const scroll=home.current?.closest('.qpt-scroll')?.scrollLeft??0;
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
  return <div className="qpt-track" ref={home}>
    {!range?<button type="button" className="qpt-unscheduled" aria-label={'设置日期 · '+title} onClick={edit}>
      {locked?item.step.status:<><Icon name="plus" size={13}/>设置日期</>}</button>:
      range.edge&&!change?<button type="button" className="qpt-offscreen" data-side={range.edge} title={caption} aria-label={'定位排期 · '+title}
        onClick={()=>go(range.edge==='before'?range.end:range.start)}>
        {range.edge==='before'&&<Icon name="chevron-left" size={13}/>}{short(range.edge==='before'?range.end:range.start)}
        {range.edge==='after'&&<Icon name="chevron-right" size={13}/>}
      </button>:<button type="button" className="qpt-bar" data-state={item.card.state} data-drag={change||undefined}
        data-late={item.step.late||undefined} data-point={range.onlyDay||undefined} data-locked={locked||undefined}
        data-previous={range.fromPrevious||undefined} data-after={range.toNext||undefined}
        data-milestone={item.plan.milestone||undefined}
        aria-label={(locked?'查看计划 · ':'调整时间线 · ')+title+'，'+caption} title={caption+(locked?'':' · 拖动改期，点击编辑')}
        style={{left:dayPart(Math.min(count-1,range.left),count),width:dayPart(Math.max(1,range.right-range.left),count)}}
        onPointerDown={begin} onPointerMove={e=>{if(grip.current)preview(delta(e));}} onPointerUp={end}
        onPointerCancel={reset} onLostPointerCapture={reset}
        onClick={e=>{if(!suppress.current||e.detail===0)edit();suppress.current=false;}}>
        <span>{item.plan.milestone&&<i/>}
          {!range.onlyDay&&<b>{short(range.start)} – {short(range.end)}</b>}
        </span>
        {(!!change||range.onlyDay)&&<small data-align={range.left>count*.65?'right':'left'}>
          {!!change?short(range.start)+(range.onlyDay?'':' – '+short(range.end)):
            item.plan.milestone?'里程碑':item.start&&!item.end?'开始':item.end&&!item.start?'截止':deskDue(dayText(range.start),item.today)}
        </small>}
      </button>}
  </div>;
}

function Connections({rows,first,count}:{rows:(WorkItem|undefined)[];first:number;count:number}){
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

export function ProjectTimeline({scope,items,actions}:Props){
  const {desk,snapshot}=scope;
  const today=dateDay(desk.today)!;
  const [count,scale]=useState(14);
  const [start,set]=useState<number>();
  const first=start??startingDay(today,items,count);
  const days=planDays(first,count,today);
  const top=useSurfaceChange<HTMLDivElement>(first,'week');
  const scroll=useRef<HTMLDivElement>(null);
  const groups=planGroups(snapshot,items);
  const rows=groups.flatMap(g=>g.id||groups.length>1?[undefined,...g.items]:g.items);
  const go=(day:number)=>set(day-Math.floor(count/3));
  useEffect(()=>{
    const node=scroll.current;
    if(!node)return;
    const name=node.querySelector('.qpt-column')?.clientWidth??0;
    const width=node.scrollWidth-name;
    const visible=node.clientWidth-name;
    if(width<=visible+2)return;
    const offset=today>=first&&today<first+count?today-first:Math.floor(count/3);
    node.scrollLeft=Math.max(0,(offset+.5)*width/count-visible/2);
  },[first,today,count]);
  const label=dayText(first).slice(0,4)+' 年 '+short(first)+' – '+(dayText(first+count-1).slice(0,4)===dayText(first).slice(0,4)?'':dayText(first+count-1).slice(0,4)+' 年 ')+short(first+count-1);
  return <div className="qpt" style={{'--qpt-days':count} as CSSProperties}>
    <div className="qpt-toolbar">
      <div>
        <button type="button" aria-label="上一时段" onClick={()=>set(first-count)}><Icon name="chevron-left" size={15}/></button>
        <strong>{label}</strong>
        <button type="button" aria-label="下一时段" onClick={()=>set(first+count)}><Icon name="chevron-right" size={15}/></button>
        <button type="button" onClick={()=>go(today)}>今天</button>
      </div>
      <div data-segment-control role="group" aria-label="时间线范围">
        {[14,42].map(n=><button key={n} type="button" aria-pressed={n===count} onClick={()=>{scale(n);set(undefined)}}>{n/7} 周</button>)}
      </div>
    </div>
    <div ref={scroll} className="qpt-scroll" tabIndex={0} role="region" aria-label="项目时间线">
      <div className="qpt-chart" ref={top} data-wide={count===42||undefined}>
        <header className="qpt-row">
          <div className="qpt-column">任务名称</div>
          <div className="qpt-days">
            {days.map(day=><time dateTime={day.date} data-weekend={day.weekend||undefined} key={day.date} data-current={day.current||undefined}>
              <span>{day.current?'今':weekdayNames[day.weekday]}</span><b>{day.number===1&&count===14?day.month+'/':''}{day.number}</b>
            </time>)}
          </div>
        </header>
        <div className="qpt-body">
          <div className="qpt-rules" aria-hidden="true">
            {days.map(day=><i data-current={day.current||undefined} data-weekend={day.weekend||undefined} key={day.date}/>)}
          </div>
          <Connections {...{rows,first,count}}/>
          {groups.map(group=><section key={group.id}>
            {(group.id||groups.length>1)&&<h3 className="qpt-row"><span className="qpt-column"><Icon name="folder" size={15}/>{group.name}</span></h3>}
            {group.items.map(item=><div key={item.key} className="qpt-row" data-work-key={item.key}>
              <div className="qpt-column"><WorkIcon state={item.card.state}/><WorkTitle item={item} actions={actions}/>
                {item.parents.length>0&&<button className="qpt-parent" type="button" data-warning={item.parents.some(p=>p.conflict||p.waiting)||undefined}
                  title={item.parents.map(p=>p.title).join(' · ')} aria-label={'查看前置任务 · '+item.card.title}
                  onClick={()=>item.active?actions.plan(item):actions.open(item)}><Icon name="merge" size={15}/></button>}
              </div>
              <ScheduleBar {...{item,actions,first,count,go}}/>
            </div>)}
          </section>)}
        </div>
      </div>
    </div>
    <footer>
      <span><i className="qpw-diamond"/>里程碑</span>
      <span><Icon name="merge" size={14}/>前置任务</span>
      <span>拖动任务条预览新日期，确认后保存</span>
    </footer>
  </div>;
}
