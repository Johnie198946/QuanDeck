import {useMemo,useState} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {acceptAlternative} from '../../../src/data/studioStore';
import {rideOptions} from '../../../src/data/tripBookings';
import {rideDifference} from '../../../src/data/tripRecheck';
import {priorEditorChange,sameTripRequest} from '../../../src/data/tripContinuity';
import {previewAlternative,type DayAlternative} from '../../../src/data/tripAlternatives';
import {changeProposal,choiceSummary,currentOperation,optionRequest,writtenOptions} from '../../../src/data/tripOperations';
import {fixedReason,type TimeChoice} from '../../../src/data/dayReflow';
import type {TripItem} from '../../../src/data/tripPlan';
import {rideItem,type StudioTurn} from '../../../src/data/travelStudio';
import {timeWindow,travelDay} from '../../../src/data/travelTime';
import {message,useStudio} from './context';

export function TimeChoices({choices,onPick,disabled,action}:{choices:TimeChoice[];onPick:(choice:TimeChoice)=>void;disabled?:boolean;action:'预填'|'选用'}){
  return <section className="qds-time-choices" aria-label="可选时段">
    {choices.map(c=>{
      const {time,effect}=choiceSummary(c);
      return <button key={time} type="button" disabled={disabled} onClick={()=>onPick(c)}
        aria-label={action+' '+time+' · '+effect}>
        <span><time>{time}</time><small>{effect}</small></span>
        <span className="qds-action">{action}<Icon name="chevron-right" size={14}/></span>
      </button>;
    })}
  </section>;
}

function ScheduleValue({item}:{item:TripItem}){
  return <><time>{timeWindow(item)}</time>{item.title}</>;
}
export function DayPreview({id,index,close}:{id:string;index:number;close:()=>void}){
  const {note,notify,go,selectDay}=useStudio();
  const [base]=useState(note);
  const [saving,save]=useState(false),[error,warn]=useState('');
  const {preview,issue}=useMemo(()=>{
    try{return {preview:previewAlternative(base,id,index)}}
    catch(e){return {issue:message(e)}}
  },[base,id,index]);
  const confirm=async()=>{
    if(!preview||saving)return;
    save(true);
    try{
      await acceptAlternative(base,id,index);
      selectDay(preview.day);go('schedule');close();notify('已调整当天行程，可撤销');
    }catch(e){warn(message(e))}finally{save(false)}
  };
  const date=preview&&travelDay(base.projectTripPlan?.schedule?.startDate,preview.day);
  return <ModalDialog className="qds-modal qds-day-diff" aria-label="预览行程调整" onDismiss={close} busy={saving}>
    <header><strong>{preview?'第 '+(preview.day+1)+' 天 · 行程调整':'预览行程调整'}</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      {preview&&<>
        <div className="qds-diff-title"><strong>{preview.title}</strong>{date&&<time>{date}</time>}</div>
        <table aria-label="行程改动">
          <thead><tr><th scope="col">原安排</th><th aria-hidden="true"/><th scope="col">调整后</th></tr></thead>
          <tbody>{preview.lines.map(({before,after})=><tr key={after.id}>
            <td>{before?<ScheduleValue item={before}/>:<span>新增</span>}</td>
            <td><Icon name="arrow-right" size={16}/></td>
            <td><ScheduleValue item={after}/></td>
          </tr>)}</tbody>
        </table>
        {!!preview.kept.length&&<details><summary>保持不变 · {preview.kept.length} 项</summary>
          {preview.kept.map(item=><p key={item.id}><ScheduleValue item={item}/> {fixedReason(item)}</p>)}</details>}
        {preview.warnings.map(w=><p key={w} className="qds-risk">{w}</p>)}
        <p className="qds-meta">确认后同步到日历。路程、营业时间和票价待核，不会下单。</p>
      </>}
      {(error||issue)&&<p role="alert" className="qds-risk">{error||issue}</p>}
    </div>
    <footer>
      <button className="qds-text" type="button" onClick={close} disabled={saving}>保留原行程</button>
      {preview&&!error?<button type="button" className="qr-primary-action" disabled={saving} onClick={confirm}>确认调整 {preview.lines.length} 项</button>:
        <button className="qds-action" type="button" onClick={()=>{close();go('schedule')}}>查看当前行程</button>}
    </footer>
  </ModalDialog>;
}

function OptionTimes({choice}:{choice:DayAlternative}){
  const {plan}=useStudio();
  const day=plan?.days[choice.day-1];
  const visits=choice.changes.filter(c=>!c.ride);
  const rows=(visits.length?visits:choice.changes).slice().sort((a,b)=>a.start.localeCompare(b.start));
  return <div className="qds-option-times">
    {rows.slice(0,3).map((c,k)=><p key={k}>
      <time>{c.start}–{c.end}</time>
      <span>{c.visit||c.ride?.slice(1).join(' → ')||(c.row?day?.items[c.row-1]?.title:'')||'待核对'}</span>
    </p>)}
    {choice.changes.length>3&&rows.length>3&&<small>共 {choice.changes.length} 项改动</small>}
    {!!visits.length&&choice.changes.length>visits.length&&<small>另调整 {choice.changes.length-visits.length} 段交通</small>}
  </div>;
}
function WrittenSummary({text}:{text:string}){
  const sentences=text.match(/[^。！？]+[。！？]?/gu)??[text];
  const isInterval=(s:string)=>/^\s*\d{1,2}[:：]\d\d\s*[–—-]\s*\d{1,2}[:：]\d\d/u.test(s);
  const times=sentences.filter(isInterval);
  const line=(s:string,i:number)=><p key={i}>{s.split(/(\d{1,2}[:：]\d\d(?:[–—-]\d{1,2}[:：]\d\d)?)/u)
    .map((part,k)=>k%2?<time key={k}>{part}</time>:part)}</p>;
  // Quotes from older answers stay readable in full. Never use the times
  // in these display fragments to infer edits or to fill the calendar.
  return <div className="qds-quoted-choice">
    {times.length>1&&times.length<sentences.length?<>
      {sentences.filter(s=>!isInterval(s)).map(line)}
      <details><summary>查看 {times.length} 个时段</summary>{times.map(line)}</details>
    </>:line(text,0)}
  </div>;
}

export function TripChoices({turn}:{turn:StudioTurn}){
  const {note,studio,plan,arrange,go,ask,busy,previewDay}=useStudio();
  const proposal=useMemo(()=>turn.operation?.kind==='adjust'&&currentOperation(note,turn)?
    changeProposal(note,turn.operation,turn.question):undefined,[note,turn]);
  if(studio.kind!=='travel'||turn.mode!=='consult'||!turn.result||turn.dismissed||turn.error||turn.stopped)return null;
  const options=turn.bookingFor?undefined:turn.result.alternatives;
  const written=writtenOptions(turn);
  const previous=priorEditorChange(turn);
  const stale=turn.operation?!currentOperation(note,turn):!sameTripRequest(studio,turn);
  const rides=rideOptions(studio,plan,turn);
  if(stale&&(options?.length||written.length||previous||turn.operation?.kind==='adjust'||turn.bookingFor))
    return <button type="button" className="qds-text" onClick={()=>go('schedule')}>行程已变化 · 查看当前行程 <Icon name="arrow-right" size={14}/></button>;
  if(rides.length)return <section className="qds-time-choices" aria-label="选择交通">
    {rides.map(v=>{
      const change=rideDifference(note,v);
      return <button key={v.index} type="button" onClick={()=>arrange(rideItem(v),v.day)}>
        <span><time>{v.leg[0]}–{v.leg[1]}</time><small>{v.leg[3]} · {v.leg[4]} → {v.leg[5]}</small>
          {change&&<small className="qds-check-caution">核对有差异 · {change}</small>}</span>
        <span className="qds-action">{change?'按原方案预填':'选这班'} <Icon name="chevron-right" size={14}/></span>
      </button>;
    })}
  </section>;
  return <>
    {!!proposal?.choices?.length&&<TimeChoices choices={proposal.choices} action="预填"
      onPick={c=>arrange(proposal.item,proposal.day,undefined,c)}/>}
    {!!options?.length&&<section className="qds-trip-choices" aria-label="可选调整方案">
      <p className="qds-meta">{options.length===1?'待确认的调整':'可选方案 · '+options.length}　确认后才会改动行程</p>
      {options.map((v,i)=><section key={i}>
        <header><strong>{v.title}</strong>
          <button type="button" className="qr-primary-action" aria-label={v.title+' · 预览调整'} onClick={()=>previewDay(turn.id,i)}>
            预览<Icon name="chevron-right" size={14}/></button></header>
        <small>第 {v.day} 天{plan?.schedule?.startDate?' · '+travelDay(plan.schedule.startDate,v.day-1):''}</small>
        <OptionTimes choice={v}/>
      </section>)}
    </section>}
    {!!written.length&&plan&&<section className="qds-trip-choices" role="group" aria-label="选择行程方案">
      <p className="qds-meta">选中后由 Agent 预填，确认后才会改动行程。</p>
      {written.map(({label,text},i)=>{
        const operation=optionRequest(note,turn,i);
        const lead=text.match(/^([^。！？]{2,40})[。！？](.+)$/u);
        return <section key={label}>
          <header><strong>{lead&&<small>{label}</small>}{lead?lead[1]:label}</strong>
            {operation?<button type="button" className="qr-primary-action" disabled={busy} aria-label={'选这套 · '+label}
              onClick={()=>ask('consult','按当前行程预填'+label+'，让我先核对改动。',undefined,{operation})}>选这套 <Icon name="chevron-right" size={14}/></button>:
              <button type="button" className="qds-action" onClick={()=>go('schedule')}>查看行程</button>}</header>
          <WrittenSummary text={lead?.[2]||text}/>
        </section>;
      })}
    </section>}
    {previous&&plan&&<button type="button" className="qds-action" disabled={busy}
      onClick={()=>ask('consult','按当前行程重算「'+previous.target+'」的可选时段。',undefined,{operation:previous})}>仅调整时段</button>}
    {(proposal&&!proposal.choices?.length||turn.operation?.kind==='option'&&!options?.length)&&
      <button type="button" className="qds-text" onClick={()=>go('schedule')}>在行程中调整 <Icon name="arrow-right" size={14}/></button>}
  </>;
}
