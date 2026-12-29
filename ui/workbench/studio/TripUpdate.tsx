import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import {Icon} from '../../../src/components/ui/Icon';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {currentUpdate,tripUpdateId,updateSummary,updateTitle} from '../../../src/data/projections/tripUpdates';
import {checkFocus,checkLimit,checkScopes,differsFromRecord,findingLead,findingSource,findingStatus,findingSummary,primaryFinding,turnFocus,type CheckRow,type CheckScope,type Finding} from '../../../src/data/tripRecheck';
import {markNoteReceiptsRead} from '../../../src/data/knowledgeStore';
import {studioWaitLabel} from '../../../src/data/studioProgress';
import {PlaceCheckResult,PlaceCheckWait,MatchingPlaces} from './PlaceCheckResult';
import {useSidebar} from './StudioInspector';
import {LoadingDots} from '../../../src/components/ui/LoadingDots';
import {useStudio,message} from './context';
import './trip-update.css';

export function Refresh({active=false}:{active?:boolean}){
  return <span className="qds-refresh" aria-hidden="true">{active?<LoadingDots/>:<Icon name="refresh" size={14}/>}</span>;
}
const shortDate=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
function UpdatedAt({turn}:{turn:StudioTurn}){
  const at=turn.result?.at||turn.at;
  return Number.isFinite(Date.parse(at))?<time dateTime={at}>{shortDate.format(new Date(at))}</time>:null;
}
function useReply(t?:StudioTurn){
  const side=useSidebar(),{note,notify}=useStudio();
  const read=()=>{
    if(!t)return;
    const id=tripUpdateId(note.id,t.id);
    if(!note.readReceiptIds?.includes(id))void markNoteReceiptsRead(note.id,[id]).catch(e=>notify(message(e),true));
  };
  return {read,locate:()=>{if(t){side?.locate(t.id);read()}}};
}
export function TripFindingList({turn,rows=turn.findings,compact=false}:{turn:StudioTurn;rows?:Finding[];compact?:boolean}){
  if(!rows?.length)return null;
  const aligned=(row:Finding)=>findingStatus(row)==='same'&&!differsFromRecord(row);
  const changes=rows.filter(row=>!aligned(row));
  const same=rows.filter(aligned);
  const matching=compact?<MatchingPlaces turn={turn} rows={same}/>:<FindingGroup turn={turn} rows={same}/>;
  if(!changes.length)return matching;
  if(!same.length)return <FindingGroup turn={turn} rows={changes} compareOriginal={compact}/>;
  return <>
    <FindingGroup turn={turn} rows={changes} compareOriginal={compact}/>
    <details className="qds-aligned">
      <summary><Icon name="chevron-right" size={13}/>其余 {findingSummary(same)}</summary>
      {matching}
    </details>
  </>;
}

function FindingGroup({turn,rows,compareOriginal}:{turn:StudioTurn;rows:Finding[];compareOriginal?:boolean}){
  return <ul className="qds-differences" aria-label="逐项核对结果">
    {[...new Set(rows.map(r=>r.key))].map(key=>{
      const group=rows.filter(f=>f.key===key);
      return <li key={key}><b>{group[0].name}</b>{group.map(f=>{
        const status=findingStatus(f);
        const source=findingSource(turn,f);
        return <div key={f.field} data-status={status}>
          <span>{f.field}</span>
          <span>{status==='different'&&<>{f.record!==undefined?'上次 ':''}{f.before} → </>}<strong>{f.value||'待核实'}</strong>
            {status==='new'?' · 新增':status==='pending'&&f.before?(f.record===undefined?' · 原记录 ':' · 上次核对 ')+f.before:
              status==='same'&&differsFromRecord(f)?(compareOriginal?' · 与上次一致，原记录':' · 原记录')+(f.record?' '+f.record:'为空'):''}</span>
          {source&&<a href={source[2]} target="_blank" rel="noreferrer" title={source[1]} aria-label={f.name+f.field+'来源 · '+source[1]}>来源 <Icon name="external" size={11}/></a>}
        </div>;
      })}</li>;
    })}
  </ul>;
}
function useHighlight(t?:StudioTurn){
  const anchor=useRef<HTMLDivElement>(null);
  const {places}=useStudio();
  const observed=useRef<string|undefined>(undefined);
  useLayoutEffect(()=>{
    if(!t)return;
    if(!t.result&&!t.error){observed.current=t.id;return}
    if(!t.result||observed.current!==t.id)return;
    observed.current=undefined;
    if(effectsReduced())return;
    const keys=new Set(t.findings?t.findings.filter(f=>['different','new'].includes(findingStatus(f))).map(f=>f.key):
      places.filter(p=>p.turn===t.id&&!p.earlierIdea&&!p.rounds?.some(id=>id!==t.id)).map(p=>p.key));
    const root=anchor.current?.closest('.qds-pad');
    // Only a reply observed in flight can animate. Restored results stay still.
    anchor.current?.querySelector('.qds-place-report')?.setAttribute('data-arrived','');
    root?.querySelectorAll<HTMLElement>('[data-idea-key],[data-ride-key]').forEach(el=>{
      if(!keys.has(el.dataset.ideaKey||el.dataset.rideKey||''))return;
      el.dataset.updated=t.findings?'change':'new';
      const clear=(event:AnimationEvent)=>{
        if(event.target!==el||event.animationName!=='qds-found-row')return;
        delete el.dataset.updated;
        el.removeEventListener('animationend',clear);
        el.removeEventListener('animationcancel',clear);
      };
      el.addEventListener('animationend',clear);
      el.addEventListener('animationcancel',clear);
    });
  },[places,t]);
  return anchor;
}
export function TripRecheck({scope,rows,children,feedback}:{
  scope:CheckScope;rows:CheckRow[];children?:ReactNode;feedback?:ReactNode;
}){
  const {ask,busy,studio,note,job}=useStudio();
  const focus=checkFocus(scope,rows);
  const matches=[...studio.turns].reverse().filter(t=>turnFocus(t)?.stamp===focus.stamp&&currentUpdate(note,t));
  const turn=matches[0],last=matches.find(t=>t.result);
  const {read,locate:openResult}=useReply(last),{locate}=useReply(turn);
  const anchor=useHighlight(turn);
  const running=turn&&job?.id===turn.id;
  const action=running?'正在核对':turn?.error?'重试核对':turn?.result?'重新核对':'核对'+checkScopes[scope];
  const label=checkScopes[scope];
  const count=(rows.length>checkLimit?'前 ':'')+focus.keys.length+(['transport','flights'].includes(scope)?' 班':' 处');
  const purpose=scope==='flights'?'出发和抵达时间':scope==='transport'?'时刻和公开票价':'地址、营业时间、费用和预约要求';
  const places=scope==='explore'||scope==='saved';
  const first=places&&last?.findings?primaryFinding(last.findings):undefined;
  const lead=!places&&last?.findings&&findingLead(last.findings);
  const waiting=running&&job&&studioWaitLabel(job.progress);
  const start=()=>ask('consult','核对所选'+label+'的'+purpose+'。列出差异和来源，无法确认就标记待核实。保留现有安排。',undefined,
    {operation:{kind:'facts',placeOnly:true,focus},updateView:scope==='explore'||scope==='saved'?'explore':'bookings'});
  if(!rows.length&&!children&&!feedback)return null;
  const pending=last?.findings?.some(f=>findingStatus(f)==='pending');
  const changed=last?.findings?.some(f=>['different','new'].includes(findingStatus(f)));
  const tone=changed?'change':pending?'pending':last?.findings?.length?'same':'neutral';
  return <div ref={anchor} className="qds-recheck" data-scope={scope}>
    <div className="qds-recheck-tools">
      {children}
      {!!rows.length&&<button type="button" className="qds-action qds-check-trigger" aria-label={action+' · '+count}
        title={'请 Agent 按公开来源核对'+purpose+'，不改行程或订单'} disabled={busy} onClick={start}>
        <Refresh active={running}/>{action}<span>{count}</span>
      </button>}
    </div>
    {feedback}
    {running?places?<PlaceCheckWait text={waiting||'正在查找公开来源'} names={rows.slice(0,checkLimit).map(r=>r.name)} compact={!!last}/>:<div className="qds-check-wait" role="status">
      {waiting||'正在查找公开来源，原记录保留'}
    </div>:turn?.error?<button type="button" className="qds-update-line" data-failed onClick={locate}>
      <Icon name="alert" size={14}/>核对未完成<span>查看原因</span><Icon name="chevron-right" size={13}/>
    </button>:null}
    {last&&places&&last.findings?.length?<PlaceCheckResult key={last.id} turn={last} first={first}
      previous={last!==turn} read={read} reply={openResult} date={<UpdatedAt turn={last}/>}>
      <TripFindingList turn={last} rows={last.findings.filter(f=>f!==first)} compact/>
    </PlaceCheckResult>:last&&<div className="qds-check-result" data-tone={tone}>
      <details key={last.id} onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)read()}}>
        <summary>
          <Icon name={tone==='same'?'check-circle':tone==='pending'?'clock':'list-bullets'} size={15}/>
          <span role="status">{last!==turn&&'上次结果 · '}{updateSummary(last)}</span>
          {lead&&<span className="qds-check-lead" title={lead}>{lead}</span>}
          <Icon name="chevron-down" size={14}/>
        </summary>
        <TripFindingList turn={last}/>
        <p className="qds-meta">对照上次有来源的结果或原记录。行程和预订未改动。</p>
      </details>
      <button type="button" className="qds-text qds-open-check" title="查看核对回复" aria-label="查看核对回复"
        onClick={openResult}><UpdatedAt turn={last}/><Icon name="message" size={15}/></button>
    </div>}
  </div>;
}

export function PlanRecheck({day}:{day?:number}){
  const {studio,note,job,busy,ask}=useStudio();
  const route=day!==undefined,view=route?'map':'schedule';
  const turn=[...studio.turns].reverse().find(t=>t.updateView===view&&t.operation?.day===(route?day+1:undefined)&&currentUpdate(note,t));
  const running=turn&&job?.id===turn.id;
  const {locate}=useReply(turn);
  const label=route?'核对路线':'核对行程';
  return <div className="qds-actions qds-plan-recheck">
    <button type="button" className={route?'qds-btn':'qds-action'} aria-label={label} disabled={busy}
      title={route?'请 Agent 核对当天路线和换乘':'请 Agent 核对现有安排的时段、衔接与冲突'}
      onClick={()=>ask('consult',route?'只核对第 '+(day+1)+' 天的路线、换乘和前后衔接，保留原安排，说明依据。':'核对目前行程的时间、顺序和冲突，保留已订、锁定和手动安排。',undefined,
        {operation:route?{kind:'transport',day:day+1}:{kind:'review'},updateView:view})}>
      <Refresh active={running}/>{running?'核对中':turn?.error?'重新核对':route&&turn?.result?'':label}
    </button>
    {!!(turn?.result||turn?.error)&&<button className={route?'qds-btn':'qds-text'} type="button" onClick={locate}>
      {turn?.error?'查看原因':turn.result?.shape.check.length?turn.result.shape.check.length+' 项待确认':'查看结果'}
    </button>}
  </div>;
}

export function TripFeedback({view,service,target,day,retained}:{
  view:StudioTurn['updateView'];service?:string;target?:string;day?:number;retained?:string;
}){
  const {studio,note,job,jobs}=useStudio();
  const t=[...studio.turns].reverse().find(t=>(t.updateView===view||view==='ideas'&&t.updateView==='sources')&&
    !turnFocus(t)&&(!service||t.bookingFor?.category===service&&t.bookingFor.item===target&&t.bookingFor.day===day)&&currentUpdate(note,t));
  const {locate}=useReply(t);
  const anchor=useHighlight(t);
  if(!t)return retained?<p className="qds-meta">{retained}</p>:null;
  const active=jobs?.find(j=>j.id===t.id);
  const p=active?.progress;
  const running=!!active&&!active.cancelled;
  const status=p?.stage==='photos'||active?.background?'正在补充实景':p?.ideas?.length?'已找到 '+p.ideas.length+' 处候选，正在核对':
    p?.stage==='checking'||p?.stage==='rechecking'?'正在核对来源':t.originalId?'正在识别所选素材':'正在查找'+updateTitle(t).replace('推荐','');
  if(!running&&!t.error&&!t.result&&job?.id!==t.id)return retained?<p className="qds-meta">{retained}</p>:null;
  const link=t.error?'查看原因':running?'查看进度':'查看回复';
  const text=running?p&&studioWaitLabel(p)||status:t.error?t.originalId?'识别未完成':'更新未完成':updateSummary(t);
  return <div ref={anchor} className="qds-feedback">
    <button type="button" className="qds-update-line" data-failed={!!t.error||undefined} onClick={locate} title={link}>
      {running?<Refresh active/>:<Icon name={t.error?'alert':'check-circle'} size={14}/>}
      <span role="status">{text}{retained&&<span> · {retained}</span>}</span>
      {!running&&<UpdatedAt turn={t}/>}
      <span className="qds-update-link">{link}</span><Icon name="chevron-right" size={13}/>
    </button>
  </div>;
}
