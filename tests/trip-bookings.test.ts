import assert from 'node:assert/strict';
import {compareDiningPage,diningPage,visitRequest} from '../src/data/tripVisits';
import {emptyKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newRide,newTripDay,newTripItem,type TripPlan} from '../src/data/tripPlan';
import {confirmBooking,newStudio,scheduleItem,undoScheduleEdit} from '../src/data/studioStore';
import {placeItem,recommendationPoint,rideItem,studioPlaces,type StudioResult,type StudioTurn} from '../src/data/travelStudio';
import {bookingLink,bookingRow,bookingRows,placeFit,placeService,recommendationDays,recommendedPlaces,rideOptions} from '../src/data/tripBookings';
import {fillBookingSlot} from '../src/data/visitLinks';
import {invalidateService} from '../src/data/studioSchedule';
import {ideaItinerary,tripOwner} from '../src/data/tripContinuity';

const at='2030-05-08T03:00:00Z',studio=newStudio('银港两天',true);
const ideas=(id:string,mode:StudioTurn['mode']='ideas'):StudioTurn=>({
  id,mode,at,basedOnPlan:7,question:mode==='ideas'?'按行程推荐午餐':'只为这些地点补实景，按原名和地区更新原卡片。',
  result:{mode,at,requestId:id,noteId:'trip',revision:1,sourceIds:['trip@1'],stats:[],raw:'',
    shape:{area:'银港',answer:'',places:[['p1','码头小馆','银港','餐厅','汤面','','Pier Cafe',98,20,'','']],
    profiles:[{id:'p1',photos:[],sources:'',address:'',links:[],...mode==='ideas'&&{fit:{reason:'公园出来之后顺路',day:2,start:'12:30'}}}],
    sources:[],legs:[],days:[],tables:[],flights:[]}} as unknown as StudioResult,
});
const idea=ideas('one'),album=ideas('photo','explore');
studio.turns=[idea,album];
const lunch={...newTripItem('午餐'),category:'food' as const,visitTime:{start:'12:30',minutes:45},body:'私人电话 123456789'};
const train=newRide();
train.title='前往南港';train.visitTime={start:'14:00',minutes:80};
Object.assign(train.journey!,{from:'银港站',to:'南港站',turn:'plan',end:'15:20'});
const transfer={...newRide(),title:'返回住宿区'};
Object.assign(transfer.journey!,{from:'南港站',to:'住宿区',mode:'car',turn:'plan'});
const plan:TripPlan={title:'双港',revision:7,ideas:[],schedule:{startDate:'2030-06-02',automaticIds:[],heldIdeaIds:[]},
  days:[{...newTripDay(),items:[{...newTripItem('入住酒店'),category:'stay'},transfer]},
    {...newTripDay(),items:[{...newTripItem('临海公园'),visitTime:{start:'10:00',minutes:110}},lunch,train]}]};
const before=JSON.stringify(studio);
const places=studioPlaces(studio),cafe=places[0];
assert.equal(JSON.stringify(studio),before);
assert.equal(places.length,1);
{
  const p={...cafe,name:'码头小馆',local:'码头小馆',kind:''};
  const scheduled=structuredClone(plan);
  const event={...newRide(),title:'本地风味',category:'food' as const};
  Object.assign(event.journey!,{mode:'visit',placeKey:p.key});
  scheduled.days[0].items=[event];
  const untouched=JSON.stringify([studio,p,scheduled]);
  assert.equal(placeService(p),undefined);
  assert.equal(placeService(p,scheduled),'food');
  assert.equal(placeService({...p,kind:'景点'},scheduled),undefined);
  assert.equal(placeService({...p,kind:'酒店'},scheduled),'stay');
  for(const [kind,name] of [['礼品店','海辺ストア ホテル銀港店'],['纪念品店','海滨咖啡杯旗舰店'],
    ['百货商店','银港饭店旁 Hotel Avenue'],['礼品店','北岸美食礼品店'],['建筑','京都迎宾馆']]){
    const shop={...p,name,kind,local:name};
    const stop=placeItem(shop);
    assert.equal(placeService(shop),undefined,name);
    assert.equal(stop.category,'activity',name);
    assert.equal(bookingRow(stop,0,[shop]),undefined,name);
  }
  assert.equal(placeService({...p,name:'银港迎宾馆',kind:'宾馆'}),'stay');
  assert.equal(placeService({...p,name:'カフェ ホテル銀港店',kind:'咖啡'}),'food');
  assert.equal(placeService({...p,name:'银港酒店',kind:'地标'}),'stay');
  assert.equal(placeService({...p,name:'午餐'},scheduled),undefined);
  assert.equal(bookingRow(event,0,[p])?.place?.key,p.key);
  assert.equal(visitRequest(p,studio,scheduled,false),undefined);
  assert.equal(visitRequest(p,studio,scheduled,true)?.kind,'visit');
  assert.equal(visitRequest({...p,added:{lookup:true}},studio,scheduled,true),undefined);
  assert.equal(visitRequest({...p,key:'another'},studio,scheduled,true),undefined);
  assert.equal(visitRequest(p,studio,plan,true),undefined);
  assert.equal(diningPage('https://user:password@example.org/menu'),undefined);
  assert.equal(diningPage('https://127.0.0.1/menu'),undefined);
  assert.equal(diningPage('https://example.org/menu#lunch'),'https://example.org/menu');
  const page={title:p.name,body:'菜单',summary:false,partial:false,images:[],venue:{name:p.name,address:'南街',hours:''}};
  assert.match(compareDiningPage(p,page),/官网归属待核.*分店地址待核.*菜单/);
  assert.match(compareDiningPage(p,{...page,multiple:true}),/多家门店/);
  assert.match(compareDiningPage(p,{...page,venue:{...page.venue,name:'码头小馆北店'}}),/不一致/);
  assert.match(compareDiningPage({...p,profile:{...p.profile,address:'北街'}},page),/地址与地点卡不一致/);
  assert.equal(JSON.stringify([studio,p,scheduled]),untouched);
  event.journey!.mode='walk';
  assert.equal(placeService(p,scheduled),undefined);
  assert.equal(visitRequest(p,studio,scheduled,true),undefined);
}
assert.equal(recommendedPlaces(studio,places).latest?.id,idea.id);
assert.equal(placeFit(cafe,studio,plan)?.slot,lunch.id);
assert.equal(placeFit(cafe,studio,{...plan,revision:8})?.slot,undefined);
assert.equal(placeFit(cafe,studio,{...plan,revision:8})?.stale,true);
idea.recommendationDays=recommendationDays(plan);
const revised=structuredClone(plan);
revised.revision++;revised.days[0].items[0].title='白帆旅馆';
assert.equal(placeFit(cafe,studio,revised)?.slot,lunch.id);
revised.days[1].items[2].visitTime!.start='13:10';
assert.equal(placeFit(cafe,studio,revised)?.stale,true);
assert.equal(placeFit(cafe,studio,revised)?.slot,undefined);
const wrongTime={...cafe,profile:{...cafe.profile,fit:{reason:'错时',day:2,start:'10:00'}}};
assert.equal(placeFit(wrongTime,studio,plan)?.slot,undefined);
assert.equal(placeFit(wrongTime,studio,plan)?.stale,true);
const targeted={...idea,bookingFor:{category:'food' as const,day:1,item:lunch.id}};
const legacy={...cafe,turn:idea.id,profile:{...cafe.profile,fit:undefined}};
assert.equal(placeFit(legacy,{...studio,turns:[targeted]},plan)?.slot,lunch.id);
const foreign={...studio,membershipRevision:3,turns:[{...idea,tripOwner:tripOwner(studio)}]};
assert.equal(placeFit(cafe,foreign,plan),undefined);
assert.deepEqual(recommendedPlaces(foreign,places).all,[]);
assert.deepEqual(recommendedPlaces({...studio,turns:[{...idea,tripDestination:'别处'}]},places).all,[]);
const ask=ideaItinerary(plan,places,'第二天');
assert.match(ask,/D2.*临海公园.*12:30.*午餐.*14:00.*银港站→南港站/);
assert.doesNotMatch(ask,/私人电话|123456789/);
assert.equal(recommendationPoint(cafe).lat,undefined);
assert.equal(placeItem(cafe).map?.from.lon,undefined);
assert.deepEqual(recommendationPoint(cafe).matchNames,['码头小馆']);
assert.equal(recommendationPoint({...cafe,point:{...cafe.point,openSource:'https://www.openstreetmap.org/node/1'}}).lat,20);
assert.equal(placeService(cafe),'food');
assert.equal(placeService({...cafe,name:'午餐'}),undefined);
assert.equal(placeService({...cafe,name:'酒店',kind:'住宿'}),undefined);
assert.deepEqual(bookingRows(plan,places).map(r=>[r.item.title,r.needsChoice]),[['入住酒店',true],['午餐',true],['前往南港',true]]);
assert.equal(bookingRow(transfer,0,places),undefined);
assert.equal(bookingRow({...transfer,confirmedBooking:true},0,places)?.category,'other');
assert.equal(bookingLink(bookingRow(lunch,1,places)!),undefined);
const chosen=fillBookingSlot(lunch,cafe);
assert.equal(chosen.id,lunch.id);
assert.deepEqual(chosen.visitTime,lunch.visitTime);
assert.equal(chosen.body,lunch.body);
assert.throws(()=>fillBookingSlot({...lunch,timeLocked:true},cafe),/锁定/);
assert.throws(()=>fillBookingSlot({...lunch,confirmedBooking:true},cafe),/预订/);
const withPrice=fillBookingSlot({...lunch,journey:{...chosen.journey!,personalFare:{currency:'THB',amount:200,unit:'person'}}},cafe);
assert.equal(withPrice.journey!.personalFare,undefined);
assert.equal(withPrice.journey!.priorFare?.amount,200);
const row=bookingRow(chosen,1,places)!;
assert.equal(row.needsChoice,false);
const search=bookingLink(row)!;
assert.equal(new URL(search.url).searchParams.get('api'),'1');
assert.doesNotMatch(decodeURIComponent(search.url),/私人电话|123456789|顺路/);
const source='https://pier.example.org/main';
const untrusted={...cafe,profile:{...cafe.profile,reservation:{url:'https://unrelated.example.org/table',source}}};
assert.equal(bookingLink({...row,place:untrusted})?.url,search.url);
untrusted.sources=[['s','餐厅',source]];
assert.equal(bookingLink({...row,place:untrusted})?.url,search.url);
untrusted.profile.reservation.url='https://pier.example.org/table';
assert.equal(bookingLink({...row,place:untrusted})?.url,untrusted.profile.reservation.url);

const traffic=ideas('ride','consult');
traffic.question='推荐交通';
traffic.bookingFor={category:'transport',day:1,item:train.id};
const result=traffic.result!;
result.shape.places=[];result.shape.profiles=[];
result.shape.sources=[['s','列车购票','https://rail.example.org/ticket']];
result.shape.legs=[['14:20','15:25','train','银港快线','银港站','南港站','南口','','s','reference','参考 100',''],
  ['15:40','15:20','bus','时间倒置','银港站','南港站','','','','plan','','']];
studio.turns.push(traffic);
const options=rideOptions(studio,plan,traffic);
assert.equal(options.length,1);
assert.deepEqual(rideOptions(studio,{...plan,revision:8},traffic),[]);
assert.deepEqual(rideOptions(studio,plan,{...traffic,id:'unrelated'}),[]);
assert.deepEqual(rideOptions(studio,plan,{...traffic,bookingFor:{...traffic.bookingFor,day:0}}),[]);
assert.deepEqual(rideOptions(studio,plan,{...traffic,tripOwner:'other'}),[]);
const pick=rideItem(options[0]);
assert.equal(pick.id,train.id);
assert.equal(pick.journey?.original,undefined);
const retimed=structuredClone(pick);
invalidateService(retimed);
assert.equal(retimed.journey!.bookingOption,undefined);
assert.equal(retimed.journey!.basis,'plan');
assert.notEqual(retimed.journey!.fare,pick.journey!.fare);

// Exercise the actual note writer against a synthetic, revision-checked library.
const note:KnowledgeNote={id:'trip',title:plan.title,body:'',createdAt:at,updatedAt:at,revision:1,studio,
  projectTripPlan:plan,attachments:[],expansions:[],history:[]};
let raw=JSON.stringify({...emptyKnowledge(),notes:[note]});
const read=():KnowledgeNote=>JSON.parse(raw).notes[0];
const quandeckDesktop={readKnowledge:async()=>raw,compareKnowledge:async(a:string,b:string)=>{
  if(a!==raw)return false;
  raw=b;return true;
}};
Object.defineProperty(globalThis,'window',{value:Object.assign(new EventTarget(),{quandeckDesktop})});
async function run(){
  await assert.rejects(confirmBooking(note,lunch.id,true),/选定/);
  await assert.rejects(confirmBooking(note,transfer.id,true),/选定/);
  await assert.rejects(scheduleItem(note,pick,1,'15:00',65),/时间已变化/);
  assert.deepEqual(read().projectTripPlan,plan);
  pick.journey!.sources=[['fake','购票','https://unrelated.example.org/ticket']];
  pick.journey!.fare='999999';
  await scheduleItem(note,pick,1,'14:20',65);
  const saved=read();
  const next=saved.projectTripPlan!.days[1].items.find(i=>i.id===train.id)!;
  assert.deepEqual(next.journey!.sources,result.shape.sources);
  assert.equal(next.journey!.fare,'参考 100');
  assert.equal(next.confirmedBooking,undefined);
  assert.equal(bookingLink(bookingRow(next,1,places)!)?.url,result.shape.sources[0][2]);
  await assert.rejects(scheduleItem(note,pick,1,'14:20',65),/行程已更新/);
  await undoScheduleEdit(saved,note);
  assert.deepEqual(read().projectTripPlan!.days,plan.days);
  await scheduleItem(read(),chosen,1,'12:30',45);
  await confirmBooking(read(),lunch.id,true);
  await confirmBooking(read(),lunch.id,true);
  assert.equal(read().projectTripPlan!.days[1].items.filter(t=>t.confirmedBooking).length,1);
  await confirmBooking(read(),lunch.id,false);
  assert.equal(read().projectTripPlan!.days[1].items.find(i=>i.id===lunch.id)?.confirmedBooking,undefined);
}
void run().catch(e=>{console.error(e);process.exitCode=1});
