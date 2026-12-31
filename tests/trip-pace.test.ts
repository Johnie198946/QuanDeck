import assert from 'node:assert/strict';
import {emptyTripPlan,newTripDay} from '../src/data/tripPlan';
import {placeItem} from '../src/data/travelStudio';
import {atlasPlace} from '../src/data/tripCatalog';
import {assessTrip,nearbyOrder,paceHint} from '../src/data/tripPace';
import {cityOrder} from '../src/data/tripCityBlocks';
import {outlineDayText,outlineVisits,suggestedDay} from '../src/data/tripVisitWindows';
import {clockMinutes} from '../src/data/travelTime';
import {byName} from './fixtures/atlas/ui';

const seed=atlasPlace(byName('浅草寺'),[])!;
const places=[0,0.018,0.002,0.019,0.022,0.028].map((offset,i)=>({
  ...structuredClone(seed),key:'place'+i,name:'庭园'+(i+1),local:'示例'+(i+1),turn:'t',
  profile:{...seed.profile,timing:undefined},point:{...seed.point,lat:35.4,lon:139.5+offset}
}));
const keys=places.map(p=>p.key);
const all={favorites:keys};
const frozen=structuredClone(places);
const order=nearbyOrder(places);
assert.equal(order?.timed,false);
assert.equal(order?.shorter,true);
assert.deepEqual(order?.order,[0,2,1,3,4,5]);
assert.match(paceHint(places),/p1 → p3 → p2/);
assert.doesNotMatch(paceHint(places),/35\.4|139\.5/);
assert.equal(nearbyOrder([]),undefined);
assert.match(assessTrip(undefined,places,all,1).selection,/会有点赶/);
assert.deepEqual(assessTrip(undefined,places,all,2).days,[]);
assert.deepEqual(frozen,places);
{
  const trip={destination:'日本',when:'春天',days:6,companions:'同行'};
  const visits=['京都','大阪','京都','大阪','大阪'].map((region,i)=>({...places[i],region}));
  for(const input of ['从香港往返大阪','落地 KIX','香港飞到大阪','关西国际机场落地']){
    const {blocks,offset}=cityOrder(trip,visits,undefined,[input],'京都');
    assert.equal(blocks?.arrival,'大阪',input);
    assert.deepEqual(blocks?.cities.map(p=>p.ids),[['p2','p4','p5'],['p1','p3']]);
    assert.equal(offset,2);
    assert.doesNotMatch(JSON.stringify(blocks),/香港|35\.4|139\.5|庭园/);
  }
  assert.equal(cityOrder(trip,visits,undefined,['「落地大阪」是举例','回程飞到上海']).blocks?.arrival,undefined);
  assert.equal(cityOrder(trip,visits,undefined,['先飞到大阪','改成飞到东京']).blocks?.arrival,'东京');
}

// A city label or a partial matrix isn't sufficient to route across
// regions. Keep small local clusters, with no implicit travel duration.
{
  const regional=structuredClone(places);
  regional[1].region='另一市';
  assert.equal(nearbyOrder(regional),undefined);
  assert.doesNotMatch(paceHint(regional),/可参考顺序/);
  regional[1].region=places[0].region;
  regional[1].point.lon+=1;
  assert.equal(nearbyOrder(regional),undefined);
  assert.equal(nearbyOrder(places.map(p=>({...p,region:''}))),undefined);
}
{
  const transfer=emptyTripPlan('跨城日');
  const ride=placeItem(places[0]);
  ride.title='区域线';
  ride.category='transport';
  Object.assign(ride.journey!,{mode:'train',from:'东港',to:'西城'});
  ride.visitTime={start:'08:00',minutes:270};
  ride.confirmedBooking=true;
  transfer.days[0].items=[ride];
  const snapshot=structuredClone(transfer);
  const notice=assessTrip(transfer,places,all).days[0].notice!;
  assert.equal(notice.issue,'route');
  assert.match(notice.reason,/东港 → 西城.*4 小时 30 分/);
  assert.equal(notice.action,undefined);
  assert.deepEqual(transfer,snapshot);
  ride.visitTime.minutes=75;
  assert.equal(assessTrip(transfer,places,all).days[0].notice,undefined);
}

const plan=emptyTripPlan('一天慢慢走');
plan.days.push(newTripDay(''));
const first=plan.days[0];
first.items=places.map((p,i)=>({...placeItem(p),visitTime:{start:String(i+9).padStart(2,'0')+':00',minutes:45}}));
first.items[3].timeLocked=true;
plan.schedule={priorityIds:[first.items[1].id],heldIdeaIds:[],automaticIds:[]};
const before=structuredClone(plan);
const read=()=>assessTrip(plan,places,all,2);
const result=read();
assert.equal(result.first,0);
assert.deepEqual(new Set(result.days[0].main),new Set([first.items[1].id,first.items[3].id]));
const offer=result.days[0].notice!;
assert.equal(offer.issue,'crowded');
assert.equal(offer.action?.to,1);
assert.equal(offer.action?.id,first.items[5].id);
assert.equal(offer.action?.start,first.items[5].visitTime?.start);
assert.deepEqual(plan,before);
plan.days[1].items=[{...placeItem(places[2]),timeLocked:true,visitTime:{start:'09:00',minutes:60}}];
assert.equal(read().days[0].notice?.action?.to,undefined);
first.items[5].travelerNote='这次一定要去';
assert.notEqual(read().days[0].notice?.action?.id,first.items[5].id);
for(const item of first.items)item.confirmedBooking=true;
assert.equal(read().days[0].notice?.action,undefined);
assert.equal(read().days[0].main.length,2);

// Removing a transit node can break a connection even on an uncrowded day.
// An obsolete undo snapshot must not show that alert on a newer revision.
const two=emptyTripPlan('换乘');
two.days[0].items=outlineVisits(places.slice(0,2));
const previous=structuredClone(two.days);
const moving=placeItem(places[2]);
moving.category='transport';moving.journey!.mode='bus';moving.title='接驳巴士';
previous[0].items.splice(1,0,moving);
const edited={...all,lastAdjustment:{days:previous,revision:two.revision}};
const removed=assessTrip(two,places,edited).days[0].notice!;
assert.equal(removed.issue,'removed');
assert.equal(removed.action,undefined);
two.revision++;
assert.notEqual(assessTrip(two,places,edited).days[0].notice?.issue,'removed');

const stops=places.slice(0,3),outline={label:'旧路线',places:stops};
{
  const stop={...stops[0],summary:'停留约 1 小时 30 分钟',name:'滨河街'};
  const table='| D1 | 上午参观滨河街 | 晚上逛滨河街 |\n| **D9** | 返回市区，晚上逛滨河街 | 城区 |';
  const time=(hint:string)=>outlineVisits([stop],'',hint)[0].visitTime;
  assert.deepEqual(time(outlineDayText(table,9)),{start:'18:00',minutes:90});
  assert.equal(time(outlineDayText(table,1))?.start,'09:00');
  assert.equal(time(outlineDayText('第 3 天：14:25 抵达滨河街',3))?.start,'14:25');
  assert.equal(outlineDayText(table,2),'');
  assert.equal(outlineDayText(table+'\n| D9 | 晚上逛老街 |',9),'');
  for(const text of ['晚上逛花市，滨河街','晚上逛滨河街站','早上逛滨河街或晚上逛滨河街','19:00 离开滨河街']){
    assert.equal(time(text)?.start,'09:00',text);
  }
}
const legacy={...newTripDay(outline.label),items:stops.map(placeItem)};
const saved=structuredClone(legacy);
const linked=new Map(stops.map(p=>[p.key,p]));
const projected=suggestedDay(legacy,0,linked,outline);
assert.deepEqual(projected.items.map(p=>p.id),legacy.items.map(p=>p.id));
assert.deepEqual(legacy,saved);
assert.deepEqual(suggestedDay(legacy,0,linked,outline),projected);
assert(projected.items.every(p=>p.visitTime&&p.reviewTime));
assert.equal(projected.items[0].visitTime?.start,'09:00');
for(const [i,p] of projected.items.entries()){
  const at=p.visitTime!;
  assert.equal(clockMinutes(p.journey!.end)-clockMinutes(at.start),at.minutes);
  if(i)assert(clockMinutes(at.start)>=clockMinutes(projected.items[i-1].journey!.end)+30);
}
legacy.items[0].userEdited=true;
assert.equal(suggestedDay(legacy,0,linked,outline),legacy);
const overloaded=outlineVisits(Array.from({length:10},(_,i)=>({...places[i%6],name:'全天乐园'+i})));
assert(overloaded.some(p=>!p.visitTime));
assert(overloaded.every(p=>!p.visitTime||p.visitTime.minutes===360&&clockMinutes(p.visitTime.start)+360<1440));
console.log('selection never schedules, main and protected stops, pacing, undo revision, immutable legacy times verified');
