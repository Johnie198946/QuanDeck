import {useLayoutEffect,useRef,useState} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {newTripItem,type TripDay,type TripItem} from '../../../src/data/tripPlan';
import {activityPhotos,modeName,travelDay} from '../../../src/data/travelStudio';
import {visitWindow} from '../../../src/data/maps/studioRoute';
import {Picture} from './Pictures';
import {useStudio} from './context';
import {PlanPrompt,ChangedDates,glyph,DayMap} from './Journey';
import {BudgetButton} from './Budget';
import {TravelStrip} from './TravelStrip';

export const week=(iso:string)=>iso?'周'+'日一二三四五六'[new Date(iso+'T12:00:00Z').getUTCDay()]:'';
export const dateLabel=(iso:string,i:number)=>iso?Number(iso.slice(5,7))+' 月 '+Number(iso.slice(8))+' 日':'第 '+(i+1)+' 天';
export const compactDate=(iso:string,i:number)=>iso?Number(iso.slice(5,7))+'/'+Number(iso.slice(8)):'D'+(i+1);
export function DateRange({soft=false}:{soft?:boolean}){
  const {plan,dates}=useStudio();
  const start=plan?.schedule?.startDate;
  const n=(plan?.days.length||1)-1;
  const end=travelDay(start,n);
  return <button type="button" className={soft?'qds-text':'qds-btn'} onClick={dates} title="调整日期">
    <Icon name="calendar" size={15}/>{start?dateLabel(start,0)+(n?' – '+(start.slice(0,7)===end.slice(0,7)?Number(end.slice(8))+' 日':dateLabel(end,n)):''):'设置行程日期'}
    {soft&&<Icon name="chevron-down" size={11}/>}
  </button>;
}
export function iconFor(item:TripItem):IconName{
  const mode=item.journey?.mode;
  if(mode&&mode!=='visit')return glyph[mode];
  return item.category==='stay'?'bed':item.category==='food'?'fork-knife':'map-pin';
}
function colorFor(item:TripItem){
  const mode=item.journey?.mode;
  if(mode==='train'||mode==='flight'||mode==='bus'||mode==='boat')return 'rail';
  if(mode==='walk'||mode==='bike')return 'walk';
  if(mode==='car')return 'car';
  return item.category||'activity';
}
export function Calendar(){
  const {plan,arrange,selectDay,go}=useStudio();
  const start=plan?.schedule?.startDate;
  if(!plan)return <PlanPrompt/>;
  return <section className="qds-pad">
    <div className="qds-heading"><h2>行程日历</h2><DateRange/></div>
    <ChangedDates/>
    <div className="qds-dates-grid">{plan.days.map((d,i)=>{
      const iso=travelDay(start,i),label=dateLabel(iso,i);
      return <section key={d.id} className="qds-column">
        <header><button type="button" aria-label={'查看 '+label+' 行程'} onClick={()=>{selectDay(i);go('schedule')}}>
          <small>{week(iso)}</small><b>{label}</b></button>
          <button type="button" className="qds-icon" aria-label={'添加安排 · '+label} onClick={()=>arrange(newTripItem(),i)}><Icon name="plus" size={15}/></button></header>
        {d.items.map(item=><button type="button" key={item.id} className="qds-block" onClick={()=>arrange(item,i)} data-color={colorFor(item)}>
          <span><Icon name={iconFor(item)} size={13}/>{visitWindow(item)}</span>
          <strong>{item.title}</strong><small>{item.journey&&item.journey.mode!=='visit'?modeName[item.journey.mode]+' · ':''}{item.visitTime?item.visitTime.minutes+' 分钟':'安排时间'}</small>
        </button>)}
        {!d.items.length&&<button type="button" className="qds-text" onClick={()=>arrange(newTripItem(),i)}>添加安排</button>}
      </section>;
    })}</div>
  </section>;
}
function AgendaItem({item,index}:{item:TripItem;index:number}){
  const {chooseLeg,places,arrange,open}=useStudio();
  const trip=item.journey,move=trip&&trip.mode!=='visit';
  const place=places.find(p=>p.key===trip?.placeKey);
  const photos=place&&!move?activityPhotos(place,item.title):[];
  const when=visitWindow(item).split('–');
  return <div className="qds-slot" data-transport={move||undefined} data-stop={item.id}>
    <button type="button" className="qds-slot-info" onClick={()=>move?chooseLeg(item.id,index):place?open(place):arrange(item,index)}>
      <time>{when[0]}<small>{when[1]}</small></time>
      {move?<span className="qds-mode" data-color={colorFor(item)}><Icon name={iconFor(item)} size={18}/></span>:
        place&&photos.length?<span className="qds-visual"><Picture photos={photos} alt={place.name}/></span>:
        <span className="qds-mode" data-color={colorFor(item)}><Icon name={iconFor(item)} size={17}/></span>}
      <span className="qds-slot-title"><b>{move&&trip.from&&trip.to?trip.from+' → '+trip.to:item.title}</b>
        <small>{move?[item.title,trip.basis==='plan'?'建议时段':'参考时刻'].join(' · '):item.body||place?.summary}</small></span>
    </button>
    <button type="button" className="qds-icon" title="调整日程" aria-label={'调整 '+item.title} onClick={()=>arrange(item,index)}><Icon name={move?'pencil':'calendar'} size={15}/></button>
  </div>;
}
function AgendaDay({d,i}:{d:TripDay;i:number}){
  const {plan,arrange,mapDay}=useStudio();
  const iso=travelDay(plan?.schedule?.startDate,i);
  const [map,toggle]=useState(false);
  return <section className="qds-agenda-day" id={'qds-agenda-'+d.id}>
    <div className="qds-section-head">
      <button type="button" onClick={()=>mapDay(i)} title="查看当天路线"><b>{dateLabel(iso,i)}</b><small>{week(iso)}</small><Icon name="chevron-down" size={12}/></button>
      <span>{d.title}</span>
      <button type="button" className="qds-icon" aria-label={'添加安排 · 第 '+(i+1)+' 天'} onClick={()=>arrange(newTripItem(),i)}><Icon name="plus" size={15}/></button>
    </div>
    {d.items.map(item=><AgendaItem key={item.id} item={item} index={i}/>)}
    {d.items.length?<><button type="button" className="qds-text qds-peek-route" onClick={()=>toggle(!map)} aria-expanded={map}>
      <Icon name="map" size={14}/>当天路线 <Icon name={map?'chevron-down':'chevron-right'} size={12}/>
    </button>{map&&<DayMap day={d} index={i}/>}</>:
      <button type="button" className="qds-action" onClick={()=>arrange(newTripItem(),i)}>添加第一站</button>}
  </section>;
}
export function Schedule(){
  const {note,studio,result,plan,day,selectDay,go,legId,arrange}=useStudio();
  const root=useRef<HTMLDivElement>(null);
  const jump=useRef<HTMLDivElement>(null);
  const entry=useRef({day,legId});
  useLayoutEffect(()=>{
    const {day:i,legId:id}=entry.current;
    if(!plan||!root.current)return;
    const current=id&&root.current.querySelector('[data-stop="'+CSS.escape(id)+'"]');
    if(current)current.scrollIntoView({block:'center'});
    else if(i&&plan.days[i])document.getElementById('qds-agenda-'+plan.days[i].id)?.scrollIntoView({block:'start'});
  },[]);
  useLayoutEffect(()=>{
    const strip=jump.current,item=strip?.children[day] as HTMLElement|undefined;
    if(strip&&item)strip.scrollLeft=Math.max(0,item.offsetLeft-strip.clientWidth/2+item.clientWidth/2);
  },[day]);
  if(!plan)return <PlanPrompt/>;
  const count=plan.days.reduce((n,d)=>n+d.items.length,0);
  return <section className="qds-pad qds-agenda" ref={root}>
    <div className="qds-heading"><h2>{plan.title||note.title}</h2><div className="qds-actions">
      <button type="button" className="qds-icon" aria-label="看地图" onClick={()=>go('map')}><Icon name="map" size={16}/></button>
      <button type="button" className="qds-action" onClick={()=>arrange(newTripItem(),day)}><Icon name="plus" size={14}/>加一站</button></div></div>
    <div className="qds-actions qds-facts">
      <button type="button" className="qds-text" onClick={()=>go('explore')}><Icon name="map-pin" size={14}/>{result?.shape.area||'探索目的地'}<Icon name="chevron-down" size={11}/></button>
      <DateRange soft/>
      <button type="button" className="qds-text" onClick={()=>go('saved')}><Icon name="star" size={14}/>想去{studio.favorites.length||''}</button>
      <BudgetButton/>
    </div>
    <ChangedDates/>
    <div className="qds-run">
      <div><TravelStrip/>
        <div className="qds-pills qds-days-nav" ref={jump} role="group" aria-label="选择行程日期">{plan.days.map((d,i)=>
          <button type="button" aria-pressed={i===day} key={d.id} onClick={()=>{
            selectDay(i);document.getElementById('qds-agenda-'+d.id)?.scrollIntoView({block:'start'});
          }}>第 {i+1} 天</button>)}</div>
        {plan.days.map((d,i)=><AgendaDay key={d.id} d={d} i={i}/>)}
      </div>
      <aside><button type="button" className="qds-summary-link" onClick={()=>go('sources')}><Icon name="link" size={14}/>{studio.turns.length} 条原话<Icon name="chevron-right" size={13}/></button>
        <p>已安排 {count} 项活动，{plan.days.length} 天</p><BudgetButton detail/>
        <button type="button" className="qds-text" onClick={()=>arrange(newTripItem(),day)}><Icon name="plus" size={14}/>添加安排</button>
      </aside>
    </div>
  </section>;
}
