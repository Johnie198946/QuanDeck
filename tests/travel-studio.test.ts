import {settledPlan} from '../src/data/maps/settledPlan';
import {readPersonalPin,personalStops,setPersonalPin,visitPin,setStationPin,pinMode} from '../src/data/maps/personalPin';
import {usableTripPoint} from '../src/data/maps/publicTrip';
import {currentVenues,venueUpdates,updateVenue} from '../src/data/venueUpdate';
import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {mutateKnowledge,readKnowledge,setLibraryFavorite} from '../src/data/knowledgeStore';
import {applyDraft,createStudio,editStudio,removeItem,scheduleItem,setFavorite,setStudioPlan,
  startFromNote,undoDraft,probeStudioLinks,verifyStudioPictures,writeStudioText,writePaperField,writeStudioAppendix,canSync} from '../src/data/studioStore';
import {cardMarkdown,sentenceBlock,sentenceFields,flipCheck} from '../src/data/sentenceCards';
import {documentAppendix,dayBody,manualBody,nearbyPlaces,planFromResult,planIntent,studioPlaces,
  activityPhotos,studioContext,travelDay,placeItem,resultPlaces,dateNotice,subjectCover,discoveryOrder,inspirationQuery,
  draftDayLabel,draftRailLabel,type StudioResult,type TravelProfile,type JourneyRow} from '../src/data/travelStudio';
import {dailyJourney,walkSteps,walkingMap,pendingLocations,legNotice,tripMapOverview,travelConnections,visitWindow,connectionQuestion} from '../src/data/maps/studioRoute';
import {printTrip} from '../src/data/maps/printTrip';
import {publicTripLayers,usableOpenPoint,stopSequence,singlePinJourney} from '../src/data/maps/publicTrip';
import {remainingReview} from '../src/data/tripReview';
import {onward,tripChecks} from '../src/data/studioConnections';
import {budgetFor,checkedService,categoryTotals,stayReferences,optionalCosts} from '../src/data/studioBudget';
import {mapRequest} from '../src/data/maps/documentMapRoutes';
import {availableTime,overlaps,plannedVisits,mappedVisits,routeArrival,scheduleEntry,rideConflict,reviseRide} from '../src/data/studioSchedule';
import {collectImages} from '../src/data/exportImages';
import {exportStudio,tripImageUrls} from '../src/data/studioExport';
import {travelMapsUrl} from '../src/data/travelRoute';

// Pointing into a station by coordinates can lead to a shop inside the building.
const railPin={label:'甲野駅',address:'〒000-0000 福島県甲野市',lat:37,lon:140,openSource:'https://www.wikidata.org/wiki/Q1'};
const mapURL=new URL(travelMapsUrl(railPin,{...railPin,label:'東空港第3ターミナル駅',address:undefined}));
assert.equal(mapURL.searchParams.get('origin'),'甲野駅 福島県');
assert.equal(mapURL.searchParams.get('destination'),'東空港第3ターミナル駅');
assert.equal(mapURL.searchParams.get('travelmode'),'transit');
assert.equal(new URL(travelMapsUrl({...railPin,label:'甲野駅カフェ'})).searchParams.get('query'),'37,140');
assert.equal(new URL(travelMapsUrl({...railPin,placeId:'abc'})).searchParams.get('query_place_id'),'abc');
assert.equal(new URL(travelMapsUrl({...railPin,openSource:undefined})).searchParams.get('query'),'37,140');

const cache=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(key:string)=>cache.get(key)??null,setItem:(k:string,v:string)=>cache.set(k,v)}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const start='2030-04-30',at='2030-01-04T12:00:00Z';
const src='https://example.org/park';
const photo=(n:number)=>({url:'https://img.example.org/p'+n+'.jpg',page:src,caption:'星空',credit:'公园'});
const profile=(id:string):TravelProfile=>({id,address:'1 Street',intro:'公园',history:'',play:'看日落',
  season:'春',fee:'',transport:'',hours:'',booking:'',tips:'',photos:[photo(1)],links:[],sources:'s'});
const leg:JourneyRow=['09:00','10:00','train','列车','东岸駅','西岸駅','从东到西','A','s','reference','','下班车'];
const back:JourneyRow=['13:00','13:30','train','返程','西岸駅','东岸駅','返程','A','s','reference','',''];
const visit:JourneyRow=['10:12','11:15','visit','公园','西岸駅','公园','拍照','C','s','plan','',''];
const data:StudioResult={mode:'plan',requestId:'t1',noteId:'n1',revision:1,at,sourceIds:['n1@1'],raw:'',stats:[],
  shape:{title:'海岸漫游',answer:'早上出发',area:'东岸',document:'',assumptions:[],check:[],start,
    days:[{name:'第一站',events:[leg,visit,back],base:'东岸',food:'海边',tip:''},
      {name:'第二站',events:[leg],base:'',food:'',tip:''}],
    tables:[],legs:[],flights:[],sources:[['s','公园',src]],
    places:[['A','东岸駅','湾区','车站','出发','s','东岸駅',null,null,'',''],
      ['B','西岸駅','湾区','车站','换乘','s','西岸駅',null,null,'',''],
      ['C','公园','湾区','摄影','看日落','s','公园',null,null,'','']],
    profiles:['A','B','C'].map(profile)},
  ground:{media:[],windows:[],rail:[],holidays:[],shuttles:[],
    points:[['A','东岸駅'],['B','西岸駅'],['C','公园']].map(([id,name],i)=>({id,name,labels:[name],matched:name,
      xy:[100+i*.008,35],reference:'https://www.openstreetmap.org/node/'+(i+1)}))}};
// No station profile was available at adoption. Keep direct journeys,
// interchange and the return map in sync after geometry arrives.
{
  const r=structuredClone(data);
  r.shape.places=[];r.shape.profiles=[];r.ground!.points=[];
  r.shape.days[0].events=[leg,['10:00','10:30','visit','换车','西岸駅','西岸駅','','','s','plan','',''],back];
  const plan=planFromResult(r);
  const session={turns:[],activePlanId:r.requestId,planning:true} as unknown as import('../src/data/travelStudio').Studio;
  const station=plan.days[0].items[0].map!.to!;
  const evidence={label:station.label,lat:35.5,lon:140,lines:['西线']};
  assert.equal(pinMode(personalStops(plan.days[0].items,station),station),'rail');
  assert.throws(()=>setPersonalPin(plan,session,0,station,'35.4,140.5'),/已锁定/);
  assert.throws(()=>setStationPin(plan,session,0,station,{...evidence,label:'新西岸駅'}),/无法确认/);
  const checked=structuredClone(plan);
  setStationPin(checked,session,0,station,evidence);
  assert.equal(checked.days[0].items[2].map!.from.lat,35.5);
  assert.ok(usableOpenPoint(checked.days[0].items[1].map!.from));
  assert.equal(checked.days[0].items[0].visitTime!.start,'09:00');
  assert.equal(checked.days[1].items[0].map!.to!.lat,undefined);
  r.ground!.tracks=[{i:0,k:0,edition:'N02-25',line:'西线',company:'西社',points:[[140,35],[140,35.5]]}];
  const fixed=settledPlan(plan,r);
  assert.equal(fixed.days[0].items[1].map!.from.lat,35.5);
  assert.equal(fixed.days[0].items[2].map!.from.lat,35.5);
  assert.equal(fixed.days[0].items[0].map?.legs?.[0]?.railway?.line,'西线');
  assert.equal(fixed,settledPlan(fixed,r));
  assert.equal(plan.days[0].items[0].map!.to!.lat,undefined);
  plan.days[0].items[0].journey!.to='已改站';
  assert.equal(settledPlan(plan,r).days[0].items[0].map!.legs![0].railway,undefined);
}
{
  const r=structuredClone(data);
  r.shape.days[0].events=[['09:00','09:20','walk','步行','西岸駅','公园','','C','s','plan','',''],visit];
  const pts=r.ground!.points!;
  pts[2].xy=[102,35];
  const old=planFromResult(r);
  pts[1].reference='https://ja.wikipedia.org/wiki/West';
  assert.equal(resultPlaces(r)[2].point.lat,undefined);
  assert.equal(planFromResult(r).days[0].items[0].map!.to!.lat,undefined);
  const held=settledPlan(old,r);
  assert.equal(held.days[0].items[1].map!.from.lon,undefined);
  assert.equal(held.days[0].items[0].map!.to!.lat,undefined);
  assert.equal(held.days[0].items[0].map!.from.lat,35);
  assert.equal(old.days[0].items[0].map!.to!.lat,35);
  pts[2].xy=[100.012,35];
  assert.equal(resultPlaces(r)[2].point.lat,35);
}
// A new address must be deliberately adopted and update both walks, not
// move a confirmed reservation or silently attach another branch's pin.
for(const newerRegion of ['北县山町','北县风谷郡山町']){
  const placeNote=structuredClone(data);
  const name='星野喫茶';
  placeNote.shape.places[2]=['C',name,'北县山町','咖啡店','午餐','s',name,null,null,'',''];
  placeNote.shape.profiles[2].address='北县山町松林路12号';
  placeNote.shape.days[0].events=[
    ['10:00','10:12','walk','步行','西岸駅',name,'','C','s','plan','',''],
    ['10:12','11:15','visit','午餐',name,name,'午餐自理','C','s','plan','',''],
    ['11:15','11:30','walk','返回',name,'西岸駅','','B','s','plan','','']
  ];
  const prior=resultPlaces(placeNote)[2];
  const plan=planFromResult(placeNote);
  const response=structuredClone(placeNote);
  response.requestId='t2';response.shape.places[2][2]=newerRegion;
  response.shape.profiles[2].address='〒123-4567 北县山町松林路3号。另一份记录待核。';
  response.shape.profiles[2].photos=[photo(2)];
  response.ground!.points=[];
  const session:import('../src/data/travelStudio').Studio={kind:'travel',activePlanId:'t1',seed:'午餐',turns:[placeNote,response].map(result=>({
    id:result.requestId,result,at,question:'午餐',mode:'explore'})),clips:[],favorites:[]};
  const propose=()=>venueUpdates(plan,session,studioPlaces(session));
  assert.ok(studioPlaces(session).find(p=>p.key===prior.key)!.profile.address.endsWith('12号'));
  const [proposal]=propose();
  assert.equal(proposal.items.length,3);
  assert.notEqual(proposal.next.key,prior.key);
  const [arrive,stay,leave]=plan.days[0].items;
  stay.confirmedBooking=true;
  assert.throws(()=>updateVenue(plan,session,proposal.token),/已锁定/);
  delete stay.confirmedBooking;
  assert.throws(()=>updateVenue(plan,session,'obsolete'),/重新核对/);
  updateVenue(plan,session,proposal.token);
  for(const pt of [arrive.map!.to,stay.map!.from,leave.map!.from,leave.map!.stops![0]]){
    assert.ok(pt?.address?.endsWith('3号'));
    assert.equal(pt!.openSource,undefined);
  }
  assert.equal(leave.journey!.placeKey,resultPlaces(placeNote)[1].key);
  assert.equal(stay.journey!.turn,'t1');
  assert.ok(stay.body.includes('午餐自理'));
  assert.equal(stay.visitTime!.start,'10:12');
  assert.equal(stay.journey!.placeKey,proposal.next.key);
  assert.equal(propose().length,0);
  assert.equal(currentVenues(plan,studioPlaces(session)).filter(p=>p.name===name).length,1);
  assert.ok(session.lastAdjustment?.days[0].items[1].map?.from.address?.endsWith('12号'));
  const address=stay.map!.from;
  assert.equal(personalStops(plan.days[0].items,address).length,3);
  assert.equal(usableTripPoint(address),false);
  const before=JSON.stringify(plan.days[0].items);
  for(const invalid of ['91.0000,20.000','12.04,181.35','0.0,0.0','longitude,latitude','-5.6<&1', '155.012,38.456'])
    assert.equal(readPersonalPin(invalid),undefined);
  assert.throws(()=>setPersonalPin(plan,session,0,address,'0,0'),/纬度/);
  assert.throws(()=>setPersonalPin(plan,session,0,{...address,openSource:src},'35.01,100.01'),/已更改/);
  setPersonalPin(plan,session,0,address,'35.011221 ， 100.000555');
  const saved=stay.map!.from;
  assert.ok(!usableOpenPoint(saved)&&usableTripPoint(saved));
  assert.equal(visitPin(plan,address)?.lat,35.011221);
  assert.equal(arrive.map!.to!.lon,100.000555);
  assert.equal(leave.map!.from.lat,35.011221);
  assert.ok(travelMapsUrl(saved).includes('35.011221%2C100.000555'));
  const drawn=dailyJourney(plan.days[0].items).route!;
  const path=publicTripLayers(drawn);
  // Include the exact JSON contract used by GoogleNoteMap and the fallback
  // layer. A pin without its provenance disappears from the actual map.
  assert.deepEqual(publicTripLayers(JSON.parse(mapRequest(drawn))),path);
  assert.ok(path.pins.find(pin=>pin.lat===35.011221));
  assert.ok(!path.paths.some(line=>line.schematic));
  assert.ok(!path.requests.some(line=>[line.from,line.to].some(p=>p[1]===35.011221)));
  assert.throws(()=>setPersonalPin(plan,session,0,address,'35.022,100.014'),/已更改/);
  setPersonalPin(plan,session,0,saved,null);
  assert.equal(JSON.stringify(plan.days[0].items),before);
}
const turn={id:data.requestId,at,question:'看日落',mode:'plan' as const,result:data};
const read=async(id='n1')=>(await readKnowledge()).notes.find(n=>n.id===id)!;

async function run(){
  assert.equal(planIntent('我想去日本玩11天，拍火车，留一天去东京购物'),true);
  assert.equal(planIntent('第4天巴士时刻表再帮我查一下'),false);
  assert.equal(planIntent('冬天去日本玩几天，先聊聊有哪些地方值得去'),false);
  assert.equal(planIntent('帮我查2月14日的机票'),false);
  assert.equal(travelDay(start,1),'2030-05-01');assert.equal(travelDay(undefined,2),'');
  const unresolved=[{label:'观景台入口'},{label:'同名站',address:'南站'},{label:'观景台入口'},{label:'同名站',address:'西站'}];
  assert.deepEqual(pendingLocations(unresolved).map(x=>x.count),[2,1,1]);
  assert.equal(unresolved.length,4);
  const oldReview=structuredClone(data);
  oldReview.shape.days[0].events=[
    ['09:00','09:40','bus','公共巴士','东岸駅','南桥','周日运行。','A','s','reference','','若停运则返回。'],
    ['10:00','11:00','visit','拍列车','南桥','南桥','10:35经过山间铁路桥。','A','s','plan','','']];
  oldReview.review={issues:[],changed:[],done:true,left:[
    {kind:'holiday',day:1,why:'当天是周日或节假日，请核对巴士是否运行。',level:9},
    {kind:'passage',day:1,why:'「拍列车」缺实拍参考时刻。',level:4}]};
  assert.equal(remainingReview(oldReview).length,0);
  assert.equal(oldReview.review.left.length,2);
  oldReview.shape.days[0].events[0][6]='周日停运';
  oldReview.shape.days[0].events[1][6]='11:10经过山间铁路桥。';
  assert.equal(remainingReview(oldReview).length,2);
  const stationOnly=structuredClone(data);
  stationOnly.shape.days[0].events=[
    ['09:20','10:00','visit','拍车站建筑','东岸駅','东岸駅','站房外观，本段不预设拍摄列车。','A','s','plan','',''],
    ['11:00','11:30','visit','站外短拍雪景','东岸駅','东岸駅','不进站台拍车，也不以停站列车为拍摄目标。','A','s','plan','',''],
    ['12:30','13:10','visit','列车摄影','东岸駅','东岸駅','拍摄发车。','A','s','plan','入站费用待查','']];
  stationOnly.review={issues:[],changed:[],done:true,left:stationOnly.shape.days[0].events.map(e=>({
    kind:'stationPhoto',day:1,why:'「'+e[3]+'」需要到发时间',level:3}))};
  const stationPlan=planFromResult(stationOnly);
  const alertsAtStation=tripChecks(stationPlan,stationOnly);
  assert.deepEqual(alertsAtStation.filter(x=>x.why.includes('到发时间')).map(x=>x.why),['「列车摄影」需要到发时间']);
  const ticketRows=()=>budgetFor(stationPlan,stationOnly).missing.filter(x=>x.category==='ticket');
  const gate=ticketRows()[0];
  assert.equal(gate.label,'东岸駅 · 站台票');
  stationOnly.budget={prices:[],missing:[gate],passes:[]};
  assert.equal(ticketRows().length,1);
  stationOnly.budget={prices:[{...gate,unit:'person',currency:'JPY',low:160,high:160,note:'站台票',source:src}],missing:[],passes:[]};
  assert.equal(ticketRows().length,0);
  const quoted=stationOnly.budget.prices[0];
  const sampleCosts=[quoted,{...quoted,category:'ride' as const,low:300,high:380},
      {...quoted,currency:'HKD'},{...quoted,unit:'room' as const}];
  assert.deepEqual(categoryTotals(sampleCosts,quoted).map(t=>[t.category,t.low,t.high]),[['ride',300,380],['ticket',160,160]]);
  assert.equal(categoryTotals(sampleCosts,sampleCosts[2]).length,0);
  const venue=structuredClone(data);
  venue.shape.days[0].events=[['10:00','11:00','visit','日归泡汤','公园','公园','','C','s','plan','','']];
  venue.shape.profiles[2].admission={start:'12:30',end:'20:00',last:'19:00',closed:[3],count:2,operator:true};
  const outing=planFromResult(venue);
  assert.ok(tripChecks(outing,venue).some(x=>x.why.includes('12:30')));
  outing.days[0].items[0].visitTime={start:'12:45',minutes:60};
  assert.ok(!tripChecks(outing,venue).some(x=>x.why.includes('日归')));
  outing.days[0].items[0].visitTime={start:'19:15',minutes:30};
  assert.ok(tripChecks(outing,venue).some(x=>x.why.includes('最晚 19:00')));
  outing.days[0].items[0].visitTime={start:'13:30',minutes:30};
  outing.schedule!.startDate='2030-05-01';
  assert.ok(tripChecks(outing,venue).some(x=>x.why.includes('休馆')));
  const p=planFromResult(data);
  const route=dailyJourney(p.days[0].items);
  const [outbound,parkVisit,returnTrip]=p.days[0].items;
  const again=p.days[1].items[0];
  assert.equal(travelConnections(p.days,1).current?.item.id,again.id);
  assert.equal(travelConnections(p.days,0,returnTrip.id).current?.before?.id,parkVisit.id);
  assert.equal(travelConnections(p.days,1,'deleted').current?.item.id,again.id);
  assert.equal(travelConnections([...p.days,{...p.days[1],items:[parkVisit]}],2).current,undefined);
  assert.equal(visitWindow(parkVisit),'10:12–11:15');
  assert.equal(connectionQuestion(p.days,'deleted',start,'train'),undefined);
  const question=connectionQuestion(p.days,returnTrip.id,start,'train')!;
  assert.match(question,/第 1 天 2030-04-30.*西岸駅 到 东岸駅/);
  assert.match(question,/13:00–13:30 返程/);
  assert.match(question,/之前 09:00–10:00 列车.*10:12–11:15 公园/);
  assert.match(question,/最迟联系日期/);
  assert.doesNotMatch(connectionQuestion(p.days,again.id,'2030-05-01','train')!,/公园|返程/);
  assert.match(connectionQuestion(p.days,outbound.id,start,'bus')!,/之后 10:12–11:15 公园/);
  assert.deepEqual(route.stops.map(v=>v.label),['东岸駅','西岸駅','公园','西岸駅','东岸駅']);
  assert.equal(route.stopByItem.get(p.days[0].items[0].id),1);
  assert.equal(route.stops[0]===route.stops.at(-1),false);
  const lunch={...parkVisit,id:'meal',title:'午餐',visitTime:{start:'11:30',minutes:45}};
  const market={...parkVisit,id:'shopping',title:'买纪念品',visitTime:{start:'12:15',minutes:30}};
  const revisit={...parkVisit,id:'return',title:'再次入园',visitTime:{start:'15:00',minutes:30}};
  const many=dailyJourney([outbound,parkVisit,lunch,market,returnTrip,revisit]);
  assert.equal(many.visitIds[2],parkVisit.id);
  assert.deepEqual(many.activities[2].map(x=>x.id),[parkVisit.id,lunch.id,market.id]);
  assert.deepEqual(many.activities.at(-1)?.map(x=>x.id),[revisit.id]);
  assert.equal(many.stopByItem.get(lunch.id),2);
  assert.equal(many.stopByItem.get(revisit.id),5);
  assert.equal(many.stops.length,6);
  const repeats=structuredClone(data);
  repeats.shape.days=[stationOnly.shape.days[0],stationOnly.shape.days[0]];
  repeats.review={issues:[],changed:[],done:true,left:[{kind:'repeatWalk',day:2,comparedDay:1,why:'重复拍摄',level:4}]};
  const duplicateWalkPlan=planFromResult(repeats);
  assert.ok(tripChecks(duplicateWalkPlan,repeats).some(v=>v.why==='重复拍摄'));
  duplicateWalkPlan.days[0].items[0].visitTime!.start='08:15';
  assert.ok(!tripChecks(duplicateWalkPlan,repeats).some(v=>v.why==='重复拍摄'));
  const a={label:'森林站',lon:139,lat:38,openSource:'https://www.openstreetmap.org/node/1'};
  const b={label:'步道台阶'},c={label:'林间机位'};
  const walkLeg=(id:string,from:typeof b,to:typeof b|typeof a,mode:'walk'|'visit'='walk')=>({...parkVisit,id,
    journey:{...parkVisit.journey!,mode},map:{from,to,mode:'walking' as const,stops:mode==='walk'?[from,to]:[from]}});
  const walk=[walkLeg('in',a,b),walkLeg('climb',b,c),walkLeg('photo',c,c,'visit'),walkLeg('down',c,b),walkLeg('out',b,a)];
  assert.deepEqual(walkSteps(walk).map(x=>[x.item.id,x.stop,x.to.label]),[
    ['in',1,b.label],['climb',2,c.label],['photo',2,c.label],['down',3,b.label],['out',4,a.label]]);
  assert.deepEqual(walkSteps([walkLeg('idle',b,b,'visit')]),[]);
  assert.deepEqual(walkSteps([walkLeg('pin',a,{...a,label:'海岸站',lat:39})]),[]);
  assert.deepEqual(walkSteps([outbound]),[]);
  const shop={label:'林间商店街',address:'新区一丁目周辺。入口位置另核。'};
  const hall={label:'海岸商场',address:'滨海路1号；入口另查'};
  const tour=[walkLeg('to',a,hall),walkLeg('next',hall,shop),walkLeg('home',shop,a)];
  const params=new URL(walkingMap(tour)!).searchParams;
  assert.equal(params.get('travelmode'),'walking');
  assert.equal(params.get('waypoints'),'海岸商场 滨海路1号|林间商店街 新区一丁目');
  assert.equal(params.get('origin'),params.get('destination'));
  assert.equal(walkingMap(walk),undefined);
  assert.equal(walkingMap([tour[0],tour[2]]),undefined);
  assert.equal(walkingMap([...tour,...tour]),undefined);
  assert.ok(!decodeURIComponent(travelMapsUrl(shop)).includes('另核'));
  assert.equal(p.days[0].items[0].journey?.placeKey,'西岸駅|湾区');
  const layers=publicTripLayers(route.route!);
  assert.deepEqual(layers.pins.map(p=>p.visits),[[0,4],[1,3],[2]]);
  assert.equal(layers.requests.length,4);
  assert.equal(layers.paths.length,0);
  assert.equal(usableOpenPoint({...route.stops[0],placeId:'google-id'}),false);
  assert.equal(usableOpenPoint({label:'A',lat:40,lon:81}),false);
  const directoryStop={label:'雪川館',lat:36,lon:140,openSource:'https://www.japan47go.travel/ja/detail/aaaaaaaa-0000-4000-8000-000000000000'};
  assert.ok(usableOpenPoint(directoryStop));
  assert.ok(!usableOpenPoint({...directoryStop,lon:0}));
  const hotelPin={...directoryStop,openSource:'https://travel.rakuten.co.jp/HOTEL/9876/rtmap.html'};
  assert.ok(usableOpenPoint(hotelPin));
  assert.ok(!usableOpenPoint({...hotelPin,lat:50}));
  assert.ok(!usableOpenPoint({...hotelPin,openSource:hotelPin.openSource+'?view=2'}));
  assert.ok(!usableOpenPoint({...directoryStop,openSource:directoryStop.openSource+'?test'}));
  assert.ok(!usableOpenPoint({...directoryStop,placeId:'provider'}));
  assert.equal(tripMapOverview(p.days)?.legs?.some(l=>l.from===4&&l.to===5),false);
  const flight=structuredClone(data);flight.shape.days[0].events=[['07:00','09:00','flight','航班','机埸 A','机场 B','','','','plan','','']];
  assert.equal(dailyJourney(planFromResult(flight).days[0].items).route?.legs?.length,0);
  assert.equal(availableTime(p.days[0],undefined,60),'11:25');
  assert.equal(overlaps(p.days[0],undefined,'09:30',45).length,2);
  assert.equal(overlaps(p.days[0],undefined,'10:00',12).length,0);
  assert.equal(legNotice({...p.days[0].items[2],visitTime:{start:'10:05',minutes:15}},p.days[0].items[0])?.risk,true);
  const previous=p.days[0].items[0];
  const leaveOnFoot={...previous,journey:{...previous.journey!,mode:'walk' as const},visitTime:{start:'10:00',minutes:12}};
  assert.equal(legNotice(leaveOnFoot,previous),undefined);
  assert.equal(legNotice({...previous,visitTime:{start:'10:12',minutes:8}},leaveOnFoot)?.risk,true);
  const sameTrain={...previous,body:'同车直通',visitTime:{start:'10:00',minutes:30}};
  assert.equal(legNotice(sameTrain,previous),undefined);
  const points=resultPlaces(data);
  assert.equal(nearbyPlaces(points[1],points,[points[0].key])[0].place.key,points[2].key);
  assert.equal(nearbyPlaces(points[0],points,[points[1].key,points[2].key]).length,0);
  assert.equal(subjectCover(points,'想去摄影')?.place.key,points[2].key);
  assert.equal(discoveryOrder(points,'想去摄影')[0].key,points[2].key);
  const pick={...points[1],summary:'建议候选。短程接驳可达。',profile:{...points[1].profile,photos:[]}};
  const others=[points[2],points[0],{...points[2],key:'other'},pick];
  assert.equal(discoveryOrder(others,'想去摄影')[0].key,pick.key);
  assert.equal(discoveryOrder(others,points[2].name)[0].key,points[2].key);
  assert.equal(discoveryOrder([{...points[2],turn:'new'},pick],'想去摄影')[0].turn,'new');
  const bridge={...points[2],name:'星川桥梁',kind:'摄影点',profile:{...points[2].profile,photos:[
    {...points[2].profile.photos[0],caption:'星川桥上列车 · 秋景',url:'https://example.org/autumn.jpg'},
    {...points[2].profile.photos[0],caption:'星川桥梁冬季实景',url:'https://example.org/cold.jpg'}]}};
  assert.equal(subjectCover([bridge],'想拍火车、看雪')?.photo.caption,'星川桥梁冬季实景');
  const snowView={...bridge.profile.photos[1],caption:'积雪季节从乙观景点看到的景色',url:'https://example.org/scene.jpg'};
  bridge.profile.photos.push(snowView);
  assert.equal(subjectCover([bridge],'想拍火车、看雪')?.photo.url,snowView.url);
  const archiveView={...bridge,tripMonth:2,profile:{...bridge.profile,photos:[
    {...snowView,caption:'从机位拍摄的桥梁 · 2025 年 5 月',url:'https://example.org/late.jpg'},
    {...snowView,caption:'从机位望去 · 2025 年 2 月 9 日 记录',url:'https://example.org/arch.jpg'}]}};
  assert.equal(subjectCover([archiveView],'拍火车')?.photo.url,'https://example.org/arch.jpg');
  assert.equal(subjectCover([{...archiveView,tripMonth:5}],'拍火车')?.photo.url,'https://example.org/late.jpg');
  const commons=(s:string)=>({...snowView,caption:'店铺',page:'https://commons.wikimedia.org/wiki/File:'+s+'.jpg',url:'https://img.org/'+s+'.jpg'});
  const business=structuredClone(data);
  business.shape.places[0][3]='餐饮';
  const store=business.shape.profiles.find(p=>p.id===business.shape.places[0][0])!;
  store.photos=[commons('Rivers_County_Water_Tower'),commons('Main_Street_Cafe')];
  assert.deepEqual(resultPlaces(business)[0].profile.photos,[store.photos[1]]);
  assert.equal(store.photos.length,2,'Filtering stale pictures should not overwrite source history');
  const lunchPlace={...bridge,kind:'餐饮・候车休息',profile:{...bridge.profile,photos:['店面入口','店内的柜台','店内供应的蛋包饭'].map(caption=>({...snowView,caption}))}};
  assert.equal(activityPhotos(lunchPlace,'午餐')[0].caption,'店内供应的蛋包饭');
  const arcade={...lunchPlace,kind:'购物・餐饮',profile:{...lunchPlace.profile,photos:[{...snowView,caption:'角色街入口及商店'},commons('COFFEE_BAR'),commons('BOOKS_PARK')]}};
  assert.equal(activityPhotos(arcade,'上午购物')[0].caption,'角色街入口及商店');
  assert.ok(activityPhotos(arcade,'下午继续购物')[0].page.includes('BOOKS_PARK'));
  assert.deepEqual(activityPhotos(arcade,'午餐'),[]);
  const terminal={...bridge,kind:'机场',profile:{...bridge.profile,photos:['出发厅','抵达后去检票口','入境大堂','航站楼外观'].map((caption,i)=>({...snowView,caption,url:'https://example.org/'+i}))}};
  assert.deepEqual(activityPhotos(terminal,'入境及提取行李').map(v=>v.caption),['入境大堂','航站楼外观']);
  assert.equal(activityPhotos(terminal,'出境值机')[0].caption,'出发厅');
  assert.match(inspirationQuery({...points[0],kind:'摄影点'},'拍雪'),/雪景 摄影 机位/);
  assert.match(inspirationQuery({...points[0],kind:'日归温泉'},'拍雪'),/泡汤体验/);
  assert.match(inspirationQuery({...points[0],kind:'机场换乘'},'拍雪'),/到达 换乘/);
  const extra={...points[0],turn:'latest-search',kind:'机场接送'};
  assert.equal(discoveryOrder([extra,...points],'想去摄影')[0].turn,'latest-search');
  assert.equal(discoveryOrder(points,points[0].name)[0].key,points[0].key);
  // The agent can return a plausible position without public evidence. It
  // must not inherit a citation or displace a verified pin for the same site.
  data.shape.profiles[2].links=[['图集','https://album.example.org/park'],['坏链接','file:///bad']];
  const later=structuredClone(data);
  later.shape.profiles[2].links=[['图集','https://album.example.org/new']];
  later.requestId='replan';
  later.ground!.points=[];
  later.shape.places[2][7]=102;later.shape.places[2][8]=33;
  const memory={kind:'travel' as const,seed:'看日落',turns:[turn,{...turn,id:later.requestId,result:later}],favorites:[],clips:[]};
  const priorPoint=points[2].point;
  const park=()=>studioPlaces(memory).find(p=>p.name==='公园')!;
  const planned=()=>planFromResult(later,undefined,memory).days[0].items[1].map!.from;
  assert.equal(nearbyPlaces(resultPlaces(later)[2],points).length,0);
  assert.equal(park().profile.links.length,3);
  assert.equal(park().point.lon,priorPoint.lon);
  assert.equal(planned().openSource,priorPoint.openSource);
  assert.equal(planned().lat,priorPoint.lat);
  assert.equal(resultPlaces(later)[2].point.openSource,undefined);
  later.shape.profiles[2].address='Another branch';
  assert.equal(park().point.openSource,undefined);
  assert.deepEqual(park().profile.links,later.shape.profiles[2].links);
  assert.equal(planned().openSource,undefined);
  later.shape.profiles[2].address=data.shape.profiles[2].address;
  later.shape.places[2][2]='别的城市';
  assert.equal(planned().openSource,undefined);
  later.shape.places[2][2]='湾区';later.noteId='another-note';
  assert.equal(planned().openSource,undefined);
  const samples:[string,string][]=[['https://img.example.com/a.jpg','https://example.com/a'],
    ['https://img.example.com/b.jpg','https://10.0.0.1/a'],['file:///tmp/img','https://example.com/'],
    ['https://img.example.com/c.jpg?token=a','https://example.com/'],['https://img.example.com/d.jpg','https://example.com/a']];
  const tested:string[]=[];
  assert.deepEqual(await probeStudioLinks(samples,()=>false,async url=>{
    tested.push(url);if(url.endsWith('d.jpg'))throw Error('broken');return true;
  }),[true,false,false,false,false]);
  assert.equal(tested.length,2);
  assert.deepEqual(await probeStudioLinks(samples,()=>true,async()=>assert.fail()),samples.map(()=>null));
  const copy=structuredClone(data);
  copy.shape.profiles[0].candidates=[photo(1),photo(2),photo(3),{...photo(4),url:'https://127.0.0.1/a'}];
  const invoked:string[]=[];
  await verifyStudioPictures(copy,()=>false,async url=>{invoked.push(url);return url.endsWith('2.jpg')});
  assert.equal(invoked.length,2);assert.equal(copy.shape.profiles[0].photos.length,2);
  assert.equal(copy.shape.profiles[0].candidates,undefined);
  const n=await createStudio(blankNote('n1'),'看日落',true);
  const saved=await editStudio(n.id,(_,s)=>s.turns.push(turn));
  await applyDraft(saved,turn.id);
  let current=await read();
  assert.equal(current.title,data.shape.title);
  assert.equal(current.body,manualBody(current.projectTripPlan!,data));
  assert.equal(current.studio?.turns[0].applied,true);
  await setLibraryFavorite(n.id,true);
  assert.deepEqual(await read(),{...current,libraryStarred:true});
  await assert.rejects(setLibraryFavorite('missing',true),/不在笔记库/);
  await undoDraft(current);current=await read();
  assert.equal(current.body,'看日落');assert.equal(current.projectTripPlan,undefined);
  await applyDraft(current,turn.id);
  await setFavorite(n.id,points[2].key,true);await setFavorite(n.id,points[2].key,true);
  current=await read();assert.equal(current.studio?.favorites.length,1);
  assert.equal(current.libraryStarred,true);
  await setLibraryFavorite(n.id,false);
  current=await read();assert.equal(current.libraryStarred,undefined);
  assert.equal(current.studio?.favorites.length,1);
  assert.match(studioContext(current),/用户想去.*公园/);
  const item=placeItem(points[2]);item.title='=SUM(A1:B1)';item.body='<script>bad()</script>';
  await assert.rejects(scheduleItem(current,item,0,'09:05',20),/已有安排/);
  await assert.rejects(scheduleItem(current,item,0,'23:50',45),/有效起止/);
  await scheduleItem(current,item,0,'11:25',30);
  await assert.rejects(scheduleItem(current,item,1,'13:15',30),/最新日程/);
  current=await read();
  assert.match(current.body,/11:25/);
  const visits=()=>plannedVisits(current.projectTripPlan,points[2].key).filter(v=>v.item.id===item.id).map(v=>v.day);
  assert.deepEqual(visits(),[0]);
  const repeatVisitsPlan=structuredClone(current.projectTripPlan!);
  const dayVisit=repeatVisitsPlan.days[0].items.find(t=>t.id===item.id)!;
  const firstDay=mappedVisits(repeatVisitsPlan,points[2].key,1);
  assert.equal(firstDay.focusDay,0);
  assert.equal(firstDay.onlyDay,0);
  assert.equal(firstDay.options.length,2);
  repeatVisitsPlan.days[1].items.push({...dayVisit,id:'secondVisit'});
  const multi=mappedVisits(repeatVisitsPlan,points[2].key,1);
  assert.equal(multi.focusDay,1);
  assert.equal(multi.onlyDay,undefined);
  assert.deepEqual(multi.options.map(x=>x.item.id),[...firstDay.options.map(v=>v.item.id),'secondVisit']);
  assert.equal(mappedVisits(repeatVisitsPlan,points[2].key).focusDay,undefined);
  const passPlan=structuredClone(current.projectTripPlan!);
  const through={...item,visitTime:{start:'12:15',minutes:15},journey:{...item.journey!,mode:'walk' as const}};
  passPlan.days[0].items=[through,{...through,id:'nextWalk',visitTime:{start:'12:30',minutes:45},journey:{...through.journey,placeKey:'next'}}];
  assert.equal(plannedVisits(passPlan,points[2].key).length,0);
  assert.equal(mappedVisits(passPlan,points[2].key,0).focusDay,undefined);
  const via=routeArrival(passPlan,points[2].key);
  assert.equal(via?.day,0);assert.equal(via?.at,'12:30');
  assert.equal(overlaps(passPlan.days[0],undefined,via!.at,15)[0]?.id,'nextWalk');
  const sample=structuredClone(data);
  const information=sample.ground!;
  information.points!.forEach(p=>{p.xy[0]+=40});
  information.tracks=[{i:0,k:0,edition:'N02-25',company:'山鉄道',line:'山線',points:[[140,35],[140.006,35.012],[140.008,35]]}];
  const offer={dep:'09:00',arr:'10:00',platform:'3',out:'4',fare:720,url:src,tariff:src,line:'山線',seat:'自由席'};
  information.connections=[0,1].map(i=>({day:travelDay(start,i),i,k:0,before:['09:00','10:00'],changed:false,selected:offer,options:[offer],beforeGap:20,afterGap:10}));
  sample.budget={prices:[{i:0,k:-1,day:start,key:'d1_stay',category:'stay',currency:'JPY',unit:'room',low:8200,high:9200,note:'不含餐',source:src,label:'东岸'}],
    missing:[],passes:[{name:'山线两日票',length:2,cost:1200,currency:'JPY',source:src,detail:'须连续使用',rides:[[0,0],[1,0]]}]};
  const ticketPlan=planFromResult(sample),today=ticketPlan.days[0],ride=today.items[0];
  const trip={...current,projectTripPlan:ticketPlan,studio:{...current.studio!,activePlanId:sample.requestId,turns:[{...turn,result:sample}]}};
  const changing=structuredClone(ticketPlan);
  const connect=changing.days[0];
  const leg=(id:string,time:string,minutes:number,mode:'train'|'walk'|'car'|'visit'|'flight',title:string,body='')=>({
    ...structuredClone(ride),id,visitTime:{start:time,minutes},journey:{...ride.journey!,mode,basis:'plan' as const},title,body
  });
  connect.items=[ride,leg('gate','10:00',12,'walk','步行换站'),leg('wait','10:12',18,'visit','进站候车'),
    leg('next','10:30',48,'train','下一程')];
  const count=sample.shape.days.length;
  assert.equal(draftDayLabel({stage:'searching',expectedDays:3,outline:['起点']}),'计划 3 天');
  assert.equal(draftDayLabel({stage:'rechecking',expectedDays:count-1,preview:sample}),
    '计划 '+(count-1)+' 天，初稿 '+count+' 天待核');
  assert.equal(draftDayLabel({stage:'costs',expectedDays:count,preview:sample}),count+' 天草稿');
  assert.equal(draftRailLabel({stage:'checking',counts:{timetables:8}}),'查询已返回 8 段');
  const preview=structuredClone(sample);
  preview.ground!.rail=[];
  for(const stage of ['rechecking','reconciling','costs'] as const){
    assert.equal(draftRailLabel({stage,counts:{timetables:1},preview}),'当日时刻相符 2 / 3 段');
  }
  preview.ground!.connections![0].day='2019-01-01';
  assert.equal(draftRailLabel({stage:'photos',preview}),'当日时刻相符 1 / 3 段');
  preview.shape.days[1].events[0][1]='10:01';
  assert.equal(draftRailLabel({stage:'supplement',preview}),'当日时刻相符 0 / 3 段');
  const handoff=onward(connect,0,[offer,{...offer,dep:'09:30',arr:'10:20'}])!;
  assert.deepEqual([handoff.interval,handoff.work,handoff.margin,handoff.slack,handoff.latest,handoff.remaining],[30,12,15,3,'10:03',-17]);
  assert.match(handoff.backup,/还差 17 分钟/);
  const express=onward(connect,0,[{...offer,dep:'09:20',arr:'10:24'},{...offer,dep:'09:35',arr:'09:59'}])!;
  assert.equal(express.alternate?.dep,'09:35');
  assert.equal(express.remaining,4);
  assert.equal(onward(connect,0,[{...offer,dep:'23:45',arr:'00:10'}])?.alternate,undefined);
  const landing=leg('landing','00:30',300,'flight','抵达机场');
  const arrival=leg('arrival','05:30',90,'visit','入境取行李');
  const onwardTrain=leg('express','08:00',90,'train','前往市区');
  const airportDay={...connect,items:[landing,arrival,onwardTrain]};
  assert.equal(onward(airportDay,0)?.slack,45);
  assert.equal(onward({...airportDay,items:[landing,leg('bags','05:30',30,'visit','入境取行李'),
    leg('short','06:30',90,'train','前往市区')]},0)?.slack,-30);
  assert.equal(onward({...airportDay,items:[landing,leg('short','06:30',60,'train','前往市区')]},0)?.slack,-30);
  const waiting=leg('pickup','10:00',31,'visit','出站及等待出租车');
  const vehicle=leg('taxi','10:31',20,'car','去旅馆');
  const pickup={...connect,items:[ride,waiting,vehicle]};
  assert.equal(onward(pickup,0)?.slack,16);
  assert.deepEqual(legNotice(vehicle,waiting),{text:'含候车 31 分钟',risk:false});
  waiting.title='出站及等待接站';
  waiting.visitTime.minutes=22;
  vehicle.visitTime.start='10:22';
  assert.equal(onward(pickup,0)?.slack,7);
  assert.equal(onward(pickup,0)?.tight,true);
  assert.ok(tripChecks({...changing,days:[pickup]}).some(v=>v.why.includes('仅余 7 分钟')));
  waiting.visitTime.minutes=4;
  vehicle.visitTime.start='10:04';
  assert.equal(legNotice(vehicle,waiting)?.risk,true);
  assert.equal(onward(pickup,0)?.slack,-11);
  const brief={...changing,days:[pickup]};
  assert.ok(tripChecks(brief).some(x=>x.id===ride.id&&x.why.includes('还差 11 分钟')));
  vehicle.visitTime.start='10:22';
  assert.ok(!tripChecks(brief).some(x=>x.why.includes('还差')));
  for(const title of ['取行李及等车','午餐及候车','站台拍摄','雪地步行换乘','收器材及候车','取票后检票']){
    waiting.title=title;
    if(title==='站台拍摄')assert.equal(onward(pickup,0),undefined);
    else assert.equal(onward(pickup,0)?.work,4);
    assert.equal(legNotice({...vehicle,visitTime:{start:'10:04',minutes:20}},waiting)?.risk,true);
  }
  const internal={...connect,items:[ride,leg('transfer','10:00',18,'visit','城市站内换乘'),
    leg('gate','10:18',10,'visit','候车'),leg('rail','10:28',50,'train','第二程')]};
  const atStation=onward(internal,0)!;
  assert.deepEqual([atStation.interval,atStation.work,atStation.margin,atStation.slack],[28,18,15,-5]);
  const transferStop=leg('inside','10:00',20,'visit','东岸站换乘');
  transferStop.body='由在来线转新干线，10:20前到站台，另留十分钟候车。';
  const nextTrain=leg('change','10:30',40,'train','快车');
  const cut=onward({...connect,items:[ride,transferStop,nextTrain]},0)!;
  assert.deepEqual([cut.interval,cut.work,cut.margin,cut.slack],[30,20,15,-5]);
  assert.deepEqual(legNotice(nextTrain,transferStop),{text:'站内换乘 20 分钟 · 上车前 10 分钟，时间偏紧',risk:true});
  transferStop.body='从新干线换乘口去另一站台，完成换乘后再留10分钟候车。';
  assert.equal(onward({...connect,items:[ride,transferStop,nextTrain]},0)?.work,20);
  const combined={...connect,items:[ride,leg('gate','10:00',26,'walk','步行换站'),
    leg('errand','10:26',43,'visit','购票、进站与候车'),leg('train','11:09',45,'train','换乘列车')]};
  assert.equal(onward(combined,0)?.slack,13,'of 43 minutes, 15 for tickets and 15 for boarding are protected');
  assert.equal(legNotice(combined.items[3],combined.items[2])?.risk,false);
  combined.items[2].body='购票排队需40分钟。';
  assert.equal(onward(combined,0)?.slack,-12);
  combined.items[2].title='行李寄存、购票及候车';
  assert.equal(onward(combined,0)?.slack,-15);
  connect.items[2].title='取行李后进站';
  assert.equal(onward(connect,0)?.slack,-15);
  connect.items[1]=leg('tour','10:00',180,'visit','温泉');
  assert.equal(onward(connect,0),undefined);
  connect.items=[leg('arrive','08:00',30,'visit','航站楼入境','暂定，按实际航班调整'),
    leg('out','08:30',35,'car','预约出租车'),leg('return','12:00',35,'car','打车回站')];
  const alerts=tripChecks(changing).filter(v=>v.day===1);
  assert.ok(alerts.some(a=>/航班未定/.test(a.why)));
  assert.ok(alerts.some(a=>/08:30、12:00/.test(a.why)));
  connect.items[1].body='已确认预约';
  assert.ok(!tripChecks(changing).some(a=>/08:30/.test(a.why)));
  const mapped=dailyJourney(today.items).route!;
  assert.equal(publicTripLayers(JSON.parse(mapRequest(mapped))).paths[0].schematic,false);
  const off=structuredClone(mapped);
  off.stops![0].lat=36;
  assert.equal(publicTripLayers(off).paths.length,0);
  assert.equal(publicTripLayers(off).requests[0].mode,'rail');
  off.stops![0].placeId='private-provider-id';
  assert.equal(publicTripLayers(off).paths.some(p=>p.leg===0),false);
  const report=budgetFor(ticketPlan,sample);
  assert.equal(report.totals.length,2);
  assert.equal(report.railCount,2);assert.equal(report.passes[0].difference,-240);
  assert.equal(report.passes[0].end,'2030-05-01');
  // A fresh train lookup loses the estimate's index. Count its fare once
  // even if it cannot be mapped back to any of the original pass rides.
  {
    const replacement=structuredClone(ticketPlan);
    const j=replacement.days[0].items[0].journey!;
    delete j.original;
    j.chosenService=true;
    j.replacement={from:j.from,to:j.to,day:start,offer:{...offer,fare:810}};
    const same=budgetFor(replacement,sample);
    assert.deepEqual([same.railCount,same.datedRails,same.manualRails,same.allRails],[2,2,0,3]);
    assert.equal(same.passes[0].single,1530);
    assert.equal(same.passes[0].covered,1530);
    j.replacement.offer.line='另一家公司';
    const different=budgetFor(replacement,sample);
    assert.equal(different.passes[0].single,1530);
    assert.equal(different.passes[0].extra,810);
    assert.equal(different.passes[0].covered,720);
    assert.equal(different.passes[0].details.filter(x=>x.included).length,1);
    j.replacement.offer.line=offer.line;
    const prior=structuredClone(sample);
    prior.shape.days[0].events.push(structuredClone(prior.shape.days[0].events[0]));
    assert.equal(budgetFor(replacement,prior).passes[0].covered,720);
    j.personalFare={unit:'person',currency:'JPY',amount:640};
    const personal=budgetFor(replacement,sample);
    assert.deepEqual([personal.railCount,personal.datedRails,personal.manualRails,personal.passes[0].single],[2,1,1,720]);
    delete j.personalFare;
    j.replacement.day='1999-01-01';
    assert.equal(budgetFor(replacement,sample).railCount,1);
  }
  const mix=structuredClone(sample);
  mix.ground!.connections![0].selected={...offer,fare:undefined,tariff:undefined};
  mix.budget!.prices.push({...sample.budget!.prices[0],key:'d1_1',category:'ride',unit:'person',k:0,low:1100,high:1200});
  const mixed=budgetFor(ticketPlan,mix);
  assert.equal(mixed.datedRails,1);assert.equal(mixed.railCount,2);
  assert.equal(mixed.passes[0].details.filter(r=>r.included).length,2);
  assert.equal(mixed.passes[0].difference,-620);
  assert.equal(mixed.passes[0].single,1820);
  const nextWindow=mixed.passes[0].windows[1];
  assert.equal(nextWindow.start,'2030-05-01');assert.equal(nextWindow.end,'2030-05-02');
  assert.equal(nextWindow.extra,1100);assert.equal(nextWindow.withPass,2300);
  assert.equal(nextWindow.ratio,480/1820);assert.equal(nextWindow.count,1);
  sample.budget!.missing.push({day:start,i:0,k:-2,category:'meal',key:'d1_meal',label:'午餐',lead:'菜品参考 1200 日元起',leadUrl:src});
  const excel=exportStudio(trip,'csv'),itinerary=exportStudio(trip,'html');
  const markdown=exportStudio(trip,'md');
  for(const content of [excel,markdown,itinerary])assert.match(content,/菜品参考 1200 日元起/);
  assert.match(markdown,/出发站台 3/);assert.match(markdown,/JPY 8,200 – 9,200/);
  assert.match(markdown,/单买 JPY 1440/);
  for(const doc of [markdown,itinerary])assert.match(doc,/铁路 2 \/ 3 段有金额，其中 2 段按日期查得/);
  assert.match(manualBody(ticketPlan,sample),/JPY 720 \/ 每人/);
  assert.match(manualBody(ticketPlan,sample),/已查费用/);
  for(const line of excel.trim().split('\r\n'))assert.equal(line.split('","').length,39);
  assert.match(excel,/出发站台/);assert.match(excel,/"720","720"/);
  assert.match(excel,/"8200","9200"/);
  assert.match(itinerary,/国土交通省/);assert.match(itinerary,/费用参考/);
  assert.match(itinerary,/出发站台 3/);assert.match(itinerary,/实线为铁路走向/);
  assert.ok(!checkedService(ride,1,ticketPlan,sample));
  assert.match(rideConflict(today,ride,{...offer,arr:'10:15'}),/到达晚于下一项/);
  assert.equal(rideConflict(today,ride,offer),'');
  delete information.connections[0].selected;
  assert.equal(checkedService(ride,0,ticketPlan,sample)?.selected,undefined);
  ride.journey!.chosenService=true;
  assert.equal(checkedService(ride,0,ticketPlan,sample)?.selected,offer);
  const withoutPrice=structuredClone(sample);
  withoutPrice.ground!.connections![0].options=[{...offer,fare:undefined,tariff:undefined}];
  withoutPrice.budget!.prices.push({...sample.budget!.prices[0],key:'d1_1',category:'ride',unit:'person',k:0});
  const updated=budgetFor(ticketPlan,withoutPrice);
  assert.equal(updated.prices.some(p=>p.key==='d1_1'),false);
  assert.ok(updated.missing.some(p=>p.k===0&&p.i===0));
  ride.journey!.personalFare={currency:'JPY',unit:'person',amount:600};
  scheduleEntry(ticketPlan,structuredClone(ride),0,'08:58',60);
  const shifted=today.items[0];
  assert.equal(shifted.journey?.personalFare,undefined);
  assert.equal(shifted.journey?.original,undefined);
  assert.equal(budgetFor(ticketPlan,sample).railCount,1);
  assert.ok(!checkedService(shifted,0,ticketPlan,sample));
  shifted.journey!.personalFare={currency:'JPY',unit:'person',amount:600};
  scheduleEntry(ticketPlan,structuredClone(shifted),0,'08:57',60,true);
  assert.equal(today.items[0].journey?.personalFare?.amount,600);
  assert.equal(budgetFor(ticketPlan,sample).totals.find(t=>t.unit==='person')?.low,1320);
  reviseRide(today.items[0],'bus','北岸駅','南岸駅');
  assert.equal(today.items[0].map?.legs?.[0].railway,undefined);
  assert.equal(today.items[0].journey?.personalFare,undefined);
  assert.equal(today.items[0].images?.length,0);
  ticketPlan.schedule!.startDate='2030-07-01';
  assert.equal(budgetFor(ticketPlan,sample).prices.length,0);
  assert.equal(budgetFor(ticketPlan,sample).passes.length,0);

  const paper=exportStudio(current,'html');
  const pics=tripImageUrls(current),pictureUrl=pics.find(u=>u.startsWith('https://'))!;
  assert.ok(pictureUrl&&paper.includes(pictureUrl));
  const token=new AbortController();
  const srcData='data:image/jpeg;base64,/9j/2Q==';
  let reads=0;
  const imageOptions={signal:token.signal,count:4,limit:1024,read:async(url:string)=>{
    reads++;assert.equal(url,pictureUrl);return srcData;
  }};
  const embedded=await collectImages([pictureUrl,pictureUrl,'file:///bad'],imageOptions);
  assert.equal(reads,1);
  const savedPhoto=exportStudio(current,'html',embedded);
  assert.ok(savedPhoto.includes(srcData));assert.match(savedPhoto,/img-src data:;/);
  assert.doesNotMatch(savedPhoto,/<img [^>]+src="https?:/);
  const noPhotos=exportStudio(current,'html',new Map());
  assert.doesNotMatch(noPhotos,/<img |src=""|<script/);
  assert.ok(noPhotos.includes('联网看原图')&&noPhotos.includes('https://album.example.org/park'));
  assert.ok(paper.includes('img-src https:;')&&paper.includes('<img '));
  assert.ok(savedPhoto.includes('https://album.example.org/park'));
  assert.equal((await collectImages([pictureUrl,pictureUrl],{...imageOptions,limit:srcData.length})).size,0);
  assert.equal((await collectImages([pictureUrl],{...imageOptions,read:async()=>{throw Error('fixture')}})).size,0);
  assert.equal((await collectImages([pictureUrl],{...imageOptions,read:async()=>srcData+'"><script>'})).size,0);
  token.abort();
  assert.equal((await collectImages([pictureUrl],imageOptions)).size,0);
  assert.equal(reads,2);
  assert.match(paper,/&lt;script&gt;/);
  assert.match(paper,/当日路线位置示意/);
  assert.ok(paper.includes('https://album.example.org/park'));
  assert.ok(!paper.includes('file:///bad'));
  const different={...railPin,lat:37.0002,label:'乙野駅'};
  const drawn=printTrip({from:railPin,mode:'transit',stops:[railPin,different,{...railPin,lat:36.6}]},{day:0,rows:[0,1,2]});
  assert.equal((drawn.match(/<a href="#day0-item/g)||[]).length,3);
  assert.match(drawn,/<circle/);
  assert.match(paper,/class="cover"/);
  assert.match(paper,/href="#day1"/);
  assert.doesNotMatch(paper,/#site-1/);
  assert.match(paper,/href="#site2"/);
  assert.doesNotMatch(paper,/NaN|Infinity/);
  assert.equal(printTrip(), '');
  // Unresolved stops have a clickable order, not invented geography.
  const unknown={label:'港口 <北> & 晴湾'};
  const offline={from:unknown,mode:'walking' as const,showSequence:true,
    stops:[unknown,{label:'</text><script>bad()</script>'},unknown],
    legs:[{from:0,to:1,mode:'walking' as const}]};
  assert.equal(printTrip({...offline,showSequence:false}),'');
  assert.deepEqual(stopSequence(offline).map(p=>p.via),['','步行','']);
  const single={...offline,from:railPin,stops:[railPin,unknown,railPin]};
  assert.equal(singlePinJourney(single),true);
  assert.equal(singlePinJourney({...single,legs:[]}),false);
  assert.equal(singlePinJourney({...single,stops:[railPin,unknown,{...railPin,lon:134}]}),false);
  const repeated=printTrip(single,{day:1,rows:[0,1,3]});
  assert.match(repeated,/当日停靠顺序图/);
  assert.equal((repeated.match(/<a href="#day1-item/g)||[]).length,3);
  assert.match(repeated,/步行 · 待定位/);
  const sequence=printTrip(offline,{day:3,rows:[1,3,7]});
  assert.match(sequence,/当日停靠顺序图/);
  assert.equal((sequence.match(/<a href="#day3-item/g)||[]).length,3);
  assert.match(sequence,/href="#day3-item7"/);
  assert.match(sequence,/港口 &lt;北&gt; &amp; 晴湾/);
  assert.doesNotMatch(sequence,/<script>|OpenStreetMap|Wikidata|>N</);
  assert.doesNotMatch(sequence,/stroke-dasharray/);
  assert.doesNotMatch(printTrip(offline,{day:3,rows:[-1]}),/href=/);
  assert.match(paper,/aria-label="第 1 站 /);
  assert.match(paper,/地图 ↗/);
  assert.doesNotMatch(exportStudio(current,'html'),/<script>/);
  assert.match(exportStudio(current,'csv'),/"'=SUM/);
  assert.match(exportStudio(current,'md'),/^# 海岸漫游/);
  await assert.rejects(undoDraft(current),/日程已有手动/);
  await assert.rejects(setStudioPlan(current,()=>{},{start,days:1}),/移除已有安排/);
  const was=current,stageTitle=current.projectTripPlan!.days[0].title;
  await writePaperField(was,'title',was.title,'海边日记');
  await writePaperField(was,'preface',data.shape.answer,'风景与泡汤');
  await writePaperField(was,{day:was.projectTripPlan!.days[0].id},stageTitle,'早起出发');
  await assert.rejects(writePaperField(was,'preface',data.shape.answer,'旧窗口'),/原文已更新/);
  current=await read();
  assert.ok(canSync(current));
  assert.equal(current.projectTripPlan!.title,'海边日记');
  assert.match(current.body,/风景与泡汤/);
  assert.match(exportStudio(current,'html'),/风景与泡汤/);
  assert.match(exportStudio(current,'md'),/早起出发/);
  assert.notEqual(current.studio!.turns[0].result!.shape.answer,'风景与泡汤');
  const unchanged=current;
  const handbookExtras='###### 返程备忘\n\n'+cardMarkdown(sentenceBlock(flipCheck(sentenceFields('待办：核对车次；查看天气'),0)));
  await writeStudioAppendix(current,handbookExtras);
  current=await read();
  assert.equal(current.body,unchanged.body+'\n\n'+handbookExtras);
  assert.equal(documentAppendix(current.studio),handbookExtras);
  await assert.rejects(writeStudioAppendix(unchanged,'旧内容'),/已有修改/);
  assert.ok(canSync(current));
  await scheduleItem(current,item,1,'12:30',25);
  current=await read();
  assert.match(current.body,/风景与泡汤/);
  assert.equal(documentAppendix(current.studio),handbookExtras);
  assert.equal(current.body.split(handbookExtras).length,2);
  const exportWithCards=exportStudio(current,'html');
  assert.match(exportWithCards,/<h6>返程备忘<\/h6>/);
  assert.match(exportWithCards,/☑\s*核对车次/);
  assert.match(exportStudio(current,'md'),/- \[x\] 核对车次/);
  assert.doesNotMatch(exportWithCards+exportStudio(current,'md')+studioContext(current),/"kind":"sentence"|[\x60]{3}quandeck/);
  await writeStudioAppendix(current,'');
  current=await read();
  assert.equal(documentAppendix(current.studio),'');
  assert.doesNotMatch(current.body,/返程备忘/);
  assert.ok(canSync(current));
  assert.equal(current.projectTripPlan?.days.flatMap(d=>d.items).filter(t=>t.id===item.id).length,1);
  assert.deepEqual(visits(),[1]);
  await removeItem(current,item.id);
  current=await read();
  assert.doesNotMatch(current.body,/12:30/);
  await setStudioPlan(current,()=>{},{start:'2030-05-20',days:2});
  current=await read();
  assert.ok(dateNotice(current.projectTripPlan!,data));
  assert.equal(current.projectTripPlan!.days[0].items[0].journey!.original,undefined);
  assert.equal(current.projectTripPlan!.days[0].items[0].journey!.basis,'plan');
  assert.match(dayBody(current.projectTripPlan!.days[1],1,'2030-05-20'),/05 月 21 日/);
  await writeStudioText(current,'自己起名','我自己修改的正文');
  current=await read();
  await scheduleItem(current,item,1,'12:30',25);
  current=await read();assert.equal(current.body,'我自己修改的正文');
  const second={...copy,requestId:'t2'};
  await editStudio(n.id,(_,s)=>s.turns.push({...turn,id:'t2',mode:'consult',result:second}));
  const all=studioPlaces((await read()).studio!);
  assert.equal(all.length,3);assert.deepEqual(all[0].rounds,['t2','t1']);assert.equal(all[0].profile.photos.length,2);
  const old=blankNote('original');old.title='旅途';old.body='自己的笔记';
  old.expansions.push({id:'a',at,question:'避开人多的地方',answer:'先走河边',sourceIds:[],
    selection:{before:'',after:'',quote:'笔记',offset:3},agentConnectionId:'not-sent'});
  old.records=[{title:'住宿',body:'站旁',createdAt:at,id:'r'}];
  await mutateKnowledge(l=>{l.notes.push(old)});
  await startFromNote(old,true);
  const legacy=await read(old.id),context=studioContext(legacy);
  assert.match(context,/避开人多的地方/);assert.match(context,/站旁/);assert.doesNotMatch(context,/not-sent/);
  assert.equal(legacy.body,old.body);assert.equal(legacy.expansions.length,1);assert.equal(legacy.studio!.turns.length,0);
  console.log('Travel studio · schedule, maps, day changes, legacy note and export checks passed');
}
run().catch(err=>{console.error(err);process.exitCode=1});

{
  const caseHotel=structuredClone(data);
  const {places,profiles}=caseHotel.shape;
  places.push(['h','星野ホテル','星野市','酒店','','s','星野ホテル',null,null,'',''],
    ['f','雪山料理','星野市','餐厅','','s','雪山料理',null,null,'','']);
  profiles.push({...profile('h'),address:'星野市駅前町5番25号'},{...profile('f'),address:'星野市駅前町5-25 星野ホテル 4階'});
  caseHotel.ground!.points!.push({id:'h',name:'星野ホテル',matched:'星野ホテル',labels:['星野ホテル'],xy:[140,36],reference:src});
  const meal=()=>resultPlaces(caseHotel).at(-1)!;
  assert.equal(meal().point.lon,140);
  assert.match(meal().pinLabel!,/按建筑定位/);
  const pos=profiles.at(-1)!;
  pos.address='星野市駅前町5-26 星野ホテル4階';
  assert.equal(meal().point.lon,undefined);
  pos.address='星野市駅前町5-25 星野ホテル別館4階';
  assert.equal(meal().point.lon,undefined);
  pos.address='星野市駅前町5-25 星野ホテル4階';
  caseHotel.ground!.points!.push({id:'f',name:'雪山料理',matched:'雪山料理',labels:['雪山料理'],xy:[140.0002,36],reference:src});
  assert.equal(meal().point.lon,140.0002);assert.equal(meal().pinLabel,undefined);
  assert.ok(!usableOpenPoint(meal().point));
  caseHotel.ground!.points!.at(-1)!.venue=true;
  const point=meal().point;
  assert.ok(usableOpenPoint(point));
  for(const openSource of ['https://maps.google.com/','https://www.google.co.jp/maps','https://host/?q="','file:///a'])
    assert.ok(!usableOpenPoint({...point,openSource}));
  caseHotel.shape.sources=[];
  assert.ok(!usableOpenPoint(meal().point));
  const ticket={category:'ride' as const,key:'test',i:0,k:1,day:'2027-01-23',label:'巴士',source:src,
    low:850,high:850,currency:'JPY',unit:'person' as const,note:'仅执行备用时计入。'};
  const quotes=[ticket,{...ticket,k:2,note:'单程。天气备用日仍需乘车。'},{...ticket,unit:'car' as const}];
  assert.equal(optionalCosts(quotes,ticket),'不启用备用安排 JPY 850 · 01/23 备用另加 JPY 850');
  assert.equal(optionalCosts([quotes[1]],ticket),'');
  assert.equal(optionalCosts([{...ticket,category:'stay'}],ticket),'');
}
{
  const base={key:'d1_stay',i:0,k:-1,category:'stay' as const,day:'2027-02-01',label:'駅前店',
    leadUrl:'https://example.com/rooms',lead:'经济单人间官网每室每晚6,000日元起，含税。指定日未确认。'};
  const lodging=Array.from({length:7},(_,i)=>({...base,i,day:travelDay(base.day,i)}));
  assert.equal(stayReferences(lodging)[0].amount,'JPY 42,000 起');
  assert.equal(stayReferences(lodging)[0].nights,7);
  const board=lodging.map(p=>({...p,lead:'禁烟单人间，原页每人每晚素泊含消费税6,800日元起、含早7,800日元起。积分抵扣另计。'}));
  assert.equal(stayReferences(board).length,1);
  assert.equal(stayReferences(board)[0].amount,'不含早 JPY 47,600 起');
  assert.match(stayReferences(board)[0].calculation,/含早，7 晚共 JPY 54,600 起/);
  assert.equal(stayReferences(board.slice(1))[0].amount,'不含早 JPY 40,800 起');
  for(const lead of ['积分抵扣后'+board[0].lead,board[0].lead.replace('单人间','双人入住'),board[0].lead.replace('7,800','7,80'),board[0].lead+'每人每晚 5000 日元起']){
    assert.deepEqual(stayReferences([{...base,lead}]),[]);
  }
  const fixed=lodging.map(p=>({...p,lead:'单人入住，每室每晚 6200 日元，含消费税。',
    nightly:{low:6200,high:6200,unit:'room' as const,room:'电梯旁（禁烟）'}}));
  assert.equal(stayReferences(fixed)[0].amount,'JPY 43,400');
  assert.match(stayReferences(fixed)[0].title,/电梯旁/);
  fixed[4].nightly.room='标准房';
  assert.equal(stayReferences(fixed).length,3);
  assert.deepEqual(stayReferences([{...fixed[0],lead:'单人入住，每人每晚 6200 日元'}]),[]);
  assert.deepEqual(stayReferences([{...base,lead:'不计入试算。'+base.lead}]),[]);
  assert.equal(stayReferences(lodging.filter(r=>r.i!==2)).length,2);
  assert.deepEqual(stayReferences([base,base]),[]);
  assert.deepEqual(stayReferences([{...base,category:'meal'}]),[]);
  assert.deepEqual(stayReferences([{...base,leadUrl:''}]),[]);
  assert.equal(stayReferences([{...base,lead:'双床房单人使用，每人每晚23500至35370日元'}])[0].amount,'JPY 23,500 – 35,370');
  for(const lead of ['每晚6000日元起','双人入住每室每晚6000日元起','单人间每室每晚6,00日元起',
    '单人间每室每晚8000日元','单人间每室每晚6000日元起，会员价','单人间每室每晚6000日元起，每人每晚4000日元起'])
    assert.deepEqual(stayReferences([{...base,lead}]),[]);
}
