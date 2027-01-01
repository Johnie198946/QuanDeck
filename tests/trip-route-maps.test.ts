import assert from 'node:assert/strict';
import {mapNodes,nodeLabel,routeLegs,routeStops,type GoogleNotePoint,type GoogleNoteRoute} from '../src/data/noteMap';
import {dailyJourney,dayMapRoute,tripMapOverview} from '../src/data/maps/studioRoute';
import {flightPins,airportCode} from '../src/data/maps/airportReference';
import {itineraryPoint} from '../src/data/maps/itineraryReference';
import {isAreaPoint} from '../src/data/maps/areaReference';
import {routeOptions} from '../src/data/maps/itineraryMap';
import {cachedRail,resolveRail,stationPairs} from '../src/data/maps/itineraryRail';
import {itineraryJourney} from '../src/data/maps/routeEvidence';
import {mapRequest} from '../src/data/maps/documentMapRoutes';
import {groundPins,publicTripLayers,publicPath,routeShape,railSource} from '../src/data/maps/publicTrip';
import {printTrip} from '../src/data/maps/printTrip';
import {planFromResult,newStudio,type JourneyMode,type JourneyRow,type StudioResult} from '../src/data/travelStudio';
import {scheduleEntry,reviseRide} from '../src/data/studioSchedule';
import {settledPlan} from '../src/data/maps/settledPlan';
import type {TripDay} from '../src/data/tripPlan';
import {exportStudio} from '../src/data/studioExport';
import {blankNote} from '../src/components/knowledge/noteDraft';
import type {JourneyReply} from '../src/data/noteTimetable';

const line=(mode:JourneyMode,from:string,to:string,a='',b=''):JourneyRow=>
  ['09:00','09:45',mode,to,from,to,'','','','plan','','',a,b];
const visit=(p:string,city:string)=>line('visit','',p,'',city);
const result=(days:JourneyRow[][]):StudioResult=>({
  mode:'plan',requestId:'outline-version-1',noteId:'source',revision:1,at:'2030-01-01T00:00:00Z',stats:[],sourceIds:[],raw:'',
  shape:{title:'山海行',area:'日本',answer:'',start:'2031-03-01',assumptions:[],check:[],document:'',
    places:[],profiles:[],sources:[],legs:[],tables:[],flights:[],days:days.map((events,i)=>({name:'山海 '+i,base:'',tip:'',food:'',events}))}
});
const tour=result([
  [line('flight','羽田机场','关西国际机场'),line('train','关西国际机场','京都駅'),visit('山门','京都'),visit('小桥','京都')],
  [visit('北公园','京都'),visit('南公园','京都')],
  [line('train','京都駅','金沢駅'),line('train','金沢駅','富山駅'),visit('海岸步道','富山'),line('train','富山駅','高山駅')],
  [line('bus','高山駅','山中巴士总站','高山','白川乡'),visit('民居','白川乡'),line('bus','山中巴士总站','高山駅','白川乡','高山')],
  [line('train','高山駅','名古屋駅'),line('train','名古屋駅','新大阪駅'),line('train','新大阪駅','関西空港'),line('flight','関西空港','羽田机场')],
]);
const plan=planFromResult(tour);
const original=JSON.stringify(plan);
const settings={start:tour.shape.start,zone:'Asia/Tokyo'};
const full=tripMapOverview(plan.days,[],settings)!;
const names=(map:GoogleNoteRoute)=>mapNodes(map).map(node=>nodeLabel(map,node));
assert.deepEqual(names(full),['D1 · 东京','D1 · 大阪','D1 · 京都','D2 · 京都','D3 · 京都','D3 · 金泽','D3 · 富山','D3 · 高山',
  'D4 · 高山','D4 · 白川乡','D4 · 高山','D5 · 高山','D5 · 名古屋','D5 · 大阪','D5 · 东京']);
assert.equal(JSON.stringify(plan),original);
const temple={label:'清水寺',locality:'京都'};
const exact=itineraryPoint(temple);
assert.deepEqual([exact.lon,exact.lat,exact.openSource],[135.7850028,34.9948306,'https://www.wikidata.org/wiki/Q221716']);
assert.equal(itineraryPoint({label:'兼六園',locality:'日本·石川·金泽'}).lon,136.6625);
for(const override of [{locality:undefined},{locality:'大阪'},{locality:'日本'},{label:'清水寺北门'},{address:'京都市内'},
  {lat:34},{lon:135},{personalPin:true as const},{kind:'酒店'},{placeId:'independent'},{openSource:'https://www.openstreetmap.org/node/9'}]){
  const point={...temple,...override};
  assert.equal(itineraryPoint(point),point);
}
const parks=planFromResult(result([[visit('清水寺','京都'),visit('三年坂','京都')],[visit('清水寺','京都'),visit('清水寺','大阪')]]));
const pre=JSON.stringify(parks);
const located=dayMapRoute(parks.days[0].items)!;
assert.equal(publicTripLayers(located).pins.length,2);
assert.equal(publicTripLayers(located).requests.length,1);
assert.equal(publicTripLayers(located).requests[0].mode,'walking');
const repeated=planFromResult(result([[visit('清水寺','京都')],[visit('三年坂','京都')],[visit('金阁寺','京都')]]));
const multi=tripMapOverview(repeated.days)!;
const combined=publicTripLayers(multi);
assert.deepEqual(combined.pins.map(p=>[p.label,p.visits]),[['D1–D3 · 京都',[0,1,2]]]);
assert.equal(new Set(routeStops(multi).map(p=>p.lon)).size,3);
assert.equal(combined.paths.length,0);
assert.equal(combined.requests.length,0);
// The interactive map groups cities. A standalone book of walking stops in
// just one city must not collapse every day's visits into one opaque number.
const cityBefore=JSON.stringify(repeated);
const book=(projectTripPlan:typeof repeated)=>exportStudio({...blankNote('x'),projectTripPlan},'html');
const indexOfTour=(html:string)=>html.match(/<section id="overview">([\s\S]*?)<\/section>/)?.[1]||'';
const cityIndex=indexOfTour(book(repeated));
assert.match(cityIndex,/全程地点图/);
for(const [day,label] of ['清水寺','三年坂','金阁寺'].entries()){
  assert.ok(cityIndex.includes(label));
  assert.equal(cityIndex.split('href="#day'+day+'-item0"').length-1,2);
}
assert.doesNotMatch(cityIndex,/段暂无轨迹|<title>第 1、2、3 站/);
assert.equal(JSON.stringify(repeated),cityBefore);
const oneDay=planFromResult(result([[visit('清水寺','京都'),visit('三年坂','京都')]]));
assert.doesNotMatch(book(oneDay),/href="#overview"|id="overview"/);
assert.match(book(oneDay),/当日路线位置示意/);
const twoDistricts=planFromResult(result([[visit('东街食堂','日本·东京·东京站'),visit('书铺','日本·东京·日本桥')]]));
assert.doesNotMatch(book(twoDistricts),/href="#overview"|id="overview"/);
assert.match(book(twoDistricts),/当日停靠顺序图/);
const edgePins=[{label:'西南口',lat:35.6,lon:139.72},{label:'东北口',lat:35.605,lon:139.74}]
  .map((p,i)=>({...p,openSource:'https://www.openstreetmap.org/node/'+(1230+i)}));
const edgeMap=printTrip({from:edgePins[0],mode:'walking',legs:[],stops:edgePins,showSequence:true},{day:2,rows:[1,4]});
assert.equal(edgeMap.match(/class="tap-pin"/g)?.length,2);
assert.match(edgeMap,/href="#day2-item4"/);
const loop=planFromResult(result([[visit('清水寺','京都'),visit('三年坂','京都')],[],[visit('清水寺','京都')]]));
const loopIndex=indexOfTour(book(loop));
assert.match(loopIndex,/<title>第 1、3 站/);
assert.match(loopIndex,/href="#day0-item1"/);
assert.match(loopIndex,/href="#day2-item0"/);
assert.doesNotMatch(loopIndex,/#day1-/);
const waiting=planFromResult(result([[visit('清水寺','京都')],[visit('柳桥小馆','京都'),visit('金阁寺','京都')]]));
const mixed=indexOfTour(book(waiting));
assert.match(mixed,/柳桥小馆/);
assert.match(mixed,/1 站仅列于清单/);
assert.doesNotMatch(mixed,/stroke-dasharray|驾车|步行\d/);
assert.equal(publicTripLayers({...multi,stops:routeStops(multi).map((p,i)=>i===1?{...p,lon:140}:p)}).pins.length,2);
assert.equal(publicTripLayers(located).paths.length,0);
assert.equal(publicTripLayers(dayMapRoute(parks.days[0].items,0,{localOnly:true})!).requests.length,0);
assert.equal(JSON.stringify(parks),pre);
assert.equal(dailyJourney(parks.days[1].items).stops.length,2);
assert.deepEqual(publicTripLayers(dayMapRoute(parks.days[1].items)!).missing,[1]);
const shuttle=planFromResult(result([[line('bus','高山駅','白川乡巴士总站','高山','白川乡')],[line('bus','高山駅','白川乡','高山','白川乡')]]));
const terminal=dayMapRoute(shuttle.days[0].items)!;
const regionOnly=dayMapRoute(shuttle.days[1].items)!;
assert.deepEqual(publicTripLayers(terminal).requests[0].to,[136.9068806,36.2620583]);
assert.equal(isAreaPoint(routeStops(terminal)[1]),false);
assert.equal(isAreaPoint(routeStops(regionOnly)[1]),true);
assert.equal(publicTripLayers(regionOnly).requests.length,0);
assert.equal(itineraryPoint({label:'雨晴海岸',locality:'高冈'}).lon,137.018722);
assert.equal(itineraryPoint({label:'雨晴海岸站',locality:'高冈'}).lon,undefined);
const named=(mode:'train'|'bus',title:string,from:string,to:string)=>{
  const row=line(mode,from,to);
  row[3]=title;
  const items=planFromResult(result([[row]])).days[0].items;
  return dayMapRoute(items,0,{localOnly:true})!;
};
const outbound=named('train','JR 特急 HARUKA','関西空港駅','京都駅');
const inbound=named('train','はるか','京都站','关西机场站');
assert.deepEqual(publicTripLayers(outbound).paths.map(p=>[p.relation,p.points.length]),[[18635200,185]]);
assert.deepEqual(publicTripLayers(inbound).paths.map(p=>[p.relation,p.points.length]),[[6665863,182]]);
assert.equal(stationPairs({...outbound,itinerary:{view:'day'}}).length,0);
assert.equal(publicTripLayers(outbound).requests.length,0);
assert.equal(publicTripLayers(named('bus','EX100','京都駅前','祇園バス停')).paths[0].relation,3646364);
assert.equal(publicTripLayers(named('bus','EX100','祇园巴士站','京都站前')).paths[0].relation,20667291);
for(const invalid of [named('train','不坐 HARUKA','関西空港駅','京都駅'),named('train','JR','関西空港駅','京都駅'),
  named('train','Haruka','关西国际机场','京都駅'),named('bus','EX100','京都站前','祇园'),
  named('bus','EX1000','京都站前','祇园巴士站'),named('bus','Haruka','関西空港駅','京都駅'),
  {...outbound,stops:routeStops(outbound).map(s=>({...s,personalPin:true as const}))},
  {...outbound,stops:routeStops(outbound).map(s=>({...s,placeId:'private'}))},
  {...outbound,stops:routeStops(outbound).map(s=>({...s,lat:30}))},
  {...outbound,legs:[{...routeLegs(outbound)[0],label:'其他线路'}]}])
  assert.equal(publicTripLayers(invalid).paths.length,0);
// The train's intermediate stops cut the same directed shape. No connection
// from a station centroid to the line, and no extra ride from the terminus.
const trainSection=(title:string,from:string,to:string)=>publicTripLayers(named('train',title,from,to)).paths[0];
const express=trainSection('特急はるか','新大阪駅','関西空港駅');
assert.equal(express.relation,6665863);
assert.deepEqual(express.points.slice(1),publicTripLayers(inbound).paths[0].points.slice(64));
assert.deepEqual(trainSection('HARUKA','京都駅','新大阪駅').points.at(-1),express.points[0]);
assert.equal(trainSection('JR HARUKA 28号','天王寺站','大阪站').relation,18635200);
assert.equal(trainSection('雷鸟号','京都站','敦贺站').relation,1943358);
assert.equal(trainSection('特急サンダーバード','敦賀駅','京都駅').relation,9827260);
assert.equal(trainSection('雷鸟号','京都站','金泽站'),undefined);
assert.equal(trainSection('雷鸟号','京都站','京都站'),undefined);
const busA='高山浓飞巴士中心',busB='白川乡巴士总站';
const depart=named('bus','去程',busA,busB),returnBus=named('bus','濃飛バス',busB,busA);
for(const [route,id,size] of [[depart,20687396,700],[returnBus,20687394,718]] as const){
  const layers=publicTripLayers(route);
  assert.equal(layers.requests.length,0);
  assert.deepEqual(layers.paths.map(p=>[p.mode,p.relation,p.points.length,p.schematic]),[['bus',id,size,false]]);
  assert.equal(layers.pins.length,2);
  const [a,b]=routeStops(route);
  assert.ok(routeShape(layers.paths[0].points,[a.lon!,a.lat!],[b.lon!,b.lat!],20));
}
assert.equal(itineraryPoint({label:'荻町',locality:'白川乡'}).lon,undefined);
assert.equal(itineraryPoint({label:'荻町城跡展望台',locality:'白川乡'}).openSource,'https://www.openstreetmap.org/node/2325707789');
assert.equal(itineraryPoint({label:busA,locality:'高山'}).openSource,'https://www.openstreetmap.org/node/4485247589');
for(const bad of [named('bus','去程','高山駅',busB),named('bus','回程',busB,'高山'),
  named('bus','浓飞巴士',busA,'白川乡'),named('bus','EX100',busA,busB),
  named('bus','不搭浓飞巴士',busA,busB),named('train','浓飞巴士',busA,busB),
  {...depart,stops:routeStops(depart).map(p=>({...p,locality:'京都'}))},
  {...depart,stops:routeStops(depart).map(p=>({...p,personalPin:true as const}))},
  {...depart,stops:routeStops(depart).map(p=>({...p,lon:139}))},
  {...depart,legs:routeLegs(depart).map(l=>({...l,suggested:true as const}))}])
  assert.equal(publicTripLayers(bad).paths.length,0);
const openGate:GoogleNotePoint={label:'香港国际机场'};
const flightAndDrive:GoogleNoteRoute={from:openGate,mode:'transit',showSequence:true,itinerary:{view:'day'},
  stops:[openGate,{label:'关西国际机场 (KIX)'},{label:'东口',lon:135.35,lat:34.51,openSource:'https://www.openstreetmap.org/node/123'}],
  legs:[{from:0,to:1,mode:'transit',crossing:'flight'},{from:1,to:2,mode:'driving'}]};
const gateLayers=publicTripLayers(flightAndDrive);
assert.deepEqual(groundPins(flightAndDrive,gateLayers.pins),[1,2]);
assert.deepEqual(groundPins({...flightAndDrive,itinerary:{view:'overview'}},gateLayers.pins),[1,2]);
assert.deepEqual(groundPins({...flightAndDrive,itinerary:undefined},gateLayers.pins),[]);
assert.deepEqual(groundPins(flightAndDrive,gateLayers.pins.slice(0,2)),[]);
assert.deepEqual(groundPins({...flightAndDrive,legs:[
  {from:0,to:1,mode:'transit',crossing:'flight'},
  {from:1,to:2,mode:'transit',crossing:'flight'}
]},gateLayers.pins),[]);
assert.equal(gateLayers.paths.length,1);
assert.equal(gateLayers.requests.length,0);
assert.deepEqual(gateLayers.paths[0].points,[[113.914862,22.31184],[135.244003,34.427299]]);
assert.match(printTrip(flightAndDrive),/OurAirports/);
assert.equal(airportCode('香港国际机场 (KIX)'),undefined);
assert.equal(airportCode('KIX T2'),undefined);
assert.equal(flightPins({...flightAndDrive,stops:[{...openGate,placeId:'private'},{label:'KIX',personalPin:true}]}).size,0);
assert.equal(flightPins({...flightAndDrive,legs:[{from:0,to:1,mode:'driving'}]}).size,0);
const again=publicTripLayers({...flightAndDrive,itinerary:{view:'overview',nodes:[
  {stop:0,day:0,label:'北港'},{stop:1,day:1,label:'北港'},{stop:2,day:2,label:'北港'}]},
  stops:Array(3).fill({label:'北港',lon:135.35,lat:34.51,openSource:'https://www.openstreetmap.org/node/123'})});
assert.equal(again.pins[0].label,'D1–D3 · 北港');
assert.equal(routeLegs(full).filter(l=>l.crossing==='flight').length,2);
const parts=plan.days.map((d,i)=>dayMapRoute(d.items,i,settings)!);
assert.deepEqual(parts.flatMap(routeStops),routeStops(full));
assert.deepEqual(parts.flatMap(routeLegs).map(l=>l.mode),routeLegs(full).map(l=>l.mode));
let end=0;
for(const part of parts){
  end+=routeStops(part).length;
  assert.ok(!routeLegs(full).some(l=>l.from<end&&l.to>=end));
}
assert.deepEqual(names(parts[3]),['高山駅','山中巴士总站','民居','山中巴士总站','高山駅']);
assert.equal(routeLegs(parts[4])[0].departure,'2031-03-05T00:00:00Z');
assert.equal(routeLegs(parts[3])[0].transitMode,'BUS');
assert.deepEqual(publicTripLayers(parts[3]).paths,[]);
assert.equal(routeLegs(parts[1])[0].suggested,true);
const moved=structuredClone(plan);
const ride=moved.days[2].items[0];
reviseRide(ride,'boat','湖东码头','湖西码头');
const next=tripMapOverview(moved.days,[],settings)!;
assert.notEqual(mapRequest(next),mapRequest(full));
assert.equal(routeLegs(next).filter(l=>l.crossing==='ferry').length,1);
assert.ok(routeStops(next).some(s=>s.label==='湖东码头'));
assert.ok(!routeStops(full).some(s=>s.label==='湖东码头'));
const b=dayMapRoute(moved.days[2].items,2,settings)!;
scheduleEntry(moved,structuredClone(ride),2,'07:15',30);
assert.notEqual(mapRequest(b),mapRequest(dayMapRoute(moved.days[2].items,2,settings)!));
assert.equal(tripMapOverview([]),undefined);
const long=Array.from({length:60},(_,n):TripDay=>({id:String(n),title:'',items:plan.days[4].items}));
assert.equal(routeStops(tripMapOverview(long)!).length,60*routeStops(parts[4]).length);
const gap=structuredClone(plan.days[1].items);
gap.splice(1,0,{id:'missing',title:'待定',category:'transport',images:[],body:''});
assert.equal(dailyJourney(gap).movements.length,0);
const special=planFromResult(result([[line('train','北站','南站')],[line('flight','南站','北站')]]));
const rail=result([[line('train','北站','南站')],[line('flight','南站','北站')]]);
const shape:[number,number][]=[[138,36],[138.004,35.997],[138.006,35.99],[138.01,35.98]];
rail.ground={points:[],rail:[],shuttles:[],media:[],windows:[],holidays:[],tracks:[{edition:'N02-25',company:'示例铁路',line:'南线',i:0,k:0,points:shape}]};
const ready=settledPlan(special,rail);
const railMap=dayMapRoute(ready.days[0].items)!;
assert.deepEqual(publicTripLayers(railMap).paths.map(p=>p.points),[shape]);
const revised=structuredClone(special);
reviseRide(revised.days[0].items[0],'bus','北站','南站');
assert.equal(publicTripLayers(dayMapRoute(settledPlan(revised,rail).days[0].items)!).paths.length,0);
assert.equal(publicTripLayers(railMap).requests.length,0);
assert.ok(!routeShape([shape[0],shape.at(-1)]));
assert.ok(!routeShape([shape[0],shape[0],shape.at(-1)]));
assert.ok(!routeShape([[1,1],[181,92],[2,2]]));
assert.ok(!routeShape(shape,shape.at(-1),shape[0]));
const a:GoogleNotePoint={label:'北站',lon:138,lat:36,openSource:railSource};
const c:GoogleNotePoint={label:'南站',lon:138.01,lat:35.98,openSource:railSource};
const sample:GoogleNoteRoute={itinerary:{view:'day'},showSequence:true,from:a,to:c,stops:[a,c],mode:'transit',
  legs:[{from:0,to:1,mode:'transit',transitMode:'BUS'}]};
const publicData=publicTripLayers(sample);
assert.equal(publicData.requests[0].mode,'bus');
assert.equal(publicData.paths.length,0);
assert.doesNotMatch(printTrip(sample),/顺序示意|stroke-dasharray/);
assert.match(printTrip(sample),/1 段暂无轨迹/);
const flight={...sample,legs:[{from:0,to:1,mode:'transit' as const,crossing:'flight' as const}]};
assert.equal(publicTripLayers(flight).paths[0].mode,'flight');
assert.match(printTrip(flight),/虚线为航班示意/);
assert.equal(publicTripLayers(flight).requests.length,0);
assert.equal(publicTripLayers({...sample,stops:[a,{...c,placeId:'no-redistribution'}]}).requests.length,0);
assert.equal(publicTripLayers({...sample,stops:[a,{...c,openSource:undefined,personalPin:true}]}).requests.length,0);
assert.equal(publicTripLayers({...sample,itinerary:{view:'day',localOnly:true}}).requests.length,0);
assert.equal(routeOptions(plan,newStudio('这次不联网',true)).localOnly,true);
const html=exportStudio({...blankNote('x'),projectTripPlan:ready},'html');
assert.match(html,/全程路线图/);
assert.match(html,/全程路线位置示意/);
assert.match(html,/D2 · /);
assert.match(html,/国土交通省/);
assert.doesNotMatch(html,/虚线为顺序示意/);
const reply=(coords:number[][],type='BUS'):JourneyReply=>({routes:[{polyline:{geoJsonLinestring:{coordinates:coords}},
  legs:[{steps:[{travelMode:'TRANSIT',transitDetails:{transitLine:{vehicle:{type}}}}]}]}]});
const check=(value:JourneyReply)=>itineraryJourney(value,sample.legs![0],[a,c]).routes.length;
assert.equal(check(reply(shape)),1);
assert.equal(check(reply(shape,'SUBWAY')),0);
assert.equal(check(reply([shape[0],shape[3]])),0);
assert.equal(check(reply([...shape].reverse())),0);
assert.equal(check({...reply(shape),roadReference:true}),0);
assert.equal(check({...reply(shape),geocodingResults:{destination:{partialMatch:true}}}),0);
assert.equal(itineraryJourney(reply(shape),flight.legs[0],[a,c]).routes.length,0);
async function run(){
  const unplaced=result([[line('bus','西门总站','港口车站')]]);
  const empty=planFromResult(unplaced);
  unplaced.ground={...rail.ground!,tracks:[],points:['西门总站','港口车站'].map((name,i)=>({
    name,matched:name,labels:[name],xy:shape[i*3],reference:'https://www.openstreetmap.org/node/'+(1000+i)}))};
  const enriched=settledPlan(empty,unplaced);
  assert.equal(publicTripLayers(dayMapRoute(enriched.days[0].items)!).requests.length,1);
  unplaced.ground.points!.push({...unplaced.ground.points![0],xy:[140,34]});
  assert.equal(publicTripLayers(dayMapRoute(settledPlan(empty,unplaced).days[0].items)!).requests.length,0);
  const manual=dayMapRoute(planFromResult(result([[line('train','大津駅','京都駅')]])).days[0].items)!;
  assert.equal(stationPairs(manual).length,1);
  assert.equal(stationPairs({...manual,itinerary:{view:'day',localOnly:true}}).length,0);
  assert.equal(stationPairs({...manual,legs:[{...manual.legs![0],googleOnly:true}]}).length,0);
  assert.equal(stationPairs({...manual,stops:manual.stops!.map(p=>({...p,personalPin:true}))}).length,0);
  const names=manual.stops!.map(p=>p.label);
  const payload={points:names.map((name,i)=>({name,xy:shape[i*3],reference:railSource})),
    tracks:[{...rail.ground!.tracks![0],labels:names}]};
  const found=await resolveRail(manual,async pairs=>{
    assert.deepEqual(pairs,[[...names,'']]);return payload;
  });
  assert.deepEqual(publicTripLayers(found).paths.map(p=>p.points),[shape]);
  assert.equal(publicTripLayers(manual).paths.length,0);
  assert.equal(stationPairs(cachedRail(manual)).length,0);
  assert.deepEqual(publicTripLayers(cachedRail(manual)).paths.map(p=>p.points),[shape]);
  assert.match(printTrip(manual),/国土交通省/);
  assert.equal(publicTripLayers(cachedRail({...manual,itinerary:{view:'day',localOnly:true}})).paths.length,0);
  assert.equal(publicTripLayers(cachedRail({...manual,stops:[...manual.stops!].reverse()})).paths.length,0);
  assert.equal(publicTripLayers(cachedRail({...manual,legs:[{...manual.legs![0],label:'新幹線'}]})).paths.length,0);
  const reversed=await resolveRail(manual,async()=>({...payload,tracks:[{...payload.tracks[0],labels:[...names].reverse()}]}));
  assert.equal(publicTripLayers(reversed).paths.length,0);
  let fresh=true;
  assert.equal(await resolveRail(manual,async()=>{fresh=false;return payload},()=>fresh),manual);
  const other={...manual,legs:[{...manual.legs![0],label:'JR'}]};
  const pieces=[[shape[0],[138.002,35.997] as [number,number],shape[1]],
    [shape[2],[138.009,35.986] as [number,number],shape[3]]];
  const fragments={...payload.tracks[0],pieces};
  const partial=await resolveRail(other,async()=>({points:payload.points,tracks:[],partial:[fragments]}));
  assert.deepEqual(publicTripLayers(partial).paths.map(p=>[p.points,p.partial]),pieces.map(p=>[p,true]));
  assert.equal(publicTripLayers(partial).requests.length,1);
  assert.equal(routeLegs(partial)[0].railway,undefined);
  assert.equal(JSON.stringify(partial).includes('pieces'),false);
  assert.equal(publicTripLayers(cachedRail(other)).paths.length,2);
  assert.match(printTrip(other),/1 段轨迹不完整/);
  const bad=await resolveRail(other,async()=>({points:payload.points,tracks:[],partial:[{...fragments,pieces:[pieces[0],pieces[1].slice(1)]}]}));
  assert.deepEqual(publicTripLayers(bad).paths,[]);
  let kind='short',calls=0;
  Object.defineProperty(globalThis,'window',{value:{quandeckDesktop:{atlasArtTrack:async(args:unknown)=>{
    calls++;assert.deepEqual(args,{mode:'bus',from:shape[0],to:shape.at(-1)});
    return kind==='short'?[shape[0],shape[3]]:shape;
  }}}});
  assert.equal(await publicPath(publicData.requests[0]),undefined);
  kind='full';
  const [one,two]=await Promise.all([publicPath(publicData.requests[0]),publicPath({...publicData.requests[0],leg:7})]);
  assert.deepEqual(one?.points,shape);
  assert.equal(two?.leg,7);
  assert.deepEqual(publicTripLayers(sample,true).paths.map(p=>p.points),[shape]);
  assert.match(printTrip(sample),/实线为已核实的路线/);
  assert.doesNotMatch(printTrip(sample),/暂无轨迹/);
  assert.match(printTrip({...sample,stops:[c,a]}),/1 段暂无轨迹/);
  assert.match(printTrip({...sample,legs:[{from:0,to:1,mode:'walking'}]}),/1 段暂无轨迹/);
  assert.match(printTrip({...sample,itinerary:{view:'day',localOnly:true}}),/1 段暂无轨迹/);
  assert.equal(calls,2);
  console.log('Itinerary overview, ordered visits, changed plans, privacy, validated tracks and print passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
