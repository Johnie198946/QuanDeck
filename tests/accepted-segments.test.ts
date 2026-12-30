import assert from 'node:assert/strict';
import {timeWindow,pendingArrival,travelRemark} from '../src/data/travelTime';
import {tripChecks} from '../src/data/studioConnections';
import {uncheckedStations,applyStations} from '../src/data/maps/uncheckedStations';
import {settledPlan} from '../src/data/maps/settledPlan';
import {transferEvidence} from '../src/data/maps/transferEvidence';
import {completeAnswer} from '../src/data/segmentSummary';
import {rescheduleDay} from '../src/data/dayReflow';
import {daySubject,dayHeading,itineraryText,manualBody,planResult} from '../src/data/travelStudio';
import {checkedDraft,reviewRows} from '../src/data/checkedSegments';
import {pendingAlbums,attachAlbums} from '../src/data/planAlbums';
import {albumVenue,inspirationRequest,itineraryAlbums,findingAlbums} from '../src/data/inspirationRequest';
import {currentVenues} from '../src/data/venueUpdate';
import {previousAdjustment} from '../src/data/dayReflow';
import {recordDaily} from '../src/data/dailyCosts';
import {checkedService,budgetFor} from '../src/data/studioBudget';
import {exportStudio} from '../src/data/studioExport';
import {tripRows} from '../src/data/studioTable';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {planFromResult,studioPlaces,type Studio,type StudioTurn,type StudioResult,type JourneyRow} from '../src/data/travelStudio';

const at='2026-12-20T10:11:12Z';
function proposed():StudioResult{
  const train:JourneyRow=['08:00','09:00','train','早班车','A駅','B駅','','','','plan','',''];
  const labels=['东城公园','北城新区','南城步道'];
  return {mode:'plan',requestId:'t',revision:2,sourceIds:['n@2'],noteId:'n',stats:[],at,raw:'',
    planning:{total:3,area:'沿线',selected:0,scheduled:0,fixed:0,sourced:0,flexible:false,sample:false,
      companions:'一人',route:'running',sources:'running',costs:'waiting'},
    review:{issues:[],left:[],changed:[],done:false},
    shape:{area:'沿线',start:'2027-02-10',title:'冬季旅行',answer:'p1、p2 后续留待下一段安排。',check:[],
      assumptions:[],sources:[['o','原始介绍','https://example.org/v1']],document:'',flights:[],tables:[],legs:[],
      places:labels.map((label,i)=>['v'+i,label,'沿线','','','','',null,null,'','']),
      profiles:labels.map((_,i)=>({id:'v'+i,address:'',intro:'',history:'',play:'',season:'',hours:'',
        fee:'',transport:'',booking:'',tips:'',sources:'',photos:[],links:[]})),
      days:labels.map((label,i)=>({name:label,base:'市区',tip:'',food:'',events:[train.slice() as JourneyRow,
        ['11:00','12:00','visit',label,'',label,'散步','v'+i,'','plan','','']]}))}};
}
{
  const covered=proposed();
  covered.planning!.selected=2;
  covered.planning!.omitted=['北城新区'];
  covered.shape.days[0].events[1][7]='';
  const response=completeAnswer(covered);
  assert.match(response.shape.answer,/已排入东城公园。还没排入北城新区/);
  assert.equal(response.shape.days[0].events[1][7],'');
}
{
  const legacy=proposed();
  legacy.shape.check=['按实际出发日核价','按实际出发日核价','待查车票','按实际出发日核价'];
  const partial=structuredClone(legacy);
  partial.shape.days.pop();
  assert.equal(completeAnswer(partial),partial);
  const studio={activePlanId:'t',turns:[{id:'t',result:legacy}]} as Studio;
  const clean=planResult(studio)!;
  assert.equal(clean.shape.check.length,2);
  assert.doesNotMatch(clean.shape.answer,/下一段/);
  assert.equal(completeAnswer(clean),clean);
  assert.match(legacy.shape.answer,/下一段/);
  const plan=planFromResult(legacy);
  const arrival={...plan.days[0],title:'2月10日｜抵达首站'};
  assert.equal(dayHeading(arrival,0,'2027-02-10'),'02 月 10 日  抵达首站');
  assert.equal(daySubject(arrival.title,'2027-02-10'),'抵达首站');
  assert.equal(daySubject('2月10日','2027-02-10'),'');
  assert.equal(daySubject('2月10日｜抵达','2027-02-11'),'2月10日｜抵达');
  assert.equal(daySubject('2026年2月10日｜抵达','2027-02-10'),'2026年2月10日｜抵达');
  assert.equal(daySubject('2月10日记事','2027-02-10'),'2月10日记事');
  assert.equal(daySubject('2月10日｜抵达',''),'2月10日｜抵达');
  assert.match(dayHeading(arrival,1,'2027-02-10'),/2月10日｜抵达首站/);
  assert.match(dayHeading({...arrival,title:'2026年2月10日的旅行'},0,'2027-02-10'),/2026年2月10日的旅行/);
  const appendix='我的补充，请原样保留';
  const body=legacy.shape.answer+'\n\n旧自动摘要\n\n'+appendix;
  const note={title:'测试',body,studio,projectTripPlan:plan} as KnowledgeNote;
  Object.assign(studio,{generated:{title:note.title,body,appendixSize:appendix.length}});
  assert.equal(itineraryText(note),manualBody(plan,clean)+'\n\n'+appendix);
  assert.equal(itineraryText({...note,body:body+'手改'}),body+'手改');
  assert.equal(legacy.shape.check.length,4);
}
{
  const visit=proposed(),d=visit.shape.days[0],e=d.events[1];
  visit.shape.profiles[0].sources='o';
  visit.shape.profiles[0].fee='成人三小时750日元，成人全天1500，17:00后成人500，儿童400';
  e[6]='营业到晚上。为在馆休息至14:45，选择成人一日券。';
  e[1]='13:30';e[10]='成人一日券1,500日元';
  d.events.push(['13:30','14:45','visit','馆内休息','东城公园','东城公园','使用一日券休息；馆内没有餐饮。','','','plan','','']);
  visit.budget={prices:[{i:0,k:1,key:'d1_2',category:'ticket',day:visit.shape.start,label:'东城公园',source:visit.shape.sources[0][2],
    low:750,high:750,currency:'JPY',unit:'person',note:'普通成人3小时票，未超过时限'}],missing:[],passes:[]};
  const itinerary=planFromResult(visit),rest=itinerary.days[0].items[2];
  const ledger=()=>budgetFor(itinerary,visit);
  const rate=()=>ledger().prices.find(p=>p.category==='ticket');
  assert.equal(rate()?.high,1500);
  assert.match(rate()!.note,/225 分钟/);
  assert.equal(visit.budget.prices[0].high,750);
  rest.visitTime!.minutes=30;
  assert.equal(rate()?.low,750);
  const studio={kind:'travel',seed:'三天',activePlanId:'t',favorites:[],turns:[{id:'t',result:visit}]} as unknown as Studio;
  const note={title:'实测',body:'',studio,projectTripPlan:itinerary} as KnowledgeNote;
  const detail=()=>tripRows(note).rows.filter(r=>!r.i).map(r=>r.body).join(' ');
  assert.match(detail(),/11:00–14:00 在馆共 180 分钟/);
  assert.match(detail(),/共用 3 小时票，计划 14:00 前离馆。馆内没有餐饮。/);
  assert.match(detail(),/营业到晚上/);
  assert.doesNotMatch(detail(),/一日券|14:45/);
  for(const format of ['csv','html','md'] as const){
    const out=exportStudio(note,format);
    assert.match(out,/在馆共 180 分钟/);
    assert.doesNotMatch(out,/为在馆休息至14:45|使用一日券休息/);
  }
  assert.match(rest.body,/一日券/);
  const saved=rest.body;
  rest.body='使用一日券休息；我自己订的票。';
  assert.match(detail(),/使用一日券休息；我自己订的票/);
  rest.body=saved;
  rest.visitTime!.minutes=31;
  assert.match(detail(),/181 分钟.+一日券/);
  assert.doesNotMatch(detail(),/14:45/);
  assert.equal(rate()?.low,1500);
  visit.shape.profiles[0].sources='s2';
  assert.equal(rate(),undefined);
  assert.match(ledger().missing.find(p=>p.category==='ticket')!.lead!,/181 分钟/);
  rest.journey!.to='东城公园别馆';
  assert.equal(rate()?.low,750);
  rest.journey!.to='东城公园';rest.visitTime!.start='13:40';
  assert.equal(rate()?.high,750);
}
{
  const booked=proposed(),place=booked.shape.places[0];
  place[5]='o';booked.shape.profiles[0].sources='o';
  const rate={i:0,k:1,day:booked.shape.start,key:'after',label:'东城公园入场费',source:booked.shape.sources[0][2],
    category:'ticket' as const,unit:'person' as const,low:700,high:700,currency:'JPY',
    note:'拟11:00至12:00，普通成人3小时票，营业10:00至20:00、最后受理19:30。'};
  booked.budget={prices:[rate],missing:[],passes:[]};
  const plan=planFromResult(booked);
  rescheduleDay(plan,plan.days[0].items[1],0,'11:00',45,false);
  const now=()=>budgetFor(plan,booked);
  assert.equal(now().prices.find(p=>p.category==='ticket')?.low,700);
  assert.match(now().prices[0].note,/45 分钟/);
  rate.note+=' 预约指定入场';
  assert.equal(now().prices.length,0);
  assert.equal(now().missing.find(p=>p.category==='ticket')?.leadUrl,rate.source);
  rate.note='普通成人3小时票';
  const item=plan.days[0].items[1];
  rescheduleDay(plan,item,0,'11:05',45,false);
  assert.equal(now().prices.length,0);
  assert.match(now().missing.find(p=>p.category==='ticket')?.lead||'',/原报价 JPY 700/);
  rescheduleDay(plan,plan.days[0].items[1],0,'11:00',45,false);
  rate.source='https://other.example.org/unrelated';
  assert.equal(now().prices.length,0);
}
const draft=proposed();
const turn:StudioTurn={id:'t',mode:'plan',at,question:'排日程',applied:true,candidates:draft};
const revised=structuredClone(draft);
const dep='08:12',arr='09:07',day='2027-02-10';
const ticket={dep,arr,train:'4B',fare:850,url:'https://example.org/4B'};
const row=revised.shape.days[0].events[0];
row[0]=dep;row[1]=arr;row[6]='4B';
revised.shape.profiles[0].address='东城公园 41 号门';
revised.shape.profiles[0].sources='s1';
revised.shape.sources.push(['s1','公园开放日','https://example.org/east']);
revised.ground={rail:[],shuttles:[],windows:[],media:[],holidays:[],
  connections:[{i:0,k:0,before:['08:00','09:00'],day,options:[ticket],selected:ticket,changed:true,beforeGap:0,afterGap:0}]};
revised.budget={missing:[],passes:[],prices:[0,1].map(k=>({i:0,k,key:'d1_'+(k+1),category:k?'ticket':'ride',
  day,label:k?'门票':'车票',currency:'JPY',unit:'person',low:800,high:850,note:'',source:'https://example.org/fares'}))};
const first=checkedDraft(turn,revised);
const last=checkedDraft({...turn,candidates:first},revised);
assert.deepEqual(first,last);
assert.equal(first.shape.check.length,1);
assert.match(last.shape.answer,/3 天/);
assert.doesNotMatch(last.shape.answer,/p1|下一段/);
assert.deepEqual(last.shape.days,draft.shape.days);
assert.deepEqual(last.shape.profiles[0],revised.shape.profiles[0]);
assert.equal(last.shape.sources.length,2);
assert.deepEqual(last.budget?.prices.map(x=>x.label),['门票']);
assert.equal(first.ground?.connections?.[0].selected,undefined);
assert.equal(revised.ground.connections![0].selected,ticket);
const adopted=planFromResult(draft),ride=adopted.days[0].items[0];
assert.equal(reviewRows(adopted,last)[0].changes[0].offer?.train,'4B');
assert.equal(checkedService(ride,0,adopted,last)?.selected,undefined);
ride.timeLocked=true;
assert.match(reviewRows(adopted,last)[0].changes[0].why,/锁定/);
delete ride.timeLocked;
ride.visitTime={start:'08:10',minutes:52};
assert.match(reviewRows(adopted,last)[0].changes[0].why,/修改/);
ride.visitTime={start:dep,minutes:55};
ride.journey!.chosenService=true;
assert.equal(checkedService(ride,0,adopted,last)?.selected?.fare,850);
assert.equal(reviewRows(adopted,last).length,0);
assert.equal(checkedDraft(turn,{...revised,requestId:'another'}),draft);
const conflict=structuredClone(revised);
conflict.shape.days[0].events[0][5]='C駅';
conflict.shape.sources[0][2]='https://example.org/elsewhere';
conflict.shape.profiles[0].sources='o';
const rejected=checkedDraft(turn,conflict);
assert.equal(rejected.ground?.connections?.length,0);
assert.equal(rejected.shape.profiles[0].address,'');
assert.equal(rejected.shape.sources[0][2],draft.shape.sources[0][2]);
const shifted=structuredClone(revised);
shifted.shape.start='2027-02-13';
assert.equal(checkedDraft(turn,shifted).ground?.connections?.length,0);
assert.equal(checkedDraft(turn,shifted).budget?.prices.length,0);

const s:Studio={kind:'travel',seed:'看雪',clips:[],planning:true,activePlanId:turn.id,
  turns:[{...turn,candidates:undefined,result:last}],favorites:[]};
const plan=planFromResult(draft);
const query=itineraryAlbums(plan,s,studioPlaces(s));
assert.match(query.question,/第 1 天（东城公园 41 号门） 东城公园/);
assert.ok(!query.question.includes('沿线 东城公园'));
{
  const venue=studioPlaces(s)[0];
  const group=['车站周边住宿','南站附近','大街周边商店','北站周边日归温泉'].map(name=>({...venue,name,local:name}));
  assert.ok(group.every(p=>!albumVenue(p)));
  const explicit=inspirationRequest(group,'',[],group[0]);
  assert.match(explicit.question,/周边住宿/);
  const request=inspirationRequest([...group,venue],'',[]);
  assert.doesNotMatch(request.question,/周边|附近/);
  assert.match(request.question,/东城公园/);
  assert.equal(albumVenue({...venue,name:'新潟站前温泉酒店'}),true);
}
const album=proposed();
album.mode='explore';album.requestId='album';
delete album.planning;
album.shape.days=[];
album.shape.places.forEach((p,i)=>{
  p[2]='本市';p[3]='公园';p[6]=p[1]+'园区';p[5]='s'+i;
  album.shape.sources.push(['s'+i,p[1],'https://example.org/site/'+i]);
  Object.assign(album.shape.profiles[i],{sources:p[5],address:'本市中央路 1'+i+' 号',photos:[
    {url:'https://example.org/'+i+'.jpg',caption:p[1],page:'https://example.org/album/'+i,credit:'城市公园'}]});
});
const photoTurn:StudioTurn={id:'album',at,mode:'explore',question:query.question,result:album};
s.turns.push({...photoTurn,result:undefined,candidates:album});
assert.ok(findingAlbums(s,[{id:'album'}],studioPlaces(s),query.question));
assert.ok(!findingAlbums(s,[{id:'other'}],studioPlaces(s),query.question));
assert.ok(!findingAlbums(s,[{id:'album'}],studioPlaces(s),'查找海岛'));
s.turns.pop();
s.turns.push(photoTurn);
const options=()=>pendingAlbums(plan,s,studioPlaces(s));
const tokens=options().map(r=>r.token);
assert.equal(tokens.length,3);
assert.ok(options().every(v=>!v.verified));
const changedTime=plan.days[2].items[1];
delete changedTime.journey!.original;
changedTime.visitTime={start:'11:00',minutes:45};
changedTime.body='为返程留出一刻钟。';
assert.equal(options().length,3);
const old=structuredClone(plan);
const walk=plan.days[0].items[1];
walk.confirmedBooking=true;
assert.equal(options().length,2);
assert.throws(()=>attachAlbums(plan,s,tokens));
delete walk.confirmedBooking;
photoTurn.question='再看看其他城市';
assert.equal(options().length,0);
photoTurn.question=query.question;
const pin=walk.map!.from;
pin.personalPin=true;
assert.equal(options().length,2);
delete pin.personalPin;
assert.throws(()=>attachAlbums(plan,s,[tokens[0],tokens[0]]));
assert.deepEqual(plan,old);
assert.deepEqual(attachAlbums(plan,s,tokens),[0,1,2]);
plan.revision++;
assert.equal(options().length,0);
assert.equal(plan.days[2].items[1].body,'为返程留出一刻钟。');
assert.equal(plan.days[2].items[1].visitTime?.minutes,45);
assert.equal(plan.days[2].items[1].journey?.original,undefined);
assert.equal(currentVenues(plan,studioPlaces(s)).length,3);
assert.equal(plan.days[0].items[1].map?.from.label,'东城公园园区');
assert.deepEqual(plan.days[0].items[0],old.days[0].items[0]);
assert.deepEqual(plan.days[0].items[1].visitTime,old.days[0].items[1].visitTime);
const note={projectTripPlan:plan,studio:s} as KnowledgeNote;
assert.equal(tripRows(note).rows.filter(r=>r.photo).length,3);
assert.deepEqual(previousAdjustment(note)?.projectTripPlan,old);
s.lastAdjustment!.days[1]=s.lastAdjustment!.days[0];
assert.equal(previousAdjustment(note),undefined);

// Two fare passes and a route result can arrive in either order. A ride must
// not remove three nights, copy yesterday's bill or count an unplanned meal.
{
  const before=proposed(),after=structuredClone(revised);
  after.budget!.prices.push({key:'room-0',i:0,k:-1,day,category:'stay',label:'市区',unit:'room',currency:'JPY',
    low:4600,high:5400,note:'素泊',source:'https://example.org/hotel'});
  const reviewed=checkedDraft({...turn,candidates:before},after);
  const trip=planFromResult(before);
  const estimate=budgetFor(trip,reviewed);
  assert.deepEqual(estimate.prices.map(p=>p.low),[800,4600]);
  assert.deepEqual(estimate.missing.filter(x=>x.category==='stay').map(x=>x.i),[1]);
  assert.deepEqual(estimate.missing.filter(x=>x.category==='meal').map(x=>x.i),[1]);
  const skip=structuredClone(reviewed);
  skip.planning!.ownMeals=true;skip.planning!.ownStay=true;
  skip.budget={prices:[],missing:[],passes:[]};
  assert.equal(budgetFor(trip,skip).daily.length,0);
  after.shape.days[0].base='车站';
  const changed=checkedDraft({...turn,candidates:before},after);
  const ledger=budgetFor(trip,changed);
  assert.equal(ledger.prices.some(p=>p.category==='stay'),false);
  assert.deepEqual(ledger.missing.filter(x=>x.category==='stay').map(x=>x.i),[0,1]);
  assert.ok(!ledger.missing.some(p=>p.label==='车站'));
  const gap=ledger.daily.find(x=>x.line.i===0&&x.line.category==='stay')!;
  recordDaily(trip,[gap],{low:5100,high:5300,currency:'JPY',unit:'room'});
  const filled=budgetFor(trip,changed);
  assert.equal(filled.prices.filter(p=>p.category==='stay'&&p.low===5100).length,1);
  assert.ok(!filled.missing.some(p=>p.i===0&&p.category==='stay'));
}

console.log('Accepted drafts keep authorship, reviewed train options, verified sources and reversible cross-day albums');

{
  const r=proposed();
  const row=r.shape.days[0].events[0];
  row[4]='东京站';row[5]='上野站';
  const initial=planFromResult(r);
  const user=structuredClone(initial);
  const manual=user.days[0].items[0].map!.from;
  Object.assign(manual,{personalPin:true,lon:139.78,lat:35.69});
  r.ground={media:[],rail:[],windows:[],holidays:[],shuttles:[],points:[
    {name:'東京駅',labels:['东京站','其他站'],xy:[139.766,35.68],reference:'https://www.wikidata.org/wiki/Q283196',matched:'東京駅'}
  ]};
  const adopted=settledPlan(initial,r);
  const updated=adopted.days[0].items[0].map!.from;
  assert.equal(updated.label,'东京站');
  assert.equal(updated.lon,139.766);
  assert.equal(initial.days[0].items[0].map!.from.lon,undefined);
  assert.equal(settledPlan(adopted,r),adopted);
  assert.equal(settledPlan(user,r).days[0].items[0].map!.from,manual);
  assert.equal(transferEvidence(r).locate({label:'其他站'}).lon,undefined);
  r.ground.points!.push({...r.ground.points![0],xy:[135.42,34.51]});
  assert.equal(settledPlan(initial,r),initial);
}

{
  const result=proposed();
  result.planning!.selected=2;
  const bridge='白川第一铁桥',stop='雪乡站';
  const destinations=['白川第一铁桥观景点','JR雪乡站','雪乡站北口'];
  const cards=result.shape.places.slice(0,2).map((p,i)=>{
    const saved:typeof p=[...p];
    saved[0]='p'+(i+1);saved[1]=i?stop:bridge;saved[2]='山岭县';saved[3]='列车摄影';saved[5]='o';
    saved[6]=i?'雪乡駅':bridge+'ビューポイント';
    return saved;
  });
  result.shape.places.forEach((p,i)=>{p[1]=destinations[i];p[5]='o'});
  result.shape.places.unshift(...cards);
  result.shape.profiles.unshift(...cards.map((p,i)=>({...result.shape.profiles[i],id:p[0],
    photos:[{url:'https://example.org/'+i+'.jpg',caption:p[1],page:'https://example.org/photos',credit:'当地旅游局'}]})));
  result.shape.days.forEach((day,i)=>{
    day.events[1][3]='拍摄'+destinations[i];
    day.events[1][5]=destinations[i];day.events[1][7]='v'+i;
  });
  const travel:Studio={...s,activePlanId:'t',turns:[{...turn,id:'t',result}]};
  travel.favorites=studioPlaces(travel).slice(0,2).map(v=>v.key);
  const tour=planFromResult(result),trains=tour.days[1].items[0];
  const places=studioPlaces(travel),station=places.find(p=>p.name===stop)!;
  Object.assign(station.point,{lat:36,lon:140,openSource:'https://example.org/rail'});
  const options=()=>pendingAlbums(tour,travel,places);
  assert.deepEqual(options().map(p=>p.day),[0]);
  assert.ok(!options()[0].verified);
  trains.map!.to={label:'JR雪乡站',lat:36.010,lon:140,openSource:'https://example.org/rail'};
  assert.deepEqual(options().map(p=>p.day),[0]);
  trains.map!.to.lat=36.0001;
  assert.deepEqual(options().map(p=>p.day),[0,1]);
  trains.map!.to.personalPin=true;
  assert.deepEqual(options().map(p=>p.day),[0]);
  const proposal=options()[0];
  const old=structuredClone(tour.days[0].items[0]);
  attachAlbums(tour,travel,[proposal.token]);
  assert.deepEqual(tour.days[0].items[0],old);
  assert.equal(tour.days[0].items[1].journey?.placeKey,proposal.next.key);
  assert.equal(tour.days[2].items[1].journey?.to,'雪乡站北口');
  result.shape.answer='全程看雪。以下仅替换第4、5、7、11天，班次待核实。';
  assert.equal(completeAnswer(result).shape.answer,'全程看雪。班次待核实。');
  result.mode='explore';
  result.shape.answer='p1：下雪。\n- p2: 适合摄影。\n产品 p1：不替换。\np9：未知。';
  assert.equal(completeAnswer(result).shape.answer,bridge+'：下雪。\n- '+stop+': 适合摄影。\n产品 p1：不替换。\np9：未知。');
}

{
  const accepted=proposed();
  accepted.shape.sources.push(['next','机场快线时刻表','https://example.org/airport']);
  for(const {events} of accepted.shape.days){events[0][8]='o';events[0][9]='reference'}
  const patch=structuredClone(accepted.shape.days[1]);
  const reply={patches:[[2,patch]],sources:[['o','后一次复核','https://example.org/airport']]};
  accepted.review={changed:[2],left:[],done:true,issues:[],reply:JSON.stringify(reply)};
  const studio:Studio={...s,activePlanId:'t',turns:[{...turn,id:'t',result:accepted}]};
  const note={title:'独立复核',body:'',studio,projectTripPlan:planFromResult(accepted)} as KnowledgeNote;
  const references=()=>tripRows(note).rows.filter(r=>r.k===0).map(r=>r.ref);
  const [expected,airport]=accepted.shape.sources.map(r=>r[2]);
  assert.deepEqual(references(),[expected,airport,expected]);
  assert.deepEqual(note.projectTripPlan!.days[1].items[0].journey!.sources,[accepted.shape.sources[0]]);
  reply.sources[0][2]='https://unaccepted.example.org/missing';
  accepted.review.reply=JSON.stringify(reply);
  assert.deepEqual(references(),[expected,'',expected]);
  assert.match(exportStudio(note,'html'),/部分复核来源需重新查证/);
  assert.doesNotMatch(exportStudio(note,'csv'),/unaccepted/);
  patch.events[0][0]='08:10';
  accepted.review.reply=JSON.stringify(reply);
  assert.deepEqual(references(),[expected,expected,expected]);
}

{
  const source=proposed();
  for(const day of source.shape.days){day.events[0][4]='JR越后汤泽站';day.events[0][5]='JR水上站'}
  const route=planFromResult(source);
  route.days[2].items[0].timeLocked=true;
  const personal=route.days[1].items[0].map!.to!;
  Object.assign(personal,{personalPin:true,lat:36.11,lon:139.23});
  const before=structuredClone(route);
  const editor=structuredClone(s);
  const record={label:'JR越后汤泽站',lat:36.93,lon:138.81,lines:['上越線']};
  const names=uncheckedStations(route);
  assert.deepEqual([...names.get(record.label)!.keys()],[0,1]);
  assert.deepEqual([...names.get('JR水上站')!.keys()],[0]);
  assert.throws(()=>applyStations(route,editor,[record,{...record,label:'JR银座站'}]),/重新核对/);
  assert.throws(()=>applyStations(route,editor,[record,{...record,lat:36.2}]),/重新核对/);
  assert.deepEqual(route,before);
  applyStations(route,editor,[record,{...record,label:'JR水上站',lat:36.77}]);
  assert.equal(route.days[0].items[0].map!.to!.lat,36.77);
  assert.equal(route.days[1].items[0].map!.from.lat,36.93);
  assert.deepEqual(route.days[1].items[0].map!.to!,personal);
  assert.deepEqual(route.days[2],before.days[2]);
  assert.equal(uncheckedStations(route).size,0);
  assert.equal(route.days[1].items[0].visitTime!.start,'08:00');
  route.revision++;
  const saved={projectTripPlan:route,studio:editor} as KnowledgeNote;
  assert.deepEqual(previousAdjustment(saved)?.projectTripPlan?.days,before.days);
}

{
  const base=proposed(),match=structuredClone(album);
  const airport='河边国际机场第一航站楼',alias='河边机场第1航站楼',other='河边机场第2航站楼';
  base.shape.places.forEach((p,i)=>{p[1]=[airport,alias,other][i]});
  base.shape.days.forEach(({events},i)=>{
    const label=base.shape.places[i][1];
    events[1][5]=label;
    events[0][2]=i===0?'bus':'flight';events[0][5]=label;
    events[0][7]=events[1][7];
  });
  match.shape.places=match.shape.places.slice(0,1);
  const target=match.shape.places[0];
  target[1]=airport;target[2]=base.shape.area;target[6]='河辺空港第1ターミナル';
  const fresh:Studio={...s,activePlanId:base.requestId,turns:[{...turn,id:base.requestId,result:base},
    {...photoTurn,result:match,question:'只为这些地点补实景。'+[airport,alias,other].map(x=>x+'（缺图）').join('、')}]};
  const tour=planFromResult(base);
  const before=structuredClone(tour);
  const choices=pendingAlbums(tour,fresh,studioPlaces(fresh));
  assert.deepEqual(choices.map(v=>[v.day,v.photosOnly]),[[0,true],[1,true]]);
  assert.ok(choices.every(v=>!v.verified));
  attachAlbums(tour,fresh,choices.map(v=>v.token));
  for(const i of [0,1]){
    assert.deepEqual(tour.days[i].items[0],before.days[i].items[0]);
    assert.deepEqual(tour.days[i].items[1].map,before.days[i].items[1].map);
    assert.equal(tour.days[i].items[1].journey!.placeKey,choices[0].next.key);
  }
  assert.deepEqual(tour.days[2],before.days[2]);
}

{
  const base=proposed(),visit=base.shape.days[0].events[1];
  visit[4]='JR北川站';visit[5]='站内酒风吕';visit[7]='';visit[8]='o';visit[3]='日归温泉';
  const session:Studio={...s,activePlanId:base.requestId,turns:[{...turn,id:base.requestId,result:base}]};
  const tour=planFromResult(base);
  const q=itineraryAlbums(tour,session,[]);
  assert.match(q.question,/第 1 天（JR北川站） 站内酒风吕（缺图）/);
  const prior=tour.days[0].items[1];
  assert.equal(prior.journey!.placeKey,undefined);
  const match=structuredClone(album);
  match.shape.places=match.shape.places.slice(0,1);
  match.shape.places[0][1]=visit[5];match.shape.places[0][6]='北川温泉';
  session.turns.push({...photoTurn,result:match,question:q.question});
  const choices=()=>pendingAlbums(tour,session,studioPlaces(session));
  assert.equal(choices().length,1);
  prior.title='不要识别我的改名';
  assert.equal(choices().length,0);
  prior.title=visit[3];
  prior.timeLocked=true;
  assert.equal(choices().length,0);
  delete prior.timeLocked;
  const ok=choices()[0];
  assert.ok(ok&&!ok.verified);
  attachAlbums(tour,session,[ok.token]);
  assert.equal(tour.days[0].items[1].journey!.placeKey,ok.next.key);
  assert.equal(choices().length,0);
}

{
  const source=proposed(),first='京成成田空港站（第一航站楼）',last='成田机场第1航站楼站';
  for(const [index,d] of source.shape.days.entries()){
    d.events[0][4]=index===0?first:'京成上野站';
    d.events[0][5]=index===0?'京成上野站':index===1?last:'成田机场第1航站楼';
  }
  const route=planFromResult(source),editor=structuredClone(s),before=structuredClone(route);
  const names=uncheckedStations(route);
  assert.deepEqual([...names.get(first)!.keys()],[0]);
  assert.deepEqual([...names.get(last)!.keys()],[1]);
  assert.equal(names.has('成田机场第1航站楼'),false);
  applyStations(route,editor,[first,last].map(label=>({label,lat:35.75,lon:140.38,lines:['本線']})));
  assert.equal(route.days[0].items[0].map!.from.lat,35.75);
  assert.equal(route.days[1].items[0].map!.to!.lat,35.75);
  assert.equal(uncheckedStations(route).has(first),false);
  route.days.forEach((day,i)=>day.items.forEach((item,k)=>{
    assert.deepEqual(item.journey,before.days[i].items[k].journey);
    assert.deepEqual(item.visitTime,before.days[i].items[k].visitTime);
  }));
  assert.deepEqual(route.days[2],before.days[2]);
}

{
  const result=proposed();
  result.shape.days[2].events=[['18:00','23:59','flight','返程航班','A机场','B机场',
    '暂按18:00起飞，23:59仅为索引占位，不代表抵港时刻。','','','plan','','']];
  const plan=planFromResult(result),flight=plan.days[2].items[0];
  const studio={kind:'travel',seed:'三天',activePlanId:'t',favorites:[],turns:[{id:'t',result}]} as unknown as Studio;
  const body=manualBody(plan,result).replace('18:00–待核','18:00–23:59');
  const note={title:'行程',body,studio,projectTripPlan:plan} as KnowledgeNote;
  Object.assign(studio,{generated:{title:note.title,body}});
  assert.equal(itineraryText({...note,body:body+'我的手写信息'}),body+'我的手写信息');
  assert.equal(timeWindow(flight),'18:00–待核');
  const receipt={...flight,body:'暂定起飞；23:59仅为索引占位，不代表抵港时刻，周五核对。'};
  assert.equal(travelRemark(receipt),'暂定起飞；周五核对。');
  assert.equal(travelRemark({...receipt,journey:{...flight.journey!,customDetail:true}}),receipt.body);
  assert.ok(tripChecks(plan,result).some(r=>r.id===flight.id&&r.why.includes('实际抵达时间')));
  assert.equal(tripRows(note).rows.at(-1)?.end,'待核');
  for(const format of ['md','html'] as const){
    assert.match(exportStudio(note,format),/18:00–待核/);
    assert.doesNotMatch(exportStudio(note,format),/18:00–23:59/);
  }
  const csv=exportStudio(note,'csv');
  assert.match(csv,/待核[^\n]+返程航班/);
  assert.doesNotMatch(csv,/返程航班[^\n]+359/);
  assert.equal(flight.visitTime?.minutes,359);
  assert.equal(pendingArrival({...flight,body:'航班 23:59 抵达'}),false);
  assert.equal(pendingArrival({...flight,journey:{...flight.journey!,mode:'train'}}),false);
  assert.equal(pendingArrival({...flight,journey:{...flight.journey!,pendingArrival:false}}),false);
  flight.visitTime!.minutes=235;
  flight.journey!.end='21:55';
  assert.equal(timeWindow(flight),'18:00–21:55');
  assert.match(exportStudio(note,'csv'),/返程航班[^\n]+235/);
  assert.ok(!tripChecks(plan,result).some(r=>r.why.includes('实际抵达时间')));
}

{
  // The draft host flattens a batch to one line and joins batches with LF.
  // A later batch supersedes the first estimate. Keep both source replies.
  const t=proposed();
  const first='暂按山里住两晚，后续逐日安排。',last='第2至3天留在河畔，末日回城。';
  t.shape.answer=first+'\n'+last;
  t.raw=[first,last].map(answer=>JSON.stringify({answer})).join('\n\n');
  t.shape.days[0].base='旧城';
  t.shape.days[1].base='河畔';
  t.shape.days[2].base='返程';
  const before=structuredClone(t);
  const partial=structuredClone(t);
  partial.shape.days.pop();
  assert.equal(completeAnswer(partial),partial);
  const clean=completeAnswer(t);
  assert.doesNotMatch(clean.shape.answer,/山里|逐日安排/);
  assert.match(clean.shape.answer,/旧城 1 晚 → 河畔 1 晚/);
  assert.doesNotMatch(clean.shape.answer,/项安排|还没排入|返程 1 晚|\\n/);
  assert.equal(completeAnswer(clean),clean);
  assert.equal(clean.raw,t.raw);
  const plan=planFromResult(t);
  const appendix='我补的拍摄笔记';
  const body=t.shape.answer+'\n\n早期自动正文\n\n'+appendix;
  const note={title:plan.title,body,studio:{kind:'travel',activePlanId:'t',
    turns:[{id:'t',mode:'plan',result:t}],favorites:[],clips:[],seed:'河畔散步',
    generated:{title:plan.title,body,appendixSize:appendix.length}},projectTripPlan:plan} as KnowledgeNote;
  for(const text of [manualBody(plan,t),itineraryText(note),exportStudio(note,'md'),exportStudio(note,'html')]){
    assert.doesNotMatch(text,/山里|后续逐日|第2至3天|返程 1 晚/);
    assert.match(text,/旧城 1 晚 → 河畔 1 晚/);
  }
  assert.equal(itineraryText(note).split(appendix).length,2);
  assert.deepEqual(t,before);
  const edited={...note,body:body+'手改'};
  assert.equal(itineraryText(edited),edited.body);
  plan.days[1].advice!.base='旧城';
  assert.match(manualBody(plan,clean),/旧城 2 晚/);
  assert.doesNotMatch(manualBody(plan,clean),/河畔 1 晚/);
  plan.preface='保留我写的说明。';
  assert.match(manualBody(plan,t),/^保留我写的说明。/);
  assert.doesNotMatch(exportStudio(note,'html'),/旧城 2 晚/);
  plan.preface='';
  assert.doesNotMatch(manualBody(plan,clean),/旧城 2 晚|山里/);
  const final=structuredClone(t);
  final.shape.answer='整程从老街走到河边。\n返程记得预留取行李的时间。';
  assert.equal(completeAnswer(final),final);
}
{
  const t=proposed();
  t.planning!.corrections=[0,1].map(i=>({i,items:[{k:0,start:'08:11',end:'09:11'}]}));
  const message='复核建议调整第 1、2 天。已保留采用的时段，可在「行程」核对建议。';
  t.shape.check=['拍摄须预约',message,'复核建议调整第 8 天。已保留手写记录。'];
  const plan=planFromResult(t);
  const original=manualBody(plan,t);
  assert.match(original,/复核建议调整第 1、2 天/);
  plan.days[0].items[0].visitTime!.start='08:11';
  const one=manualBody(plan,t);
  assert.doesNotMatch(one,/复核建议调整第 1、2 天/);
  assert.match(one,/复核建议调整第 2 天/);
  plan.days[1].items[0].visitTime!.start='08:11';
  const note={title:plan.title,body:original,studio:{kind:'travel',activePlanId:'t',turns:[{id:'t',mode:'plan',result:t}],
    favorites:[],clips:[],seed:'拍照',generated:{title:plan.title,body:original}},projectTripPlan:plan} as KnowledgeNote;
  for(const text of [itineraryText(note),manualBody(plan,t),exportStudio(note,'html'),exportStudio(note,'md')]){
    assert.doesNotMatch(text,/已保留采用的时段/);
    assert.match(text,/拍摄须预约/);
    assert.match(text,/已保留手写记录/);
  }
  assert.ok(t.shape.check.includes(message));
  plan.days[0].items[0].visitTime!.start='08:00';
  assert.match(manualBody(plan,t),/复核建议调整第 1 天。/);
}

{
  // A fresh search can discard the obsolete fare key. Match the approved
  // service by trip, day, direction and a unique pair, not by display title.
  const t=proposed(),date=t.shape.start;
  const url='https://example.org/service';
  const issue={kind:'connect',day:1,why:'「早班车」08:00–09:00 未匹配同日起讫班次。参考 902D 08:15–09:16。',level:7};
  const rail={kind:'rail',day:1,why:'902D 参考班次 08:15→09:16，与前后安排可能不衔接。',level:8};
  const fallback={kind:'fallback',day:1,why:'「早班车」缺错过后的走法。',level:1};
  const backupNotice='「早班车」还需确认误车后的替代路线。';
  const other={...issue,day:2};
  const caution={kind:'calendar',day:1,why:'运行日历需核对。',level:18};
  t.review!.left=[issue,rail,fallback,other,caution];
  const service={dep:'08:15',arr:'09:16',train:'902D',url};
  t.ground={rail:[{...service,i:0,k:0,forDay:date,exact:false,checkedRoute:true}],
    media:[],windows:[],shuttles:[],holidays:[]};
  const plan=planFromResult(t),day=plan.days[0],ride=day.items[0],j=ride.journey!;
  const old=structuredClone(t);
  const list=()=>tripChecks(plan,t).filter(x=>x.day===1).map(x=>x.why);
  assert.ok(list().includes(issue.why));
  ride.visitTime={start:'08:15',minutes:61};
  ride.title='铁路换乘 · A駅 → B駅';
  delete j.original;
  j.chosenService=true;
  j.basis='reference';
  j.end=service.arr;
  j.replacement={from:'A駅',to:'B駅',day:date,offer:{...service}};
  assert.deepEqual(list(),[backupNotice,caution.why]);
  assert.ok(tripChecks(plan,t).some(x=>x.day===2&&x.why===issue.why));
  const note={title:'冬日行程',body:'',studio:{kind:'travel',activePlanId:'t',turns:[{id:'t',mode:'plan',result:t}],
    favorites:[],clips:[],seed:'车次'},projectTripPlan:plan} as unknown as KnowledgeNote;
  const html=exportStudio(note,'html');
  assert.ok(html.includes(backupNotice)&&html.includes(caution.why));
  assert.ok(!html.includes(rail.why));
  j.replacement.day='2027-02-11';
  assert.ok(list().includes(issue.why));
  j.replacement.day=date;
  ride.visitTime.minutes=59;
  assert.ok(list().includes(issue.why));
  ride.visitTime.minutes=61;
  j.to='另一站';
  assert.ok(list().includes(issue.why));
  j.to='B駅';j.turn='other';
  assert.ok(list().includes(issue.why));
  j.turn='t';
  day.items.push({...structuredClone(ride),id:'duplicate'});
  assert.ok(list().includes(issue.why));
  day.items.pop();
  day.items[1].visitTime!.start='09:14';
  assert.ok(list().some(x=>x.includes('09:16')&&/衔接|晚于|重叠/.test(x)));
  day.items[1].visitTime!.start='11:00';
  assert.deepEqual(t,old);
  // Reverting the ride restores its unresolved check without changing the receipt.
  assert.ok(tripChecks(planFromResult(t),t).some(x=>x.day===1&&x.why===issue.why));
  // Selecting a proposal supplied with the accepted draft keeps its original key.
  delete j.replacement;
  j.original=[0,0];
  t.ground.connections=[{i:0,k:0,day:date,before:['08:00','09:00'],changed:false,beforeGap:0,afterGap:0,options:[service]}];
  assert.deepEqual(list(),[backupNotice,caution.why]);
  const late={...service,dep:'10:34',arr:'11:31'};
  t.ground.connections[0].options.push(late);
  const alternative=()=>tripChecks(plan,t).find(x=>x.id===ride.id)?.why??'';
  assert.match(alternative(),/10:34–11:31.*赶不上 11:00 开始的「东城公园」/);
  t.ground.connections[0].options.push({...service,dep:'10:45',arr:'10:59'});
  assert.match(alternative(),/10:45–10:59.*票务条件/);
  assert.equal(ride.visitTime.start,'08:15');
  assert.equal(t.review!.left[2].why,fallback.why);
  t.ground.connections[0].day='2027-02-11';
  assert.ok(list().some(v=>v.includes('替代路线')));
}
{
  const t=proposed();
  t.review!.left=[{day:1,kind:'passage',level:4,why:'「东城公园」缺实拍参考时刻。'}];
  const plan=planFromResult(t),spot=plan.days[0].items[1];
  spot.journey!.customDetail=true;
  delete spot.journey!.original;
  const missing=()=>tripChecks(plan,t).filter(x=>x.why.includes('缺实拍参考时刻')).length;
  assert.equal(missing(),1);
  spot.body='按町内参考表，约 11:30 过公园铁路桥。需提前到。';
  assert.equal(missing(),0);
  assert.ok(tripChecks(plan,t).some(x=>x.why.includes('再查当天车次')));
  spot.visitTime!.minutes=29;
  assert.equal(missing(),1);
  spot.visitTime!.minutes=60;
  spot.body='11:30 过公园铁路桥的班次可能取消。';
  assert.equal(missing(),1);
  spot.body='11:30 过公园门口，可走到铁路桥。';
  assert.equal(missing(),1);
}

{
  const t=proposed();
  t.review!.left=[
    {kind:'stay',day:3,why:'离开',level:2},{kind:'stay',day:1,why:'抵达',level:2},
    {kind:'stay',day:2,why:'中途',level:2},{kind:'wholeDay',day:3,why:'缺购物日',level:40}];
  assert.deepEqual(tripChecks(planFromResult(t),t).map(q=>q.why),['缺购物日','抵达','中途','离开']);
  assert.deepEqual(t.review!.left.map(x=>x.day),[3,1,2,3]);
}
