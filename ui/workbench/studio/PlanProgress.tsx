import {LoadingDots} from '../../../src/components/ui/LoadingDots';
import {Icon} from '../../../src/components/ui/Icon';
import type {StudioProgress,StudioResult} from '../../../src/data/travelStudio';
import type {PlanningProgress} from '../../../src/data/itineraryDraft';

const state={waiting:'待核',running:'进行中',done:'已完成',partial:'待确认',skipped:'暂无项目'};
export function PlanChecks({value,live=false,answer=''}:{value:PlanningProgress;live?:boolean;answer?:string}){
  const summary=[value.flexible&&'日期待定，暂按建议时段安排',value.sample&&'天数待定，先排一天',
    value.omitted?.length&&!answer.includes('还没排入'+value.omitted.join('、'))&&'暂未排入 '+value.omitted.join('、')].filter(Boolean);
  const labels=[['sources','地点资料'],['route','路线复核'],['costs','费用估算']] as const;
  return <>
    {!!summary.length&&<p className="qds-meta">{summary.join(' · ')}</p>}
    <div className="qds-plan-checks">{labels.map(([key,name])=>{
      const status=value[key];
      const label=status==='skipped'&&key==='costs'?'未估算':!live&&['waiting','running'].includes(status)?'待确认':state[status];
      return <span key={key}>{name} {label}</span>;
    })}</div>
  </>;
}

// Text from a partial model response is display-only. The proposal and its
// adoption action always read from a separately persisted, validated receipt.
export function PlanProgress({progress,saved,compact=false,paused=false,filled=0}:{
  progress?:StudioProgress;saved?:StudioResult;compact?:boolean;paused?:boolean;filled?:number;
}){
  const p=progress?.planning||saved?.planning;
  if(!p)return null;
  const confirmed=progress?.preview?.shape.days||saved?.shape.days||[];
  const days=progress?.draftDays?.length?progress.draftDays:confirmed;
  const first=!paused&&!days.length&&progress?.firstActivity;
  const full=confirmed.length===p.total;
  const heading=paused?(filled?'已填入 '+filled+' 天行程':'已保留 '+confirmed.length+' 天草稿'):
    full&&filled&&filled<p.total?'已填入前 '+filled+' 天，正在核对后续建议':
    full?(filled===p.total?'已填入 ':'已排好 ')+p.total+' 天，正在核对':
    '正在排第 '+Math.min(p.total,Math.max(days.length,confirmed.length+1))+' 天';
  const details=[p.area,p.total+' 天',p.companions,p.selected?'想去 '+p.selected+' 处':'按目的地建议',
    p.sourced&&'已有资料 '+p.sourced+' 处',p.scheduled&&'已安排 '+p.scheduled+' 项',p.fixed&&'需保留 '+p.fixed+' 项'];
  return <section aria-label="逐日行程草稿" className="qds-plan-draft">
    <div className="qds-gather" role="status">{!paused&&<LoadingDots/>}
      <strong>{heading}</strong>{!paused&&!full&&!!confirmed.length&&' · '+(filled?'已填入 '+filled:'已排好 '+confirmed.length)+' / '+p.total+' 天'}
    </div>
    <p className="qds-meta">{details.filter(Boolean).join(' · ')}</p>
    {first&&<p className="qds-meta"><time>{first[0]} – {first[1]}</time>　<strong>{first[2]}</strong> · 起草中</p>}
    {!first&&!days.length&&!!p.picks?.length&&<p className="qds-meta">{p.picks.join('、')}{p.selected>p.picks.length?'等':''}</p>}
    {!!days.length&&<div className="qds-draft-days">
      {days.map((d,i)=>{
        if(compact&&i!==days.length-1)return null;
        return <details key={i} className="qds-proposed-day" open={compact||!i}>
          <summary><b>{i+1}</b><span><strong>第 {i+1} 天{d.name?' · '+d.name:''}</strong>
            <small>{d.events[0][0]} – {d.events.at(-1)![1]}　{d.events.length} 项{!confirmed[i]?' · 起草中':''}</small></span>
            <Icon name="chevron-down" size={15}/></summary>
          {d.events.map(([start,end,,title,from,to,detail],k)=><div key={k}>
            <time>{start} – {end}</time><span><strong>{title}</strong>
              {from&&to&&from!==to&&<small>{from} → {to}</small>}
              {detail&&<small>{detail}</small>}</span>
          </div>)}
          {d.tip&&<small>{d.tip}</small>}
        </details>;
      })}
    </div>}
    <PlanChecks value={p} live={!paused}/>
  </section>;
}
