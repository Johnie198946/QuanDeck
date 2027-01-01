import {importantDeparture} from '../../desktop/app/travel-timing.mjs';
import {usableOpenPoint} from './maps/pointSources';
import {visitRoute} from './maps/studioRoute';
import {readJourneyPlans,type JourneyQuery,type JourneyReply} from './noteTimetable';
import {clockMinutes,travelDay,arrivalLabel} from './travelTime';
import {dateInZone,instant,timeInZone} from './timeline';
import {serviceZone,type ServiceCheck} from './tripTimetable';
import type {TripPlan} from './tripPlan';
import type {GoogleNotePoint} from './noteMap';

export type VisitLink={id:string;key:string;query:JourneyQuery;gap:number;day:string;zone:string};
const publicPoint=(p:GoogleNotePoint)=>{
  if(!usableOpenPoint(p)||p.personalPin||!/^https:\/\/(?:www\.openstreetmap\.org\/(?:node|way|relation)\/\d+$|(?:[a-z]{2}\.wikipedia|www\.wikidata)\.org\/wiki\/)/.test(p.openSource!))return;
  return {label:'地点',lat:p.lat,lon:p.lon};
};

// Use only the map points from the public catalogue. A handwritten name,
// address, dropped pin or visiting time does not qualify as a map point.
export function suggestedLinks(plan:TripPlan|undefined,area:string,approved:Set<string>,now=Date.now()){
  if(!plan)return [];
  const zone=serviceZone(area);
  const checks:VisitLink[]=[];
  for(const [i,d] of plan.days.entries()){
    const day=travelDay(plan.schedule?.startDate,i);
    for(let k=1;k<d.items.length;k++){
      const prev=d.items[k-1],item=d.items[k],end=arrivalLabel(prev);
      if(!end||!item.visitTime||prev.reviewAddress||item.reviewAddress||
         !approved.has(prev.journey?.placeKey??'')||!approved.has(item.journey?.placeKey??''))continue;
      const leg=visitRoute(prev,item);
      if(!leg?.to||!leg.from||leg.mode!=='walking'&&leg.mode!=='transit')continue;
      const from=publicPoint(leg.from),to=publicPoint(leg.to);
      if(!from||!to)continue;
      let departure;
      if(leg.mode==='transit'){
        if(!day||!zone)continue;
        try{departure=instant(end,day,zone).replace('.000Z','Z')}catch{continue}
        const offset=(Date.parse(departure)-now)/86400000;
        if(offset< -7||offset>100)continue;
      }
      const gap=clockMinutes(item.visitTime.start)-clockMinutes(end);
      if(!Number.isFinite(gap)||gap<0)continue;
      const query:JourneyQuery={from,to,mode:leg.mode,googleOnly:true,...departure&&{departure}};
      checks.push({id:item.id,key:JSON.stringify([query,gap,day,zone]),gap,query,day,zone});
    }
  }
  return checks;
}

export function visitConnection(q:VisitLink,reply:JourneyReply):ServiceCheck|undefined{
  if(reply.roadReference||reply.source!=='Google Maps'||!Array.isArray(reply.routes)||
     [reply.geocodingResults?.origin,reply.geocodingResults?.destination].some(r=>r?.partialMatch||r?.geocoderStatus?.code))return;
  const candidates:(ServiceCheck&{minutes:number;short:boolean})[]=[];
  let rejected:ServiceCheck|undefined;
  for(const route of reply.routes.slice(0,5)){
    const plan=readJourneyPlans({routes:[route]})[0];
    if(!plan?.duration||plan.duration<=0)continue;
    const steps=route.legs?.flatMap(l=>l.steps??[])??[];
    const walking=q.query.mode==='walking';
    if(!steps.length||steps.some(s=>s.travelMode!=='WALK'&&(walking||s.travelMode!=='TRANSIT')))continue;
    let minutes=Math.ceil(Number(route.duration?.replace(/s$/,''))/60);
    if(!Number.isFinite(minutes)||minutes<=0||minutes>=1440)continue;
    let advice='',smallest=30;
    if(walking){
      if(plan.rides.length)continue;
    }else{
      if(!plan.rides.length||!q.query.departure)continue;
      const depart=Date.parse(q.query.departure);
      let cursor=depart,ok=true;
      for(const step of steps){
        if(step.travelMode==='WALK'){
          if(!step.staticDuration?.match(/^\d+(\.\d+)?s$/)){ok=false;break}
          cursor+=Math.ceil(Number(step.staticDuration.slice(0,-1))*1000);
          continue;
        }
        const info=step.transitDetails,ride=info?.transitLine,mode=ride?.vehicle?.type||'';
        const start=Date.parse(info?.stopDetails?.departureTime||''),end=Date.parse(info?.stopDetails?.arrivalTime||'');
        const type=mode==='FERRY'?'boat':/BUS|COACH/.test(mode)?'bus':/RAIL|TRAIN|METRO|SUBWAY|TRAM/.test(mode)?'train':undefined;
        if(!type||!(end>start)||start<cursor||dateInZone(end,q.zone)!==q.day){ok=false;break}
        const high=importantDeparture(type,ride?.name||'',ride?.nameShort||'');
        const margin=Math.floor((start-cursor)/60000);
        if(high&&margin<smallest){
          smallest=margin;
          const by=(offset:number)=>dateInZone(start-offset*60000,q.zone)===q.day?
            timeInZone(start-offset*60000,q.zone):'前一日 '+timeInZone(start-offset*60000,q.zone);
          advice='换乘仅 '+margin+' 分钟，'+(margin<15?'不足 15 分钟，不建议赶这班。':'')+
            '建议 '+by(30)+' 到站，最迟 '+by(15);
        }
        cursor=end;
      }
      if(!ok)continue;
      minutes=Math.max(minutes,Math.ceil((cursor-depart)/60000));
    }
    const agencies=steps.flatMap(s=>s.transitDetails?.transitLine?.agencies??[]).flatMap(a=>a.name?
      [{name:a.name.slice(0,80),url:a.uri&&/^https:\/\/[a-zA-Z0-9.-]+\//.test(a.uri)?a.uri:undefined}]:[]);
    if(smallest<15){
      // Exclude unsafe routes even if they would be the fastest option.
      // Keep only the reason if there is no usable alternative.
      rejected??={status:'tight',label:advice,source:'Google Maps',agencies};
      continue;
    }
    const how=walking?'步行':plan.rides.map(r=>timeInZone(r.start!.timestamp!,q.zone)+' '+r.line.slice(0,32)).join(' → ');
    const late=minutes>q.gap;
    const label=how+'约 '+minutes+' 分钟'+(late?'，还差 '+(minutes-q.gap)+' 分钟':'')+(advice?'，'+advice:'');
    candidates.push({status:late||advice?'tight':'matches',label,source:'Google Maps',agencies,minutes,short:!!advice});
  }
  return candidates.sort((a,b)=>Number(a.minutes>q.gap)-Number(b.minutes>q.gap)||Number(a.short)-Number(b.short)||a.minutes-b.minutes)[0]??rejected;
}
