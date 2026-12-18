import {useState,type ReactNode} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {dateInZone} from '../../../src/data/timeline';
import {travelDay,clockLabel,clockMinutes} from '../../../src/data/travelStudio';
import {overlaps,availableTime,plannedVisits,routeArrival} from '../../../src/data/studioSchedule';
import {scheduleItem,setStudioPlan,removeItem} from '../../../src/data/studioStore';
import type {TripItem} from '../../../src/data/tripPlan';
import {ReviewCalendarGrid} from '../ReviewDatePicker';
import {Picture} from './Pictures';
import {useStudio,message} from './context';

const localToday=()=>dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
const span=(start:string,day:string)=>Math.round((Date.parse(day)-Date.parse(start))/86400000);
type EditorProps={item?:TripItem;initialDay?:number;close:()=>void;applied:()=>void};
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
  const {note,plan,places,selectDay,notify,day:currentDay}=useStudio();
  const first=plan?.schedule?.startDate;
  const today=localToday();
  const setting=!item;
  const [start,choose]=useState(first||today);
  const hint=note.studio?.fromExisting?undefined:note.studio?.seed.match(/(?:共|旅行|出游|玩|去|全程)\s*(\d{1,2})\s*天/);
  const [count,days]=useState(plan?.days.length||Math.min(60,Number(hint?.[1])||1));
  const [day,select]=useState(initialDay??currentDay);
  const [duration,setDuration]=useState(item?.visitTime?.minutes||60);
  const [manual,setTime]=useState<string>();
  const [removing,confirm]=useState(false);
  const [base]=useState(note);
  const pass=item?.journey?.mode==='visit'&&!plannedVisits(plan,item.journey.placeKey).length?
    routeArrival(plan,item.journey.placeKey,day):undefined;
  const arrival=pass?.day===day?pass.at:'';
  const time=manual??(arrival||availableTime(plan?.days[day],item,duration));
  const [body,edit]=useState(item?.body||'');
  const [title,name]=useState(item?.title||'');
  const [saving,setBusy]=useState(false);
  const [issue,warn]=useState('');
  const editing=!!item&&plan?.days.some(d=>d.items.some(i=>i.id===item.id));
  const place=places.find(p=>item?.journey?.placeKey===p.key);
  const date=travelDay(start,day);
  const end=travelDay(start,count-1);
  const marked=new Set(plan?.days.flatMap((d,i)=>d.items.length?[travelDay(start,i)]:[]));
  const from=clockMinutes(time),until=from+duration;
  const overlap=overlaps(plan?.days[day],item?.id,time,duration);
  const remove=async()=>{
    if(!item||saving)return;
    if(!removing){confirm(true);return}
    setBusy(true);warn('');
    try{await removeItem(base,item.id);applied();notify('已从日程移除')}
    catch(e){warn(message(e))}finally{setBusy(false)}
  };
  const update=async()=>{
    if(saving)return;
    setBusy(true);warn('');
    try{
      if(item){
        if(!title.trim())throw Error('请填写活动名称。');
        if(overlap.length)throw Error('这个时段已有安排，请换时间或日期。');
        const adjusted={...item,title:title.trim(),body};
        if(!item.journey&&!item.map)adjusted.map={from:{label:title.trim()},mode:'walking',stops:[{label:title.trim()}]};
        await scheduleItem(base,adjusted,day,time,duration,!first?{start,days:count}:undefined);
        selectDay(day);
      }else{
        await setStudioPlan(base,()=>{}, {start,days:count});selectDay(0);
      }
      applied();notify(setting?'已更新行程日期':'已同步到 '+date);
    }catch(e){warn(message(e))}finally{setBusy(false)}
  };
  return <ModalDialog className="qds-modal qds-plan-editor" aria-label={setting?'行程日期':'安排到哪天'} onDismiss={close} busy={saving}>
    <header><strong>{setting?'行程日期':editing?'调整安排':'安排到哪天'}</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <div className="qds-dialog-scroll qds-schedule-grid">
      <div>{children}<ReviewCalendarGrid value={setting?start:date} today={today} marked={marked}
        min={setting?undefined:first} max={setting||!first?undefined:end} busy={saving}
        onPick={d=>{warn('');confirm(false);if(setting||!first){choose(d);select(0)}else {const next=span(start,d);if(next!==day)setTime(undefined);select(next)}}}/>
        {!setting&&plan&&<p className="qds-meta">第 {day+1} 天　{plan.days[day]?.title} · {plan.days[day]?.items.length||0} 项安排</p>}
      </div>
      <div className="qds-fields">
        {(setting||!first)&&<><strong>{start} 至 {end}</strong>
          <label>行程天数<input type="number" min={1} max={60} value={count||''} onChange={e=>days(Number(e.target.value))}/></label></>}
        {item&&<>
          {place&&<div className="qds-visual"><Picture photos={place.profile.photos} alt={place.name}/></div>}
          {arrival&&<span className="qds-meta">{arrival} 途经这里。添加停留会保留后面的安排。</span>}
          <label>名称<input value={title} onChange={e=>name(e.target.value)} maxLength={180} placeholder="添加活动或地点"/></label>
          <div className="qds-pair">
            <label>开始时间<input type="time" value={time} onChange={e=>{warn('');setTime(e.target.value)}}/></label>
            <label>停留（分钟）<input type="number" min={1} max={1439} value={duration||''} onChange={e=>{warn('');setDuration(+e.target.value)}}/></label>
          </div>
          <label>备注<textarea value={body} rows={3} onChange={e=>edit(e.target.value)} placeholder="记下想做的事…"/></label>
          {!time&&manual==null?<p className="qds-risk">白天没有合适的空档，换一天或自己填时间。</p>:overlap.length?<p className="qds-risk">与{overlap.map(i=>'「'+i.title+'」').join('、')}重叠</p>:
          Number.isFinite(from)&&duration>0&&until<1440?<p className="qds-ok"><Icon name="check" size={15}/>{date}　预计 {clockLabel(until)} 结束</p>:<p className="qds-risk">请选择当天内的有效时间</p>}
        </>}
        {setting&&<p className="qds-meta">选择出发日与天数。更改日期后，原有班次需按新日期复核。</p>}
      </div>
    </div>
    <footer>
      {issue?<span role="alert" className="qds-risk">{issue}</span>:<button className="qds-action" type="button" onClick={close}>取消</button>}
      {editing&&<button type="button" className="qds-text qds-risk" disabled={saving} onClick={()=>void remove()}>{removing?'确认移除':'从日程移除'}</button>}
      <button type="button" className="qr-primary-action" disabled={saving||!count||!setting&&(!time||!duration||until>=1440||!!overlap.length)} onClick={()=>void update()}>{setting?'保存日期':editing?'保存调整':'加入行程'}</button>
    </footer>
  </ModalDialog>;
}
