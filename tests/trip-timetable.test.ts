import assert from 'node:assert/strict';
import {newTripItem,emptyTripPlan,type TripItem} from '../src/data/tripPlan';
import {boardingAdvice,checkGoogleTimetable,checkService,localTripOnly,plannedServices,serviceZone,type ServiceHost} from '../src/data/tripTimetable';
import {visitConnection,type VisitLink} from '../src/data/tripTransfers';
import type {JourneyReply} from '../src/data/noteTimetable';
import {assessTrip,connectionNotice,withServiceNotices} from '../src/data/tripPace';
import {boardingWindow} from '../src/data/studioSchedule';
import type {JourneyDetail} from '../src/data/travelStudio';

// Test fixtures only. None of these clock values is an actual published service.
const day='2027-02-06',now=Date.parse('2027-01-30T01:00:00Z');
function stop(title:string,start:string,minutes:number,mode:JourneyDetail['mode']='visit'):TripItem{
  return {...newTripItem(title),visitTime:{start,minutes},journey:{mode,from:'京都站',to:'新大阪站',end:'',turn:'turn',fare:'',basis:'plan',backup:'',sources:[]}};
}
const walk=stop('出站步行','09:35',25,'walk');
const train=stop('新干线','10:10',20,'train');
const plan=emptyTripPlan('示例');
plan.days[0].items=[walk,train];
const first=plan.days[0];
assert.equal(plannedServices(plan,'日本').length,0);
plan.schedule={startDate:day,automaticIds:[],heldIdeaIds:[]};
assert.equal(serviceZone('泰国·曼谷'),'Asia/Bangkok');
assert.equal(serviceZone('日本、泰国'),'');
assert.equal(serviceZone('美国'),'');
assert.deepEqual(boardingWindow(walk,train),{minimum:15,goal:30,important:true,credit:0});
const urgent=connectionNotice(first)!;
assert.equal(urgent.urgent,true);
assert.match(urgent.reason,/只剩 10 分钟.*09:40.*09:55.*不足 15 分钟/);
assert.match(boardingAdvice(train)!,/09:40.*京都站.*09:55/);
assert.match(boardingAdvice(stop('指定席','00:15',30,'train'))!,/前一日 23:45.*00:00/);
assert.equal(boardingAdvice(stop('市内地铁','10:10',30,'train')),undefined);
assert.equal(plannedServices(plan,'日本')[0].after,'10:30');
assert.equal(plannedServices({...plan,schedule:{...plan.schedule,startDate:'2027-02-29'}},'日本').length,0);
const copy=structuredClone(plan);
train.timeLocked=true;
assert.equal(plannedServices(plan,'日本')[0].after,'10:10');
delete train.timeLocked;
assert.deepEqual(plan,copy);
train.visitTime!.start='10:15';
assert.equal(connectionNotice(first)?.urgent,false);
assert.equal(plannedServices(plan,'日本')[0].after,'10:30');
train.visitTime!.start='10:30';
assert.equal(connectionNotice(first),undefined);
const [query]=plannedServices(plan,'日本');
assert.equal(query.departure,day+'T01:30:00Z');
for(const bad of ['我家附近站','客户公司站','酒店大门','住处','086-1234567','京都站\n地址','家庭住址站']){
  train.journey!.from=bad;
  assert.equal(plannedServices(plan,'日本').length,0,bad);
}
train.journey!.from='京都站';
assert(localTripOnly('请不要联网，一切只用本机'));
assert(localTripOnly('不用 Google 查班次'));
assert(!localTripOnly('请查这天的时间'));
const ride=(depart='01:30',arrive='01:50',station='新大阪駅',vehicle='HIGH_SPEED_TRAIN')=>({
  travelMode:'TRANSIT',
  transitDetails:{stopDetails:{departureStop:{name:'京都駅'},arrivalStop:{name:station},
    departureTime:day+'T'+depart+':00Z',arrivalTime:day+'T'+arrive+':00Z'},
    transitLine:{name:'示例新幹線',vehicle:{type:vehicle},agencies:[{name:'示例公司',uri:'https://example.org/train'}]}}
});
const reply=(...steps:ReturnType<typeof ride>[]):JourneyReply=>({source:'Google Maps',routes:[{duration:'1200s',legs:[{steps}]}]});
const valid=reply(ride());
const match=checkGoogleTimetable(query,valid);
assert.equal(match?.status,'matches');
assert.match(match!.label,/10:30–10:50/);
assert.equal(match?.agencies?.[0].name,'示例公司');
assert.equal(checkGoogleTimetable({...query,limit:649},valid)?.status,'tight');
assert.equal(checkGoogleTimetable(query,reply(ride('01:40','02:00')))?.status,'different');
for(const candidate of [reply(ride(),ride()),reply(ride('01:20')),reply(ride('01:45','01:30')),
  reply(ride('01:30','01:50','大阪駅')),reply(ride('01:30','01:50','新大阪駅','BUS')),
  {...valid,source:'其他'}, {...valid,roadReference:true}, {...valid,geocodingResults:{origin:{partialMatch:true}}},
  {...valid,geocodingResults:{destination:{geocoderStatus:{code:3}}}}]){
  assert.equal(checkGoogleTimetable(query,candidate),undefined);
}
assert.equal(checkGoogleTimetable({...query,day:'2027-02-07'},valid),undefined);
const link:VisitLink={id:'v',key:'k',gap:70,day,zone:query.zone,query:{mode:'transit',
  from:{label:'A'},to:{label:'B'},departure:day+'T01:00:00Z',googleOnly:true}};
const rejected=visitConnection(link,reply(ride('01:14','01:34')))!;
assert.equal(rejected.status,'tight');
assert.match(rejected.label,/换乘仅 14 分钟.*不足 15 分钟.*不建议赶这班.*09:44.*09:59/);
assert.doesNotMatch(rejected.label,/示例新幹線/);
const alternative=visitConnection(link,{source:valid.source,routes:[...reply(ride('01:14','01:34')).routes,...valid.routes]});
assert.equal(alternative?.status,'matches');
const before=assessTrip(plan,[],{favorites:[]});
const updated=withServiceNotices(before,plan,new Map([[train.id,checkGoogleTimetable({...query,limit:649},valid)!]]));
assert.equal(updated.days[0].notice?.urgent,true);
assert.equal(updated.days[0].notice?.id,train.id);
assert.equal(updated.first,0);
assert.equal(withServiceNotices(before,plan,new Map([[train.id,match!]])),before);
assert.equal(withServiceNotices(before,plan,new Map([['other',rejected]])),before);
assert.equal(visitConnection(link,reply(ride('01:15','01:35')))?.status,'tight');
assert.match(visitConnection(link,reply(ride('01:18','01:38')))!.label,/换乘仅 18 分钟/);
const comfortable=visitConnection(link,{source:valid.source,routes:[...reply(ride('01:15','01:35')).routes,...valid.routes]});
assert.equal(comfortable?.status,'matches');
assert.match(comfortable!.label,/50 分钟/);
assert.equal(visitConnection({...link,gap:40},valid)?.status,'tight');
const onFoot:JourneyReply={source:'Google Maps',routes:[{duration:'601s',legs:[{steps:[{travelMode:'WALK',staticDuration:'601s'}]}]}]};
assert.equal(visitConnection(link,onFoot),undefined);
const walking:VisitLink={...link,gap:10,query:{...link.query,mode:'walking'}};
assert.equal(visitConnection(walking,valid),undefined);
assert.match(visitConnection(walking,onFoot)!.label,/步行约 11 分钟，还差 1 分钟/);

async function verifyLookups(){
  const calls:string[]=[];
  const host:ServiceHost={
    noteRouteChoices:async req=>{
      assert.deepEqual(req,{from:{label:'京都站'},to:{label:'新大阪站'},mode:'transit',departure:query.departure,googleOnly:true,transitMode:'RAIL'});
      calls.push('google');return valid;
    },
    laterTrains:async req=>{
      assert.deepEqual(req,{from:'京都站',to:'新大阪站',day,after:'10:30',kind:'bullet',operatorOnly:true});
      calls.push('operator');
      return [{operator:true,dep:'10:30',arr:'10:50',url:'https://timetables.jreast.co.jp/example'}];
    }
  };
  assert.equal((await checkService(query,host,true,now)).status,'matches');
  assert.deepEqual(calls,['google']);
  const noHit:ServiceHost={...host,noteRouteChoices:async()=>{calls.push('missing');return {source:'Google Maps',routes:[]}}};
  const reference=await checkService(query,noHit,true,now);
  assert.equal(reference.source,'运营方');
  assert.equal(reference.status,'different');
  assert.match(reference.label,/出行日待核/);
  assert.deepEqual(calls,['google','missing','operator']);
  assert.equal((await checkService(query,noHit,false,now)).source,'运营方');
  assert.deepEqual(calls,['google','missing','operator','operator']);
  assert.equal((await checkService(query,{noteRouteChoices:async()=>({issue:'403',routes:[]})},true,now)).status,'access');
  const hostile:ServiceHost={laterTrains:async()=>[{operator:true,dep:'10:30',arr:'10:50',url:'https://timetables.jreast.co.jp.example.org/'}]};
  assert.equal((await checkService(query,hostile,false,now)).status,'unknown');
  assert.equal((await checkService(query,host,true,now-150*86400000)).status,'window');
  assert.equal((await checkService(query,host,true,now,()=>false)).status,'unknown');
  assert.deepEqual(calls,['google','missing','operator','operator']);
}
verifyLookups().then(()=>console.log('timed stops, connection boundaries, direct train, walking gap, operator fallback, local-only and stale lookups verified'));
