import {useEffect,useMemo,useRef,useState} from 'react';
import {newTripItem,type TripPlan} from '../../src/data/tripPlan';
import {placeCalendarVisit} from '../../src/data/tripSchedule';
import {dateInZone,dayBounds,instant,nextDate} from '../../src/data/timeline';
import {tripCoverPoint} from '../../src/data/maps/tripCoverPhotos';
import {ItemPicture} from './TripItemPicture';
import {CalendarGrid,type CalendarEntry} from './CalendarGrid';
import {CalendarEventDialog,type CalendarChoice,type CalendarSlot} from './CalendarEventDialog';

export function TripCalendar({plan,zone,onChange,projectId}:{
  plan:TripPlan;zone:string;projectId:string;
  onChange:(change:(current:TripPlan)=>TripPlan,message:string)=>Promise<boolean>;
}){
  const first=plan.schedule?.startDate;
  const [day,setDay]=useState(()=>first??dateInZone(Date.now(),zone));
  const pendingDate=useRef<{first:string;selected:string}>(undefined);
  useEffect(()=>{
    setDay(first && pendingDate.current?.first===first ? pendingDate.current.selected : first??dateInZone(Date.now(),zone));
    pendingDate.current=undefined;
    setSlot(undefined);
  },[first,zone]);
  const [slot,setSlot]=useState<(CalendarSlot & {id?:string;revision:number})>();
  const visits=useMemo(()=>plan.days.flatMap((group,index)=>group.items.map(item=>({item,index}))),[plan.days]);
  const rows=useMemo(():CalendarEntry[]=>first ? visits.map(({item,index})=>{
    const date=nextDate(first,index);
    const base={key:item.id,title:item.title,done:false,calendarEvent:{place:item.place?.label || item.map?.from.label}};
    if(item.visitTime){
      try{
        const at=Date.parse(instant(item.visitTime.start,date,zone));
        return {...base,at,end:at+item.visitTime.minutes*60000};
      }catch{ /* An old time may fall in a skipped DST hour after changing departure. Keep the visit visible for editing. */ }
    }
    return {...base,at:dayBounds(date,zone)[1],dayEnd:true};
  }) : [],[first,visits,zone]);
  const range=first?{first,last:nextDate(first,plan.days.length-1)}:undefined;
  function choice(item:TripPlan['ideas'][number],location:string,dayIndex?:number):CalendarChoice {
    return {id:item.id,title:item.title,location,dayIndex,preview:item.images.length || tripCoverPoint(item) ? <ItemPicture item={item} project={projectId}/> : undefined};
  }
  const choices=[...plan.ideas.map(item=>choice(item,'想去')),
    ...visits.flatMap(({item,index})=>item.sourceId ? [choice(item,'已安排 · Day '+(index+1),index)] : [])];
  const [added,setAdded]=useState<{id:string;title:string;revision:number}>();
  const [undoing,setUndoing]=useState(false);
  const picked=slot?.id ? visits.find(({item})=>item.id===slot.id)?.item : undefined;
  return <CalendarGrid selectRange zone={zone} label="行程日历" untimedLabel="未定时"
    emptyText={first?undefined:'出发日期未定。选择时段后可指定对应的行程日。'} rows={rows} day={day} setDay={setDay}
    available={range} onSlot={value=>setSlot({...value,revision:plan.revision})} onPick={entry=>{
      const visit=visits.find(({item})=>item.id===entry.key);
      if(first && visit)setSlot({date:nextDate(first,visit.index),start:visit.item.visitTime?.start??'09:00',id:entry.key,revision:plan.revision});
    }}>
    {added && plan.revision===added.revision && <div className="qpa-cal-receipt">
      <span role="status">已添加「{added.title}」</span>
      <button type="button" disabled={undoing} onClick={async()=>{
        setUndoing(true);
        try {
          if(await onChange(current=>{
            if(current.revision!==added.revision)throw Error('行程已更新，请重新打开日历。');
            return {...current,days:current.days.map(day=>day.items.some(item=>item.id===added.id)
              ? {...day,items:day.items.filter(item=>item.id!==added.id)} : day)};
          },'已撤销日历安排'))setAdded(undefined);
        } finally {setUndoing(false);}
      }}>撤销</button>
    </div>}
    {slot && <CalendarEventDialog slot={slot} zone={zone} range={range} choices={choices} quickPlace
      undatedDays={first?undefined:plan.days.map((day,i)=>'Day '+(i+1)+(day.title?' · '+day.title:''))}
      selected={picked && {id:picked.id,title:picked.title,minutes:picked.visitTime?.minutes}} onClose={()=>setSlot(undefined)}
      onSave={async({date,start,title,minutes,place,itemId,dayIndex})=>{
        instant(start,date,zone);
        if(!Number.isInteger(minutes)||minutes<1||minutes>1440)throw Error('时长须在 1 到 1440 分钟之间。');
        if(slot.revision!==plan.revision)throw Error('行程已更新，请关闭后重新选择时段。');
        if(!first)pendingDate.current={first:nextDate(date,-(dayIndex??0)),selected:date};
        const newItem=itemId ? undefined : newTripItem(title);
        const ok=await onChange(current=>{
          const existing=itemId && [...current.ideas,...current.days.flatMap(group=>group.items)].find(row=>row.id===itemId);
          if(itemId&&!existing)throw Error('这个条目已移除，请重新选择。');
          const item=existing || newItem!;
          return placeCalendarVisit(current,date,{...item,title,visitTime:{start,minutes},
            ...(place && {map:{from:place,stops:[place],legs:[],mode:'walking'}})},dayIndex);
        },'已保存日历安排');
        if(!ok){pendingDate.current=undefined;throw Error('日历安排未保存，请重试。');}
        if(newItem)setAdded({id:newItem.id,title,revision:slot.revision+1});
        setDay(date);setSlot(undefined);
      }}/>}
  </CalendarGrid>;
}
