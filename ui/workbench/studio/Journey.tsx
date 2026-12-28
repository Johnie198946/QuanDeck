import {VisitRoute} from './VisitRoute';
import {StopNote} from './StopNote';
import {arrivalLabel} from '../../../src/data/travelTime';
import {currentReminder} from '../../../src/data/tripReminders';
import {useState,useMemo,useRef,useLayoutEffect} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {newRide,newTripItem,type TripItem,type TripDay} from '../../../src/data/tripPlan';
import {tripPhotos,dateNotice,dayHeading,modeName,travelDay,journeyMode,type JourneyMode} from '../../../src/data/travelStudio';
import {dailyJourney,legNotice,transitUrl,directions,travelConnections,connectionQuestion,visitWindow} from '../../../src/data/maps/studioRoute';
import {travelMapsUrl} from '../../../src/data/travelRoute';
import {TripMap} from '../TripMap';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {scheduledDayRoute} from '../../../src/data/maps/dayRoute';
import {pickerPlace} from '../../../src/data/maps/tripDestinations';
import {pickedPoint} from '../../../src/data/maps/routeEditing';
import {reviseRide} from '../../../src/data/studioSchedule';
import {sameMapPlace} from '../../../src/data/maps/replyMapLayers';
import {ConfirmedRouteCard} from '../ConfirmedRouteCard';
import {RouteDiagram} from './DestinationRoute';
import {RouteNavigation} from '../RouteNavigation';
import {tripChecks} from '../../../src/data/studioConnections';
import {TransportBoard,TransportList} from './TransportBoard';
import {FlightReplies} from './StudioChat';
import {hasStudioFlights} from '../../../src/data/studioFlights';
import {Picture,PlaceCover} from './Pictures';
import {linkedVisitCover} from '../../../src/data/activityPictures';
import {useStudio} from './context';
import {SinglePlaceField} from '../SinglePlaceField';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';

export const glyph:Record<JourneyMode,IconName>={train:'train',bus:'bus',car:'driving',bike:'cycling',walk:'walking',boat:'ferry',flight:'airplane',visit:'map-pin'};
import {SuggestRoute} from './SuggestRoute';
export function PlanPrompt(){
  const {studio,busy,go,dates}=useStudio();
  return <div className="qds-empty"><Icon name="calendar" size={26}/>
    <h3>{busy?'正在梳理你的需求':'把想去的地方排成每天的路线'}</h3>
    <p>{studio.favorites.length?studio.favorites.length+' 处想去的地方，会和你之前说的偏好一起考虑。':'可以直接按你的想法安排，也可以先选好地点。'}</p>
    <div className="qds-actions"><button type="button" className="qds-action" onClick={()=>go('explore')}>去探索</button>
      <button type="button" className="qds-action" onClick={dates}>自己选日期</button>
      <SuggestRoute primary/></div>
  </div>;
}
export function RouteRibbon({items,pick,index}:{items:TripItem[];pick?:(i:number)=>void;index?:number}){
  const {places}=useStudio();
  const {stops,modes}=dailyJourney(items,places);
  if(!stops.length)return null;
  return <div className="qds-ribbon" aria-label="路线顺序">{stops.map((s,i)=><span key={i}>
    {i>0&&<i aria-label={modes[i-1]?modeName[modes[i-1]!]:'衔接待查'} title={modes[i-1]?modeName[modes[i-1]!]:'衔接待查'}><Icon name={modes[i-1]?glyph[modes[i-1]!]:'arrow-right'} size={12}/></i>}
    <button type="button" aria-pressed={i===index} onClick={()=>pick?.(i)} disabled={!pick}><b>{i+1}</b><Icon name={placeIcon(s.kind,s.label)} size={13}/>{s.label}</button>
  </span>)}</div>;
}
export function DayMap({day,index,embedded=false,active,onPick}:{day:TripDay;index:number;embedded?:boolean;active?:string;onPick?:(id:string)=>void}){
  const {note,mapDay,places}=useStudio();
  const [focused,set]=useState<number>();
  const route=useMemo(()=>dailyJourney(day.items,places),[day.items,places]);
  const [diagram,illustrate]=useState(false);
  const card=useMemo(()=>day.routeCard?.status==='ready'&&day.routeCard.artwork&&
    scheduledDayRoute(day)?.signature===day.routeCard.signature?day.routeCard:undefined,[day]);
  const drive=route.stops.length>1&&route.route?.legs?.length===route.stops.length-1&&
    route.route.legs.every((l,i)=>l.mode==='driving'&&l.from===i&&l.to===i+1);
  const photos=useMemo(()=>route.stops.map((p,i)=>{
    const key=day.items.find(t=>t.id===route.visitIds[i])?.journey?.placeKey;
    const place=places.find(item=>item.key===key&&sameMapPlace(item.point,p));
    return place?pickerPlace(place):{...p,locationType:p.kind};
  }),[route,places,day.items]);
  const showDiagram=!!(card||drive)&&diagram;
  const cursor=active?(focused!=null&&route.visitIds[focused]===active?focused:route.stopByItem.get(active)):focused;
  const camera=cursor!=null&&cursor>=0?{point:route.stops[cursor],revision:cursor+1}:{revision:0};
  const [collapsed,collapse]=useState<boolean>();
  const [wide,layout]=useState(false);
  const frame=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const element=frame.current;
    if(!embedded||!element?.parentElement)return;
    const parent=element.parentElement;
    const measure=()=>layout(element.clientWidth<parent.clientWidth*.78);
    const observer=new ResizeObserver(measure);
    observer.observe(parent);observer.observe(element);measure();
    return ()=>observer.disconnect();
  },[embedded]);
  const hidden=collapsed??(embedded&&!wide);
  function pick(i:number){if(i<0)return;illustrate(false);set(i);if(route.visitIds[i])onPick?.(route.visitIds[i]);}
  return <div className="qds-daily" ref={frame} data-embedded={embedded||undefined}>
    {embedded&&<div className="qds-section-head">
      <button type="button" className="qds-text" aria-expanded={!hidden} onClick={()=>collapse(!hidden)}>
        <Icon name="map" size={15}/>当天路线 <Icon name={hidden?'chevron-right':'chevron-down'} size={14}/></button>
      <button type="button" className="qds-text" onClick={()=>mapDay(index)}>展开地图<Icon name="expand" size={14}/></button>
    </div>}
    {!hidden&&(route.route?<>{(card||drive)&&<div className="qds-journey-actions">
      <div role="group" aria-label="当天路线视图">
        <button type="button" aria-pressed={!showDiagram} onClick={()=>illustrate(false)}>地图</button>
        <button type="button" aria-pressed={showDiagram} onClick={()=>illustrate(true)}>路线图</button>
      </div>
      {drive&&<RouteNavigation stops={route.stops} mode="driving" label="全程导航" className="qds-directions"/>}
    </div>}
    {showDiagram?card?.artwork?
      <ConfirmedRouteCard route={card.route} artwork={card.artwork} onOverview={()=>{set(undefined);illustrate(false)}}
        onFocus={(point,scope)=>{
          const index=scope.stops?.indexOf(point)??-1;
          pick(index>=0&&route.stops[index]&&sameMapPlace(route.stops[index],point)?index:route.stops.findIndex(p=>sameMapPlace(point,p)));
        }}/>:
      <RouteDiagram route={route.route} photos={photos} locate={point=>pick(route.stops.indexOf(point))}/>:
      <div className="qds-map">
        <TripMap owner={note.id} defer={embedded} items={day.items} scopeRoute={route.route} camera={camera}
          onFocus={point=>pick(route.stops.indexOf(point))}/>
      </div>}
    <RouteRibbon items={day.items} index={cursor} pick={pick}/></>:<p className="qds-meta">这天还没有可定位的地点。</p>)}
  </div>;
}

export function Evidence({item}:{item:TripItem}){
  const {result,plan,entries}=useStudio();
  const record=entries.get(item);
  const j=item.journey;
  if(!j)return null;
  const [i,k]=j.original||[-1,-1];
  const date=travelDay(plan?.schedule?.startDate,i);
  const g=result?.requestId===j.turn?result.ground:undefined;
  const rail=g?.rail?.find(r=>r.i===i&&r.k===k&&r.checkedRoute&&r.forDay===date);
  const window=g?.windows?.find(r=>r.i===i&&r.k===k);
  const options=rail?.options||window?.services||[];
  return <div className="qds-evidence">
    {rail&&<a href={rail.url} target="_blank" rel="noreferrer" className={rail.serviceDay!=='listed'||!rail.exact||rail.mismatch?'qds-risk':'qds-ok'}>
      JR {rail.train} {rail.dep} → {rail.arr||'到达待查'} · {rail.serviceDay==='unlisted'?'当日未列出':rail.serviceDay!=='listed'?'仅供参考':rail.exact&&!rail.mismatch?'当日有列出':'与计划不符'} ↗</a>}
    {options.map(r=><a href={r.url} target="_blank" rel="noreferrer" key={r.train+r.dep}>可查班次　{r.train} · {r.dep} → {r.arr} ↗</a>)}
    {j.backup&&<p><b>备选　</b>{j.backup}</p>}
    {record?.caution&&<small className="qds-risk">{record.caution}</small>}
    {(record?.citations??j.sources).map(([id,title,url])=><a href={url} key={id} target="_blank" rel="noreferrer">{title||new URL(url).hostname} ↗</a>)}
  </div>;
}

function Row({item,prev,i,day,onFocus,active,traffic=false}:{item:TripItem;prev?:TripItem;i:number;day:number;onFocus?:()=>void;active?:boolean;traffic?:boolean}){
  const {arrange,places,open,chooseLeg,entries}=useStudio();
  const row=entries.get(item);
  const text=row?.body??item.body;
  const p=places.find(p=>p.key===item.journey?.placeKey),time=item.visitTime,j=item.journey;
  const end=arrivalLabel(item);
  const transit=j&&j.mode!=='visit';
  const notice=legNotice(item,prev),url=directions(item);
  const mark=traffic&&transit?j.basis==='dated'?'有日期来源':j.basis==='reference'?'参考时刻':'建议时段':'';
  const photos=tripPhotos(p,item),cover=linkedVisitCover(p,item);
  return <article className="qds-row" data-active={active||undefined} aria-current={active?true:undefined} data-stop={item.id}>
    {notice&&<div className={notice.risk?'qds-risk':'qds-meta'}>{notice.text}</div>}
    <div className="qds-row-main">
      <button type="button" className="qds-time" aria-label={'调整时间 '+item.title} onClick={()=>arrange(item,day)}><b>{time?.start||'待排'}</b><small>{end}</small></button>
      <div className="qds-axis"><span>{transit?<Icon name={glyph[j.mode]} size={14}/>:i+1}</span></div>
      <div className="qds-row-copy">
        <div className="qds-section-head">
          <button type="button" className="qds-title" onClick={()=>p&&!traffic?open(p):onFocus?onFocus():arrange(item,day)}>{item.title}</button>
          {!!mark&&<small className="qds-meta">{mark}</small>}
        </div>
        {(item.confirmedBooking||item.timeLocked)&&<small className="qds-meta">{item.confirmedBooking?'已确认预订':'时间已锁定'}</small>}
        {item.reviewAddress&&<small className="qds-risk">地址已更新，请核对步行时间和营业时段</small>}
        {item.reviewTime&&<small className="qds-risk">时间有变，请复核原备注和费用</small>}
        {transit&&<span className="qds-leg">{modeName[j.mode]}　{[j.from,j.to].filter(Boolean).join(' → ')}</span>}
        {text&&<p>{text}</p>}
        <StopNote item={item}/>
        {row?.fare&&<small>{row.fare}{row.price?.source&&<>　<a href={row.price.source} rel="noreferrer" target="_blank">费用依据 ↗</a></>}</small>}
        <div className="qds-actions">
          <VisitRoute before={prev} item={item}/>
          {onFocus&&<button type="button" className="qds-text" aria-label={'地图定位 '+item.title} onClick={onFocus}><Icon name="map-pin" size={13}/>定位</button>}
          {row?.changes?row.changes.map(p=><a key={p.url} href={p.url} target="_blank" rel="noreferrer">{p.label} <Icon name="external" size={12}/></a>):url&&<a href={url} target="_blank" rel="noreferrer">{transit?(j.mode==='flight'?'搜航班':'查路线'):'地图'} <Icon name="external" size={12}/></a>}
          <button type="button" className="qds-text" onClick={()=>arrange(item,day)}><Icon name="pencil" size={13}/>调整</button>
          {transit&&!traffic&&<button type="button" className="qds-text" onClick={()=>chooseLeg(item.id,day)}>看衔接</button>}
        </div>
        {traffic?<Evidence item={item}/>:!!(j?.backup||j?.sources.length)&&<details className="qds-sources"><summary>{j?.backup?'备选与来源':'资料来源'}</summary><Evidence item={item}/></details>}
      </div>
      {(cover||!!photos.length)&&!traffic&&p&&<button type="button" className="qds-visual qds-row-picture" aria-label={'看看'+p.name} onClick={()=>open(p)}>
        {cover?<PlaceCover place={p}/>:<Picture photos={photos} alt={p.name}/>}
      </button>}
    </div>
  </article>;
}
export function DayAdvice({day,index}:{day:TripDay;index:number}){
  const {result,plan}=useStudio();
  const {base,food}=day.advice||{},tip=currentReminder(day,index,result);
  const checks=plan?tripChecks(plan,result).filter(r=>r.day===index+1):[];
  return <>{(base||food||tip)&&<div className="qds-advice">
    {food&&<p><Icon name="fork-knife" size={15}/>{food}</p>}{base&&<p><Icon name="bed" size={15}/>{base}</p>}{tip&&<p><Icon name="bulb" size={15}/>{tip}</p>}
  </div>}
  {checks.length>0&&<div className="qds-warnings">{checks.map((r,i)=><p key={i}>{r.why}</p>)}</div>}</>;
}
export function DayTimeline({day,index,pick,active}:{day:TripDay;index:number;pick?:(id:string)=>void;active?:string}){
  const {arrange,go}=useStudio();
  const located=useMemo(()=>pick?dailyJourney(day.items).stopByItem:undefined,[day.items,!!pick]);
  return <div className="qds-timeline">
    {day.items.map((item,i)=><Row key={item.id} item={item} prev={day.items[i-1]} i={i} day={index} onFocus={pick&&located?.has(item.id)?()=>pick(item.id):undefined} active={active===item.id}/>)}
    <div className="qds-actions"><button type="button" className="qds-action" onClick={()=>arrange(newTripItem(),index)}><Icon name="plus" size={15}/>添加安排</button>
      <button type="button" className="qds-text" onClick={()=>go('explore')}>探索地点<Icon name="arrow-right" size={13}/></button></div>
    <DayAdvice day={day} index={index}/>
  </div>;
}
export function ChangedDates(){
  const {plan,result,ask,busy}=useStudio();
  const warning=plan&&dateNotice(plan,result);
  if(!warning)return null;
  return <div className="qds-warnings">
    <p>{warning}</p>
    <button type="button" className="qds-text" disabled={busy}
      onClick={()=>ask('plan','按现在选好的日期重新核对每天的营业时间、班次、预约、拍摄窗口与交通衔接。保留已排地点，给我一份调整稿。')}>按新日期复核 <Icon name="arrow-right" size={13}/></button>
  </div>;
}
function Neighbor({item,label}:{item:TripItem;label:string}){
  return <div className="qds-neighbor"><span>{label}</span><time>{visitWindow(item)}</time><span>{item.title}</span></div>;
}
export function Transit(){
  const {plan,result,ask,busy,go,studio,day,legId,chooseLeg,arrange,places}=useStudio();
  const options=useMemo(()=>places.map(pickerPlace),[places]);
  const [fileError,fail]=useState('');
  const [picked,choose]=useState<JourneyMode>(),[from,setFrom]=useState<ReadingPlace>(),[to,setTo]=useState<ReadingPlace>();
  const routePicker=useRef<HTMLSelectElement>(null);
  const {legs,current}=travelConnections(plan?.days||[],day,legId);
  const first=current?.item;
  const [view,show]=useState<'query'|'day'|'list'>(plan?'day':'query');
  const heading=useRef<HTMLDivElement>(null);
  const change=(v:typeof view,id?:string)=>{
    if(id)chooseRoute(id);
    show(v);
    requestAnimationFrame(()=>heading.current?.scrollIntoView({block:'nearest'}));
  };
  function add(){
    const item=newRide();
    // Only carry a query the reader has edited. Merely viewing a saved
    // connection must not duplicate it when the reader starts another.
    if(view==='query'&&(from||to||picked)){
      item.journey!.mode=method;
      if(origin.trim()&&target.trim()){
        reviseRide(item,method,origin,target,{from:from?pickedPoint(from):departure,to:to?pickedPoint(to):arrival});
        item.title='';
      }
    }
    arrange(item,day);
  }
  const when=(item:TripItem,i:number)=>[travelDay(plan?.schedule?.startDate,i)||'第 '+(i+1)+' 天',item.visitTime?.start].filter(Boolean).join(' ');
  function chooseRoute(id:string,focus=false){
    const leg=legs.find(l=>l.item.id===id);
    if(!leg)return;
    chooseLeg(id,leg.day);setFrom(undefined);setTo(undefined);choose(undefined);
    if(focus){
      routePicker.current?.focus({preventScroll:true});
      routePicker.current?.scrollIntoView({block:'start'});
    }
  }
  const origin=from?.label??first?.journey?.from??'',target=to?.label??first?.journey?.to??'',method=picked??first?.journey?.mode??'train';
  const planned=!!current&&!!first?.journey&&!from&&!to;
  const departure=from??first?.map?.from,arrival=to??first?.map?.to;
  const start=planned?when(first,current.day):'';
  const question=planned&&plan?connectionQuestion(plan.days,first.id,travelDay(plan.schedule?.startDate,current.day),method):undefined;
  const others=plan?.days.flatMap((d,i)=>{
    const remaining=d.items.filter(item=>item.category==='transport'&&(!planned||item.id!==first.id));
    return remaining.length?[{d,i,remaining}]:[];
  })??[];
  const url=origin&&target&&(transitUrl(method,origin,target)||travelMapsUrl(
    departure||{label:origin},arrival||{label:target},journeyMode(method)));
  async function images(files:FileList|null){
    if(!files?.length)return;
    fail('');
    if(files.length>4||Array.from(files).reduce((n,f)=>n+f.size,0)>8*1024*1024){fail('每次最多 4 张，共 8 MB。');return}
    try{
      const data=await Promise.all(Array.from(files,f=>new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(f);
      })));
      ask('pictures',[question,'核对我提供的时刻表与当前行程，标出赶不上或还需要确认的交通和拍摄窗口。'].filter(Boolean).join('\n'),data);
    }catch{fail('图片读取失败，请重新选择。')}
  }
  return <section className="qds-pad qds-traffic">
    <div className="qds-heading" ref={heading}><h2>交通衔接</h2>
      <div className="qds-actions">
        {plan&&<span className="qds-segment">
          <button type="button" aria-pressed={view==='day'} onClick={()=>change('day')}>按天</button>
          <button type="button" aria-pressed={view==='list'} onClick={()=>change('list')}>行程总表</button>
        </span>}
        <button type="button" className="qds-btn" aria-pressed={view==='query'} onClick={()=>change(plan&&view==='query'?'day':'query')}><Icon name="search" size={15}/>查路线</button>
        <button type="button" className="qr-primary-action" onClick={add}><Icon name="plus" size={14}/>加交通</button>
      </div>
    </div>
    <ChangedDates/>
    {plan&&view==='day'?<TransportBoard legs={legs} lookup={id=>change('query',id)} newRide={add}/>:
      plan&&view==='list'?<TransportList legs={legs} detail={id=>change('day',id)}/>:<>
    <div className="qds-section-head"><h3>查路线与时刻</h3><label className="qds-action"><Icon name="picture" size={14}/>读时刻表<input type="file"
      disabled={busy} multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{void images(e.currentTarget.files);e.currentTarget.value=''}}/></label></div>
    {fileError&&<p role="alert">{fileError}</p>}
    <div className="qds-route-input">
      {(legs.length>1||(!first&&legs.length>0))&&<select aria-label="选行程中的路段" ref={routePicker} value={first?.id||''} onChange={e=>chooseRoute(e.target.value)}>
        {!first&&<option disabled value="">当天没有交通段，选择其他日期的路段</option>}
        {legs.map(({item,day:i})=><option key={item.id} value={item.id}>{when(item,i)}　{item.journey?.from} → {item.journey?.to}</option>)}</select>}
      <div className="qds-pair">
        <SinglePlaceField label="出发地" value={origin} choices={options} place={departure} change={(label,p)=>setFrom(p||{label})}/>
        <SinglePlaceField label="目的地" value={target} choices={options} place={arrival} change={(label,p)=>setTo(p||{label})}/>
      </div>
      <div className="qds-pills">{(['train','bus','flight','car','bike','walk','boat'] as const).map(m=>
        <button type="button" key={m} aria-pressed={method===m} onClick={()=>choose(m)}>{modeName[m]}</button>)}</div>
      {start&&(method==='bus'||method==='train')&&<span className="qds-meta">计划 {start} 出发。打开地图后，把「立即出发」换为行程日期和当地时间。</span>}
      <div className="qds-actions">{url&&<a href={url} rel="noreferrer" target="_blank">在 Google 搜索<Icon name="external" size={13}/></a>}
        <button type="button" className="qr-primary-action" disabled={!url||busy} onClick={()=>ask('consult',question||'结合当前日程查 '+origin+' 到 '+target+' 的'+modeName[method]+'方案。核对时刻表、换乘、错过后的替代路线，列出适用日期和来源。',undefined,{operation:{kind:'transport',day:planned?current.day+1:undefined},...planned&&{bookingFor:{category:'transport',item:first.id,day:current.day}}})}>帮我查衔接</button>
      </div>
    </div>
    {plan&&current&&planned&&<section className="qds-transport-day qds-selected-leg" aria-label="这段的前后安排">
      <div className="qds-section-head">
        <h3>{dayHeading(plan.days[current.day],current.day,plan.schedule?.startDate)}</h3>
        <button type="button" className="qds-text" onClick={()=>{chooseLeg(current.item.id,current.day);go('schedule')}}>当天行程<Icon name="arrow-right" size={13}/></button>
      </div>
      {method!==first.journey?.mode&&<p className="qds-meta">下方是原行程，查询其他方式不会修改安排。</p>}
      {current.before&&<Neighbor item={current.before} label="上一项"/>}
      <Row item={current.item} prev={current.before} day={current.day} i={current.index} active traffic/>
      {current.after&&<Neighbor item={current.after} label="下一项"/>}
    </section>}
    {plan&&first&&!planned&&<button type="button" className="qds-action" onClick={()=>chooseRoute(first.id)}>恢复行程起终点</button>}
    {[...studio.turns].reverse().map(t=>t.result&&hasStudioFlights(t.result.shape)?<FlightReplies key={t.id} result={t.result}/>:null)}
    {!(plan&&dateNotice(plan,result))&&result?.ground?.shuttles.map(s=><section className="qds-advice" key={s.source}><h3>预约接驳</h3>
      <p>{s.station} {s.outbound} 至 {s.stop} · 约 {s.duration} 分钟</p>
      {s.slots.map(slot=><p key={slot.dep}>{slot.dep} 发车 · {slot.book} 前预约</p>)}
      <a href={s.source} target="_blank" rel="noreferrer">查看运营方说明 ↗</a></section>)}
    {plan&&others.length>0&&<details className="qds-other-legs">
      <summary>{planned?'其他交通安排':'全部交通安排'} · {others.reduce((n,s)=>n+s.remaining.length,0)}</summary>
      {others.map(({d,i,remaining})=><section key={d.id} className="qds-transport-day">
        <h3>{dayHeading(d,i,plan.schedule?.startDate)}</h3>
        {remaining.map(item=>item.journey&&item.journey.mode!=='visit'?
          <button key={item.id} type="button" className="qds-leg-option" onClick={()=>chooseRoute(item.id,true)}>
            <time>{visitWindow(item)}</time><span>{item.title}</span><Icon name="chevron-right" size={14}/>
          </button>:<Row key={item.id} item={item} day={i} i={d.items.indexOf(item)} traffic/>)}
      </section>)}
    </details>}
    {!legs.length&&<button className="qds-action" type="button" onClick={()=>go('schedule')}>去安排行程</button>}
    </>}
  </section>;
}
