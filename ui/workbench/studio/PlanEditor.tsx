import {journeyIcon} from '../../../src/data/maps/transportShapes';
import {EditTime} from './TimeRail';
import { effectsReduced } from '../../../src/components/ui/useReducedEffects';
import {TripPlaceThumb} from './TripPlaceThumb';
import {PlaceIllustration} from './PlaceIllustration';
import {SinglePlaceField} from '../SinglePlaceField';
import {pickerPlace} from '../../../src/data/maps/tripDestinations';
import {pickedPoint} from '../../../src/data/maps/routeEditing';
import type {RideEndpoints} from '../../../src/data/studioSchedule';
import {StopPlacePicker} from './StopPlacePicker';
import {noteLimit} from '../../../src/data/tripEdits';
import {budgetNote} from '../../../src/data/budgetNote';
import {expenseType,manualVisitCost} from '../../../src/data/studioBudget';
import {fillBookingSlot,replaceVisit} from '../../../src/data/visitLinks';
import {bookingMoment,bookingRows,placeFit,placeService} from '../../../src/data/tripBookings';
import {PlanClock,VisitTime} from './PlanClock';
import {enteredClock,pendingArrival} from '../../../src/data/travelTime';
import {LaterTrain} from './LaterTrain';
import {directChoice,searchKey,manualTrainSearch,type ChangeRide} from '../../../src/data/nextDeparture';
import {ShiftDetails} from './ShiftDetails';
import {useLayoutEffect,useState,useRef,type ReactNode} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {dateInZone} from '../../../src/data/timeline';
import {tripPhotos,travelDay,clockLabel,clockMinutes,modeName,type JourneyMode,type StudioPlace} from '../../../src/data/travelStudio';
import {dayChoices,reviewDay,type ShiftOptions} from '../../../src/data/dayReflow';
import type {TimeDraft} from '../../../src/data/tripOperations';
import {TimeChoices} from './TripChoices';
import {initialVisitTime,suggestedStay,previewTimes,visitChoices,serviceLabel} from '../../../src/data/tripTiming';
import {canLeaveTimeOpen,plannedVisits,routeArrival,reviseRide,priorRideTime} from '../../../src/data/studioSchedule';
import {scheduleItem,setStudioPlan,removeItem} from '../../../src/data/studioStore';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {TripItem} from '../../../src/data/tripPlan';
import {ReviewCalendarGrid} from '../ReviewDatePicker';
import {Picture} from './Pictures';
import {useStudio,message} from './context';

const localToday=()=>dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
const span=(start:string,day:string)=>Math.round((Date.parse(day)-Date.parse(start))/86400000);
type EditorProps={item?:TripItem;initialDay?:number;slot?:string;prefill?:TimeDraft;initialPlace?:StudioPlace;close:()=>void;applied:(previous?:KnowledgeNote,destination?:number)=>void};
export function PlanEditor(props:EditorProps){
  const {note,day,places,studio}=useStudio();
  const [opened]=useState(note);
  const snapshot=opened.projectTripPlan;
  const [slots]=useState(()=>{
    const item=props.item,j=item?.journey;
    if(!item||!snapshot||j?.mode!=='visit'||!j.placeKey||snapshot.days.some(d=>d.items.some(t=>t.id===item.id)))return;
    const place=places.find(p=>p.key===j.placeKey);
    const category=place&&placeService(place);
    if(!category||!place)return;
    const available=bookingRows(snapshot,places).filter(r=>r.category===category&&r.needsChoice&&!r.item.timeLocked);
    if(!available.length)return;
    const fit=placeFit(place,studio,snapshot);
    const suggested=available.find(r=>r.item.id===fit?.slot);
    return {place,available,initial:props.slot??suggested?.item.id??''};
  });
  const [slot,chooseSlot]=useState(slots?.initial);
  const visits=plannedVisits(snapshot,props.item?.journey?.mode==='visit'?props.item.journey.placeKey:undefined);
  const [selected,pick]=useState<typeof visits[number]|undefined>(()=>visits.find(v=>v.item.id===props.item?.id)||
    visits.find(v=>v.day===(props.initialDay??day))||visits[0]);
  const direct=visits.some(v=>v.item.id===props.item?.id);
  if(props.prefill)return <EntryForm {...props} base={opened}/>;
  if(slots&&!visits.length){
    const row=slots.available.find(r=>r.item.id===slot);
    return <EntryForm key={slot||'new'} {...props} base={opened} filling={!!row} item={row?fillBookingSlot(row.item,slots.place):props.item} initialDay={row?.day??props.initialDay}>
      <label className="qds-book-slot">安排到
        <select aria-label="使用原行程时段" value={slot} onChange={e=>chooseSlot(e.target.value)}>
          {slots.available.map(r=><option key={r.item.id} value={r.item.id}>{bookingMoment(r,snapshot?.schedule?.startDate)} · {r.item.title}</option>)}
          <option value="">另加一项</option>
        </select>
      </label>
      {row&&<p className="qds-meta">将「{row.item.title}」换成「{slots.place.name}」，沿用原时段。{row.item.journey?.personalFare&&'原金额请重新核对。'}</p>}
    </EntryForm>;
  }
  if(!visits.length||direct)return <EntryForm {...props} base={opened}/>;
  const last=visits.at(-1)!.day;
  const repeat=day>last?day:Math.min(last+1,(snapshot?.days.length||1)-1);
  return <EntryForm key={selected?.item.id||'new'} {...props} base={opened} item={selected?.item??props.item} initialDay={selected?.day??props.initialDay??repeat}>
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
function EntryForm({item,initialDay,close,applied,children,base,filling,prefill,initialPlace}:EditorProps&{children?:ReactNode;base:KnowledgeNote;filling?:boolean}){
  const {places,selectDay,tripChange,ask,busy,day:currentDay}=useStudio();
  const plan=base.projectTripPlan;
  const {range,entries}=useStudio();
  const first=range.start;
  const today=localToday();
  const setting=!item;
  const [start,choose]=useState(first||'');
  const [count,days]=useState(range.days||1);
  const [day,select]=useState(initialDay??currentDay);
  const [train,chooseTrain]=useState<ChangeRide>();
  const [selection,choosePlace]=useState<StudioPlace|undefined>(initialPlace);
  const placeKey=selection?.key||item?.journey?.placeKey||'';
  const place=selection??places.find(p=>placeKey===p.key);
  const date=travelDay(start,day);
  const visitTiming=(!item?.journey||item.journey.mode==='visit')&&!item?.reviewAddress?place?.profile.timing:undefined;
  const editedDuration=useRef(false);
  const [minutes,setDuration]=useState(()=>prefill?.minutes||item?.visitTime?.minutes||suggestedStay(visitTiming)||60);
  const [manual,writeTime]=useState<string|undefined>(prefill?.start);
  const [arrivalInput,writeArrival]=useState<string>();
  const setTime=(v?:string)=>{chooseTrain(undefined);writeTime(v);writeArrival(undefined);if(options.insertBefore)adjust({})};
  const [removing,confirm]=useState(false);
  const priorItem=plan?.days[day]?.items.find(t=>t.id===item?.id);
  const proposal=item?.journey?.bookingOption!=null&&item.journey.turn!==priorItem?.journey?.turn;
  const pass=item?.journey?.mode==='visit'&&!plannedVisits(plan,item.journey.placeKey).length?
    routeArrival(plan,item.journey.placeKey,day):undefined;
  const arrival=pass?.day===day?pass.at:'';
  const inputTime=manual??((proposal?item.visitTime?.start:priorItem?.visitTime?.start)||arrival||initialVisitTime(plan?.days[day],item,minutes,visitTiming,date,undefined,places));
  const requested=enteredClock(inputTime);
  const [locked,lock]=useState(!!item?.timeLocked),[keepOrder,order]=useState(true);
  const [flexible,leaveOpen]=useState(!!item?.userEdited&&!item.visitTime);
  const canDefer=!!item&&!prefill&&!filling&&!locked&&canLeaveTimeOpen(item);
  const untimed=canDefer&&flexible;
  const [addressChecked,checkAddress]=useState(false);
  // Show the current ticket terms but don't freeze generated text as a
  // handwritten note when the only edit was a change of time or duration.
  const [draftBody,edit]=useState<string>();
  const [memo,writeMemo]=useState(item?.travelerNote||'');
  const [calendar,showCalendar]=useState(false);
  const [syncBudget,setSyncBudget]=useState<boolean>();
  const originalBody=draftBody??item?.body??'';
  const visibleBody=draftBody??(item&&entries.get(item)?.body)??originalBody;
  const [title,name]=useState(item?.title||'');
  const ride=item?.journey&&item.journey.mode!=='visit'?item.journey:undefined;
  const [mode,method]=useState<JourneyMode>(ride?.mode??'train');
  const [origin,leave]=useState(ride?.from??''),[target,arrive]=useState(ride?.to??'');
  const [points,changePoint]=useState<RideEndpoints>({});
  const picked=points.from!==undefined||points.to!==undefined;
  const rideOptions=ride?places.map(pickerPlace):[];
  const query=!picked&&item&&ride&&requested&&mode==='train'&&day===(initialDay??currentDay)&&
    plan?.days[day]?.items.some(row=>row.id===item.id)&&ride.from===origin.trim()&&ride.to===target.trim()
    ?manualTrainSearch(item,date,requested):undefined;
  const service=query&&directChoice(query,train);
  const time=service?.offer.dep??requested;
  const openFlight=pendingArrival(item)&&mode==='flight'&&!service;
  const pending=openFlight&&!arrivalInput;
  const duration=service?clockMinutes(service.offer.arr)-clockMinutes(time):
    pending&&time?1439-clockMinutes(time):minutes;
  const [searching,search]=useState(!!item&&!ride&&!item.journey&&!item.title);
  const swapped=!!item&&!!placeKey&&placeKey!==item.journey?.placeKey;
  const candidate=swapped&&place?replaceVisit(item,place):item;
  const album=candidate&&place&&points.to===undefined&&(!ride||target.trim()===ride.to)?tripPhotos(place,{...candidate,title:service?.offer.train||title,
    journey:ride?{...ride,mode,from:origin.trim(),to:target.trim()}:candidate.journey}):[];
  const quote=candidate?.journey?.personalFare;
  const previousFare=quote||candidate?.journey?.priorFare;
  const [costType,setCostType]=useState<ReturnType<typeof manualVisitCost>>();
  const kind=costType||previousFare?.category||(candidate?manualVisitCost({...candidate,title}):'ticket');
  const [options,adjust]=useState<ShiftOptions>({insertBefore:prefill?.insertBefore});
  const changedList=useRef<HTMLDivElement>(null);
  const [fare,price]=useState<string>(),[currency,money]=useState(previousFare?.currency||'JPY');
  const [unit,basis]=useState(previousFare?.unit||'person');
  const reset=picked||!!service||swapped||!!candidate?.journey&&day!==(initialDay??currentDay)||!!ride&&((initialDay??currentDay)!==day||time!==item?.visitTime?.start||duration!==item.visitTime?.minutes||
    ride.mode!==mode||ride.from!==origin.trim()||ride.to!==target.trim());
  const amount=fare??(!reset&&quote?String(quote.amount):'');
  const suggestion=!reset&&draftBody===undefined&&originalBody===visibleBody&&candidate?.journey?.customDetail&&amount.trim()
    ?budgetNote(originalBody,quote,{amount:+amount,currency,unit,...(!ride&&{category:kind})}):undefined;
  const sync=suggestion&&(syncBudget??suggestion.linked);
  const body=sync?suggestion.text:originalBody;
  const shownBody=sync?body:visibleBody;
  const [saving,setBusy]=useState(false);
  const [issue,warn]=useState('');
  const editing=!!item&&plan?.days.some(d=>d.items.some(i=>i.id===item.id));
  const replacing=searching&&!!(place||editing||item?.title);
  const activity=searching&&!replacing&&serviceLabel(title);
  const focusTime=()=>requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('dialog.qds-plan-editor[open] .qds-clock input')?.focus());
  const changePlace=(next:StudioPlace)=>{
    if(!item)return;
    search(false);warn('');focusTime();
    if(next.key===placeKey)return;
    const value=next.key===item.journey?.placeKey?item:replaceVisit(item,next);
    const linking=editing&&!item.journey&&!item.map?.from?.placeId&&item.map?.from?.lat==null;
    if(!editing&&!item.visitTime&&!prefill&&!editedDuration.current)setDuration(suggestedStay(next.profile.timing)||60);
    adjust({});choosePlace(next);name(value.title);edit(linking&&originalBody?originalBody:value.body);
    setSyncBudget(undefined);setCostType(undefined);price(undefined);money(value.journey?.personalFare?.currency||'JPY');
    basis(value.journey?.personalFare?.unit||'person');
  };
  const end=travelDay(start,count-1);
  const marked=new Set(start?plan?.days.flatMap((d,i)=>d.items.length?[travelDay(start,i)]:[]):[]);
  const from=clockMinutes(time),until=from+duration;
  const invalidStay=!ride&&(!Number.isInteger(duration)||duration<=0||duration>=1440);
  const invalidEnd=pending?duration<=0:!service&&arrivalInput!==undefined&&!(clockMinutes(enteredClock(arrivalInput))>from);
  const moveStart=(value:string)=>{warn('');if(service)setDuration(duration);setTime(value)};
  const moveEnd=(value:string)=>{
    warn('');editedDuration.current=true;if(service)setTime(time);writeArrival(value);
    const end=clockMinutes(enteredClock(value));
    if(end>from)setDuration(end-from);
  };
  const inherited=editing&&ride&&mode!==ride.mode&&duration===item?.visitTime?.minutes&&
    arrivalInput===undefined&&!service&&!invalidEnd;
  const prior=inherited?priorRideTime(plan,day,mode,origin,target):undefined;
  const changesTime=!!item&&(!editing||swapped||filling||proposal||item.visitTime?.start!==time||duration!==item.visitTime?.minutes||
    day!==(initialDay??currentDay)||reset);
  const draft=candidate&&{...candidate,title,body,travelerNote:memo.trim()||undefined,timeLocked:locked,
    journey:ride?{...ride,mode,from:origin,to:target}:candidate.journey};
  const impact=draft&&!untimed?reviewDay(plan,draft,day,time,duration,keepOrder,{...options,service}):undefined;
  const conflicts=impact?.issues.length||0,shifted=impact?.shifts.length||0;
  const known=place?[place,...places.filter(p=>p.key!==place.key)]:places;
  const choices=plan&&draft&&conflicts&&!invalidEnd?
    visitChoices(dayChoices(plan,draft,day,time,duration,keepOrder,{...options,service}),visitTiming,date,{day:plan.days[day],item:draft,places:known}):[];
  const preview=impact&&draft&&time&&!invalidStay&&duration>0&&until<1440&&!invalidEnd&&!pending&&(!searching||activity)?
    previewTimes(plan?.days[day],draft,time,duration,impact,
      known,date,plan?.days[day+1],plan?.days[day-1]):undefined;
  const late=!conflicts&&preview?.main?.level==='late';
  const tight=impact?.boardingGap!=null;
  // A simple meal or check-in can offer both nearby gaps beside the clock.
  // Keep the full impact view for shifts, transfers, bookings and locks.
  const quickTimes=preview&&impact&&draft&&impact.serviceConflict===draft.id&&conflicts===1&&
    !shifted&&!tight&&!impact.fixed&&!impact.notes.length&&!impact.crossings?.length&&
    choices.length&&choices.every(c=>!c.insertBefore&&!c.shifts.length)&&!locked&&!filling
    ?choices:undefined;
  const remove=async()=>{
    if(!item||saving)return;
    if(!removing){confirm(true);return}
    setBusy(true);warn('');
    try{await removeItem(base,item.id);applied(base);tripChange('已从日程移除')}
    catch(e){warn(message(e))}finally{setBusy(false)}
  };
  const update=async()=>{
    if(saving||replacing)return;
    setBusy(true);warn('');
    try{
      if(item){
        if(!ride&&!title.trim())throw Error('请填写活动名称。');
        if(!untimed&&invalidStay)throw Error('请填写 1 到 1439 之间的整数分钟。');
        if(conflicts)throw Error(impact!.issues[0]);
        const adjusted={...candidate!,title:title.trim(),body,travelerNote:memo.trim()||undefined,timeLocked:locked||undefined,reviewAddress:addressChecked?undefined:item.reviewAddress,
          reviewTime:body===item.body&&(!changesTime||ride)&&!locked?item.reviewTime:undefined};
        if(ride){
          const j=adjusted.journey={...ride};
          if(openFlight)j.pendingArrival=pending;
          if(body!==item.body)j.customDetail=true;
          if(item.title&&item.title!==title.trim())j.customTitle=true;
          reviseRide(adjusted,mode,origin,target,points);
        }
        if(adjusted.journey){
          const j=adjusted.journey={...adjusted.journey};
          if(!ride&&draftBody!==undefined&&body!==candidate?.body)j.customDetail=true;
          if(amount.trim()!==''){
            if(!Number.isFinite(+amount)||+amount<0||+amount>1e9||!/^[A-Z]{3}$/.test(currency))throw Error('请检查金额和三位币种代码。');
            j.personalFare={amount:+amount,currency,unit,...(!ride&&{category:kind})};
           }else if(fare!=null){delete j.personalFare;delete j.priorFare;j.fare='待核价'}
        }
        // A free-form activity is deliberately separate from a map search.
        // Retain old links when editing only the time or note.
        if(!adjusted.journey&&adjusted.map&&!adjusted.map.to&&!adjusted.map.from.placeId&&
          adjusted.map.from.lat==null&&item.title!==adjusted.title)delete adjusted.map;
        await scheduleItem(base,adjusted,day,time,duration,!first&&start?{start,days:count}:undefined,fare!=null&&fare.trim()!=='',{keepOrder,...options,service,untimed},selection);
        selectDay(day);
      }else{
        await setStudioPlan(base,()=>{}, {start,days:count});selectDay(0);
      }
      applied(base,item&&(!editing||initialDay!==day)?day:undefined);
      if(setting||shifted)tripChange(setting?'已更新行程日期':'已同步到 '+(date||'第 '+(day+1)+' 天')+'，调整 '+shifted+' 项');
      else if(!editing||initialDay!==day)tripChange('已安排到第 '+(day+1)+' 天'+(date?' · '+date:'，具体日期待定'));
    }catch(e){warn(message(e))}finally{setBusy(false)}
  };
  const stops=plan?.days[day]?.items??[];
  const peek=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=peek.current;
    const row=el?.querySelector<HTMLElement>('[data-current]');
    if(!el||!row)return;
    el.scrollTop=row.offsetTop-(el.clientHeight-row.offsetHeight)/2;
  },[day,time,calendar,stops.length]);
  const [details,showDetails]=useState(!!ride);
  const mayChange=!activity&&!filling&&!item?.confirmedBooking&&!item?.timeLocked&&!item?.flight;
  const chooseStop=<button type="button" className="qds-text" onClick={()=>{search(!searching);warn('')}}>{searching?replacing?'取消更换':'自定义活动':place?'更换地点':'查找地点'}</button>;
  const setLength=(m:number)=>{
    warn('');
    editedDuration.current=true;
    if(manual==null&&requested)writeTime(requested);
    if(options.insertBefore)adjust({});
    setDuration(m);
  };

  return <ModalDialog className={'qds-modal qds-plan-editor'+(!setting&&!ride?' qds-visit-editor':'')} aria-label={setting?'行程日期':'安排到哪天'} onDismiss={close} busy={saving}
    initialFocus={searching?'[role="combobox"]':untimed?'.qds-stop-day select':item?'.qds-clock input':undefined}>
    <header><strong>{setting?'行程日期':ride?editing?'调整交通':'加交通':editing?'调整安排':'加一站'}</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <div className="qds-dialog-scroll qds-schedule-grid">
      <div className="qds-edit-day">{children}
        {!setting&&!ride&&<>
          {place&&!searching?<div className="qds-picked-stop" key={place.key}>
            <TripPlaceThumb place={place} point={place.point}/>
            <span><span className="qds-picked-title"><strong>{title.trim()||place.name}</strong>{mayChange&&chooseStop}</span>
              <small>{place.profile.address||place.point.address||place.region||'待核对地址'}</small></span>
          </div>:<div className="qds-destination-art" aria-hidden="true">
            <PlaceIllustration place={{name:'旅行',kind:'风景',key:base.id+day}}/>
          </div>}
          <div className="qds-stop-day">
            <select aria-label="安排到哪天" value={day} disabled={count<2} onChange={e=>{select(+e.target.value);setTime(undefined);warn('')}}>
              {Array.from({length:Math.min(60,count)},(_,i)=><option key={i} value={i}>第 {i+1} 天{start?' · '+travelDay(start,i).slice(5).replace('-','/'):''}</option>)}
            </select>
            <button type="button" className="qds-text" aria-expanded={calendar} onClick={()=>showCalendar(!calendar)}>
              <Icon name="calendar" size={14}/>{calendar?'收起日历':start?'日历':'设置日期'}</button>
          </div>
          {!calendar&&stops.some(t=>t.id!==item?.id)&&<div className="qds-day-peek" ref={peek}>
            {[...stops.filter(t=>t.id!==item?.id),{id:item!.id,title:title.trim()||'新安排',visitTime:untimed?undefined:{start:time,minutes:duration}}]
              .sort((a,b)=>(a.visitTime?.start||'99').localeCompare(b.visitTime?.start||'99')).map(t=>
              <div key={t.id} data-current={t.id===item!.id||undefined}>
                <time>{t.visitTime?.start||'待定'}</time><span>{t.title}</span>
                {t.id===item!.id&&!untimed&&!invalidStay&&time&&until<1440&&duration>0&&<small>至 {clockLabel(until)}</small>}
              </div>)}
          </div>}
        </>}
        {(setting||ride||calendar)&&<ReviewCalendarGrid value={(setting?start:date)||today} today={today} marked={marked}
        range={setting&&start&&end?{start,end}:undefined}
        onRange={setting?dates=>{
          const length=span(dates.start,dates.end)+1;
          if(length>60){warn('请选择 1 至 60 天的行程。');return}
          warn('');confirm(false);choose(dates.start);days(length);select(0);
        }:undefined}
        min={setting?undefined:first} max={setting||!first?undefined:end} busy={saving}
        onPick={d=>{warn('');confirm(false);if(setting||!first){choose(setting?d:travelDay(d,-day));if(setting)select(0)}else {const next=span(start,d);if(next!==day)setTime(undefined);select(next)}}}/>}
        {ride&&plan&&<p className="qds-meta">第 {day+1} 天　{plan.days[day]?.title} · {plan.days[day]?.items.length||0} 项安排</p>}
          {query&&<LaterTrain key={searchKey(query)} direct query={query} value={service}
            onChange={choice=>{chooseTrain(choice);adjust({});warn('')}}/>}
      </div>
      <div className="qds-fields">
        {(setting||!first&&(ride||calendar))&&<><strong>{start?start+' 至 '+end:setting?'点选出发日或拖动选择日期':'暂不定日期，按第几天安排'}</strong>
          {ride&&!start&&count>1&&<label>安排到<select value={day} onChange={e=>{select(+e.target.value);setTime(undefined)}}>
            {Array.from({length:Math.min(60,count)},(_,i)=><option key={i} value={i}>第 {i+1} 天</option>)}
          </select></label>}
          <label>行程天数<input type="number" min={1} max={60} value={count||''} onChange={e=>days(Number(e.target.value))}/></label></>}
        {item&&<>
          {proposal&&<p className="qds-meta">{priorItem?'将替换「'+priorItem.title+'」。':''}请先确认班次和衔接，保存后可在行程中调整时间。</p>}
          {!ride&&(!place||searching)&&<div className="qds-place-field">
            <div className="qds-section-head"><span>{activity?'活动名称':searching?replacing?'搜索地点':'活动或地点':'活动名称'}</span>
              {mayChange&&chooseStop}
            </div>
            {searching?<StopPlacePicker activity={activity} initial={!place?title:''} label="名称" searchOnOpen={!!title&&!place}
              onChoose={changePlace} onName={replacing?undefined:name}
              onText={replacing?undefined:value=>{name(value);search(false);focusTime()}}/>:
              !place&&<input aria-label="名称" value={title} onChange={e=>name(e.target.value)} maxLength={180} placeholder="添加活动或地点"/>}
            {searching&&!replacing&&!activity&&!!title.trim()&&<small className="qds-meta qds-unselected">选择地点后可查看路线和介绍</small>}
          </div>}
          {swapped&&editing&&!!memo&&<small className="qds-meta">将替换地点资料，保留你的备注。</small>}
          {ride&&place&&album.length>0&&<div className="qds-visual"><Picture wait photos={album} alt={album[0].caption||place.name}/>
            {ride&&<span className="qds-arrival-caption">到达处 · {place.name}</span>}</div>}
          {arrival&&<span className="qds-meta">{arrival} 途经这里。添加停留会保留后面的安排。</span>}
          {ride&&<>
            <div className="qds-pills qds-ride-modes" aria-label="交通方式">{(['train','bus','car','flight','walk','bike','boat'] as const).map(m=>
              <button key={m} type="button" aria-pressed={mode===m} onClick={()=>method(m)}><Icon name={journeyIcon[m]} size={15}/>{modeName[m]}</button>)}</div>
            <div className="qds-pair">{(['from','to'] as const).map(field=>{
              const label=field==='from'?'出发地':'目的地';
              const point=points[field]===undefined?item?.map?.[field]:points[field];
              return <div key={field} className="qr-labelled-place">{label}
                <SinglePlaceField label={label} value={field==='from'?origin:target} choices={rideOptions} limit={120}
                  place={point?{...point,locationType:point.kind}:undefined} change={(text,p)=>{
                    (field==='from'?leave:arrive)(text);warn('');chooseTrain(undefined);
                    changePoint(previous=>({...previous,[field]:p?pickedPoint(p):null}));
                  }}/>
              </div>})}</div>
          </>}
          {ride&&<label>车次或名称<input value={title} onChange={e=>name(e.target.value)} maxLength={180} placeholder="选填，默认使用起终点"/></label>}
          {!untimed&&(ride?<div className="qds-pair">
            <PlanClock label="开始时间" value={service?.offer.dep??inputTime} change={moveStart}/>
            <PlanClock label="到达时间" value={pending?'':service?.offer.arr??arrivalInput??(until<1440&&duration>0?clockLabel(until):'')} change={moveEnd} disabled={!time}/>
          </div>:<VisitTime value={inputTime} minutes={duration} onStart={moveStart} onDuration={setLength}/>)}
          <div className="qds-time-lock qds-time-flags">
            {canDefer&&<label><input type="checkbox" checked={untimed} onChange={e=>{leaveOpen(e.target.checked);warn('')}}/>只定哪天，时间待定</label>}
            {!untimed&&<label><input type="checkbox" aria-label="锁定时间" checked={locked} onChange={e=>lock(e.target.checked)}/>锁定时间</label>}
            {!untimed&&editing&&changesTime&&day===(initialDay??currentDay)&&<label><input type="checkbox" aria-label="保持原顺序" checked={keepOrder} onChange={e=>order(e.target.checked)}/>保持原顺序</label>}
          </div>
          {preview&&impact&&draft&&
            <EditTime plan={plan} suggested={quickTimes} places={known} day={day} count={count} date={date} timing={visitTiming} result={preview} draft={draft} impact={impact}
              start={time} duration={duration} allowFix={!choices.length&&!ride&&!locked&&!item.confirmedBooking&&!item.timeLocked&&!filling&&keepOrder&&!options.insertBefore}
              apply={(next,m,d)=>{editedDuration.current=true;adjust({});if(d!=null)select(d);moveStart(next);setDuration(m)}}/>}
          {editing&&ride&&<div className="qds-offset" role="group" aria-label="调整出发时间">
            <span>{pending?'抵达时间待核':'用时 '+duration+' 分钟'}</span>
            {[-15,15,30].map(delta=><button type="button" key={delta}
              disabled={!time||invalidEnd||from+delta<0||(pending?from+delta>=1439:until+delta>=1440)}
              onClick={()=>moveStart(clockLabel(from+delta))}>{delta>0?'延后':'提前'} {Math.abs(delta)} 分</button>)}
          </div>}
          {inherited&&ride&&<div className="qds-offset" role="status">
            <span>仍按{modeName[ride.mode]}用时计算，请核对到达时间。</span>
            {prior&&time&&prior.minutes!==duration&&from+prior.minutes<1440&&
              <button type="button" onClick={()=>moveEnd(clockLabel(from+prior.minutes))}>
                参考第 {prior.day+1} 天同一路段 · 改为 {prior.minutes} 分钟</button>}
          </div>}
          <label className="qds-memo">我的备注<textarea aria-label="我的备注" rows={memo?2:1} maxLength={noteLimit} placeholder="例如，留意末班船时间" value={memo} onChange={e=>writeMemo(e.target.value)}/></label>
          <details className="qds-stop-options" open={details}
            onToggle={e=>showDetails(e.currentTarget.open)}>
            <summary>{ride?'票价与说明':place?'名称、介绍与费用':candidate?.journey?'活动介绍与费用':'活动说明'}
              {!!amount&&<small>{currency} {amount}</small>}<Icon name="chevron-down" size={15}/></summary>
            <div className="qds-fields">
              {!ride&&place&&<label>显示名称<input value={title} onChange={e=>name(e.target.value)} maxLength={180}/></label>}
          {candidate?.journey&&<>
            {!ride&&<div className="qds-pills" role="group" aria-label="费用分类">{(['meal','stay','ticket','shopping'] as const).map(k=>
              <button key={k} type="button" aria-pressed={kind===k} onClick={()=>{setCostType(k);basis(k==='stay'?'room':'person')}}>{expenseType[k]}</button>)}</div>}
            <div className="qds-price-edit">
              <label>{ride?'自填票价':'自填费用'}<input aria-label={ride?'自填票价':'自填费用'} type="number" min={0} step="0.01" placeholder="可选" value={amount} onChange={e=>price(e.target.value)}/></label>
              <label>币种<input maxLength={3} value={currency} onChange={e=>money(e.target.value.toUpperCase())}/></label>
              <label>单位<select value={unit} onChange={e=>basis(e.target.value==='car'?'car':e.target.value==='room'?'room':'person')}><option value="person">每人</option>{ride&&<option value="car">每车</option>}{!ride&&kind==='stay'&&<option value="room">每间房</option>}</select></label>
            </div>
            {previousFare&&(reset||!quote)&&fare==null&&<button type="button" className="qds-text" onClick={()=>{
              price(String(previousFare.amount));money(previousFare.currency);basis(previousFare.unit);
            }}>沿用自填金额 · {previousFare.currency} {previousFare.amount}</button>}
            {service?<span className="qds-meta">{service.offer.fare?'已带入班次票价，自填金额优先。':'这班票价待核，可手动填写。'}</span>:
            reset&&editing&&ride?<span className="qds-meta">调整后需要重新核对原班次、票价和备注。</span>:
              candidate.journey.fare&&!quote&&<span className="qds-meta">{candidate.journey.fare}　自填后优先按你的金额计算。</span>}
          </>}
          <label>{ride?'交通说明':'活动介绍'}<textarea value={shownBody} rows={3} onChange={e=>edit(e.target.value)} placeholder="补充活动详情…"/></label>
            </div>
          </details>
          {suggestion&&<div className="qds-time-lock">
            <label><input type="checkbox" aria-label="同步备注中的预算" checked={!!sync} onChange={e=>setSyncBudget(e.target.checked)}/>
              同步备注中的{suggestion.label}　{suggestion.number} → {suggestion.price} {currency}</label>
          </div>}
          {item.reviewAddress&&<div className="qds-time-lock"><label><input type="checkbox" aria-label="已核对新地址与时间" checked={addressChecked} onChange={e=>checkAddress(e.target.checked)}/>已核对新地址与时间</label></div>}
          {untimed?<p className="qds-meta">第 {day+1} 天 · 不占用具体时段</p>:invalidEnd||manual!=null&&!time?<p className="qds-risk">请用 24 小时制填写时间，例如 14:25。到达时间应晚于开始时间。</p>:!time&&manual==null?<p className="qds-risk">白天没有合适的空档，换一天或自己填时间。</p>:conflicts?null:
          pending?<p className="qds-meta">抵达时间待核。可以先留空，确认航班后再填当地时间。</p>:
          preview&&(preview.message||visitTiming||preview.result.blocks.length>=2)?null:
          Number.isFinite(from)&&Number.isInteger(duration)&&duration>0&&until<1440?ride&&<p className="qds-ok"><Icon name="check" size={15}/>{date}　预计 {clockLabel(until)} 结束</p>:<p className="qds-risk">请选择当天内的有效时间</p>}
        </>}
        {setting&&<p className="qds-meta">选择出发日与天数。更改日期后，原有班次需按新日期复核。</p>}
      </div>
      {impact&&!quickTimes&&changesTime&&time&&!invalidEnd&&(conflicts>0||shifted>0||impact.notes.length>0||!!(preview?.crossings??impact.crossings)?.length||tight||!!impact.fixed)&&<div className="qds-impact" data-conflict={conflicts>0||undefined} ref={changedList} tabIndex={-1} role="region" aria-label="当天衔接" aria-live="polite">
        {conflicts?<header><strong>时间冲突</strong><span>已检查当天 {impact.checked} 项</span></header>:<strong>当天衔接 · 检查 {impact.checked} 项</strong>}
        {impact.issues.map((t,i)=><p key={i} className="qds-risk">{t}</p>)}
        {!!choices.length&&<TimeChoices choices={choices} action="选用" disabled={saving}
          onPick={choice=>{moveStart(choice.start);adjust({...options,insertBefore:choice.insertBefore});changedList.current?.focus()}}/>}
        {!!conflicts&&duration>0&&until<1440&&plan?.days[day]&&!!title.trim()&&<button type="button" className="qds-text" disabled={busy||saving}
          onClick={()=>{close();ask('consult','在第 '+(day+1)+' 天安排「'+title+'」'+time+'–'+clockLabel(until)+'。请按当前行程给出可选调整方案。',
            undefined,{operation:{kind:'review',day:day+1}})}}>请 Agent 比较调整方案</button>}
        {!conflicts&&!late&&(impact.fixed?<p>{impact.fixed} 起保持原时间。{impact.spare?'此前还有 '+impact.spare+' 分钟余量。':'前后安排紧接，请留意时间。'}</p>:
          !shifted&&<p>其余安排无需顺延。</p>)}
        {impact.notes.map((t,i)=><p key={i}>{t}</p>)}
        <ShiftDetails review={preview?.crossings?{...impact,crossings:preview.crossings}:impact} options={options} change={adjust}/>
      </div>}
    </div>
    <footer>
      {issue?<span role="alert" className="qds-risk">{issue}</span>:<button className="qds-action" type="button" onClick={close}>取消</button>}
      {!quickTimes&&(!!shifted||!!conflicts||tight)&&changesTime&&time&&!invalidEnd&&<button type="button" className={'qds-text qds-review-jump'+(conflicts||tight?' qds-risk':'')} onClick={()=>{
        const el=changedList.current;
        el?.focus({preventScroll:true});el?.scrollIntoView({block:'start',behavior:effectsReduced()?'auto':'smooth'});
      }}>{conflicts?'核对 '+conflicts+' 处冲突':tight?'上车仅余 '+impact.boardingGap+' 分钟':'查看调整明细'}<Icon name="chevron-down" size={14}/></button>}
      {editing&&!proposal&&!filling&&<button type="button" className="qds-text qds-risk" disabled={saving} onClick={()=>void remove()}>{removing?'确认移除':'从日程移除'}</button>}
      <button type="button" className="qr-primary-action" disabled={saving||replacing||!!item&&!ride&&(!title.trim()||title.length>180||searching&&/^https?:/i.test(title))||!count||count>60||!setting&&count<=day||setting&&!start||!setting&&!untimed&&(invalidEnd||!time||!Number.isInteger(duration)||!(duration>0)||until>=1440||!!conflicts||!!ride&&(!origin.trim()||!target.trim()))} onClick={()=>void update()}>{setting?'保存日期':shifted&&!conflicts?'保存并调整 '+shifted+' 项':late?'仍按此时间保存':editing?'保存调整':searching&&!activity&&!!title.trim()&&!replacing?'仅记名称':'加入行程'}</button>
    </footer>
  </ModalDialog>;
}
