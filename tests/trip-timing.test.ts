import assert from 'node:assert/strict';
import {dayChoices,reviewDay,rescheduleDay} from '../src/data/dayReflow';
import {newTripItem,emptyTripPlan,newTripDay,type TripItem} from '../src/data/tripPlan';
import {initialVisitTime,previewTimes,selectionTime,serviceLabel,suggestedStay,timeFix,timelineFor,visitChoices} from '../src/data/tripTiming';
import {changeProposal} from '../src/data/tripOperations';
import {atlasPlace} from '../src/data/tripCatalog';
import {discoveryNote} from '../src/data/tripDiscovery';
import {placeItem,studioContext,type JourneyDetail} from '../src/data/travelStudio';
import type {VenueTiming} from '../src/data/tripAtlas';
import {byName} from './fixtures/atlas/ui';

const source='https://example.org/hall',date='2027-02-06';
const timing:VenueTiming={checked:Math.floor(Date.now()/1000)-60,
  visit:{source,scope:'参观',low:60,high:120},
  gate:{source,scope:'展厅',closed:['01-01'],periods:[
    {from:'01-01',to:'12-31',open:'09:30',last:'16:20',cutoff:'ticket',close:'16:30'}]}};
const row={...byName('中尊寺'),timing};
const hall=atlasPlace(row,[])!;
const second=atlasPlace(byName('浅草寺'),[])!;
const places=[hall,second];
const item=placeItem(hall);
const plan=emptyTripPlan('行程');
plan.schedule={startDate:date,automaticIds:[],heldIdeaIds:[]};
function stop(title:string,start:string,minutes:number,mode:JourneyDetail['mode']='visit'):TripItem{
  const journey:JourneyDetail={mode,from:'公园',to:'车站',end:'',turn:'t',fare:'',basis:'plan',backup:'',sources:[]};
  return {...newTripItem(title),journey,visitTime:{start,minutes}};
}

assert.equal(suggestedStay(timing),90);
assert.equal(suggestedStay({...timing,checked:1}),undefined);
assert.deepEqual(selectionTime(places),{total:2,known:1,low:60,high:120,pending:1,label:'1 处停留约 1 小时 – 2 小时'});
assert.equal(initialVisitTime(undefined,item,90,timing,date),'09:30');
assert.equal(initialVisitTime(undefined,item,90,timing,'2027-01-01',()=>true),'');
assert.equal(initialVisitTime(undefined,item,90,timing,date,t=>t>='13:00'),'13:00');
assert.equal(initialVisitTime(undefined,item,90,timing,date,t=>t>'15:00'),'');
assert.equal(initialVisitTime(undefined,item,90,undefined,''),'09:00');
const stale=structuredClone(hall);
stale.profile.timing=undefined;
stale.summary='亲手补充的游览提醒';
const refreshed=atlasPlace(row,[stale])!;
assert.equal(refreshed.summary,stale.summary);
assert.equal(refreshed.profile.timing?.checked,timing.checked);
assert.equal(stale.profile.timing,undefined);
assert.equal(atlasPlace(row,[{...stale,point:{...stale.point,openSource:undefined}}])?.profile.timing,undefined);

{
  const snapshot=structuredClone(plan);
  const impact=reviewDay(plan,item,0,'16:25',90);
  const {main,result}=previewTimes(plan.days[0],item,'16:25',90,impact,places,date);
  assert.equal(main?.code,'cutoff');assert.equal(main?.delta,5);
  assert.equal(result.minutes.visit,90);
  const offer=timeFix(plan,item,0,date,'16:25',90,timing,impact,main);
  assert.deepEqual(offer,{start:'15:00',minutes:90});
  assert.equal(timeFix(plan,{...item,timeLocked:true},0,date,'16:25',90,timing,impact,main),undefined);
  assert.equal(timeFix(plan,item,0,'2027-01-01','16:25',90,timing,impact,main),undefined);
  assert.equal(visitChoices([{start:'16:25',minutes:90,shifts:[]}],timing,date).length,0);
  assert.deepEqual(plan,snapshot);
  const note=discoveryNote('timing','东京到岩手有哪些景点？');
  note.studio.userPlaces=places;note.studio.favorites=[hall.key];
  const action={kind:'adjust' as const,day:1,target:hall.name,add:true};
  const draft=changeProposal({...note,projectTripPlan:plan},{...action,start:'16:25'});
  assert.equal(draft.choices?.length,1);
  assert.match(draft.answer,/停止发券/);
  assert.deepEqual(draft.choices?.[0],{...offer,shifts:[]});
  assert.equal(changeProposal({...note,projectTripPlan:plan},action).choices?.[0]?.start,'09:30');
  assert.deepEqual(plan,snapshot);
}

{
  for(const value of ['晚餐','旅馆入住','早餐','办理入住','Check in'])assert.ok(serviceLabel(value));
  for(const value of ['早餐店','晚餐小馆','酒店','午餐附近','入住酒店 秋田','清水寺'])assert.equal(serviceLabel(value),false);
  const dayPlan=emptyTripPlan('餐宿时间');
  dayPlan.days[0].items=[stop('参观','15:00',90)];
  const meal={...stop('晚餐','18:25',60),travelerNote:'最晚 18:00 入席'};
  const hotel={...stop('办理入住','19:30',30),travelerNote:'前台最迟 19:00 入住'};
  const suggestions=(item:TripItem,at:string,minutes=60)=>dayChoices(dayPlan,item,0,at,minutes).map(c=>c.start);
  assert.deepEqual(suggestions(meal,'18:25'),['17:45']);
  assert.deepEqual(suggestions(hotel,'19:30',30),['18:45']);
  assert.deepEqual(suggestions({...meal,title:'早餐',travelerNote:'最晚 08:00 入席'},'08:30'),['07:45']);
  assert.deepEqual(suggestions({...meal,travelerNote:'已取消最晚 18:00 入席'},'18:25'),['18:25']);
  assert.deepEqual(suggestions({...meal,timeLocked:true},'18:25'),[]);
  // No nearby gap. Neither the shared picker nor its fallback may suggest
  // 13:50 for dinner, move the reservation, or leave an impossible transfer.
  dayPlan.days[0].items.push({...stop('火车','16:45',120,'train'),timeLocked:true});
  const blocked=structuredClone(dayPlan);
  assert.deepEqual(suggestions(meal,'18:25'),[]);
  const impact=reviewDay(dayPlan,meal,0,'18:25',60);
  assert.ok(impact.issues.length>0);
  assert.equal(timeFix(dayPlan,meal,0,date,'18:25',60,undefined,impact),undefined);
  assert.deepEqual(dayPlan,blocked);
  dayPlan.days[0].items=[stop('散步','16:00',100)];
  assert.deepEqual(suggestions(meal,'18:25'),['17:50']);
}

{
  const plan=emptyTripPlan('晚饭和住宿');
  const day=plan.days[0],garden=stop('散步','16:00',60);
  const meal={...stop('晚餐','17:15',45),travelerNote:'晚餐最晚 17:30 入座'};
  const hotel={...stop('办理入住','18:20',15),travelerNote:'最晚 18:25 入住'};
  day.items=[garden,meal,hotel];
  const snapshot=structuredClone(plan);
  const check=reviewDay(plan,garden,0,'16:00',115);
  assert.match(check.issues.join(' '),/17:30/);
  assert.match(check.issues.join(' '),/18:25/);
  const preview=previewTimes(day,garden,'16:00',115,check,[],'');
  assert.equal(preview.main?.code,'deadline');
  assert.throws(()=>rescheduleDay(plan,garden,0,'16:00',115,false));
  assert.deepEqual(plan,snapshot);
  const ok=reviewDay(plan,garden,0,'16:00',80);
  assert.equal(ok.issues.length,0);
  const next={...newTripDay(),items:[stop('出发','06:30',10)]};
  const predicted=previewTimes(day,garden,'16:00',80,ok,[],date,next);
  rescheduleDay(plan,garden,0,'16:00',80,false);
  const actual=timelineFor(plan.days[0].items,[],date,next);
  assert.deepEqual(predicted.result.blocks,actual.blocks);
  assert.equal(actual.minutes.hotel,15);
  assert.equal(actual.minutes.meal,45);
  assert.ok(actual.alerts.some(a=>a.code==='overnight'));
}

{
  const walk=stop('站内通道','09:00',12,'walk');
  const train=stop('列车','09:15',35,'train');
  const ledger=timelineFor([walk,train],[]);
  assert.equal(ledger.alerts[0].delta,7);
  assert.equal(ledger.minutes.road,47);
  assert.equal(ledger.minutes.gap,3);
  const withWait=timelineFor([stop('候车','09:03',12),train],[]);
  assert.equal(withWait.minutes.wait,12);
  assert.equal(withWait.alerts.filter(a=>a.code==='connect').length,0);
  const changing=timelineFor([stop('下车','08:00',60,'train'),walk,train],[]);
  assert.equal(changing.alerts.filter(a=>a.code==='connect'&&a.id===train.id).length,1);
  const later=stop('办理入住','18:40',20);
  assert.equal(timelineFor([{...later,body:'建议 18:00 前入住'}],[]).alerts.length,0);
  const flight=stop('夜航','18:00',359,'flight');
  flight.journey!.end='23:59';
  flight.journey!.pendingArrival=true;
  assert.equal(timelineFor([flight],[]).minutes.road,0);
}
{
  const a=structuredClone(hall),b=structuredClone(second);
  a.profile.timing={...timing,access:[{from:a.name,to:'甲站',mode:'walk',minutes:10,source}]};
  b.profile.timing={checked:timing.checked,access:[{from:'甲站',to:b.name,mode:'train',minutes:170,source}]};
  const all=[a,b];
  const one={...placeItem(a),visitTime:{start:'15:00',minutes:90}};
  const two=placeItem(b);
  const first={...newTripDay(),items:[one]},day2=newTripDay();
  const schedule={...plan,days:[first,day2]};
  const note=discoveryNote('timing','东京到岩手有哪些景点？');
  note.studio.userPlaces=all;note.studio.favorites=[a.key,b.key];
  const before=JSON.stringify(schedule);
  const action={kind:'adjust' as const,day:1,target:b.name,add:true,start:'17:00'};
  const draft=changeProposal({...note,projectTripPlan:schedule},action);
  assert.match(draft.answer,/2 小时 30 分.*未计等车和换乘/);
  assert.equal(draft.day,1);
  const impact=reviewDay(schedule,two,0,'17:00',60);
  assert.equal(impact.crossings?.length,1);
  const gap=previewTimes(first,two,'17:00',60,impact,all,date);
  assert.equal(gap.main?.path?.minutes,180);
  assert.equal(gap.crossings?.length,0);
  // A real, user-selected walking leg is counted inside the original slot.
  const walk=reviewDay(schedule,two,0,'17:00',60,true,{arriveWalk:10});
  const nearby=previewTimes(first,two,'17:00',60,walk,places,date);
  assert.equal(nearby.result.minutes.road,10);
  assert.equal(nearby.result.minutes.visit,140);
  assert.equal(nearby.result.minutes.gap,30);
  assert.equal(nearby.crossings?.[0].minutes,10);
  assert.equal(draft.choices?.[0].start,'09:00');
  assert.equal(visitChoices([{start:'17:00',minutes:60,shifts:[]}],b.profile.timing,date,{day:first,item:two,places:all}).length,0);
  const moved=previewTimes(day2,two,'09:00',60,{shifts:[],issues:[]},all,date,undefined,first);
  assert.match(moved.message||'',/住宿地点和次日/);
  assert.equal(moved.result.minutes.road,0);
  const dinner=stop('晚餐','17:45',60),hotel=stop('旅馆入住','18:55',30);
  const tomorrow=(last:TripItem)=>timelineFor([{...two,visitTime:{start:'09:00',minutes:60}}],all,date,undefined,
    {...first,items:[one,dinner,last]});
  const afterDinner=tomorrow(hotel);
  assert.match(afterDinner.alerts[0].text,/移动约 3 小时，未计餐宿绕行。住宿地点和次日出发时间待核/);
  assert.equal(afterDinner.minutes.road,0);
  for(const known of [{...hotel,confirmedBooking:true},{...hotel,title:'河畔旅馆入住'},
    {...hotel,journey:{...hotel.journey!,placeKey:'named'}},stop('夜车','19:00',45,'train')]){
    assert.ok(!tomorrow(known).alerts.some(a=>a.code==='overnight'));
  }
  const answer=studioContext(note,'consult','travel','我选了这两处，来得及吗？');
  assert.match(answer,/180 分钟，未计等车与换乘/);
  assert.doesNotMatch(studioContext(note,'write','research','写个摘要'),/180 分钟/);
  note.studio.favorites=[a.key];
  assert.doesNotMatch(studioContext(note,'consult','travel','来得及吗？'),/180 分钟/);
  assert.equal(JSON.stringify(schedule),before);
}
console.log('PASS timing windows, saved identity, day and chat choices, check-in, dinner, onward, preview and rejected write');
