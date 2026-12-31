import {useSurfaceChange} from '../../../src/components/ui/surfaceMotion';
import {useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {newRide,newTripItem} from '../../../src/data/tripPlan';
import {placeItem,rideItem,travelDay,modeName,referenceSources,type StudioPlace} from '../../../src/data/travelStudio';
import {currentRecommendation,bookingRows,bookingMoment,bookingLink,bookingRequest,placeFit,placeService,
  recommendedPlaces,rideOptions,serviceNames,type BookingRow,type RideOption,type Service} from '../../../src/data/tripBookings';
import {confirmBooking} from '../../../src/data/studioStore';
import {hasStudioFlights,studioFlightInput} from '../../../src/data/studioFlights';
import {connectionQuestion,travelConnections} from '../../../src/data/maps/studioRoute';
import {Ticket} from './TransportBoard';
import {CheckFlightDialog} from '../CheckFlight';
import {FlightReplies} from './StudioChat';
import {PlaceTile} from './Explore';
import {TripFeedback,TripRecheck} from './TripUpdate';
import {flightChecks,rideChecks,rideDifference,venueChecks} from '../../../src/data/tripRecheck';
import {sameTripRequest} from '../../../src/data/tripContinuity';
import {itemIcon,journeyIcon as transportIcon} from '../../../src/data/maps/transportShapes';
import {useStudio,message} from './context';

export type BookingView={service?:Service;slot?:string};
const sections=['transport','stay','food'] as const;
const glyph={transport:'transit',stay:'bed',food:'fork-knife'} as const;

function Chosen({row,working,mark}:{row:BookingRow;working:boolean;mark:()=>void}){
  const {plan,arrange,chooseLeg}=useStudio();
  const {item,day}=row;
  const link=bookingLink(row);
  return <div className="qds-booking">
    <button type="button" onClick={()=>arrange(item,day)}><Icon name={itemIcon(item)} size={19}/>
      <span><small>{bookingMoment(row,plan?.schedule?.startDate)}</small>
        <b>{item.title}</b>
        {item.journey?.fare&&<small>{item.journey.fare}</small>}</span></button>
    <div className="qds-actions">
      {row.category==='transport'&&item.journey&&<button type="button" className="qds-text" onClick={()=>chooseLeg(item.id,day)}>比较方案</button>}
      {link&&!item.confirmedBooking&&<a className="qds-action" target="_blank" rel="noreferrer" href={link.url} title={new URL(link.url).hostname}>
        {link.title}<Icon name="external" size={13}/></a>}
      <button type="button" disabled={working} aria-pressed={!!item.confirmedBooking} className="qds-action" onClick={mark}
        title={item.confirmedBooking?'取消本地已订标记':'已在外部预订后标记'}>
        {item.confirmedBooking?<><Icon name="check" size={13}/>已订</>:'标记已订'}</button>
    </div>
  </div>;
}

function RideChoice({option}:{option:RideOption}){
  const {arrange,note}=useStudio();
  const change=rideDifference(note,option);
  const [start,end,mode,title,from,to,detail,,refs,basis,fare]=option.leg;
  return <article className="qds-ticket qds-ride-choice" data-ride-key={option.result.requestId+':'+option.index}>
    <header><span className="qds-mode"><Icon name={transportIcon[mode]} size={18}/></span>
      <span><strong>{title}</strong><small>{modeName[mode]} · {basis==='dated'?'有日期来源':basis==='reference'?'参考时刻':'建议时段'}</small></span>
      <button type="button" className="qds-action" aria-label={(change?'按原方案预填':'选择方案')+' · '+title} onClick={()=>arrange(rideItem(option),option.day)}>{change?'按原方案预填':'选这班'}</button>
    </header>
    {change&&<p className="qds-check-caution">核对有差异 · {change}。下方为原方案。</p>}
    <div className="qds-axis-times"><div><b>{start}</b><span>{from}</span></div><div><i/></div><div><b>{end}</b><span>{to}</span></div></div>
    <footer className="qds-actions qds-ride-meta">
      {detail&&<span>{detail}</span>}
      {referenceSources(option.result.shape.sources,refs).map(([id,title,url])=>
        <a key={id} href={url} rel="noreferrer" target="_blank">{title} <Icon name="external" size={12}/></a>)}
      <span className="qds-leg-fare">{fare||'票价待核'}</span>
    </footer>
  </article>;
}

function Transport({rows,memory}:{rows:BookingRow[];memory:BookingView}){
  const {note,studio,plan,ask,go,busy,day,chooseLeg}=useStudio();
  const [search,show]=useState(false);
  const [leg,select]=useState(memory.slot);
  const flights=studio.turns.flatMap(t=>currentRecommendation(studio,t)&&t.result&&hasStudioFlights(t.result.shape)?[t.result]:[]).reverse();
  const legs=rows.filter(r=>r.category==='transport'&&!r.item.confirmedBooking&&r.item.journey&&r.item.journey.mode!=='flight'&&!r.item.routeAtlas);
  const selected=legs.find(r=>r.item.id===leg)??legs.find(r=>r.needsChoice&&!r.item.timeLocked)??legs[0];
  const route=selected&&plan&&travelConnections(plan.days,selected.day,selected.item.id).current;
  const start=plan?.schedule?.startDate;
  const target=selected?.day??day;
  const replies=[...studio.turns].reverse().filter(t=>currentRecommendation(studio,t)&&t.bookingFor?.category==='transport'&&
    t.bookingFor.item===selected?.item.id&&t.bookingFor.day===target);
  const reply=replies[0];
  const options=replies.filter(t=>!t.error).map(t=>rideOptions(studio,plan,t)).find(rows=>rows.length)??[];
  const prior=!!options.length&&options[0].result.requestId!==reply?.id;
  const request=()=>{const detail=plan&&selected&&connectionQuestion(plan.days,selected.item.id,travelDay(start,selected.day),selected.item.journey!.mode);
    memory.slot=selected?.item.id;memory.service='transport';
    ask('consult',detail?detail+'\n推荐合适的交通方案，列出可选班次和运营方购票入口。':bookingRequest('transport',start,selected),
      undefined,{operation:{kind:'transport',day:plan?target+1:undefined},updateView:'bookings',bookingFor:{category:'transport',item:selected?.item.id,day:target}})};
  const draft=search?studioFlightInput(note,'查航班','').flight:undefined;
  return <>
    <div className="qds-heading"><h3>交通与航班</h3>
      <div className="qds-actions">
        <button type="button" className="qds-text" onClick={()=>show(true)}><Icon name="airplane" size={15}/>查航班</button>
        <button type="button" className="qds-text" onClick={()=>go('traffic')}>核对交通<Icon name="chevron-right" size={13}/></button>
      </div>
    </div>
    {draft&&<CheckFlightDialog fields={{date:draft.date||'',end:draft.returnDate||'',from:draft.from[0]||'',to:draft.to[0]||'',
      adults:String(draft.adults),cabin:String(draft.cabin)}} onClose={()=>show(false)}/>}
    <TripRecheck scope="transport" rows={rideChecks(options,start)}
      feedback={<TripFeedback view="bookings" service="transport" target={selected?.item.id} day={target}
        retained={prior?(reply?.result?'没有新的可选班次，':'')+'保留上次的方案':undefined}/>}>
      <div className="qds-actions qds-book-target">
      {selected&&<select aria-label="选择交通段" value={selected.item.id} onChange={e=>{memory.slot=e.target.value;select(memory.slot)}}>
        {legs.map(r=><option key={r.item.id} value={r.item.id}>{bookingMoment(r,start)} · {r.item.journey?.from} → {r.item.journey?.to}</option>)}
      </select>}
      <button type="button" className={options.length?'qds-action':'qr-primary-action'} disabled={busy||selected?.item.timeLocked} onClick={request}>
        <Icon name="search" size={14}/>{options.length?'重新推荐':'推荐交通'}
      </button>
      </div>
    </TripRecheck>
    {options.map(option=><RideChoice key={option.index} option={option}/>)}
    {selected?.item.timeLocked?<p className="qds-meta">这段时间已锁定，调整前请在行程中解锁。</p>:
      reply?.result&&!options.length&&selected?.needsChoice&&<p className="qds-meta">
        {reply.basedOnPlan!==(plan?.revision??0)?'行程已变化，请重新推荐。':'这次未获得可直接排入的完整班次，可查看对话中的说明。'}
      </p>}
    {route&&selected.needsChoice&&!options.length&&<Ticket leg={route} lookup={()=>chooseLeg(route.item.id,route.day)}/>}
    {flights[0]?<><div className="qds-heading"><h3>航班方案</h3></div>
      {studio.turns.some(t=>t.id===flights[0].requestId&&sameTripRequest(studio,t))&&<TripRecheck scope="flights" rows={flightChecks(flights[0])}/>}
      <FlightReplies result={flights[0]} turn={studio.turns.find(t=>t.id===flights[0].requestId)}/>
      {flights.length>1&&<details className="qds-sources"><summary>之前的航班查询 · {flights.length-1}</summary>
        {flights.slice(1).map(r=><FlightReplies key={r.requestId} result={r} turn={studio.turns.find(t=>t.id===r.requestId)}/>)}</details>}</>:
      <p className="qds-meta">查找航班后可比较时刻和票价，选定后再查看供应商页面。</p>}
  </>;
}

export function Bookings({memory}:{memory:BookingView}){
  const {note,studio,plan,places,ask,arrange,notify,busy,mapPlaces,day}=useStudio();
  const {all,batch}=recommendedPlaces(studio,places);
  const last=[...studio.turns].reverse().find(t=>currentRecommendation(studio,t)&&t.result&&
    (hasStudioFlights(t.result.shape)||t.result.shape.places.length));
  const [service,setService]=useState<Service>(()=>memory.service??(last?.result&&hasStudioFlights(last.result.shape)?'transport':
    batch.map(p=>placeService(p,plan)).find(Boolean)??'transport'));
  const results=useSurfaceChange<HTMLDivElement>(sections.indexOf(service),'step');
  const [slot,pick]=useState(memory.slot);
  const [working,save]=useState(false);
  const [limit,more]=useState(3);
  const rows=bookingRows(plan,places);
  const selected=rows.filter(r=>!r.needsChoice&&!r.item.confirmedBooking&&r.category===service);
  const booked=rows.filter(r=>r.item.confirmedBooking);
  const pending=rows.filter(r=>r.category===service&&r.needsChoice&&!r.item.timeLocked);
  const locked=rows.filter(r=>r.category===service&&r.needsChoice&&r.item.timeLocked);
  const start=plan?.schedule?.startDate;
  const target=pending.find(r=>r.item.id===slot);
  const requestTarget=target??(slot!==''&&pending.length===1?pending[0]:undefined);
  const choices=places.filter(p=>placeService(p)===service&&(all.includes(p)||studio.favorites.includes(p.key)||
      studio.activePlanId&&p.turn===studio.activePlanId)&&!rows.some(r=>r.place?.key===p.key));
  const rank=(p:StudioPlace)=>{
    const fit=placeFit(p,studio,plan);
    return target&&fit?.day===target.day?(fit.start&&fit.start===target.item.visitTime?.start?0:1):batch.includes(p)?2:3;
  };
  choices.sort((a,b)=>rank(a)-rank(b));
  function chooseService(next:Service){
    memory.service=next;memory.slot=undefined;setService(next);pick(undefined);more(3);
  }
  function select(place:StudioPlace){
    arrange(placeItem(place),target?.day??placeFit(place,studio,plan)?.day??day,target?.item.id??(slot===''?'':undefined));
  }
  const chosen=(row:BookingRow)=><Chosen key={row.item.id} row={row} working={working} mark={async()=>{
    if(working)return;
    save(true);
    const value=!row.item.confirmedBooking;
    try{await confirmBooking(note,row.item.id,value);notify(value?'已标记为已订，重排时会保留时间':'已取消本地标记，外部订单不变')}
    catch(e){notify(message(e),true)}finally{save(false)}
  }}/>;
  return <section className="qds-pad qds-bookings">
    <div className="qds-heading qds-book-head"><h2>预订</h2>
      <div className="qds-pills" role="group" aria-label="预订类别">{sections.map(k=>
        <button key={k} type="button" aria-pressed={k===service} onClick={()=>chooseService(k)}>
          <Icon name={glyph[k]} size={15}/>{serviceNames[k]}</button>)}</div>
      <button type="button" className="qds-action" onClick={()=>arrange(service==='transport'?newRide():{...newTripItem(),category:service})}>
        <Icon name="plus" size={14}/>登记{serviceNames[service]}</button>
    </div>
    <p className="qds-meta qds-book-tip">在外部平台预订后，标记「已订」即可保留行程时段。</p>
    <div ref={results}>
    {service==='transport'?<Transport rows={rows} memory={memory}/>:<>
      <div className="qds-heading"><h3>{serviceNames[service]}推荐</h3>
        {!!choices.length&&<button type="button" className="qds-text" onClick={()=>mapPlaces(choices)}><Icon name="map" size={14}/>在地图上看</button>}
      </div>
      <TripRecheck scope={service} rows={venueChecks(choices.slice(0,limit),service)}
        feedback={<TripFeedback view="bookings" service={service} target={requestTarget?.item.id} day={requestTarget?.day??day}/>}>
        <div className="qds-actions qds-book-target">
        {!!pending.length&&<select aria-label="选择待安排时段" value={target?.item.id??(slot===''?'':'auto')}
          onChange={e=>{memory.slot=e.target.value==='auto'?undefined:e.target.value;pick(memory.slot);more(3)}}>
          <option value="auto">按推荐时段</option>
          {pending.map(r=><option value={r.item.id} key={r.item.id}>{bookingMoment(r,start)} · {r.item.title}</option>)}
          <option value="">另选时间</option>
        </select>}
        <button type="button" className={choices.length?'qds-action':'qr-primary-action'} disabled={busy}
          onClick={()=>{memory.service=service;more(3);ask('ideas',bookingRequest(service,start,requestTarget),undefined,
            {updateView:'bookings',bookingFor:{category:service,item:requestTarget?.item.id,day:requestTarget?.day??day}})}}>
          <Icon name="search" size={14}/>{choices.length?'再推荐几家':service==='stay'?'推荐住宿':'推荐餐厅'}</button>
        </div>
      </TripRecheck>
      {!!locked.length&&<p className="qds-meta">{locked.length} 个时段已锁定，替换前请在行程中解锁。</p>}
      {choices.length?<div className="qds-grid">{choices.slice(0,limit).map(p=>
        <PlaceTile key={p.key} place={p} choose={{label:'选这家',act:()=>select(p)}}/>)}</div>:
        <p className="qds-meta">{service==='food'?'结合用餐时间、前后地点和口味找餐厅。':'结合当天行程、次日出发地和偏好找住处。'}</p>}
      {choices.length>limit&&<button type="button" className="qds-action qds-more" onClick={()=>more(limit+6)}>更多选择 · {choices.length-limit}</button>}
    </>}
    {!!selected.length&&<><div className="qds-heading"><h3>已选 · 待预订</h3></div>{selected.map(chosen)}</>}
    </div>
    {!!booked.length&&<><div className="qds-heading"><h3>已订 · {booked.length}</h3></div>{booked.map(chosen)}</>}
  </section>;
}
