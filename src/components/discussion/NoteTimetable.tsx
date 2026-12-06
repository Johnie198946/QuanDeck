import { useEffect, useRef, useState, type ReactNode } from 'react';
import { desktopHost, type GoogleNotePoint } from '../../integration/desktop';
import { readJourneyPlans, readPublishedPlan, type JourneyPlan, type JourneyQuery, type Ride } from '../../data/noteTimetable';
import { getEizanDepartures } from '../../data/eizanTimetable';
import { travelMapsUrl, type PublishedRide, type TravelPhoto } from '../../data/travelRoute';
import { Icon } from '../ui/Icon';
import './note-timetable.css';

import './route-card.css';

export type TimetableLeg = JourneyQuery & {timetable?:PublishedRide[];label?:string;source?:string};
const modeNames={transit:'公共交通',walking:'步行',driving:'驾车',bicycling:'骑行'};
function queryPoint({label,address,lat,lon,placeId}:GoogleNotePoint) { return {label,address,lat,lon,placeId}; }
const duration=(n:number)=>n<60?n+' 分钟':Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分钟':'');
const distance=(n:number)=>n<1000?Math.round(n)+' 米':Number((n/1000).toFixed(1))+' 公里';

function RideStops({ride}:{ride:Ride}) {
  return <li className="qn-ride" style={ride.color?{borderInlineStartColor:ride.color}:undefined}>
    <b>{ride.line}</b>
    <span>{[ride.start?.clock,ride.board].filter(Boolean).join(' ')} → {[ride.end?.clock,ride.alight].filter(Boolean).join(' ')}</span>
    {ride.agencyUrl && <a href={ride.agencyUrl} target="_blank" rel="noreferrer">运营方官网 <Icon name="external" size={11}/></a>}
    {ride.source && <a href={ride.source} target="_blank" rel="noreferrer">班次来源 <Icon name="external" size={11}/></a>}
  </li>;
}
function RailDepartures({ride,at}:{ride:Ride;at:Date}) {
  if (!ride.board || !ride.alight) return null;
  const date=at.toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
  const clock=at.toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const sheet=getEizanDepartures({board:ride.board,alight:ride.alight,date});
  if (!sheet) return null;
  const next=sheet.departures.filter(time=>time>=clock).slice(0,3);
  return <section className="qn-operator-times" aria-label="运营方公布的发车时间">
    <div><b>{ride.board} → {ride.alight}</b><a target="_blank" rel="noreferrer" href={sheet.source}>运营方时刻表 <Icon name="external" size={11}/></a></div>
    <small>{date} · 日本时间 · 从{ride.board}发车</small>
    {next.length ? <div className="qn-departures">{next.map(time=><time key={time}>{time}</time>)}</div> : <small>当日末班车已过。</small>}
    <details><summary>当天全部 {sheet.departures.length} 班</summary><div className="qn-departures">{sheet.departures.map(time=><time key={time}>{time}</time>)}</div></details>
  </section>;
}
function Plan({plan,mode,railDate}:{plan:JourneyPlan;mode:JourneyQuery['mode'];railDate?:Date}) {
  const first=plan.rides[0]?.start,last=plan.rides.at(-1)?.end;
  const longEnd=first && last && (first.date!==last.date || first.zone!==last.zone);
  const facts=[plan.fare,plan.distance!==undefined && distance(plan.distance),
    mode==='transit' && !!plan.walking && '步行 '+duration(plan.walking)].filter(Boolean);
  return <div className="qn-timing-plan">
    <div className="qn-timing-metrics">
      {first && last && <strong>{first.clock} – {longEnd?last.date+' ':''}{last.clock}</strong>}
      {plan.duration!==undefined && <b>{duration(plan.duration)}</b>}
    </div>
    {mode==='transit' && (!first || !last) && <small>全程发车和抵达时间尚未确认。</small>}
    {first && <small>{first.date} · 首段上车至末段下车{first.zone==='UTC'?' · UTC':''}{last?.zone==='UTC' && first.zone!=='UTC'?' · 到站时间 UTC':''}</small>}
    {plan.rides.length>0 && <div className="qn-timing-lines">{plan.rides.map((ride,i)=><span key={i}><i style={ride.color?{backgroundColor:ride.color}:undefined}/>{ride.line}</span>)}</div>}
    {railDate && plan.rides.map((ride,i)=><RailDepartures key={i} ride={ride} at={railDate}/>)}
    {facts.length>0 && <small>{facts.join(' · ')}</small>}
    {plan.rides.length>0 && <details><summary>上下车站与换乘</summary><ol>{plan.rides.map((ride,i)=><RideStops key={i} ride={ride}/>)}</ol></details>}
  </div>;
}

type LegResult = { plans: JourneyPlan[]; source?: string; issue?: string; referenceId?: string; checkedAt?: number };
type CardProps = {
  legs: TimetableLeg[];
  title?: string;
  subtitle?: string;
  tips?: string[];
  photo?: TravelPhoto;
  onMap?: () => void;
  onStop?: (point: GoogleNotePoint) => void;
  map?: ReactNode;
};
type TimelineRow = { point?: GoogleNotePoint; title: string; time?: string; line?: string; description?: string; duration?: number };

function minuteRange(start?: Ride['start'], end?: Ride['end']) {
  if (!start || !end) return;
  if (start.timestamp === undefined || end.timestamp === undefined) return;
  const elapsed = Math.round((end.timestamp-start.timestamp)/60000);
  return elapsed >= 0 ? elapsed : undefined;
}
function showTime(stamp?: Ride['start'], first?: Ride['start']) {
  if (!stamp) return;
  return [stamp.date !== first?.date ? stamp.date : '', stamp.clock, stamp.zone === 'UTC' ? 'UTC' : ''].filter(Boolean).join(' ');
}
function arrivalTime(end?: Ride['end'], walk?: number) {
  if (!walk) return end;
  if (end?.timestamp === undefined || !end.zone) return;
  const timestamp = end.timestamp + walk*60000;
  const offset = /^[+-]\d{2}:\d{2}$/.test(end.zone) ? end.zone : undefined;
  const minutes = offset ? (Number(offset.slice(1,3))*60+Number(offset.slice(4)))*(offset.startsWith('-')?-1:1) : 0;
  const date = new Date(timestamp+minutes*60000);
  const timeZone = offset ? 'UTC' : end.zone;
  return {...end,timestamp,date:date.toLocaleDateString('sv-SE',{timeZone}),
    clock:date.toLocaleTimeString('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})};
}
function timeline(legs: TimetableLeg[], plans: (JourneyPlan | undefined)[]) {
  const first = plans.find(plan=>plan?.rides[0]?.start)?.rides[0]?.start;
  const rows: TimelineRow[] = [];
  let lastRide: Ride | undefined;
  legs.forEach((leg,i) => {
    const plan = plans[i];
    const rides = plan?.rides ?? [];
    if (i === legs.length-1 && i === 1 && leg.mode === 'walking' && lastRide) return;
    (rides.length ? rides : [undefined]).forEach((ride, j) => {
      const start = showTime(ride?.start,first);
      const endOfPrevious = showTime(lastRide?.end,first);
      rows.push({
        point: j === 0 ? leg.from : undefined,
        title: rows.length ? [j ? ride?.board : leg.from.label,'换乘'].filter(Boolean).join(' ')
          : leg.from.label+(leg.mode === 'transit' ? ' 上车' : ' 出发'),
        time: rows.length && start && endOfPrevious && start !== endOfPrevious ? endOfPrevious+' – '+start : start,
        line: ride?.line ?? leg.label,
        description: ride?.alight ? '乘坐至“'+ride.alight+'”' : '前往 '+leg.to.label,
        duration: ride ? minuteRange(ride.start,ride.end) : plan?.duration,
      });
      lastRide = ride;
    });
  });
  const last = legs.at(-1)!;
  const lastPlan = plans.at(-1);
  const walk = legs.length > 1 && last.mode === 'walking';
  const walkMinutes = walk ? lastPlan?.duration : lastPlan?.walkAfter;
  rows.push({point:last.to,title:'到达 '+last.to.label,time:walk && walkMinutes === undefined ? undefined : showTime(arrivalTime((walk ? plans.at(-2) : lastPlan)?.rides.at(-1)?.end,walkMinutes),first),
    description:walkMinutes ? '下车后步行约 '+duration(walkMinutes) : walk ? '下车后步行至目的地' : undefined});
  return rows;
}

export function NoteTimetable(props: CardProps) {
  if (!props.legs.length) return null;
  const key = JSON.stringify(props.legs.map(({from,to,mode,departure,timetable})=>[queryPoint(from),queryPoint(to),mode,departure,timetable]));
  return <RouteCard key={key} {...props}/>;
}

function RouteCard({legs,title,subtitle,tips,photo,onMap,onStop,map}: CardProps) {
  const holder = useRef<HTMLElement>(null);
  const [results,setResults] = useState<Record<number,LegResult>>({});
  const [attempt,retry] = useState(0);
  const [failedPhoto,setFailedPhoto] = useState<string>();
  const [guidePhoto,setGuidePhoto] = useState<TravelPhoto>();
  const end = legs.at(-1)!.to;
  const requests = JSON.stringify(legs.map(leg => leg.timetable?.length ? null :
    { from:queryPoint(leg.from),to:queryPoint(leg.to),mode:leg.mode,departure:leg.departure }));
  useEffect(() => {
    if (!holder.current) return;
    let active = true;
    const queries: (JourneyQuery|null)[] = JSON.parse(requests);
    const lookup = desktopHost()?.noteRouteChoices;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      let next = 0;
      async function worker() {
        while (active && next < queries.length) {
          const index = next++;
          const query = queries[index];
          if (!query) continue;
          let result: LegResult;
          try {
            const reply = navigator.onLine === false ? undefined : await lookup?.(query);
            result = reply ? {...reply,plans:readJourneyPlans(reply),checkedAt:Date.now()} : {plans:[]};
          } catch {
            result = {plans:[],issue:'暂时无法查询路线。'};
          }
          if (active) setResults(current => ({...current,[index]:result}));
        }
      }
      for (let i=0;i<Math.min(3,queries.length);i++) void worker();
    },{rootMargin:'60px'});
    observer.observe(holder.current);
    return () => { active=false;observer.disconnect(); };
  },[requests,attempt]);

  const plans = legs.map((leg,i) => leg.timetable?.length ? readPublishedPlan(leg.timetable) : results[i]?.plans[0]);
  const rows = timeline(legs,plans);
  const long = rows.length > 3 || legs.length > 2;
  const start = legs[0].from;
  const heading = title || start.label+' → '+end.label;
  const mode = legs.some(leg => leg.mode === 'transit') ? 'transit' : legs[0].mode;
  const finalPlan = plans.at(-1);
  const terminalWalk = legs.length > 1 && legs.at(-1)?.mode === 'walking';
  const arrival = terminalWalk && finalPlan?.duration !== undefined
    ? arrivalTime(plans.at(-2)?.rides.at(-1)?.end,finalPlan.duration)
    : arrivalTime(finalPlan?.rides.at(-1)?.end,finalPlan?.walkAfter);
  const journeyMinutes = legs.length === 1 ? finalPlan?.duration ?? minuteRange(finalPlan?.rides[0]?.start,arrival)
    : plans.every(Boolean) ? minuteRange(plans[0]?.rides[0]?.start,arrival) : undefined;
  const walking = plans.reduce((sum,plan,i) => sum+(legs[i].mode === 'walking' ? plan?.duration ?? 0 : plan?.walking ?? 0),0);
  const fare = plans.length === 1 ? plans[0]?.fare : undefined;
  useEffect(() => {
    if (photo || !holder.current || navigator.onLine === false) return;
    const lookup = desktopHost()?.notePlaceGuide;
    if (!lookup) return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      void lookup(end).then(guide => {
        const found = guide.photos.find(item=>item.source?.startsWith('https://commons.wikimedia.org/'));
        if (active && found?.source) setGuidePhoto({...found,source:found.source});
      },()=>{ /* The destination can still be opened without a photo. */ });
    });
    observer.observe(holder.current);
    return () => { active=false;observer.disconnect(); };
  },[end,photo]);
  const destinationPhoto = photo ?? guidePhoto;
  const photoSrc = destinationPhoto?.url;
  const hasPhoto = !!photoSrc && failedPhoto !== photoSrc;
  const external = travelMapsUrl(start,end,mode,legs.slice(1).map(leg=>leg.from));
  const status = legs.some((leg,i)=>!leg.timetable?.length && !results[i]) ? '正在查询路线…'
    : plans.every(plan=>!plan) ? '暂无可核对的班次或用时' : undefined;
  const summary = [journeyMinutes !== undefined && '全程约 '+duration(journeyMinutes),mode === 'transit' && '换乘 '+Math.max(0,rows.length-2)+' 次'].filter(Boolean).join('，');
  const notes = [...(summary?[summary]:[]),...(tips ?? [])];
  const mapButton = onMap
    ? <button type="button" className="qd-route-card-map" aria-label="查看行程地图" onClick={onMap}><Icon name="pin" size={16}/>查看地图 <Icon name="external" size={13}/></button>
    : <a className="qd-route-card-map" href={external} target="_blank" rel="noreferrer"><Icon name="pin" size={16}/>查看地图 <Icon name="external" size={13}/></a>;
  const photoImage = hasPhoto ? <img src={photoSrc} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailedPhoto(photoSrc)}/> : null;
  return <article ref={holder} role="group" aria-label="行程与时刻表" className="qd-route-card" data-layout={long?'side':'hero'}
    data-photo={hasPhoto || undefined} contentEditable={false}>
    <div className="qd-route-card-inner">
      <header className="qd-route-card-heading">
        {!long && photoImage}
        {long && <span className="qd-route-card-mode"><Icon name={mode==='transit'?'train':'map'} size={26}/></span>}
        <div><h4>{heading}</h4><p>{long?'推荐路线 · '+modeNames[mode]:subtitle || modeNames[mode]}</p></div>
      </header>
      <div className="qd-route-card-body">
        <div className="qd-route-card-metrics">
          {journeyMinutes !== undefined && <span><Icon name="clock" size={20}/>约 {duration(journeyMinutes)}</span>}
          {fare && <span><i className="qd-route-card-fare" aria-hidden="true">¥</i>{fare}</span>}
          {walking > 0 && <span><RouteGlyph name="walk"/>步行约 {duration(walking)}</span>}
          {!long && mapButton}
        </div>
        <ol className="qd-route-card-timeline">
          {rows.map((row,i)=>{
            const end = i===rows.length-1;
            return <li key={i} data-node={end?'arrival':i?'transfer':'start'}>
              <span className="qd-route-card-marker">{end ? <RouteGlyph name="pin"/> : i > 0 && !long ? '⇄' : null}</span>
              <div className="qd-route-card-row-title">
                {onStop && row.point ? <button type="button" onClick={()=>onStop(row.point!)}>{row.title}</button> : <b>{row.title}</b>}
                {row.time && <time>{row.time}</time>}
              </div>
              {(row.line || row.description) && <div className="qd-route-card-row-copy">
                {row.line && <span className="qd-route-card-line" data-tone={i%2?'amber':'green'}>{!long && <Icon name={mode==='transit'?'train':'map'} size={17}/>} {row.line}</span>}
                {row.description && <span>{row.description}</span>}
                {row.duration !== undefined && <span className="qd-route-card-minutes">（约 {duration(row.duration)}）</span>}
              </div>}
            </li>;
          })}
        </ol>
        {!long && notes.length>0 && <aside className="qd-route-card-tips"><strong><RouteGlyph name="mountain"/>小贴士</strong>
          <ul>{notes.map((tip,i)=><li key={i}>{tip}</li>)}</ul></aside>}
        {status && <small className="qd-route-card-status" role="status">{status}</small>}
      </div>
      {long && hasPhoto && <figure className="qd-route-card-photo">{photoImage}</figure>}
    </div>
    {map && <details className="qd-route-card-details"><summary>查看路线地图</summary>{map}</details>}
    <details className="qd-route-card-details"><summary>班次与路线来源</summary>
      {long && mapButton}
      {hasPhoto && destinationPhoto && <a href={destinationPhoto.source} target="_blank" rel="noreferrer">照片来源 · {destinationPhoto.credit}</a>}
      {legs.map((leg,i)=>{
        const result = results[i], plan = plans[i];
        const railDate = result?.referenceId==='kyoto-kifune-rail-walk' ? new Date(leg.departure ?? result.checkedAt!) : undefined;
        return <section key={i}><strong>{leg.from.label} → {leg.to.label}</strong>
          {plan && <Plan plan={plan} mode={leg.mode} railDate={railDate}/>}
          {result?.plans.slice(1).map((alternative,j)=><Plan key={j} plan={alternative} mode={leg.mode}/>)}
          {result?.source && <small>{result.source}</small>}
          {result?.issue && <small>{result.issue}</small>}
          <a href={travelMapsUrl(leg.from,leg.to,leg.mode)} target="_blank" rel="noreferrer">Google 地图 ↗</a>
          {leg.source && <a href={leg.source} target="_blank" rel="noreferrer">线路来源 ↗</a>}
        </section>;
      })}
      {Object.values(results).some(result=>result.issue) && <button type="button" onClick={()=>retry(i=>i+1)}>重试</button>}
    </details>
  </article>;
}

function RouteGlyph({name}:{name:'walk'|'pin'|'mountain'}) {
  const paths = {
    walk: <><circle cx="14" cy="4" r="2" fill="currentColor" stroke="none"/><path d="m6 11 4-4 3 .5 3 5 4 1m-8-6-2 8-4 6m5-7 4 3 1 4"/></>,
    pin: <path fill="currentColor" stroke="none" fillRule="evenodd" d="M12 1a8 8 0 0 1 8 8c0 5-8 14-8 14S4 14 4 9a8 8 0 0 1 8-8Zm0 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/>,
    mountain: <path fill="currentColor" stroke="none" d="M1 20 7 9a2 2 0 0 1 3 0l1 2 4-8a2 2 0 0 1 3 0l6 17Z"/>,
  };
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
