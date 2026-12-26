import {clean,hasSecret} from './chat/privacy';
import {hashText} from './contentHash';
import type {KnowledgeNote} from './knowledgeNotes';
import {publicImageLink} from './publicImageLink';
import {currentVenues} from './venueUpdate';
import {currentRecommendation,placeService,rideOptions,type RideOption} from './tripBookings';
import {sameTripRequest} from './tripContinuity';
import {publicHours,studioPlaces,travelDay,type StudioPlace,type StudioResult,type StudioTurn} from './travelStudio';

export const checkScopes={explore:'地点',saved:'想去地点',stay:'住宿',food:'餐厅',transport:'班次',flights:'航班时刻'};
export type CheckScope=keyof typeof checkScopes;
export type CheckFocus={scope:CheckScope;keys:string[];stamp:string};
type Fields=Partial<Record<'地址'|'营业时间'|'费用'|'预约'|'出发'|'抵达',string>>;
export type CheckRow={key:string;name:string;area:string;fields:Fields};
export type Finding={key:string;name:string;field:string;before:string;value:string;source:string;record?:string};
export const checkLimit=6;
const safe=(v?:string)=>v&&!hasSecret(v)&&!/@|https?:|(?:\d[- ]?){7}|订单号|护照|身份证|联系人/iu.test(v)?clean(v).replace(/\s+/g,' ').trim().slice(0,100):'';
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function venueChecks(places:StudioPlace[],scope:CheckScope){
  return places.flatMap(p=>{
    if(!safe(p.name)||!p.key||p.key.length>500||p.point.personalPin||p.added&&!p.added.lookup||
       (scope==='stay'||scope==='food')&&placeService(p)!==scope)return [];
    const {profile}=p;
    const area=[...new Set([p.local,p.region].map(safe))].filter(s=>s&&s!==safe(p.name)).join(' · ');
    return [{key:p.key,name:safe(p.name),area,fields:{营业时间:safe(publicHours(profile)),费用:safe(profile.fee),预约:safe(profile.booking),地址:safe(profile.address)}}];
  });
}
export function rideChecks(options:RideOption[],start?:string):CheckRow[]{
  return options.flatMap(({result,index,day,leg})=>{
    const [dep,arr,,title,from,to,,,,,fare]=leg;
    if(!safe(from)||!safe(to))return [];
    return [{key:result.requestId+':'+index,name:safe(title)||safe(from)+' → '+safe(to),
      area:[travelDay(start,day),safe(from),safe(to)].filter(Boolean).join(' · '),fields:{出发:dep,抵达:arr,费用:safe(fare)}}];
  });
}
// Fare quotes may apply to different parties, cabins or paired legs. Only
// compare timetables for the same numbered flight, route and date.
export function flightChecks(result:StudioResult):CheckRow[]{
  const {flightCards,flights}=result.shape;
  const rows=flightCards?.length?flightCards.flatMap(card=>card.offers.map(o=>[o.airline,o.flightNumber,card.from,card.to,card.date,o.departure,o.arrival])):flights;
  return rows.flatMap(([airline,code,from,to,date,dep,arr],i)=>{
    if(!safe(code)||!safe(from)||!safe(to)||!date||!/^\d{4}-\d\d-\d\d$/.test(date)||!dep||!arr||!clock.test(dep)||!clock.test(arr))return [];
    return [{key:result.requestId+':flight:'+i,name:[safe(airline),safe(code)].filter(Boolean).join(' '),
      area:[date,safe(from),safe(to)].join(' · '),fields:{出发:dep,抵达:arr}}];
  });
}
export function checkFocus(scope:CheckScope,rows:CheckRow[]):CheckFocus{
  const take=rows.slice(0,checkLimit);
  return {scope,keys:take.map(r=>r.key),stamp:hashText(JSON.stringify([scope,take]))};
}
// Both processes re-resolve the current notebook. The renderer can identify
// rows, never supply their text, evidence, local files or any booking details.
export function checkedRows(note:KnowledgeNote,focus:CheckFocus){
  const s=note.studio!,plan=note.projectTripPlan,{scope,keys}=focus;
  const valid=keys.length>0&&keys.length<=checkLimit&&new Set(keys).size===keys.length;
  if(!valid)throw Error('请选择要核对的项目。');
  const list=scope==='transport'?s.turns.flatMap(t=>rideChecks(rideOptions(s,plan,t),plan?.schedule?.startDate)):
    scope==='flights'?s.turns.flatMap(t=>t.result&&t.result.noteId===note.id&&t.result.requestId===t.id&&currentRecommendation(s,t)&&sameTripRequest(s,t)?flightChecks(t.result):[]):
    venueChecks(currentVenues(plan,studioPlaces(s),s.favorites).filter(p=>keys.includes(p.key)&&
      (scope!=='saved'||s.favorites.includes(p.key))),scope);
  const rows=keys.flatMap(k=>list.filter(row=>row.key===k));
  if(rows.length!==keys.length||checkFocus(scope,rows).stamp!==focus.stamp)throw Error('要核对的内容已变化，请按当前列表重试。');
  return rows;
}
export function checkContext(note:KnowledgeNote,focus:CheckFocus){
  return checkedRows(note,focus).map(({name,area,fields},i)=>JSON.stringify([i+1,name,area,fields])).join('\n');
}
export function turnFocus(t?:StudioTurn){
  return t?.operation?.kind==='facts'&&t.operation.placeOnly?t.operation.focus:undefined;
}
const normalize=(s:string)=>s.normalize('NFKC').replace(/[\s。]/gu,'').replace(/[~～—–至]/gu,'-');
export const findingStatus=(f:Finding)=>!f.value?'pending':!f.before?'new':normalize(f.before)===normalize(f.value)?'same':'different';
// A repeat can agree with the last check and still differ from the saved itinerary.
export const differsFromRecord=(f:Finding)=>f.record!==undefined&&!!f.value&&normalize(f.record)!==normalize(f.value);
export function primaryFinding(rows:Finding[]){
  return rows.find(f=>findingStatus(f)==='different')??rows.find(f=>findingStatus(f)==='new')??rows.find(differsFromRecord);
}
export function findingSource(turn:StudioTurn,f:Finding){
  const sources=f.source&&turn.result?.shape.sources.filter(s=>s[0]===f.source);
  return sources&&sources.length===1&&publicImageLink(sources[0][2])?sources[0]:undefined;
}
export function findingLead(rows:Finding[]){
  const first=primaryFinding(rows);
  if(!first)return '';
  const label=first.name+' · '+first.field+' ';
  if(findingStatus(first)==='same')return label+first.value+'（原记录'+(first.record?' '+first.record:'为空')+'）';
  return label+(first.before?first.before+' → ':'')+first.value;
}
// A time check must never change which recommendation is submitted by
// either the chat or the booking card. Preserve the original time contract.
export function rideDifference(note:KnowledgeNote,v:RideOption){
  const key=v.result.requestId+':'+v.index;
  const t=note.studio&&[...note.studio.turns].reverse().find(t=>t.findings&&t.result&&!t.dismissed&&!t.error&&!t.stopped&&
    t.result.requestId===t.id&&t.result.noteId===note.id&&sameTripRequest(note.studio!,t)&&t.basedOnPlan===(note.projectTripPlan?.revision??0)&&
    turnFocus(t)?.scope==='transport'&&turnFocus(t)?.keys.includes(key));
  const values=t?.findings?.filter(f=>f.key===key&&!!f.value&&normalize(f.value)!==normalize(f.record??f.before));
  return values?.map(f=>f.field+' '+f.value).join(' · ');
}
export function findingSummary(facts:Finding[]){
  const count=(key:ReturnType<typeof findingStatus>)=>facts.filter(f=>findingStatus(f)===key).length;
  const pending=count('pending'),added=count('new'),changed=count('different'),same=count('same');
  const repeated=facts.every(f=>findingStatus(f)!=='same'||f.record!==undefined);
  return [changed&&changed+' 项有差异',added&&'补充 '+added+' 项',same&&same+(repeated?' 项与上次一致':' 项一致'),pending&&pending+' 项待核实'].filter(Boolean).join(' · ')||'待核实';
}

// The source must survive the existing receipt reader. An unstructured reply,
// conflicting rows, guesses and missing sources remain explicitly unresolved.
export function tripFindings(note:KnowledgeNote,turn:StudioTurn,result:StudioResult):Finding[]{
  const focus=turnFocus(turn);
  if(!focus||result.requestId!==turn.id||result.noteId!==note.id)throw Error('核对结果与这次请求不符。');
  const rows=checkedRows(note,focus);
  let data:unknown;
  if(!result.unstructured&&result.raw?.length<65536){
    try{data=JSON.parse(result.raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')).facts}catch{/* No structured comparisons. */}
  }
  const facts:unknown[]=Array.isArray(data)&&data.length<=64?data:[];
  const previous=note.studio!.turns.slice(0,note.studio!.turns.indexOf(turn)).reverse().filter(t=>
    t.result&&!t.stopped&&!t.error&&!t.dismissed&&sameTripRequest(note.studio!,t)&&t.basedOnPlan===turn.basedOnPlan&&turnFocus(t)?.stamp===focus.stamp);
  return rows.flatMap(({key,name,fields},i)=>Object.entries(fields).map(([field,base])=>{
    const last=previous.map(t=>t.findings?.find(f=>f.key===key&&f.field===field&&f.value)).find(Boolean);
    const before=last?.value||base||'';
    const pending={key,name,field,before,value:'',source:'',...last&&{record:base||''}};
    const matches=facts.filter(f=>Array.isArray(f)&&f[0]===i+1&&f[1]===field);
    const row=matches[0];
    if(matches.length!==1||!Array.isArray(row)||row.length!==4||typeof row[2]!=='string'||typeof row[3]!=='string')return pending;
    const value=safe(row[2]);
    if(!value||value!==row[2].trim()||/待核|未知|待确认|不确定|估算|参考|可能|未查|不详|无法|^[-—?？]+$|^(?:null|unknown|n\/a)$/iu.test(value)||
      (field==='出发'||field==='抵达')&&!clock.test(value))return pending;
    const sources=result.shape.sources.filter(([id])=>!!id&&id===row[3]);
    if(sources.length!==1||!publicImageLink(sources[0][2]))return pending;
    return {...pending,value,source:row[3]};
  }));
}
