import {useEffect, useRef, useState} from 'react';
import {MAX_TRIP_DAYS,type TripPlan} from '../../src/data/tripPlan';
import {schedulePendingIdeas,setTripLength} from '../../src/data/tripSchedule';
import {Icon} from '../../src/components/ui/Icon';
import {dateInZone} from '../../src/data/timeline';
import {ReviewDatePicker} from './ReviewDatePicker';
import {resolveTripScheduleStops} from './map/tripSchedulePlaces';
import './note-header.css';

interface Props {
  plan:TripPlan;
  guideDays?:number;
  busy:boolean;
  timeZone:string;
  onScheduled:()=>void;
  onChange:(change:(plan:TripPlan)=>TripPlan|Promise<TripPlan>,message:string)=>Promise<boolean>;
}
export function TripScheduleControl({plan,guideDays,busy,timeZone,onChange,onScheduled}:Props) {
  const length=plan.schedule?.dayCount;
  const [choosingDate,setChoosingDate]=useState(false);
  const dateButton=useRef<HTMLButtonElement>(null);
  const startDate=plan.schedule?.startDate;
  const today=dateInZone(Date.now(),timeZone);
  const persist=useRef(onChange);
  persist.current=onChange;
  const attempted=useRef<TripPlan|null>(null);
  useEffect(()=>{
    if(busy || !length || attempted.current===plan || !plan.ideas.length)return;
    const held=new Set(plan.schedule?.heldIdeaIds);
    if(plan.ideas.every(item=>held.has(item.id)))return;
    let current=true;
    async function placeNewIdeas() {
      const stops=await resolveTripScheduleStops([...plan.ideas,...plan.days.flatMap(day=>day.items)]);
      if(!current)return;
      attempted.current=plan;
      const placed=schedulePendingIdeas(plan,stops);
      if(placed!==plan)await persist.current(latest=>schedulePendingIdeas(latest,stops),'每日行程已更新');
    }
    void placeNewIdeas();
    return ()=>{current=false;};
  },[busy,length,plan]);
  async function selectLength(value:string) {
    const days=value ? Number(value) : undefined;
    const saved=await onChange(async current=>{
      const stops=days ? await resolveTripScheduleStops([...current.ideas,...current.days.flatMap(day=>day.items)]) : undefined;
      return setTripLength(current,days,stops);
    },days?'每日行程已更新':'已暂停自动编排');
    if(saved && days)onScheduled();
  }
  async function saveStartDate(date?:string) {
    const saved=await onChange(current=>({...current,schedule:{automaticIds:[],heldIdeaIds:[],...current.schedule,startDate:date,dateSource:date ? undefined : 'cleared'}}),date?'出发日期已保存':'已清除出发日期');
    if(!saved)throw Error('出发日期未保存，请重试。');
  }
  return <div className="qd-header-controls qd-header-controls--compact" role="group" aria-label="行程日期">
    <label className="qd-header-select"><Icon name="list-bullets" size={14}/>
      <select aria-label="旅行天数" value={length??''} disabled={busy} onChange={e=>void selectLength(e.target.value)}>
        <option value="">{guideDays ? '攻略 '+guideDays+' 天' : '天数未定'}</option>
        {length!==undefined && length>MAX_TRIP_DAYS && <option value={length} disabled>{length} 天</option>}
        {Array.from({length:MAX_TRIP_DAYS},(_,i)=><option key={i+1} value={i+1}>{i+1} 天</option>)}
      </select>
    </label>
    <button ref={dateButton} type="button" disabled={busy}
      aria-label={startDate ? '出发日期 '+startDate : '出发日期'} aria-haspopup="dialog" aria-expanded={choosingDate}
      onClick={()=>setChoosingDate(true)}><Icon name="calendar" size={16}/><span>{startDate || '出发日期'}</span></button>
    {choosingDate && dateButton.current && <ReviewDatePicker projectSpace anchor={dateButton.current}
      title="出发日期" value={startDate??today} today={today} initiallyUnset={!startDate}
      onClose={()=>setChoosingDate(false)} onApply={saveStartDate} onClear={startDate ? ()=>saveStartDate() : undefined}/>}
  </div>;
}
