import {railStationQuery,validTrainStop} from '../../desktop/app/rail-stop-name.mjs';
import {importantDeparture} from '../../desktop/app/travel-timing.mjs';
import type {MapBridge} from '../integration/mapBridge';
import {hasSecret} from './chat/privacy';
import {type JourneyReply,type JourneyQuery,readJourneyPlans} from './noteTimetable';
import {clockLabel,clockMinutes,travelDay,pendingArrival} from './travelTime';
import {dateInZone,timeInZone,instant} from './timeline';
import {boardingWindow} from './studioSchedule';
import type {TripItem,TripPlan} from './tripPlan';

export interface ServiceRequest {
  id:string;key:string;day:string;from:string;to:string;zone:string;departure:string;start:string;after:string;
  kind:'bullet'|'express'|'skyliner'|'regular';mode:'train'|'bus'|'boat';end:string;limit?:number;
}
type Agency={name:string;url?:string};
export type ServiceCheck={
  status:'matches'|'different'|'tight'|'unknown'|'access'|'window';label:string;
  source?:'Google Maps'|'运营方';agencies?:Agency[];url?:string;
};
export type ServiceHost=Pick<MapBridge,'googleMapsStatus'|'noteRouteChoices'|'laterTrains'>;
const dayMs=86_400_000;
const station=/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ぁ-ヶ々ー・]{1,25}(?:站|駅|港|码头|碼頭|バス停|バスセンター|バスターミナル)$/u;
const safeStop=(s:string)=>typeof s==='string'&&s.length<=38&&
  !/酒店|病院|医院|住处|我家|家里|住所|公司|自宅|办公|朋友|附近|私密|客户|小区|家庭|电话|民宿|出发|临时|联系|地址|待定|\d{4}/.test(s)&&
  (station.test(s)||validTrainStop(s)||/^[A-Za-zÀ-ž' .-]{2,33} (?:Station|Terminal|Pier)$/i.test(s))&&!hasSecret(s);
const sameStop=(label:string|undefined,expected:string)=>{
  if(!label||typeof label!=='string')return false;
  const key=(s:string)=>railStationQuery(s)?.key||
    (/^[一-鿿々ヶぁ-んァ-ヶー]{1,22}$/u.test(s)&&railStationQuery(s+'駅')?.key)||
    s.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  return key(label)===key(expected);
};
// Resolve only unambiguous regional clocks. Never use the computer's time
// zone, infer a date from a holiday or send destination prose to a map.
export function serviceZone(area:string){
  const zones=[
    [/日本|东京|東京|大阪|京都|岐阜|札幌|北海道|福冈|九州|名古屋|冲绳|广岛|神户|横滨|Japan\b/i,'Asia/Tokyo'],
    [/香港|Hong Kong/i,'Asia/Hong_Kong'],[/中国内地|中国大陆|北京|上海|广州|深圳/,'Asia/Shanghai'],
    [/台湾|台灣|臺灣|台北|臺北/,'Asia/Taipei'],[/韩国|首尔|釜山/,'Asia/Seoul'],
    [/新加坡|Singapore/i,'Asia/Singapore'],[/泰国|曼谷/,'Asia/Bangkok'],
    [/英国|伦敦/,'Europe/London'],[/法国|巴黎/,'Europe/Paris'],[/德国|柏林/,'Europe/Berlin'],
    [/意大利|罗马/,'Europe/Rome'],[/瑞士|苏黎世/,'Europe/Zurich'],
  ] as const;
  const matches=zones.filter(([re])=>re.test(area));
  return matches.length===1?matches[0][1]:'';
}
export function localTripOnly(text:string){
  return /(?:只用|仅用|限用|仅限|只查|只在|仅在|限于).{0,6}(?:本地|离线|项目内|本机|知识库)|(?:不|别|禁止|不要|不用|无需|不允许|避免).{0,5}(?:联网|上网|在线|查班次|查时刻|外部|访问网络|调.{0,3}地图|google|谷歌)|离线模式|offline only/i.test(text);
}

function stationRequest(item:TripItem,prev:TripItem|undefined,next:TripItem|undefined,day:string,zone:string):ServiceRequest|undefined{
  const j=item.journey,t=item.visitTime;
  if(!j||!t||!zone||!day||!['train','bus','boat'].includes(j.mode)||item.flight||item.reviewAddress||
    item.map?.from?.personalPin||item.map?.to?.personalPin||item.map?.stops?.some(p=>p.personalPin)||
    !safeStop(j.from)||!safeStop(j.to)||sameStop(j.from,j.to))return;
  const from=j.from,to=j.to,start=t.start,at=clockMinutes(start),end=clockLabel(at+t.minutes);
  if(!Number.isFinite(at)||!Number.isInteger(t.minutes)||t.minutes<=0||at+t.minutes>=1440)return;
  const mode=j.mode as ServiceRequest['mode'];
  const kind=mode!=='train'?'regular':/skyliner|天际线|スカイライナー/i.test(item.title)?'skyliner':
    /新[幹干][線线]|shinkansen/i.test(item.title)?'bullet':/特急/.test(item.title)?'express':'regular';
  const fixed=item.confirmedBooking||item.timeLocked||j.chosenService||j.basis==='dated'||/已买票|已预订|已购票|已出票|不可改签/.test(item.title+item.body);
  let after=start;
  if(prev?.visitTime&&!pendingArrival(prev)&&!fixed){
    const rule=boardingWindow(prev,item);
    const ready=clockMinutes(prev.visitTime.start)+prev.visitTime.minutes;
    if(ready+rule.goal>at){
      if(ready+rule.goal>=1440)return;
      after=clockLabel(ready+rule.goal);
    }
  }
  const limit=next?.visitTime?clockMinutes(next.visitTime.start)-boardingWindow(item,next).minimum:undefined;
  let departure;
  try{departure=instant(after,day,zone).replace('.000Z','Z')}catch{return}
  if(timeInZone(Date.parse(departure),zone)!==after)return;
  const key=JSON.stringify([day,from,to,zone,mode,kind,start,after,end,limit]);
  return {id:item.id,key,day,from,to,zone,mode,kind,start,after,end,limit,departure};
}

export function plannedServices(plan:TripPlan|undefined,area:string){
  const start=plan?.schedule?.startDate;
  if(!plan||!start||!/^20\d\d-\d\d-\d\d$/.test(start)||travelDay(start,0)!==start)return [];
  const zone=serviceZone(area);
  if(!zone)return [];
  return plan.days.flatMap((d,i)=>{
    const day=travelDay(start,i);
    return d.items.flatMap((item,k)=>stationRequest(item,d.items[k-1],d.items[k+1],day,zone)??[]);
  });
}

const href=(s?:string)=>{
  if(!s||s.length>500)return;
  try{const url=new URL(s);if(url.protocol==='https:'&&!url.username&&!url.password)return url.href}catch{}
};
function checkTimes(q:ServiceRequest,dep:string,arr:string,line:string,source:ServiceCheck['source'],reference=false):ServiceCheck{
  const late=q.limit!=null&&clockMinutes(arr)>q.limit;
  const same=dep===q.start&&arr===q.end;
  const label=[line,dep+'–'+arr,late?'赶不上下一项':reference?'常规时刻，出行日待核':same?'与计划相符':'与计划不同，先核对车次'].filter(Boolean).join(' · ');
  return {label,status:late?'tight':same&&!reference?'matches':'different',source};
}
export function checkGoogleTimetable(q:ServiceRequest,reply:JourneyReply):ServiceCheck|undefined{
  if(reply.source!=='Google Maps'||reply.roadReference||!Array.isArray(reply.routes)||
     [reply.geocodingResults?.origin,reply.geocodingResults?.destination].some(r=>r?.partialMatch||r?.geocoderStatus?.code))return;
  const options:ServiceCheck[]=[];
  for(const route of reply.routes.slice(0,5)){
    const steps=route.legs?.flatMap(l=>l.steps??[])??[];
    if(steps.some(s=>s.travelMode==='TRANSIT'&&!s.transitDetails))continue;
    const info=steps.flatMap(s=>s.transitDetails??[]);
    // A multi-ride suggestion is not evidence for the direct service.
    // Keep transfers separate in the plan and verify each actual pair.
    if(info.length!==1)continue;
    const line=info[0].transitLine,vehicle=line?.vehicle?.type??'';
    if(q.mode==='train'?!/RAIL|TRAIN|SUBWAY|METRO|TRAM/.test(vehicle):q.mode==='bus'?!/BUS|COACH/.test(vehicle):vehicle!=='FERRY')continue;
    const title=[line?.name,line?.nameShort].filter(Boolean).join(' ');
    if(q.kind==='bullet'&&!/新[幹干][線线]|shinkansen/i.test(title)||
       q.kind==='express'&&!/特急|limited express/i.test(title)||
       q.kind==='skyliner'&&!/skyliner|天际线|スカイライナー/i.test(title))continue;
    const [ride]=readJourneyPlans({routes:[route]})[0].rides;
    if(!ride?.start?.timestamp||!ride.end?.timestamp||ride.end.timestamp<=ride.start.timestamp||
       !sameStop(ride.board,q.from)||!sameStop(ride.alight,q.to))continue;
    const after=ride.start.timestamp,before=ride.end.timestamp;
    if(dateInZone(after,q.zone)!==q.day||dateInZone(before,q.zone)!==q.day||
       after<Date.parse(q.departure)||after>Date.parse(q.departure)+180*60000)continue;
    const dep=timeInZone(after,q.zone),arr=timeInZone(before,q.zone);
    if(arr<=dep)continue;
    const agencies=(line?.agencies??[]).flatMap(a=>a?.name?[{name:a.name.slice(0,80),url:href(a.uri)}]:[]);
    options.push({...checkTimes(q,dep,arr,ride.line.slice(0,64),'Google Maps'),agencies});
  }
  return options.find(o=>o.status==='matches')??options.find(o=>o.status!=='tight')??options[0];
}

export const noTimetable:ServiceCheck={status:'unknown',label:'班次待核'};
export async function checkService(q:ServiceRequest,host:ServiceHost,access:boolean,
  now=Date.now(),active=()=>true):Promise<ServiceCheck>{
  const offset=(Date.parse(q.departure)-now)/dayMs;
  if(!Number.isFinite(offset)||offset< -7||offset>100)return {status:'window',label:'日期在查班次的范围外'};
  let denied=false;
  if(access&&host.noteRouteChoices&&active()){
    const request:JourneyQuery={from:{label:q.from},to:{label:q.to},mode:'transit',googleOnly:true,departure:q.departure,
      ...q.mode!=='boat'&&{transitMode:q.mode==='train'?'RAIL':'BUS'}};
    try{
      const reply=await host.noteRouteChoices(request);
      const checked=checkGoogleTimetable(q,reply);
      if(checked)return checked;
      denied=/403|PERMISSION_DENIED|未授权|未启用|拒绝|受限/.test(reply.issue??'');
    }catch(error){denied=/403|PERMISSION_DENIED|未授权|未启用|拒绝|受限/.test(String(error))}
  }
  if(active()&&host.laterTrains&&q.zone==='Asia/Tokyo'&&q.mode==='train'&&validTrainStop(q.from)&&validTrainStop(q.to)){
    try{
      const services=await host.laterTrains({from:q.from,to:q.to,day:q.day,after:q.after,kind:q.kind,operatorOnly:true});
      const service=services.find(row=>row.operator&&!row.change&&row.dep>=q.after&&row.arr>row.dep&&
        Number.isFinite(clockMinutes(row.dep))&&Number.isFinite(clockMinutes(row.arr))&&
        clockMinutes(row.dep)-clockMinutes(q.after)<=180&&clockMinutes(row.arr)<1440&&
        /^https:\/\/(?:timetables\.jreast\.co\.jp|www\.keisei\.co\.jp)\//.test(row.url)&&href(row.url));
      if(service)return {...checkTimes(q,service.dep,service.arr,service.train||service.line||'列车','运营方',
        !service.timetable?.includes(q.day)),url:service.url};
    }catch{/* A missing operator table leaves the original plan untouched. */}
  }
  return denied?{status:'access',label:'班次待核，请检查 Google Routes API 权限'}:noTimetable;
}

export function boardingAdvice(item:TripItem,previous?:TripItem){
  const j=item.journey,at=item.visitTime;
  if(!j||!at||/同车直通|无需换车|无需下车|直通运转/.test(item.body)||
     !importantDeparture(j.mode,item.title,item.body,!!(item.timeLocked||item.confirmedBooking||j.chosenService),
       previous&&{mode:previous.journey?.mode||'visit',title:previous.title}))return;
  const when=(n:number)=>n>=0?clockLabel(n):'前一日 '+clockLabel(n+1440);
  const dep=clockMinutes(at.start);
  if(!Number.isFinite(dep))return;
  return '建议 '+when(dep-30)+' 到'+(j.from||'站')+'，最迟 '+when(dep-15)+'。';
}
