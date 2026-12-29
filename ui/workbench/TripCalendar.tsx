import {itemIcon} from '../../src/data/maps/transportShapes';
import {useEffect,useMemo,useRef,useState} from 'react';
import {newTripItem,type TripPlan} from '../../src/data/tripPlan';
import type {TravelOutcome} from '../../src/data/travelOutcome';
import {guideCalendarVisits,type GuideVisit} from '../../src/data/travelCalendar';
import {AgentAnswerMarkdown} from './AgentAnswerMarkdown';
import {placeCalendarVisit} from '../../src/data/tripSchedule';
import {dateInZone,dayBounds,instant,nextDate} from '../../src/data/timeline';
import {tripCoverPoint} from '../../src/data/maps/tripCoverPhotos';
import {ItemPicture} from './TripItemPicture';
import {CalendarGrid,type CalendarEntry} from './CalendarGrid';
import {pickedPoint} from '../../src/data/maps/routeEditing';
import {CalendarEventDialog,type CalendarChoice,type CalendarSlot} from './CalendarEventDialog';

export function TripCalendar({plan,zone,onChange,projectId,travel}:{
  travel?:TravelOutcome;
  plan:TripPlan;zone:string;projectId:string;
  onChange:(change:(current:TripPlan)=>TripPlan,message:string)=>Promise<boolean>;
}){
  const first=plan.schedule?.startDate ?? (plan.schedule?.dateSource!=='cleared' ? travel?.startDate : undefined);
  const [day,setDay]=useState(()=>first??dateInZone(Date.now(),zone));
  const pendingDate=useRef<{first:string;selected:string}>(undefined);
  useEffect(()=>{
    setDay(first && pendingDate.current?.first===first ? pendingDate.current.selected : first??dateInZone(Date.now(),zone));
    pendingDate.current=undefined;
    setSlot(undefined);
  },[first,zone]);
  const [slot,setSlot]=useState<(CalendarSlot & {id?:string;revision:number})>();
  const visits=useMemo(():GuideVisit[]=>{
    const details=new Map(travel?.days.map(row=>[row.dayId,row.text]));
    const manual=plan.days.flatMap((group,index)=>group.items.map(item=>({
      item,index,...item.visitTime,detail:details.get(group.id)??'',
    })));
    return [...manual,...guideCalendarVisits(plan,travel)];
  },[plan,travel]);
  const rows=useMemo(():CalendarEntry[]=>{
    if(!first)return [];
    const filled=new Set(visits.map(visit=>visit.index));
    const pending=plan.days.flatMap<CalendarEntry>((group,index)=>index<(travel?.dayCount??0) && !filled.has(index) ? [{
      key:'empty-'+group.id,title:'Day '+(index+1)+' · 待安排',done:false,
      at:dayBounds(nextDate(first,index),zone)[1],dayEnd:true,
    }] : []);
    return [...pending,...visits.map<CalendarEntry>(({item,index,start,minutes,estimated})=>{
      const date=nextDate(first,index);
      const base={key:item.id,category:item.category,icon:itemIcon(item),title:item.title+(estimated?' · 预估':''),done:false,calendarEvent:{place:item.place?.label || item.map?.from.label}};
      if(start){
        try{
          const at=Date.parse(instant(start,date,zone));
          return {...base,at,end:minutes ? at+minutes*60000 : undefined};
        }catch{ /* Daylight saving time can skip a local hour. Keep the visit available to edit. */ }
      }
      return {...base,at:dayBounds(date,zone)[1],dayEnd:true};
    })];
  },[first,visits,zone,plan.days,travel?.dayCount]);
  const range=first?{first,last:nextDate(first,plan.days.length-1)}:undefined;
  function choice(item:TripPlan['ideas'][number],location:string,dayIndex?:number):CalendarChoice {
    return {id:item.id,title:item.title,location,dayIndex,preview:item.images.length || tripCoverPoint(item) ? <ItemPicture item={item} project={projectId}/> : undefined};
  }
  const choices=[...plan.ideas.map(item=>choice(item,'想去')),
    ...visits.flatMap(({item,index})=>item.sourceId ? [choice(item,'已安排 · Day '+(index+1),index)] : [])];
  const [added,setAdded]=useState<{id:string;title:string;revision:number}>();
  const [undoing,setUndoing]=useState(false);
  const visit=slot?.id ? visits.find(({item})=>item.id===slot.id) : undefined;
  const picked=visit?.item;
  return <CalendarGrid selectRange detailed={!!travel?.days.length} zone={zone} label="行程日历" untimedLabel="未定时"
    emptyText={first?undefined:'出发日期未定。选择时段后可指定对应的行程日。'} rows={rows} day={day} setDay={setDay}
    available={range} onSlot={value=>setSlot({...value,revision:plan.revision})} onPick={entry=>{
      const visit=visits.find(({item})=>item.id===entry.key);
      if(first && !visit && entry.key.startsWith('empty-')){
        const index=plan.days.findIndex(group=>'empty-'+group.id===entry.key);
        if(index>=0)setSlot({date:nextDate(first,index),start:'09:00',revision:plan.revision});
      }
      if(first && visit)setSlot({date:nextDate(first,visit.index),start:visit.start??'09:00',id:entry.key,revision:plan.revision});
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
    {slot && (!slot.id || picked) && <CalendarEventDialog slot={slot} zone={zone} range={range} choices={choices} quickPlace
      undatedDays={first?undefined:plan.days.map((day,i)=>'Day '+(i+1)+(day.title?' · '+day.title:''))}
      details={visit?.detail && <section className="qpa-cal-itinerary" aria-label="当日行程">
        <h3>Day {visit.index+1} · {slot.date}</h3>
        {visit.estimated && <p className="qpa-cal-unconfirmed">预估 {visit.minutes} 分钟，保存后按你设定的时间安排。</p>}
        {!visit.minutes && <p className="qpa-cal-unconfirmed">{visit.start
          ? '攻略未注明时长，保存前请确认时长。'
          : '攻略未注明具体时段，保存前请确认开始时间和时长。'}</p>}
        <AgentAnswerMarkdown text={visit.detail}/>
      </section>}
      selected={picked && {id:picked.id,title:picked.title,minutes:visit?.minutes}} onClose={()=>setSlot(undefined)}
      onSave={async({date,start,title,minutes,place,itemId,dayIndex})=>{
        instant(start,date,zone);
        if(!Number.isInteger(minutes)||minutes<1||minutes>1440)throw Error('时长须在 1 到 1440 分钟之间。');
        if(slot.revision!==plan.revision)throw Error('行程已更新，请关闭后重新选择时段。');
        if(!first)pendingDate.current={first:nextDate(date,-(dayIndex??0)),selected:date};
        const newItem=itemId ? undefined : newTripItem(title);
        const ok=await onChange(current=>{
          if(current.revision!==slot.revision)throw Error('行程已更新，请关闭后重新选择时段。');
          const existing=itemId && ([...current.ideas,...current.days.flatMap(group=>group.items)].find(row=>row.id===itemId)
            ?? guideCalendarVisits(current,travel).find(row=>row.item.id===itemId)?.item);
          if(itemId&&!existing)throw Error('这个条目已移除，请重新选择。');
          const item=existing || newItem!;
          // A pre-calendar edition can carry a departure date only on the guide.
          const base=first && !current.schedule?.startDate ? {...current,schedule:{
            automaticIds:[],heldIdeaIds:[],...current.schedule,startDate:first,
          }} : current;
          const point=place&&pickedPoint(place);
          return placeCalendarVisit(base,date,{...item,title,visitTime:{start,minutes},
            ...(point && {map:{from:point,stops:[point],legs:[],mode:'walking'}})},dayIndex);
        },'已保存日历安排');
        if(!ok){pendingDate.current=undefined;throw Error('日历安排未保存，请重试。');}
        if(newItem)setAdded({id:newItem.id,title,revision:slot.revision+1});
        setDay(date);setSlot(undefined);
      }}/>}
  </CalendarGrid>;
}
