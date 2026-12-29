import {journeyIcon} from '../../../src/data/maps/transportShapes';
import {useMemo,useRef} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {publicImageLink} from '../../../src/data/publicImageLink';
import {clockLabel} from '../../../src/data/travelTime';
import {durationText,type previewTimes,nextOpenDay,selectionTime,selectedConnection,timeFix,timeHints,timelineFor,timingOn,
  type TimingAlert,type TimingResult} from '../../../src/data/tripTiming';
import type {ReferenceTrip} from '../../../desktop/app/travel-timing.mjs';
import type {VenueTiming} from '../../../src/data/tripAtlas';
import type {TripDay,TripItem,TripPlan} from '../../../src/data/tripPlan';
import type {DayReview} from '../../../src/data/dayReflow';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {useStudio} from './context';
import './time-rail.css';

// The strip is an explanation of the existing schedule, not another editor.
// A gap means elapsed time between entries, never guaranteed leisure time.
function Rail({value,focus}:{value:TimingResult;focus?:string}){
  const {blocks,minutes,first,end,reference,buffers}=value;
  const span=end-first;
  if(!span||!blocks.length)return null;
  const part=(amount:number,kind:string,text:string)=>amount>0?
    <span data-part={kind}><i/>{text} <b>{durationText(amount)}</b></span>:null;
  return <>
    <div className="qds-rail-key">
      {part(minutes.road,'road',reference?'路上约':'路上')}
      {part(minutes.visit,'visit','停留')}
      {part(minutes.meal+minutes.hotel,'meal','餐宿')}
      {part(minutes.wait,'wait','等候')}
      {part(minutes.gap,'gap','间隔')}
    </div>
    <div className="qds-rail-plot">
      <time>{clockLabel(first)}</time>
      <span className="qds-rail-track" role="img" aria-label={blocks.map(b=>clockLabel(b.start)+' 至 '+clockLabel(b.end)+' '+b.title).join('，')}>
        {value.alerts.map(a=>{
          if(!a.path)return null;
          const prev=blocks.find(b=>b.id===a.from),next=blocks.find(b=>b.id===a.id);
          if(!prev||!next||next.start<=prev.end)return null;
          const fit=Math.min(a.path.minutes,next.start-prev.end);
          return <i key={'link:'+a.id} data-part="reference" title={'参考路程约 '+durationText(a.path.minutes)}
            style={{left:(prev.end-first)*100/span+'%',width:fit*100/span+'%'}}/>;
        })}
        {blocks.map(b=><i key={b.id} data-part={b.kind} data-current={b.id===focus||undefined}
          data-issue={value.alerts.some(a=>a.id===b.id&&a.level==='late')||undefined}
          title={clockLabel(b.start)+'–'+clockLabel(b.end)+' · '+b.title}
          style={{left:(b.start-first)*100/span+'%',width:(b.end-b.start)*100/span+'%'}}/>)}
      </span>
      <time>{clockLabel(end)}</time>
    </div>
    {!!buffers&&!value.alerts.length&&<span className="qds-rail-note">间隔中已留 {durationText(buffers)} 接驳</span>}
  </>;
}

function PathDetails({route,compact=false}:{route:ReferenceTrip;compact?:boolean}){
  return <details className="qds-reference-path">
    <summary>{!compact&&'路线示例 · '}{route.stops[0]} → {route.stops.at(-1)}　约 {durationText(route.minutes)}{!compact&&route.timed?'，另计换乘':''}</summary>
    <ol>{route.legs.map(a=><li key={a.from}>
      <a href={publicImageLink(a.source)} target="_blank" rel="noreferrer">{a.from} → {a.to}</a>
      <span><Icon name={journeyIcon[a.mode]} size={14}/> {a.line||({train:'铁路',bus:'巴士',boat:'船',car:'驾车',walk:'步行'} as const)[a.mode]} · {durationText(a.minutes)}</span>
    </li>)}</ol>
    <small>按上述方向估算。{route.timed?'班次和候车时间待核。':''}反向需另查。</small>
  </details>;
}

function TimingNote({item}:{item:TimingAlert}){
  const {path,delta,level}=item;
  if(!path||delta==null)return <div className="qds-rail-note" data-level={level}>{item.text}</div>;
  return <div className="qds-rail-connection">
    <div className="qds-rail-note" data-level={level}>
      {delta>0?'这条走法还差 '+durationText(delta):'扣除路程后余 '+durationText(-delta)}{path.timed?'，未计等车和换乘。':''}
    </div>
    <PathDetails route={path} compact/>
  </div>;
}

export function DayTime({day,index,date,reading}:{day:TripDay;index:number;date:string;reading?:boolean}){
  const {places,plan,pace,services}=useStudio();
  const next=plan?.days[index+1],prior=plan?.days[index-1];
  const summary=useMemo(()=>timelineFor(day.items,places,date,next,prior),[day,places,date,next,prior]);
  if(!day.items.length)return null;
  const notice=!reading&&pace?.days[index]?.notice;
  const [top,...rest]=summary.alerts.filter(a=>{
    if(!reading&&a.code==='route'&&services?.get(a.id)?.source==='Google Maps')return false;
    return !notice||!(a.text&&notice.reason.includes(a.text)||
      notice.issue==='connection'&&a.id===notice.id&&a.code==='connect');
  });
  return <div className="qds-time-rail" aria-label={'第 '+(index+1)+' 天用时'} role="group">
    <Rail value={summary}/>
    {top&&<TimingNote item={top}/>}
    {!!rest.length&&<details className="qds-rail-more">
      <summary>另有 {rest.length} 条时间提示</summary>
      {rest.map((hint,i)=><TimingNote item={hint} key={i}/>)}
    </details>}
  </div>;
}

export function PlaceTime({place,date='',full=false}:{place:StudioPlace;date?:string;full?:boolean}){
  const info=place.profile.timing;
  const hints=timeHints(info,date);
  if(!hints.length)return null;
  if(!full)return <span className="qds-place-time" title={hints[0]}><Icon name="clock" size={13}/><span>{hints[0]}</span></span>;
  return <div className="qds-time-facts">
    <strong>时间参考</strong>
    {hints.map(h=><div key={h}>{h}</div>)}
    {!!info?.access?.length&&<small>交通只计所列区间，候车和其余路段另算。</small>}
  </div>;
}

export function SavedTime({places}:{places:StudioPlace[]}){
  const {pace}=useStudio();
  const value=selectionTime(places);
  if(!value.total)return null;
  const ref=selectedConnection(places);
  return <div className="qds-saved-time" role="status">
    <Icon name="clock" size={15}/>
    <div><span><b>{value.total} 处想去</b>{value.label&&' · '+value.label}
      {value.pending?' · '+(value.known?'另 '+value.pending+' 处':'')+'停留待核':''}
      {value.total>1&&!ref?' · 路程另计':''}</span>
      {ref&&<PathDetails route={ref}/>}
      {pace?.selection&&!pace.selection.startsWith('已记下')&&<span className="qds-saved-advice">{pace.selection}</span>}
    </div>
  </div>;
}

export function EditTime({plan,places,timing,result,day,count,start,date,duration,draft,impact,apply,allowFix,suggested}:{
  suggested?:{start:string;minutes:number}[];
  plan?:TripPlan;places:StudioPlace[];timing?:VenueTiming;result:ReturnType<typeof previewTimes>;day:number;start:string;date:string;duration:number;draft:TripItem;
  impact:DayReview;count:number;apply:(time:string,minutes:number,day?:number)=>void;allowFix:boolean;
}){
  const group=useRef<HTMLDivElement>(null);
  // The suggested time button disappears after applying it. Keep keyboard
  // focus on the updated preview, so Tab continues inside the same editor.
  const pick=(at:string,minutes:number,target?:number)=>{
    group.current?.focus({preventScroll:true});
    apply(at,minutes,target);
  };
  const {main,message}=result;
  const info=timingOn(timing,date);
  const offer=suggested?.[0]??(allowFix?timeFix(plan,draft,day,date,start,duration,timing,impact,main,places):undefined);
  const other=allowFix&&!offer&&!impact.issues.length?nextOpenDay(plan,draft,day,count,date,duration,timing,main):undefined;
  const reason=message||timeHints(timing,date)[0];
  const level=impact.issues.length?'late':main?.level;
  const range=info?.visit;
  const current=result.result.blocks.find(b=>b.id===draft.id);
  const next=current&&result.result.blocks[result.result.blocks.indexOf(current)+1];
  const slot=current&&next&&next.start>=current.end&&!(main?.code==='deadline'&&main.from===draft.id)&&!['route','connect','access','arrival'].includes(main?.code||'')?
    '到 '+clockLabel(next.start)+' '+next.title+' 间隔 '+durationText(next.start-current.end):'';
  const more=impact.shifts[0];
  const effect=more&&more.from!==more.to?more.title+' 将从 '+more.from+' 调至 '+more.to:'';
  if(!reason&&!slot&&!effect&&!timing&&result.result.blocks.length<2)return null;
  return <div className="qds-time-rail qds-rail-preview" aria-label="时间预览" role="group" ref={group} tabIndex={-1}>
    <Rail value={result.result} focus={draft.id}/>
    <div aria-live="polite" aria-atomic="true">
      {main&&!impact.issues.length?<TimingNote item={main}/>:reason&&<div className="qds-rail-note" data-level={level}>{reason}</div>}
      {!impact.issues.length&&!!(effect||slot)&&<div className="qds-rail-note">{effect||slot}</div>}
    </div>
    {suggested&&suggested.length>1?<div className="qds-offset" role="group" aria-label="可选时段">
      {suggested.map(c=><button type="button" key={c.start} onClick={()=>pick(c.start,c.minutes)}>试试 {c.start}</button>)}
      <span>其他安排不变</span>
    </div>:offer?<button className="qds-text" type="button" onClick={()=>pick(offer.start,offer.minutes)}>
      <Icon name="clock" size={14}/>试试 {offer.start} · 停留 {durationText(offer.minutes)}
    </button>:other?<button className="qds-text" type="button" onClick={()=>pick(other.start,other.minutes,other.day)}>
      <Icon name="calendar" size={14}/>试试第 {other.day+1} 天 {other.start}
    </button>:allowFix&&range&&range.low!==range.high&&!impact.issues.length&&main?.code!=='access'?
      <div className="qds-offset" role="group" aria-label="参考停留时长">{[range.low,Math.round((range.low+range.high)/2),range.high]
        .filter((n,i,a)=>a.indexOf(n)===i).map(m=><button type="button" aria-pressed={duration===m}
          key={m} onClick={()=>apply(start,m)}>{m} 分钟</button>)}</div>:null}
  </div>;
}
