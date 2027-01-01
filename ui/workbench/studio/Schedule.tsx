import {routeQuery} from '../../../desktop/app/travel-query.mjs';
import {ProposalActions,ScheduleRoute} from './ItineraryPreview';
import {DayTime} from './TimeRail';
import {DayNotice} from './TripPace';
import {NightArea} from './PlanProgress';
import {currentOutline} from '../../../src/data/tripOutline';
import {suggestedDay} from '../../../src/data/tripVisitWindows';
import {BetweenStops,VisitClock,VisitLength,DepartureNote} from './VisitClock';
import { effectsReduced } from '../../../src/components/ui/useReducedEffects';
import {PlanRecheck} from './TripUpdate';
import {gapBefore} from '../../../src/data/tripEdits';
import {VisitRoute} from './VisitRoute';
import {StopNote} from './StopNote';
import {pendingArrival} from '../../../src/data/travelTime';
import {visitDetour} from '../../../src/data/visitLinks';
import {AlbumReview,RouteReview} from './PlanReview';
import {VenueReview} from './VenueReview';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {TripPlaceThumb} from './TripPlaceThumb';
import {itemIcon} from '../../../src/data/maps/transportShapes';
import {Icon} from '../../../src/components/ui/Icon';
import {newTripItem,type TripDay,type TripItem} from '../../../src/data/tripPlan';
import {tripPhotos,modeName,travelDay,daySubject} from '../../../src/data/travelStudio';
import {withCatalogPhotos} from '../../../src/data/tripBundledPhotos';
import {betweenVisits,directions,legNotice,visitWindow} from '../../../src/data/maps/studioRoute';
import {Picture,PlaceCover} from './Pictures';
import {linkedVisitCover} from '../../../src/data/activityPictures';
import {albumVenue} from '../../../src/data/reviewAlbumTargets';
import {useStudio} from './context';
import {PlanPrompt,ChangedDates,DayMap,DayAdvice,Evidence} from './Journey';
import {BudgetButton} from './Budget';
import {TravelDates} from './TravelDates';
import {ContinueRoute,SuggestRoute} from './SuggestRoute';
import {TravelStrip} from './TravelStrip';
import {TripFinder} from './TripFinder';
import {ScheduleFavorites,useFavoriteDrops,type DayTarget} from './ScheduleFavorites';
import '../trip-gestures.css';

export const week=(iso:string)=>iso?'周'+'日一二三四五六'[new Date(iso+'T12:00:00Z').getUTCDay()]:'';
export const dateLabel=(iso:string,i:number)=>iso?Number(iso.slice(5,7))+' 月 '+Number(iso.slice(8))+' 日':'第 '+(i+1)+' 天';
export const compactDate=(iso:string,i:number)=>iso?Number(iso.slice(5,7))+'/'+Number(iso.slice(8)):'D'+(i+1);
export function DateRange({soft=false}:{soft?:boolean}){
  const {dates,range}=useStudio();
  const {start}=range;
  const n=(range.days||1)-1;
  const end=travelDay(start,n);
  return <button type="button" className={soft?'qds-text':'qds-btn'} onClick={dates} title="调整日期">
    <Icon name="calendar" size={15}/>{start?dateLabel(start,0)+(n?' – '+(start.slice(0,7)===end.slice(0,7)?Number(end.slice(8))+' 日':dateLabel(end,n)):''):'设置行程日期'}
    {soft&&<Icon name="chevron-down" size={11}/>}
  </button>;
}
function colorFor(item:TripItem){
  const mode=item.journey?.mode;
  if(mode==='train'||mode==='flight'||mode==='bus'||mode==='boat')return 'rail';
  if(mode==='walk'||mode==='bike')return 'walk';
  if(mode==='car')return 'car';
  return item.category||'activity';
}
function useAgendaDays(){
  const {plan,range,places,studio,proposal}=useStudio(),length=range.days||1;
  return useMemo<TripDay[]>(()=>{
    if(proposal)return proposal.plan.days;
    if(!plan?.days.length)return Array.from({length:Math.min(length,60)},(_,i)=>({id:'empty-'+i,title:'',items:[]}));
    if(!plan.days.some(d=>d.items.length&&d.items.every(t=>!t.visitTime)))return plan.days;
    const outline=currentOutline(studio);
    if(!outline)return plan.days;
    const cards=new Map(places.map(p=>[p.key,p]));
    return plan.days.map((d,i)=>suggestedDay(d,i,cards,outline.days[i],range.start));
  },[plan?.days,length,range.start,places,studio,proposal]);
}

export function Calendar(){
  const {plan,range,day,arrange,selectDay,go,places,proposal,preview}=useStudio();
  const cards=new Map(places.map(p=>[p.key,p]));
  const days=useAgendaDays();
  const grid=useRef<HTMLDivElement>(null),initial=useRef(day);
  function jump(i:number,manual=false){
    const column=grid.current?.children[i] as HTMLElement|undefined;
    const box=column?.closest('.qds-scroll');
    if(box&&column){
      // Stay within this pane; don't scroll the chat or the parent note.
      const bar=grid.current?.parentElement?.querySelector('.qds-days-nav');
      const offset=column.getBoundingClientRect().top-box.getBoundingClientRect().top;
      box.scrollBy({top:offset-(bar?.clientHeight||0)-6,behavior:manual&&!effectsReduced()?'smooth':'instant'});
    }
  }
  useLayoutEffect(()=>{
    if(!grid.current||!initial.current)return;
    const id=requestAnimationFrame(()=>jump(initial.current));
    return ()=>cancelAnimationFrame(id);
  },[!!plan]);
  const {start}=range;
  if(!plan&&!proposal&&!range.days&&!range.start)return <PlanPrompt/>;
  return <section className="qds-pad">
    <div className="qds-heading"><h2>行程日历</h2>{!proposal&&<DateRange/>}</div>
    <ProposalActions/>
    <ChangedDates/>
    {days.length>3&&<div className="qds-pills qds-days-nav" role="group" aria-label="选择日历日期">
      <TravelDates active={day}>{days.map((d,i)=><button type="button" key={d.id} aria-pressed={day===i}
        title={d.title} onClick={()=>{selectDay(i);jump(i,true)}}>{compactDate(travelDay(start,i),i)}</button>)}</TravelDates>
    </div>}
    <div className="qds-dates-grid" ref={grid}>{days.map((d,i)=>{
      const iso=travelDay(start,i),label=dateLabel(iso,i);
      return <section key={d.id} className="qds-column" data-current={i===day||undefined} onClickCapture={()=>selectDay(i)}>
        <header><button type="button" aria-label={'查看 '+label+' 行程'} onClick={()=>{selectDay(i);go('schedule')}}>
          <small>{week(iso)}</small><b>{label}</b></button>
          {!proposal&&<button type="button" className="qds-icon" aria-label={'添加安排 · '+label} onClick={()=>arrange(newTripItem(),i)}><Icon name="plus" size={15}/></button>}</header>
        {d.items.map(item=><button type="button" key={item.id} className="qds-block" onClick={()=>proposal?preview(proposal.turn):arrange(item,i)} data-color={colorFor(item)}>
          {item.journey?.mode==='visit'&&item.journey.placeKey&&item.map?.from&&
            <TripPlaceThumb place={cards.get(item.journey.placeKey)} point={item.map.from}/>}
          <span><Icon name={itemIcon(item)} size={13}/>{visitWindow(item)}</span>
          <strong>{item.title}</strong><small>{item.journey&&item.journey.mode!=='visit'?modeName[item.journey.mode]+' · ':''}{pendingArrival(item)?'抵达待核':item.visitTime?item.visitTime.minutes+' 分钟':'安排时间'}</small>{item.travelerNote&&<small className="qds-calendar-note">{item.travelerNote}</small>}
        </button>)}
        {!proposal&&!d.items.length&&<button type="button" className="qds-text" onClick={()=>arrange(newTripItem(),i)}>添加安排</button>}
      </section>;
    })}</div>
  </section>;
}
function AgendaItem({item,index,reading,previous,next,position,main}:{item:TripItem;index:number;reading:boolean;previous?:TripItem;next?:TripItem;position:number;main?:boolean}){
  const {chooseLeg,places,arrange,open,entries,pace,preview:review,proposal}=useStudio();
  const offer=!reading&&proposal;
  const trip=item.journey,move=trip&&trip.mode!=='visit';
  const place=places.find(p=>p.key===trip?.placeKey);
  const photos=tripPhotos(place&&trip?.mode==='visit'?withCatalogPhotos(place):place,item);
  const when=visitWindow(item).split('–');
  const quote=entries.get(item),notice=reading&&legNotice(item,previous);
  const detour=visitDetour(previous,item,next);
  const dayNote=pace?.days[index]?.notice;
  const text=quote?.body??item.body;
  const url=reading&&directions(item);
  const approach=!offer&&betweenVisits(previous,item);
  const gap=!reading&&!offer&&gapBefore(previous,item);
  const [details,toggle]=useState(false);
  const leg=move&&trip.from&&trip.to?trip.from+' → '+trip.to:item.title;
  // An activity-specific photo, even an intentionally filtered one, owns
  // this slot. Only empty, named visits can borrow a live place preview.
  const preview=place&&trip?.mode==='visit'&&(linkedVisitCover(place,item)||!place.profile.photos.length&&(place.added?.lookup||albumVenue(place))&&
    !item.map?.from?.personalPin&&!item.map?.to?.personalPin&&!item.confirmedBooking&&
    !/^(?:同址)?机动时间$|换乘缓冲|值机|出境|入境|提取行李|登机口/.test(item.title));
  const title=<><b>{leg}</b>
    {!reading&&<VisitLength item={item} main={main}/>}
    <small>{move?[item.title,trip.basis==='plan'?'建议时段':trip.basis==='dated'?'有日期来源':'参考时刻'].join(' · '):text||place?.summary||place?.profile.address}</small>
    {(reading||offer)&&quote?.fare&&<small className="qds-slot-cost">{quote.fare}</small>}</>;
  return <>
    {(approach||gap)&&<div className="qds-between">
      {approach&&!reading&&previous&&<BetweenStops before={previous} item={item}/>}
      {gap&&<button type="button" className="qds-gap-add" title="在空档里加一站"
        aria-label={'在 '+previous!.title+' 与 '+item.title+' 之间加一站'}
        onClick={()=>arrange(newTripItem(),index,undefined,{start:gap.start,minutes:gap.minutes})}>
        <Icon name="plus" size={13}/>{approach?'加一站':'间隔 '+gap.gap+' 分钟'}</button>}
      {approach&&<VisitRoute before={previous} item={item}/>}
    </div>}
    {notice&&<div className={'qds-slot-gap '+(notice.risk?'qds-risk':'qds-meta')}>{notice.text}</div>}
    {detour&&(reading||dayNote?.issue!=='route'||dayNote.id!==item.id)&&<div className="qds-slot-gap qds-risk">{detour}</div>}
    <div className="qds-slot" data-main={main||undefined} data-transport={move||undefined} data-stop={item.id}>
      <button type="button" className="qds-slot-info" onClick={()=>offer?review(offer.turn):move?chooseLeg(item.id,index):place?open(place):arrange(item,index)}>
        {reading?<time>{when[0]}<small>{when[1]}</small></time>:<VisitClock item={item} position={position}/>}
        {preview?<PlaceCover place={place} compact="slot">{title}</PlaceCover>:<>
          {place&&photos.length?<span className="qds-visual"><Picture photos={photos} alt={move?place.name+' · 到达处':place.name}/></span>:
            <span className="qds-mode" data-color={colorFor(item)}><Icon name={itemIcon(item)} size={17}/></span>}
          <span className="qds-slot-title">{title}</span>
        </>}
      </button>
      {!offer&&<StopNote item={item} compact/>}
      {!reading&&!offer&&move&&<DepartureNote index={index} item={item} previous={previous}/>}
      {offer?null:reading?<button type="button" className="qds-icon" aria-expanded={details} title="安排详情与依据" aria-label={'展开或收起 '+item.title+' 详情'} onClick={()=>toggle(!details)}>
        <Icon name="chevron-down" size={16}/></button>:
        <button type="button" className="qds-icon" title="修改时间、地点和备注" aria-label={'调整 '+item.title} onClick={()=>arrange(item,index)}><Icon name="pencil" size={15}/></button>}
    </div>
    {reading&&details&&<div className="qds-slot-more">
      {text&&<p>{text}</p>}
      {quote?.fare&&<p>{quote.fare} {quote.price?.source&&<a href={quote.price.source} rel="noreferrer" target="_blank">费用依据 ↗</a>}</p>}
      <Evidence item={item}/>
      <div className="qds-actions">
        {url&&<a href={url} target="_blank" rel="noreferrer">{move?(trip.mode==='flight'?'搜航班':'查路线'):'地图'} ↗</a>}
        {move&&<button type="button" className="qds-text" onClick={()=>chooseLeg(item.id,index)}>看衔接</button>}
        <button type="button" className="qds-text" onClick={()=>arrange(item,index)}><Icon name="pencil" size={13}/>调整</button>
      </div>
    </div>}
  </>;
}
function AgendaDay({d,i,reading,target}:{d:TripDay;i:number;reading:boolean;target?:DayTarget}){
  const {range,arrange,go,selectDay,closedDays,foldDay,pace,studio,plan,proposal}=useStudio();
  const iso=travelDay(range.start,i);
  const date=dateLabel(iso,i),label=reading?'guide':'schedule',key=label+'/'+d.id;
  const [map,toggle]=useState(false);
  const closed=closedDays.has(key);
  const rows=d.items.map((item,k)=><AgendaItem key={item.id} item={item} index={i} position={k+1}
    main={!reading&&d.items.length>2&&pace?.days[i]?.main.includes(item.id)} reading={reading} previous={d.items[k-1]} next={d.items[k+1]}/>);
  const content=<>{(reading||d.items.some(item=>item.visitTime))&&<DayTime day={d} index={i} date={iso} reading={reading}/>}
    {reading?rows:!!rows.length&&<div className="qds-day-path">{rows}</div>}
    {!d.items.length&&(proposal&&!reading?<p className="qds-meta">这天还没排</p>:<button type="button" className={reading?'qds-action':'qds-empty-day'} onClick={()=>arrange(newTripItem(),i)}>
      {!reading&&<Icon name="plus" size={14}/>}添加第一站{!reading&&!!studio.favorites.length&&'，或拖入想去的地点'}</button>)}
  </>;
  return <section tabIndex={-1} className={'qds-agenda-day'+(reading?' qds-guide-day':'')} id={(reading?'qds-chapter-':'qds-agenda-')+d.id}
    data-empty={!reading&&!d.items.length||undefined}
    {...target?.(i)} aria-label={reading?undefined:'第 '+(i+1)+' 天行程'}>
    <div className="qds-section-head">
      <button type="button" aria-expanded={!closed} aria-label={(closed?'展开 ':'折叠 ')+date} onClick={()=>foldDay(key,!closed)}><b>{reading?date:'第 '+(i+1)+' 天'}</b><small>{!reading&&iso&&date+' '}{week(iso)}</small><Icon name="chevron-right" size={14}/></button>
      <span title={d.title}>{reading||d.items.map(t=>t.title).join(' → ')!==d.title?daySubject(d.title,iso):''}</span>
      {reading?<button type="button" className="qds-icon" aria-label={'调整 '+date+' 行程'} onClick={()=>{selectDay(i);go('schedule')}}><Icon name="pencil" size={14}/></button>:proposal?null:
        <button type="button" className="qds-icon" aria-label={'添加安排 · 第 '+(i+1)+' 天'} onClick={()=>arrange(newTripItem(),i)}><Icon name="plus" size={15}/></button>}
    </div>
    {!reading&&<NightArea base={d.advice?.base} previous={(proposal?.plan??plan)?.days[i-1]?.advice?.base}/>}
    {!reading&&!closed&&<DayNotice index={i}/>}
    {!closed&&(reading?<div className="qds-reader-columns">
      <div>{content}<DayAdvice day={d} index={i}/></div>
      {!!d.items.length&&<DayMap day={d} index={i} embedded/>}
    </div>:<>{content}
      {!!d.items.length&&<><button type="button" className="qds-text qds-peek-route" onClick={()=>toggle(!map)} aria-expanded={map}>
        <Icon name="map" size={14}/>当天路线 <Icon name="chevron-right" size={12}/>
      </button>{map&&<DayMap day={d} index={i}/>}</>}
    </>)}
  </section>;
}
export function DayNavigation({view,days,target}:{
  view:'body'|'guide'|'schedule';days:TripDay[];target?:DayTarget
}){
  const {day,selectDay,foldDay,pace}=useStudio();
  const reading=view!=='schedule';
  const strip=useRef<HTMLDivElement>(null);
  const [active,mark]=useState(view==='body'?0:day);
  const requested=useRef<string|undefined>(undefined);
  useLayoutEffect(()=>{
    const el=strip.current,box=el?.closest('.qds-scroll');
    if(!el||!box)return;
    const root=el.parentElement!;
    const list=Array.from(root.querySelectorAll<HTMLElement>(view==='body'?'.qds-chapter':'.qds-agenda-day'));
    // The editable paper has a separate toolbar which can wrap on narrow screens.
    const shelf=view==='body'?root.querySelector<HTMLElement>('.qds-shelf'):null;
    const measure=()=>{
      if(!shelf)return;
      el.style.top=(shelf.offsetHeight+(parseFloat(getComputedStyle(shelf).top)||0))+'px';
      const padding=parseFloat(getComputedStyle(box).scrollPaddingTop)||0;
      root.style.setProperty('--qds-chapter-offset',Math.max(10,shelf.offsetHeight+el.offsetHeight+8-padding)+'px');
    };
    const resize=shelf?new ResizeObserver(measure):undefined;
    if(shelf){measure();resize?.observe(shelf);resize?.observe(el)}
    const update=()=>{
      const edge=view==='body'?el.getBoundingClientRect().bottom+36:box.getBoundingClientRect().top+(parseFloat(getComputedStyle(el).top)||0)+el.offsetHeight+36;
      let index=0;
      for(const [i,node] of list.entries())if(node.getBoundingClientRect().top<=edge)index=i;else break;
      // Short days may fit together. Reaching the bottom after removing
      // stops or undoing a move must not select the last (often empty) day.
      const picked=list.findIndex(row=>row.id===requested.current||row===document.activeElement);
      if(picked>=0&&box.scrollTop+box.clientHeight>=box.scrollHeight-2&&
        list[picked].getBoundingClientRect().top<box.getBoundingClientRect().bottom)index=picked;
      mark(index);selectDay(index);
    };
    const first=requestAnimationFrame(update);
    const clear=()=>{requested.current=undefined};
    box.addEventListener('scroll',update,{passive:true});
    box.addEventListener('wheel',clear,{passive:true});
    box.addEventListener('touchstart',clear,{passive:true});
    return ()=>{
      resize?.disconnect();
      if(shelf)root.style.removeProperty('--qds-chapter-offset');
      cancelAnimationFrame(first);box.removeEventListener('scroll',update);
      box.removeEventListener('wheel',clear);box.removeEventListener('touchstart',clear);
    };
  },[days,view,selectDay]);
  return <div className={'qds-pills '+(reading?'qds-jumps':'qds-days-nav')} ref={strip} role="group" aria-label={reading?'跳转到某一天':'选择行程日期'}>
      <TravelDates active={active}>{days.map((d,i)=>
      <button type="button" {...target?.(i)} aria-pressed={i===active} key={d.id} title={!reading&&pace?.days[i]?.notice?.reason||d.title}
        data-review={!reading&&!!pace?.days[i]?.notice||undefined} onClick={()=>{
        requested.current=(reading?'qds-chapter-':'qds-agenda-')+d.id;
        if(view!=='body')foldDay(view+'/'+d.id,false);
        selectDay(i);mark(i);
        const id=requested.current;
        requestAnimationFrame(()=>{
          if(strip.current&&requested.current===id)document.getElementById(id)?.scrollIntoView({block:'start',
            behavior:!effectsReduced()?'smooth':'instant'});
        });
      }}>第 {i+1} 天</button>)}</TravelDates></div>;
}
export function AgendaDays({reading=false,rows,target}:{reading?:boolean;rows?:TripDay[];target?:DayTarget}){
  const {plan}=useStudio();
  const days=rows??plan?.days;
  if(!days)return null;
  return <>
    <DayNavigation view={reading?'guide':'schedule'} days={days} target={target}/>
    {days.map((d,i)=><AgendaDay key={d.id} d={d} i={i} reading={reading} target={target}/>)}
  </>;
}
export function Schedule(){
  const {note,range,plan,proposal,day,mapDay,mapOverview,legId,arrange,foldDay,brief,canFinish,pace,showDay,studio,result}=useStudio();
  const drop=useFavoriteDrops();
  // Opening the tab does not write an empty plan or invalidate a pending proposal.
  const days=useAgendaDays();
  const root=useRef<HTMLDivElement>(null);
  const entry=useRef({day,legId});
  useLayoutEffect(()=>{
    const {day:i,legId:id}=entry.current;
    if(!root.current)return;
    if(id&&days[i])foldDay('schedule/'+days[i].id,false);
    const current=id&&root.current.querySelector('[data-stop="'+CSS.escape(id)+'"]');
    if(current)current.scrollIntoView({block:'center'});
    else if(i&&days[i])document.getElementById('qds-agenda-'+days[i].id)?.scrollIntoView({block:'start'});
  },[]);
  const count=days.reduce((n,d)=>n+d.items.length,0);
  const title=proposal?.plan.title||plan?.title||note.title;
  const area=studio.trip?.destination||proposal?.result.shape.area||result?.shape.area;
  const heading=routeQuery(title)?.join(' → ')||(area&&title.length>24&&(title===note.title||title===studio.seed)?
    area+' · '+days.length+' 天行程':title);
  return <section className="qds-pad qds-agenda" ref={root}>
    <div className="qds-heading"><h2>{heading}</h2><div className="qds-actions">
      {!!count&&!proposal&&<PlanRecheck/>}
      <button type="button" className="qds-icon" aria-label="看地图" onClick={count?mapOverview:()=>mapDay(day)}><Icon name="map" size={16}/></button>
      {!proposal&&<button type="button" className="qds-action" onClick={()=>arrange(newTripItem(),day)}><Icon name="plus" size={14}/>加一站</button>}
      {!count&&<SuggestRoute/>}</div></div>
    <ProposalActions/>
    {!proposal&&<div className="qds-actions qds-facts">
      <DateRange soft/>
      <button type="button" className="qds-text" onClick={brief}>{plan||range.days?days.length+' 天':'天数待定'} · 已安排 {count} 项<Icon name="chevron-down" size={11}/></button>
      <BudgetButton/>
      {!!count&&<ContinueRoute/>}
      {pace&&pace.first>=0&&<button type="button" className="qds-text qds-pace-jump" title={pace.days[pace.first].notice?.reason}
        onClick={()=>showDay(pace.first)}><Icon name="clock" size={14}/>第 {pace.first+1} 天{pace.days[pace.first].notice?.issue==='connection'?'换乘偏紧':'有条建议'}<Icon name="chevron-right" size={11}/></button>}
    </div>}
    {!!count&&<ScheduleRoute/>}
    {proposal?<AgendaDays rows={days}/>:<><ChangedDates/>
    <TripFinder/>
    <VenueReview/>
    <RouteReview/>
    <div className="qds-run" ref={drop.root} data-vacant={!count||undefined} data-dragging={!!drop.moving||undefined}>
      <ScheduleFavorites days={days} drop={drop}/>
      <div><TravelStrip/>
        <AgendaDays rows={days} target={drop.target}/>
      </div>
    </div>
    <AlbumReview suggest={canFinish}/></>}
  </section>;
}
