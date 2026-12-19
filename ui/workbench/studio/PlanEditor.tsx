import {PlanClock} from './PlanClock';
import {enteredClock} from '../../../src/data/travelTime';
import {ShiftDetails} from './ShiftDetails';
import {useState,useRef,type ReactNode} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {dateInZone} from '../../../src/data/timeline';
import {travelDay,clockLabel,clockMinutes,modeName,type JourneyMode} from '../../../src/data/travelStudio';
import {reviewDay} from '../../../src/data/dayReflow';
import {availableTime,plannedVisits,routeArrival,reviseRide} from '../../../src/data/studioSchedule';
import {scheduleItem,setStudioPlan,removeItem} from '../../../src/data/studioStore';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {TripItem} from '../../../src/data/tripPlan';
import {ReviewCalendarGrid} from '../ReviewDatePicker';
import {Picture} from './Pictures';
import {useStudio,message} from './context';

const localToday=()=>dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
const span=(start:string,day:string)=>Math.round((Date.parse(day)-Date.parse(start))/86400000);
type EditorProps={item?:TripItem;initialDay?:number;close:()=>void;applied:(previous?:KnowledgeNote)=>void};
export function PlanEditor(props:EditorProps){
  const {plan,day}=useStudio();
  const [snapshot]=useState(plan);
  const visits=plannedVisits(snapshot,props.item?.journey?.mode==='visit'?props.item.journey.placeKey:undefined);
  const [selected,pick]=useState<typeof visits[number]|undefined>(()=>visits.find(v=>v.item.id===props.item?.id)||
    visits.find(v=>v.day===(props.initialDay??day))||visits[0]);
  const direct=visits.some(v=>v.item.id===props.item?.id);
  if(!visits.length||direct)return <EntryForm {...props}/>;
  const last=visits.at(-1)!.day;
  const repeat=day>last?day:Math.min(last+1,(snapshot?.days.length||1)-1);
  return <EntryForm key={selected?.item.id||'new'} {...props} item={selected?.item??props.item} initialDay={selected?.day??props.initialDay??repeat}>
    <div className="qds-pills qds-visits" role="group" aria-label="同一地点的安排">
      {visits.map(v=>{
        const date=travelDay(snapshot?.schedule?.startDate,v.day);
        return <button type="button" key={v.item.id} aria-pressed={selected?.item.id===v.item.id} onClick={()=>pick(v)}>
          {date?date.slice(5).replace('-','/'):'第 '+(v.day+1)+' 天'} {v.item.visitTime?.start}</button>;
      })}
      <button type="button" aria-pressed={!selected} onClick={()=>pick(undefined)}><Icon name="plus" size={12}/>再去一次</button>
    </div>
  </EntryForm>;
}
function EntryForm({item,initialDay,close,applied,children}:EditorProps&{children?:ReactNode}){
  const {note,plan,places,selectDay,notify,ask,busy,day:currentDay}=useStudio();
  const first=plan?.schedule?.startDate||note.studio?.dates?.start;
  const today=localToday();
  const setting=!item;
  const [start,choose]=useState(first||note.studio?.trip?.start||'');
  const hint=note.studio?.fromExisting?undefined:note.studio?.seed.match(/(?:共|旅行|出游|玩|去|全程)\s*(\d{1,2})\s*天/);
  const [count,days]=useState(plan?.days.length||note.studio?.dates?.days||note.studio?.trip?.days||Math.min(60,Number(hint?.[1])||1));
  const [day,select]=useState(initialDay??currentDay);
  const [duration,setDuration]=useState(item?.visitTime?.minutes||60);
  const [manual,writeTime]=useState<string>();
  const [arrivalInput,writeArrival]=useState<string>();
  const setTime=(v?:string)=>{writeTime(v);writeArrival(undefined)};
  const [removing,confirm]=useState(false);
  const [base]=useState(note);
  const pass=item?.journey?.mode==='visit'&&!plannedVisits(plan,item.journey.placeKey).length?
    routeArrival(plan,item.journey.placeKey,day):undefined;
  const arrival=pass?.day===day?pass.at:'';
  const inputTime=manual??(plan?.days[day]?.items.find(t=>t.id===item?.id)?.visitTime?.start||arrival||availableTime(plan?.days[day],item,duration));
  const time=enteredClock(inputTime);
  const [locked,lock]=useState(!!item?.timeLocked),[keepOrder,order]=useState(true);
  const [body,edit]=useState(item?.body||'');
  const [title,name]=useState(item?.title||'');
  const ride=item?.journey&&item.journey.mode!=='visit'?item.journey:undefined;
  const [mode,method]=useState<JourneyMode>(ride?.mode??'train');
  const [origin,leave]=useState(ride?.from??''),[target,arrive]=useState(ride?.to??'');
  const quote=ride?.personalFare;
  const previousFare=quote||ride?.priorFare;
  const [options,adjust]=useState({});
  const changedList=useRef<HTMLDivElement>(null);
  const [fare,price]=useState<string>(),[currency,money]=useState(previousFare?.currency||'JPY');
  const [unit,basis]=useState(previousFare?.unit||'person');
  const reset=!!ride&&((initialDay??currentDay)!==day||time!==item?.visitTime?.start||duration!==item.visitTime?.minutes||
    ride.mode!==mode||ride.from!==origin.trim()||ride.to!==target.trim());
  const amount=fare??(!reset&&quote?String(quote.amount):'');
  const [saving,setBusy]=useState(false);
  const [issue,warn]=useState('');
  const editing=!!item&&plan?.days.some(d=>d.items.some(i=>i.id===item.id));
  const place=places.find(p=>item?.journey?.placeKey===p.key);
  const date=travelDay(start,day);
  const end=travelDay(start,count-1);
  const marked=new Set(start?plan?.days.flatMap((d,i)=>d.items.length?[travelDay(start,i)]:[]):[]);
  const from=clockMinutes(time),until=from+duration;
  const invalidEnd=arrivalInput!==undefined&&!(clockMinutes(enteredClock(arrivalInput))>from);
  const moveStart=(value:string)=>{warn('');setTime(value)};
  const moveEnd=(value:string)=>{
    warn('');writeArrival(value);
    const end=clockMinutes(enteredClock(value));
    if(end>from)setDuration(end-from);
  };
  const changesTime=!!item&&(!editing||item.visitTime?.start!==time||duration!==item.visitTime?.minutes||
    day!==(initialDay??currentDay)||reset);
  const impact=item?reviewDay(base.projectTripPlan,{...item,title,timeLocked:locked,
    journey:ride?{...ride,mode,from:origin,to:target}:item.journey},day,time,duration,keepOrder,options):undefined;
  const conflicts=impact?.issues.length||0,shifted=impact?.shifts.length||0;
  const remove=async()=>{
    if(!item||saving)return;
    if(!removing){confirm(true);return}
    setBusy(true);warn('');
    try{await removeItem(base,item.id);applied(base);notify('已从日程移除')}
    catch(e){warn(message(e))}finally{setBusy(false)}
  };
  const update=async()=>{
    if(saving)return;
    setBusy(true);warn('');
    try{
      if(item){
        if(!ride&&!title.trim())throw Error('请填写活动名称。');
        if(conflicts)throw Error(impact!.issues[0]);
        const adjusted={...item,title:title.trim(),body,timeLocked:locked||undefined,reviewTime:body===item.body?item.reviewTime:undefined};
        if(ride){
          const j=adjusted.journey={...ride};
          if(body!==item.body)j.customDetail=true;
          if(item.title&&item.title!==title.trim())j.customTitle=true;
          reviseRide(adjusted,mode,origin,target);
          if(amount.trim()!==''){
            if(!Number.isFinite(+amount)||+amount<0||+amount>1e9||!/^[A-Z]{3}$/.test(currency))throw Error('请检查金额和三位币种代码。');
            j.personalFare={amount:+amount,currency,unit};
           }else if(fare!=null){delete j.personalFare;delete j.priorFare;j.fare='待核价'}
        }
        if(!item.journey&&!item.map)adjusted.map={from:{label:title.trim()},mode:'walking',stops:[{label:title.trim()}]};
        await scheduleItem(base,adjusted,day,time,duration,!first&&start?{start,days:count}:undefined,fare!=null&&fare.trim()!=='',{keepOrder,...options});
        selectDay(day);
      }else{
        await setStudioPlan(base,()=>{}, {start,days:count});selectDay(0);
      }
      applied(base);notify(setting?'已更新行程日期':shifted?'已同步到 '+(date||'第 '+(day+1)+' 天')+'，调整 '+shifted+' 项':'已同步到 '+(date||'第 '+(day+1)+' 天'));
    }catch(e){warn(message(e))}finally{setBusy(false)}
  };
  return <ModalDialog className="qds-modal qds-plan-editor" aria-label={setting?'行程日期':'安排到哪天'} onDismiss={close} busy={saving}>
    <header><strong>{setting?'行程日期':ride?editing?'调整交通':'加交通':editing?'调整安排':'安排到哪天'}</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <div className="qds-dialog-scroll qds-schedule-grid">
      <div>{children}<ReviewCalendarGrid value={(setting?start:date)||today} today={today} marked={marked}
        min={setting?undefined:first} max={setting||!first?undefined:end} busy={saving}
        onPick={d=>{warn('');confirm(false);if(setting||!first){choose(setting?d:travelDay(d,-day));if(setting)select(0)}else {const next=span(start,d);if(next!==day)setTime(undefined);select(next)}}}/>
        {!setting&&plan&&<p className="qds-meta">第 {day+1} 天　{plan.days[day]?.title} · {plan.days[day]?.items.length||0} 项安排</p>}
          {impact&&changesTime&&time&&!invalidEnd&&<div className="qds-impact" ref={changedList} tabIndex={-1} role="region" aria-label="当天衔接" aria-live="polite">
            <strong>当天衔接 · 检查 {impact.checked} 项</strong>
            {impact.issues.map((t,i)=><p key={i} className="qds-risk">{t}</p>)}
            {conflicts>0&&duration>0&&until<1440&&<button type="button" className="qds-text" disabled={busy}
              onClick={()=>{close();ask('consult','我想把 '+(date||'第 '+(day+1)+' 天')+' 的「'+title+'」改到 '+time+'–'+clockLabel(until)+'。'+
                impact.issues.join(' ')+' 请核对当天所有衔接，保留已订和锁定的安排，给我可选方案和能查到的班次来源。')}}>请 Agent 查替代方案</button>}
            {!conflicts&&(impact.fixed?<p>{impact.fixed} 起保持原时间。{impact.spare?'此前还有 '+impact.spare+' 分钟余量。':'前后安排紧接，请留意时间。'}</p>:
              !shifted&&<p>其余安排无需顺延。</p>)}
            {impact.notes.map((t,i)=><p key={i}>{t}</p>)}
            <ShiftDetails review={impact} options={options} change={adjust}/>
          </div>}
      </div>
      <div className="qds-fields">
        {(setting||!first)&&<><strong>{start?start+' 至 '+end:setting?'请选择出发日':'暂不定日期，按第几天安排'}</strong>
          {!setting&&!start&&count>1&&<label>安排到<select value={day} onChange={e=>{select(+e.target.value);setTime(undefined)}}>
            {Array.from({length:Math.min(60,count)},(_,i)=><option key={i} value={i}>第 {i+1} 天</option>)}
          </select></label>}
          <label>行程天数<input type="number" min={1} max={60} value={count||''} onChange={e=>days(Number(e.target.value))}/></label></>}
        {item&&<>
          {place&&<div className="qds-visual"><Picture photos={place.profile.photos} alt={place.name}/></div>}
          {arrival&&<span className="qds-meta">{arrival} 途经这里。添加停留会保留后面的安排。</span>}
          {ride&&<>
            <div className="qds-pills" aria-label="交通方式">{(['train','bus','car','flight','walk','bike','boat'] as const).map(m=>
              <button key={m} type="button" aria-pressed={mode===m} onClick={()=>method(m)}>{modeName[m]}</button>)}</div>
            <div className="qds-pair"><label>出发地<input value={origin} onChange={e=>leave(e.target.value)} maxLength={120}/></label>
              <label>目的地<input value={target} onChange={e=>arrive(e.target.value)} maxLength={120}/></label></div>
          </>}
          <label>{ride?'车次或名称':'名称'}<input value={title} onChange={e=>name(e.target.value)} maxLength={180} placeholder={ride?'选填，默认使用起终点':'添加活动或地点'}/></label>
          <div className="qds-pair">
            <PlanClock label="开始时间" value={inputTime} change={moveStart}/>
            {ride?<PlanClock label="到达时间" value={arrivalInput??(until<1440&&duration>0?clockLabel(until):'')} change={moveEnd} disabled={!time}/>:
            <label>停留（分钟）<input aria-label="停留分钟" type="number" min={1} max={1439} value={duration||''} onChange={e=>{warn('');setDuration(+e.target.value)}}/></label>}
          </div>
          {editing&&ride&&<div className="qds-offset" role="group" aria-label="调整出发时间">
            <span>用时 {duration} 分钟</span>
            {[-15,15,30].map(delta=><button type="button" key={delta}
              disabled={!time||invalidEnd||from+delta<0||until+delta>=1440}
              onClick={()=>moveStart(clockLabel(from+delta))}>{delta>0?'延后':'提前'} {Math.abs(delta)} 分</button>)}
          </div>}
          {ride&&<>
            <div className="qds-price-edit">
              <label>自填票价<input type="number" min={0} step="0.01" placeholder="可选" value={amount} onChange={e=>price(e.target.value)}/></label>
              <label>币种<input maxLength={3} value={currency} onChange={e=>money(e.target.value.toUpperCase())}/></label>
              <label>单位<select value={unit} onChange={e=>basis(e.target.value==='person'?'person':'car')}><option value="person">每人</option><option value="car">每车</option></select></label>
            </div>
            {previousFare&&(reset||!quote)&&fare==null&&<button type="button" className="qds-text" onClick={()=>{
              price(String(previousFare.amount));money(previousFare.currency);basis(previousFare.unit);
            }}>沿用自填金额 · {previousFare.currency} {previousFare.amount}</button>}
            {reset&&editing?<span className="qds-meta">调整后需要重新核对原班次、票价和备注。</span>:
              ride.fare&&!quote&&<span className="qds-meta">{ride.fare}　自填后优先按你的金额计算。</span>}
          </>}
          <label>备注<textarea value={body} rows={3} onChange={e=>edit(e.target.value)} placeholder="记下想做的事…"/></label>
          <div className="qds-time-lock">
            <label><input type="checkbox" aria-label="锁定时间" checked={locked} onChange={e=>lock(e.target.checked)}/>锁定时间</label>
            {editing&&changesTime&&day===(initialDay??currentDay)&&<label><input type="checkbox" aria-label="保持原顺序" checked={keepOrder} onChange={e=>order(e.target.checked)}/>保持原顺序</label>}
          </div>
          {invalidEnd||manual!=null&&!time?<p className="qds-risk">请用 24 小时制填写时间，例如 14:25。到达时间应晚于开始时间。</p>:!time&&manual==null?<p className="qds-risk">白天没有合适的空档，换一天或自己填时间。</p>:conflicts?null:
          Number.isFinite(from)&&duration>0&&until<1440?<p className="qds-ok"><Icon name="check" size={15}/>{date}　预计 {clockLabel(until)} 结束</p>:<p className="qds-risk">请选择当天内的有效时间</p>}
        </>}
        {setting&&<p className="qds-meta">选择出发日与天数。更改日期后，原有班次需按新日期复核。</p>}
      </div>
    </div>
    <footer>
      {issue?<span role="alert" className="qds-risk">{issue}</span>:<button className="qds-action" type="button" onClick={close}>取消</button>}
      {(!!shifted||!!conflicts)&&changesTime&&time&&!invalidEnd&&<button type="button" className={'qds-text qds-review-jump'+(conflicts?' qds-risk':'')} onClick={()=>{
        const el=changedList.current;
        el?.focus({preventScroll:true});el?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      }}>{conflicts?'核对 '+conflicts+' 处冲突':'查看调整明细'}<Icon name="chevron-down" size={14}/></button>}
      {editing&&<button type="button" className="qds-text qds-risk" disabled={saving} onClick={()=>void remove()}>{removing?'确认移除':'从日程移除'}</button>}
      <button type="button" className="qr-primary-action" disabled={saving||!count||count>60||!setting&&count<=day||setting&&!start||!setting&&(invalidEnd||!time||!(duration>0)||until>=1440||!!conflicts||!!ride&&(!origin.trim()||!target.trim()))} onClick={()=>void update()}>{setting?'保存日期':shifted&&!conflicts?'保存并调整 '+shifted+' 项':editing?'保存调整':'加入行程'}</button>
    </footer>
  </ModalDialog>;
}
