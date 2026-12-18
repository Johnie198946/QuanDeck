import {useState,useMemo,useRef,useEffect} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {newTripItem,type TripItem,type TripDay} from '../../../src/data/tripPlan';
import {dateNotice,clockLabel,clockMinutes,dayHeading,modeName,travelDay,journeyMode,type StudioPlace,type JourneyMode} from '../../../src/data/travelStudio';
import {dailyJourney,tripMapOverview,legNotice,transitUrl,directions,travelConnections,connectionQuestion,visitWindow} from '../../../src/data/maps/studioRoute';
import {travelMapsUrl} from '../../../src/data/travelRoute';
import {TripMap} from '../TripMap';
import {ReviewCalendarGrid} from '../ReviewDatePicker';
import {FlightReplies} from './StudioChat';
import {Picture} from './Pictures';
import {useStudio} from './context';

const glyph:Record<JourneyMode,IconName>={train:'train',bus:'train',car:'map',bike:'map',walk:'map-pin',boat:'map',flight:'plane',visit:'pin'};
export function Days({overview,all,chooseDay}:{overview?:()=>void;all?:boolean;chooseDay?:(i:number)=>void}){
  const {plan,day,selectDay,dates}=useStudio();
  const nav=useRef<HTMLDivElement>(null);
  useEffect(()=>{nav.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({inline:'nearest',block:'nearest'})},[day,all]);
  if(!plan)return null;
  const start=plan.schedule?.startDate;
  return <div className="qds-days">
    <div ref={nav} className="qds-pills" role="group" aria-label="选择行程日期">
      {overview&&<button type="button" aria-pressed={!!all} onClick={overview}>全程</button>}
      {plan.days.map((d,i)=>{
        const date=travelDay(start,i);
        return <button type="button" title={d.title} aria-label={'第 '+(i+1)+' 天 '+d.title} key={d.id} aria-pressed={!all&&day===i} onClick={()=>(chooseDay||selectDay)(i)}>
          {date?Number(date.slice(5,7))+'/'+Number(date.slice(8)):'D'+(i+1)}
        </button>
      })}
    </div>
    <button className="qds-action" type="button" aria-label="修改行程日期" onClick={dates}><Icon name="calendar" size={15}/>{plan.days.length} 天</button>
  </div>;
}
export function PlanPrompt(){
  const {studio,ask,busy,go,dates}=useStudio();
  return <div className="qds-empty"><Icon name="calendar" size={26}/>
    <h3>{busy?'正在梳理你的需求':'把想去的地方排成每天的路线'}</h3>
    <p>{studio.favorites.length?studio.favorites.length+' 处想去的地方，会和你之前说的偏好一起考虑。':'可以直接按你的想法安排，也可以先选好地点。'}</p>
    <div className="qds-actions"><button type="button" className="qds-action" onClick={()=>go('explore')}>去探索</button>
      <button type="button" className="qds-action" onClick={dates}>自己选日期</button>
      <button type="button" className="qr-primary-action" disabled={busy} onClick={()=>ask('plan','沿用我们的对话和我想去的地方，排好每天的路线和交通，生成完整旅行手册。')}>生成旅行手册</button></div>
  </div>;
}
export function RouteRibbon({items,pick,index}:{items:TripItem[];pick?:(i:number)=>void;index?:number}){
  const {stops,modes}=dailyJourney(items);
  if(!stops.length)return null;
  return <div className="qds-ribbon" aria-label="路线顺序">{stops.map((s,i)=><span key={i}>
    {i>0&&<i aria-label={modes[i-1]?modeName[modes[i-1]!]:'衔接待查'} title={modes[i-1]?modeName[modes[i-1]!]:'衔接待查'}><Icon name={modes[i-1]?glyph[modes[i-1]!]:'arrow-right'} size={12}/></i>}
    <button type="button" aria-pressed={i===index} onClick={()=>pick?.(i)} disabled={!pick}><b>{i+1}</b>{s.label}</button>
  </span>)}</div>;
}
export function DayMap({day,index,embedded=false,active,onPick}:{day:TripDay;index:number;embedded?:boolean;active?:string;onPick?:(id:string)=>void}){
  const {go,selectDay,note}=useStudio();
  const [focused,set]=useState<number>();
  const route=useMemo(()=>dailyJourney(day.items),[day.items]);
  const cursor=active?(focused!=null&&route.visitIds[focused]===active?focused:route.stopByItem.get(active)):focused;
  const camera=cursor!=null&&cursor>=0?{point:route.stops[cursor],revision:cursor+1}:{revision:0};
  const [hidden,collapse]=useState(false);
  function pick(i:number){if(i<0)return;set(i);if(route.visitIds[i])onPick?.(route.visitIds[i]);}
  return <div className="qds-daily" data-embedded={embedded||undefined}>
    {embedded&&<div className="qds-section-head">
      <button type="button" className="qds-text" aria-expanded={!hidden} onClick={()=>collapse(!hidden)}>
        <Icon name="map" size={15}/>当天路线 <Icon name={hidden?'chevron-right':'chevron-down'} size={14}/></button>
      <button type="button" className="qds-text" onClick={()=>{selectDay(index);go('map')}}>展开地图<Icon name="expand" size={14}/></button>
    </div>}
    {!hidden&&(route.route?<><div className="qds-map">
      <TripMap owner={note.id} defer={embedded} items={day.items} scopeRoute={route.route} camera={camera}
        onFocus={point=>pick(route.stops.indexOf(point))}/>
    </div>
    <RouteRibbon items={day.items} index={cursor} pick={pick}/></>:<p className="qds-meta">这天还没有可定位的地点。</p>)}
  </div>;
}

function Evidence({item}:{item:TripItem}){
  const {result,plan}=useStudio();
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
    {j.sources.map(([id,title,url])=><a href={url} key={id} target="_blank" rel="noreferrer">{title||new URL(url).hostname} ↗</a>)}
  </div>;
}

function Row({item,prev,i,day,onFocus,active,traffic=false}:{item:TripItem;prev?:TripItem;i:number;day:number;onFocus?:()=>void;active?:boolean;traffic?:boolean}){
  const {arrange,places,open,chooseLeg}=useStudio();
  const p=places.find(p=>p.key===item.journey?.placeKey),time=item.visitTime,j=item.journey;
  const end=time&&clockLabel(clockMinutes(time.start)+time.minutes);
  const transit=j&&j.mode!=='visit';
  const notice=legNotice(item,prev),url=directions(item);
  const mark=traffic&&transit?j.basis==='dated'?'有日期来源':j.basis==='reference'?'参考时刻':'建议时段':'';
  const photos=p?.profile.photos||[];
  return <article className="qds-row" data-active={active||undefined} aria-current={active?true:undefined} data-stop={item.id}>
    {notice&&<div className={notice.risk?'qds-risk':'qds-meta'}>{notice.text}</div>}
    <div className="qds-row-main">
      <div className="qds-time"><b>{time?.start||'待排'}</b><small>{end}</small></div>
      <div className="qds-axis"><span>{transit?<Icon name={glyph[j.mode]} size={14}/>:i+1}</span></div>
      <div className="qds-row-copy">
        <div className="qds-section-head">
          <button type="button" className="qds-title" onClick={()=>p&&!traffic?open(p):onFocus?onFocus():arrange(item,day)}>{item.title}</button>
          {!!mark&&<small className="qds-meta">{mark}</small>}
        </div>
        {transit&&<span className="qds-leg">{modeName[j.mode]}　{[j.from,j.to].filter(Boolean).join(' → ')}</span>}
        {item.body&&<p>{item.body}</p>}
        {j?.fare&&<small>{j.fare}</small>}
        <div className="qds-actions">
          {onFocus&&<button type="button" className="qds-text" aria-label={'地图定位 '+item.title} onClick={onFocus}><Icon name="map-pin" size={13}/>定位</button>}
          {url&&<a href={url} target="_blank" rel="noreferrer">{transit?(j.mode==='flight'?'搜航班':'查路线'):'地图'} <Icon name="external" size={12}/></a>}
          <button type="button" className="qds-text" onClick={()=>arrange(item,day)}><Icon name="pencil" size={13}/>调整</button>
          {transit&&!traffic&&<button type="button" className="qds-text" onClick={()=>chooseLeg(item.id,day)}>看衔接</button>}
        </div>
        {traffic?<Evidence item={item}/>:!!(j?.backup||j?.sources.length)&&<details className="qds-sources"><summary>{j?.backup?'备选与来源':'资料来源'}</summary><Evidence item={item}/></details>}
      </div>
      {!!photos.length&&!traffic&&<button type="button" className="qds-visual qds-row-picture" aria-label={'看看'+p!.name} onClick={()=>open(p!)}><Picture photos={photos} alt={p!.name}/></button>}
    </div>
  </article>;
}
function DayAdvice({day,index}:{day:TripDay;index:number}){
  const {result,plan}=useStudio();
  const {base,food,tip}=day.advice||{};
  const checks=plan&&dateNotice(plan,result)?[]:result?.review?.left.filter(r=>r.day===index+1)||[];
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
function ChangedDates(){
  const {plan,result,ask,busy}=useStudio();
  const warning=plan&&dateNotice(plan,result);
  if(!warning)return null;
  return <div className="qds-warnings">
    <p>{warning}</p>
    <button type="button" className="qds-text" disabled={busy}
      onClick={()=>ask('plan','按现在选好的日期重新核对每天的营业时间、班次、预约、拍摄窗口与交通衔接。保留已排地点，给我一份调整稿。')}>按新日期复核 <Icon name="arrow-right" size={13}/></button>
  </div>;
}
export function Journey({located,clear}:{located?:StudioPlace;clear:()=>void}){
  const {plan,day,selectDay,tab,go,note,open,places,legId}=useStudio();
  const [all,overview]=useState(false);
  const [spot,focus]=useState<string>();
  const panel=useRef<HTMLDivElement>(null);
  const d=plan?.days[day];
  useEffect(()=>{
    const id=legId&&d?.items.some(item=>item.id===legId)?legId:undefined;
    focus(id);
    const list=panel.current;
    if(!list)return;
    const row=id&&list.querySelector('[data-stop="'+CSS.escape(id)+'"]');
    if(row)row.scrollIntoView({block:'nearest'});
    else list.scrollTo(0,0);
  },[day,all,legId]);
  const overall=useMemo(()=>plan&&all?tripMapOverview(plan.days):undefined,[plan,all]);
  if(located){
    const group=[located,...places.filter(p=>p.key!==located.key&&p.region===located.region)].slice(0,14);
    const place=group.find(p=>p.key===spot)||located;
    return <section className="qds-pad qds-located">
      <div className="qds-section-head"><button type="button" className="qds-action" onClick={()=>{clear();go('explore')}}><Icon name="chevron-left" size={14}/>返回探索</button>
      <button type="button" className="qds-action" onClick={()=>open(place)}>{place.name} · 详情<Icon name="arrow-right" size={13}/></button></div>
      <div className="qds-map"><TripMap items={[]} owner={note.id} scopeRoute={{from:located.point,mode:'walking',legs:[],stops:group.map(p=>p.point)}}
        camera={{point:place.point,revision:group.indexOf(place)+1}} onFocus={p=>focus(group.find(v=>v.point===p)?.key)}/></div>
    </section>;
  }
  if(!plan||!d)return <PlanPrompt/>;
  const full=tab==='map';
  function pick(id:string){
    focus(id);
    panel.current?.querySelector('[data-stop="'+CSS.escape(id)+'"]')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'});
  }
  return <section className="qds-journey qds-pad">
    <div className="qds-section-head"><h2>{full?'旅行地图':'安排行程'}</h2>
      <button className="qds-action" type="button" onClick={()=>go(full?'schedule':'map')}><Icon name={full?'list-bullets':'map'} size={15}/>{full?'按天安排':'看地图'}</button></div>
    <ChangedDates/>
    <Days all={all} overview={()=>overview(true)} chooseDay={i=>{overview(false);selectDay(i)}}/>
    {all?<div className="qds-all-days">
      <div className="qds-map">{overall?<TripMap owner={note.id} items={plan.days.flatMap(t=>t.items)} scopeRoute={overall}/>:<p>选择一天看路线。</p>}</div>
      <div className="qds-all-list">{plan.days.map((v,i)=><button type="button" className="qds-action" key={v.id} onClick={()=>{overview(false);selectDay(i)}}>{dayHeading(v,i,plan.schedule?.startDate)}<Icon name="chevron-right" size={14}/></button>)}</div></div>:
      <div className="qds-split" data-wide-map={full||undefined}>
        <div className="qds-visit-column" ref={panel}><h3>{dayHeading(d,day,plan.schedule?.startDate)}</h3>
          <DayTimeline day={d} index={day} pick={pick} active={spot}/>
        </div>
        <DayMap key={d.id} day={d} index={day} active={spot} onPick={pick}/>
      </div>}
  </section>;
}

export function Calendar(){
  const {plan,day,selectDay,dates}=useStudio();
  const start=plan?.schedule?.startDate;
  if(!plan)return <PlanPrompt/>;
  if(!start)return <button type="button" className="qds-action" onClick={dates}>设置行程日期</button>;
  const list=plan.days.map((_,i)=>travelDay(start,i));
  return <section className="qds-pad">
    <div className="qds-section-head"><h2>行程日历</h2><button type="button" className="qds-action" onClick={dates}>调整日期</button></div>
    <ChangedDates/>
    <div className="qds-month">
      <ReviewCalendarGrid min={start} max={list.at(-1)} value={list[day]} marked={new Set(list.filter((_,i)=>plan.days[i].items.length))}
        onPick={d=>selectDay(list.indexOf(d))}/>
      <div><h3>{dayHeading(plan.days[day],day,start)}</h3><DayTimeline day={plan.days[day]} index={day}/></div>
    </div>
  </section>;
}
function Neighbor({item,label}:{item:TripItem;label:string}){
  return <div className="qds-neighbor"><span>{label}</span><time>{visitWindow(item)}</time><span>{item.title}</span></div>;
}
export function Transit(){
  const {plan,result,ask,busy,go,studio,day,legId,chooseLeg}=useStudio();
  const [fileError,fail]=useState('');
  const [picked,choose]=useState<JourneyMode>(),[from,setFrom]=useState<string>(),[to,setTo]=useState<string>();
  const routePicker=useRef<HTMLSelectElement>(null);
  const {legs,current}=travelConnections(plan?.days||[],day,legId);
  const first=current?.item;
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
  const origin=from??first?.journey?.from??'',target=to??first?.journey?.to??'',method=picked??first?.journey?.mode??'train';
  const planned=!!current&&!!first?.journey&&origin===first.journey.from&&target===first.journey.to;
  const start=planned?when(first,current.day):'';
  const question=planned&&plan?connectionQuestion(plan.days,first.id,travelDay(plan.schedule?.startDate,current.day),method):undefined;
  const others=plan?.days.flatMap((d,i)=>{
    const remaining=d.items.filter(item=>item.category==='transport'&&(!planned||item.id!==first.id));
    return remaining.length?[{d,i,remaining}]:[];
  })??[];
  const url=origin&&target&&(transitUrl(method,origin,target)||travelMapsUrl(
    (planned&&first.map?.from)||{label:origin},(planned&&first.map?.to)||{label:target},journeyMode(method)));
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
    <div className="qds-section-head"><h2>交通与时刻表</h2><label className="qds-action"><Icon name="picture" size={14}/>读时刻表<input type="file"
      disabled={busy} multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{void images(e.currentTarget.files);e.currentTarget.value=''}}/></label></div>
    <ChangedDates/>
    {fileError&&<p role="alert">{fileError}</p>}
    <div className="qds-route-input">
      {(legs.length>1||(!first&&legs.length>0))&&<select aria-label="选行程中的路段" ref={routePicker} value={first?.id||''} onChange={e=>chooseRoute(e.target.value)}>
        {!first&&<option disabled value="">当天没有交通段，选择其他日期的路段</option>}
        {legs.map(({item,day:i})=><option key={item.id} value={item.id}>{when(item,i)}　{item.journey?.from} → {item.journey?.to}</option>)}</select>}
      <div className="qds-pair"><input aria-label="出发地" placeholder="出发地" value={origin} onChange={e=>setFrom(e.target.value)}/>
        <input aria-label="目的地" placeholder="目的地" value={target} onChange={e=>setTo(e.target.value)}/></div>
      <div className="qds-pills">{(['train','bus','flight','car','bike','walk','boat'] as const).map(m=>
        <button type="button" key={m} aria-pressed={method===m} onClick={()=>choose(m)}>{modeName[m]}</button>)}</div>
      {start&&(method==='bus'||method==='train')&&<span className="qds-meta">计划 {start} 出发。打开地图后，把「立即出发」换为行程日期和当地时间。</span>}
      <div className="qds-actions">{url&&<a href={url} rel="noreferrer" target="_blank">在 Google 搜索<Icon name="external" size={13}/></a>}
        <button type="button" className="qr-primary-action" disabled={!url||busy} onClick={()=>ask('consult',question||'结合当前日程查 '+origin+' 到 '+target+' 的'+modeName[method]+'方案。核对时刻表、换乘、错过后的替代路线，列出适用日期和来源。')}>帮我查衔接</button>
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
    {[...studio.turns].reverse().map(t=>t.result&&t.result.shape.flights.length>0?<FlightReplies key={t.id} result={t.result}/>:null)}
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
  </section>;
}
