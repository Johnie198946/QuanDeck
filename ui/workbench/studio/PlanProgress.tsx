import {useLayoutEffect,useRef,useState} from 'react';
import {LoadingDots} from '../../../src/components/ui/LoadingDots';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {journeyIcon} from '../../../src/data/maps/transportShapes';
import {clockMinutes} from '../../../src/data/travelTime';
import {sectionLabel} from '../../../src/data/tripPlanScope';
import type {StudioProgress,StudioResult,StudioShape} from '../../../src/data/travelStudio';
import type {PlanningProgress} from '../../../src/data/itineraryDraft';

type Day=StudioShape['days'][number];
export function PlanChecks({value,live=false}:{value:PlanningProgress;live?:boolean}){
  const labels=[['sources','地点资料'],['route','交通衔接'],['costs','费用']] as const;
  const checking=live?labels.flatMap(([key,name])=>value[key]==='running'?[name]:[]):[];
  const section=value.section;
  const info=[section?(section.suggested?'暂排':'仅排')+sectionLabel(section)+'，全程 '+section.tripDays+' 天':value.phase==='connect'?'串联已确认的行程':'',
    value.sample?'暂排一天':value.flexible?'按预计时段安排':value.route==='partial'?'交通时段为预估':'',
    checking.length?'正在核实'+checking.join('、'):''].filter(Boolean);
  const omitted=value.omittedLabels||value.omitted;
  return <>
    {!!info.length&&<div className="qds-plan-checks"><Icon name="clock" size={13}/>{info.join(' · ')}</div>}
    {(!!value.warnings?.length||!!omitted?.length)&&<div className="qds-plan-limits" role="status">
      {value.warnings?.map(w=><p key={w}>{w}</p>)}
      {!!omitted?.length&&<p>还有 {omitted.length} 处没排入{section?'这段':''}行程。{omitted.join('、')}。可以调整优先级或增加天数。</p>}
    </div>}
  </>;
}

// Use the same read-only projection for the day strip, count and modal.
// Never substitute a streamed row for a saved receipt or revive one on stop.
export function visibleDraftDays(progress?:StudioProgress,saved?:StudioResult){
  const preview=progress?.preview?.shape.days;
  const bound=preview&&preview.length>(saved?.shape.days.length??0)?preview:saved?.shape.days??[];
  const partial=progress?.draftDays;
  return partial&&partial.length>bound.length?[...bound,...partial.slice(bound.length)]:bound;
}

export function NightArea({base,previous}:{base?:string;previous?:string}){
  return base?<span className="qds-night-area"><Icon name="bed" size={15}/>
    <span>{base===previous?'连住':'建议住'} <strong>{base}</strong></span></span>:null;
}

type Step={time:string;icon:IconName;title:string;notes:string[]};
const logistics=new Set<IconName>(['bed','fork-knife','coffee','bar','walking','ride-bus','ride-ferry','ride-rail','driving','cycling','bus','ferry','train']);
export function DaySteps({rows,compact=false}:{rows:Step[];compact?:boolean}){
  const [more,expand]=useState(false);
  const primary=rows.filter(r=>!logistics.has(r.icon)&&!/行李|取票|检票|值机|安检|换乘|寄存|过关|入境|出境|候车|手续|休整|休息|退房/.test(r.title));
  const length=(r:Step)=>{
    const [a,b]=r.time.split('–');
    return a&&b?clockMinutes(b)-clockMinutes(a)||0:0;
  };
  const focus=primary.filter(r=>r.icon!==journeyIcon.flight).sort((a,b)=>length(b)-length(a)).slice(0,2);
  const highlights=(primary.length?primary.filter(r=>r.icon===journeyIcon.flight||focus.includes(r)):rows).slice(0,3);
  const short=compact&&rows.length>highlights.length;
  return <>
    <ol className="qds-day-steps">
      {(short&&!more?highlights:rows).map((row,i)=>{
        const line=<><time>{row.time}</time><Icon name={row.icon} size={16}/><strong>{row.title}</strong></>;
        return <li key={row.time+'/'+row.title+i} data-main={highlights.includes(row)||undefined}>
          {row.notes.length?<details><summary>{line}<Icon name="chevron-down" size={13}/></summary>
            {row.notes.map((text,k)=><small key={k}>{text}</small>)}</details>:<div>{line}</div>}
        </li>;
      })}
    </ol>
    {short&&<button type="button" className="qds-text qds-expand-steps" aria-expanded={more}
      onClick={()=>expand(!more)}>{more?'只看重点':'展开全部 '+rows.length+' 项'}<Icon name="chevron-down" size={13}/></button>}
  </>;
}

export function DraftDay({d,index,previous,compact=false,pending=false,open=false}:{
  d:Day;index:number;previous?:Day;compact?:boolean;pending?:boolean;open?:boolean;
}){
  const rows=d.events.map(([start,end,mode,title,from,to,detail])=>({
    time:start+'–'+end,title,icon:mode==='visit'?placeIcon(undefined,title+' '+to):journeyIcon[mode],
    notes:[from&&to&&from!==to?from+' → '+to:'',detail].filter(Boolean),
  }));
  return <details className="qds-proposed-day" open={open}>
    <summary><b>{index+1}</b><span><strong>{d.name||'第 '+(index+1)+' 天'}</strong>
      {pending&&<small className="qds-drafting">起草中</small>}
      <NightArea base={d.base} previous={previous?.base}/></span>
      <Icon name="chevron-down" size={15}/></summary>
    <DaySteps rows={rows} compact={compact}/>
    {!compact&&d.tip&&<small>{d.tip}</small>}
  </details>;
}

function DayStrip({days,selected,onSelect,offset}:{days:Day[];selected:number;onSelect:(index:number)=>void;offset:number}){
  const strip=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const bar=strip.current,button=bar?.children[selected] as HTMLElement|undefined;
    if(!bar||!button)return;
    const a=button.getBoundingClientRect(),b=bar.getBoundingClientRect();
    if(a.left<b.left)bar.scrollLeft+=a.left-b.left;
    if(a.right>b.right)bar.scrollLeft+=a.right-b.right;
  },[selected]);
  return <div ref={strip} className="qds-pills qds-live-days" role="group" aria-label="查看已起草的日期">
    {days.map((day,index)=><button type="button" key={index} aria-pressed={selected===index} title={day.name}
      aria-label={'查看第 '+(index+1+offset)+' 天'} onClick={()=>onSelect(index)} onKeyDown={e=>{
        const next=({ArrowRight:index+1,ArrowLeft:index-1,Home:0,End:days.length-1} as Record<string,number>)[e.key];
        if(next==null||next<0||next>=days.length)return;
        e.preventDefault();
        onSelect(next);
        (strip.current?.children[next] as HTMLElement)?.focus({preventScroll:true});
      }}>D{index+1+offset}</button>)}
  </div>;
}

export function PlanProgress({progress,saved,compact=false,paused=false,filled=0}:{
  progress?:StudioProgress;saved?:StudioResult;compact?:boolean;paused?:boolean;filled?:number;
}){
  const [pinned,pin]=useState<number>();
  const p=progress?.planning||saved?.planning;
  if(!p)return null;
  const offset=(p.section?.first??1)-1;
  const confirmed=visibleDraftDays(paused?undefined:progress&&{...progress,draftDays:undefined},saved);
  const days=visibleDraftDays(paused?undefined:progress,saved);
  const last=days.length-1,selected=pinned!=null&&pinned<=last?pinned:last;
  const first=!paused&&!days.length&&progress?.firstActivity;
  const full=confirmed.length===p.total;
  const heading=paused?(filled?'已填入 '+filled+' 天行程':'已保留 '+confirmed.length+' 天草稿'):
    !full&&progress?.stage==='rechecking'?'正在调整衔接':
    full&&filled&&filled<p.total?'已填入前 '+filled+' 天，正在核对后续建议':
    full?(filled===p.total?'已填入 ':'已排好 ')+p.total+' 天，正在核对':
    '正在排第 '+(offset+Math.min(p.total,Math.max(days.length,confirmed.length+1)))+' 天';
  const details=[p.area,p.total+' 天',p.companions,p.fixed&&'保留 '+p.fixed+' 项'];
  return <section aria-label="逐日行程草稿" className="qds-plan-draft">
    <div className="qds-gather" role="status">{!paused&&<LoadingDots/>}
      <strong>{heading}</strong>{!paused&&!full&&days.length>0&&' · '+(days.length>confirmed.length?'可查看 '+days.length:filled?'已填入 '+filled:'已排好 '+confirmed.length)+' / '+p.total+' 天'}
    </div>
    <p className="qds-meta">{details.filter(Boolean).join(' · ')}</p>
    {first&&<p className="qds-meta"><time>{first[0]} – {first[1]}</time>　<strong>{first[2]}</strong> · 起草中</p>}
    {compact&&days.length>1&&<DayStrip days={days} offset={offset} selected={selected} onSelect={i=>pin(i===last?undefined:i)}/>}
    {!!days.length&&<div className="qds-draft-days" key={compact?selected:'all'}>
      {days.map((d,i)=>compact&&i!==selected?null:<DraftDay key={i} d={d} index={i+offset} previous={days[i-1]}
        compact={compact} pending={!confirmed[i]} open={compact||!i}/>)}
    </div>}
    <PlanChecks value={p} live={!paused}/>
  </section>;
}
