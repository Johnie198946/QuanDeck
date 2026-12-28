import type {KnowledgeNote} from './knowledgeNotes';
import {hasSecret} from './chat/privacy';
import {currentOperation,optionRequest} from './tripOperations';
import {fixedReason,reviewDay} from './dayReflow';
import {boardingMargin,reviseRide,scheduleEntry} from './studioSchedule';
import {captureVisitAdvice} from './visitAdvice';
import {clockMinutes,travelDay} from './travelTime';
import {timelineFor} from './tripTiming';
import {visitDetour} from './visitLinks';
import {newRide,newTripItem,type TripItem} from './tripPlan';
import {placeItem,studioPlaces,type JourneyMode,type StudioTurn} from './travelStudio';

// #row refers to the original order on one day. There is no delete, price,
// booking, identifier, permission, URL or wholesale day replacement field.
type Ride=Exclude<JourneyMode,'visit'|'flight'>;
type DayEdit={row?:number;start:string;end:string;visit?:string;ride?:[Ride,string,string]};
export type DayAlternative={title:string;day:number;changes:DayEdit[]};
const record=(x:unknown,keys:string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k));
const label=(x:unknown):x is string=>typeof x==='string'&&!!x.trim()&&x.length<=180&&!hasSecret(x)&&!/[\n\r]|https?:\/\//iu.test(x);
function validEdit(c:unknown):c is DayEdit{
  if(!record(c,['row','start','end','visit','ride'])||typeof c.start!=='string'||typeof c.end!=='string'||
    !(clockMinutes(c.start)<clockMinutes(c.end)))return false;
  if(c.row!==undefined&&(typeof c.row!=='number'||!Number.isSafeInteger(c.row)||c.row<1))return false;
  if(c.ride!==undefined)return c.visit===undefined&&Array.isArray(c.ride)&&c.ride.length===3&&
    ['car','walk','bike','bus','train','boat'].includes(c.ride[0])&&label(c.ride[1])&&label(c.ride[2])&&c.ride[1]!==c.ride[2];
  return c.row!==undefined?c.visit===undefined:label(c.visit);
}
export function readAlternatives(value:unknown):DayAlternative[]{
  if(!Array.isArray(value)||value.length>4)return [];
  return value.filter((option):option is DayAlternative=>record(option,['title','day','changes'])&&
    label(option.title)&&typeof option.day==='number'&&Number.isInteger(option.day)&&option.day>0&&option.day<=99&&
    Array.isArray(option.changes)&&option.changes.length>0&&option.changes.length<=16&&option.changes.every(validEdit));
}

function newVisit(note:KnowledgeNote,name:string,turn:StudioTurn):TripItem{
  const equal=(text?:string)=>text?.trim().normalize('NFKC').toLowerCase()===name.trim().normalize('NFKC').toLowerCase();
  const found=studioPlaces(note.studio!).filter(p=>equal(p.name)||equal(p.local));
  if(found.length>1)throw Error('有多处同名地点「'+name+'」，请先在探索中选定分店。');
  if(found.length)return placeItem(found[0]);
  const point={label:name};
  return {...newTripItem(name),reviewAddress:true,map:{from:point,stops:[point],mode:'walking'},
    journey:{mode:'visit',from:'',to:name,fare:'',turn:turn.id,end:'',backup:'',basis:'plan',sources:[]}} satisfies TripItem;
}

// Run the exact same projection when opening the preview and inside the
// single revision-checked plan write. Never accept an edited day from the UI.
export function previewAlternative(note:KnowledgeNote,id:string,index:number){
  const plan=note.projectTripPlan,s=note.studio,turn=s?.turns.find(t=>t.id===id);
  const op=turn?.operation,result=turn?.result;
  if(!plan||!s||s.kind!=='travel'||!turn||!op||!['review','option','transport','facts'].includes(op.kind)||
    !currentOperation(note,turn)||turn.stopped||turn.error||turn.dismissed||turn.workspace||turn.work||turn.bookingFor||
    turn.mode!=='consult'||result?.mode!=='consult'||result.noteId!==note.id||result.requestId!==id)
    throw Error('行程或旅行条件已变化，请按当前行程重新核对。');
  if(op.kind==='option'){
    const source=s.turns.find(t=>t.id===op.source);
    if(!source||!optionRequest(note,source,op.index))throw Error('所选方案已变化，请重新选择。');
  }
  const choice=result.alternatives?.[index];
  if(!choice||!readAlternatives([choice]).length||op.day!==undefined&&choice.day!==op.day)
    throw Error('方案的日期或时段不完整，请重新核对。');
  const day=choice.day-1,original=plan.days[day];
  if(!original)throw Error('方案日期不在本次行程内。');
  const target=structuredClone(original),restoreAdvice=captureVisitAdvice(target);
  const next={...plan,days:plan.days.map((d,i)=>i===day?target:d)};
  const used=new Set<string>(),warnings=new Set<string>();
  const changes=choice.changes.flatMap(edit=>{
    const before=edit.row?original.items[edit.row-1]:undefined;
    if(edit.row&&!before)throw Error('这一天没有第 '+edit.row+' 项安排。');
    if(before){
      if(used.has(before.id))throw Error('同一安排有多处修改，请重新核对。');
      used.add(before.id);
      if(fixedReason(before)||before.routeAtlas)throw Error('「'+before.title+'」'+(fixedReason(before)||'已有确认路线')+'，不能改动。');
    }
    const item=before?structuredClone(before):edit.ride?newRide():newVisit(note,edit.visit!,turn);
    const duration=clockMinutes(edit.end)-clockMinutes(edit.start);
    if(edit.ride){
      const [mode,from,to]=edit.ride;
      if(!item.journey||item.journey.mode==='visit'||before&&(item.journey.customDetail||item.journey.customTitle||
        item.journey.personalFare||item.journey.bookingOption!=null))throw Error('这条安排不能直接改为另一段交通，请在行程里核对。');
      item.title='';
      reviseRide(item,mode,from,to);
      item.body='建议时段，路线、班次与费用待核。';
      item.journey.turn=turn.id;
    }
    if(before&&!edit.ride&&before.visitTime?.start===edit.start&&before.visitTime.minutes===duration)return [];
    if(edit.ride||before&&(/\d{1,2}[:：]\d{2}/.test(item.body)||item.journey&&item.journey.mode!=='visit'))item.reviewTime=true;
    return [{before,item,start:edit.start,duration}];
  });
  if(!changes.length)throw Error('当前行程已经是这个安排。');
  // Temporarily take the affected rows out together so swaps are checked
  // against the proposed end state, never against half an update.
  const touched=new Set(changes.flatMap(c=>c.before?[c.before.id]:[]));
  target.items=target.items.filter(t=>!touched.has(t.id));
  for(const {before,item,start,duration} of changes){
    if(!before&&item.journey?.mode==='visit'&&[...original.items,...target.items].some(t=>t.title===item.title||
      item.journey?.placeKey&&t.journey?.mode==='visit'&&t.journey.placeKey===item.journey.placeKey))
      throw Error('「'+item.title+'」当天已有安排，请核对是否需要重复。');
    if(before)target.items.push(before);
    scheduleEntry(next,item,day,start,duration);
  }
  for(const {before,item,start,duration} of changes){
    const background={...target,items:target.items.filter(t=>t.id!==item.id).concat(before?[before]:[])};
    const review=reviewDay({...next,days:next.days.map(d=>d===target?background:d)},item,day,start,duration,false);
    if(review.issues.length)throw Error(review.issues[0]);
    if(review.shifts.length)warnings.add('部分交通间隔短于建议时间，请核对后再确认。');
    for(const text of review.notes)if(!text.startsWith('路线、日历'))warnings.add(text);
  }
  for(const [i,row] of target.items.entries()){
    const prior=target.items[i-1];
    const detour=visitDetour(prior,row,target.items[i+1]);
    if(detour&&changes.some(c=>[prior?.id,row.id,target.items[i+1]?.id].includes(c.item.id)))warnings.add(detour);
    if(!row.visitTime||!prior?.visitTime||!fixedReason(row))continue;
    const gap=clockMinutes(row.visitTime.start)-clockMinutes(prior.visitTime.start)-prior.visitTime.minutes;
    if(gap<boardingMargin(prior,row)&&changes.some(c=>c.item.id===prior.id))throw Error('「'+row.title+'」前没有留够换乘时间。');
  }
  restoreAdvice();
  const changed=new Map(changes.map(c=>[c.item.id,c.before]));
  const summary=timelineFor(target.items,studioPlaces(s),travelDay(next.schedule?.startDate,day),next.days[day+1],next.days[day-1]);
  for(const alert of summary.alerts){
    if(!changed.has(alert.id)&&!(alert.from&&changed.has(alert.from)))continue;
    if(alert.level==='late'||['access','notice','overnight','departure','short'].includes(alert.code))warnings.add(alert.text);
  }
  const lines=target.items.filter(t=>changed.has(t.id)).map(after=>({before:changed.get(after.id),after}));
  const kept=target.items.filter(t=>!changed.has(t.id));
  // A concurrently returned place recommendation can change the resolved
  // branch without a plan edit. New row IDs are random, compare the actual
  // proposed changes and resolved places, not ephemeral preview IDs.
  const binding=JSON.stringify([choice,[...warnings],lines.map(({before,after})=>[before?.id,after.title,after.journey?.placeKey,
    after.journey?.from,after.journey?.to,after.map?.from])]);
  return {day,target,lines,kept,warnings:[...warnings],title:choice.title,binding};
}
