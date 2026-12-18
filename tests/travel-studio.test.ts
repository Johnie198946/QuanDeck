import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {mutateKnowledge,readKnowledge} from '../src/data/knowledgeStore';
import {applyDraft,createStudio,editStudio,removeItem,scheduleItem,setFavorite,setStudioPlan,
  startFromNote,undoDraft,probeStudioLinks,verifyStudioPictures,writeStudioText} from '../src/data/studioStore';
import {dayBody,manualBody,nearbyPlaces,planFromResult,planIntent,studioPlaces,
  studioContext,travelDay,placeItem,resultPlaces,dateNotice,subjectCover,
  type StudioResult,type TravelProfile,type JourneyRow} from '../src/data/travelStudio';
import {dailyJourney,legNotice,tripMapOverview,travelConnections,visitWindow,connectionQuestion} from '../src/data/maps/studioRoute';
import {printTrip} from '../src/data/maps/printTrip';
import {publicTripLayers,usableOpenPoint,stopSequence} from '../src/data/maps/publicTrip';
import {availableTime,overlaps,plannedVisits,routeArrival} from '../src/data/studioSchedule';
import {exportStudio} from '../src/data/studioExport';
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
const turn={id:data.requestId,at,question:'看日落',mode:'plan' as const,result:data};
const read=async(id='n1')=>(await readKnowledge()).notes.find(n=>n.id===id)!;

async function run(){
  assert.equal(planIntent('我想去日本玩11天，拍火车，留一天去东京购物'),true);
  assert.equal(planIntent('第4天巴士时刻表再帮我查一下'),false);
  assert.equal(planIntent('冬天去日本玩几天，先聊聊有哪些地方值得去'),false);
  assert.equal(planIntent('帮我查2月14日的机票'),false);
  assert.equal(travelDay(start,1),'2030-05-01');assert.equal(travelDay(undefined,2),'');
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
  assert.equal(p.days[0].items[0].journey?.placeKey,'西岸駅|湾区');
  const layers=publicTripLayers(route.route!);
  assert.deepEqual(layers.pins.map(p=>p.visits),[[0,4],[1,3],[2]]);
  assert.equal(layers.paths.length,4);
  assert.equal(usableOpenPoint({...route.stops[0],placeId:'google-id'}),false);
  assert.equal(usableOpenPoint({label:'A',lat:40,lon:81}),false);
  assert.equal(tripMapOverview(p.days)?.legs?.some(l=>l.from===4&&l.to===5),false);
  const flight=structuredClone(data);flight.shape.days[0].events=[['07:00','09:00','flight','航班','机埸 A','机场 B','','','','plan','','']];
  assert.equal(dailyJourney(planFromResult(flight).days[0].items).route?.legs?.length,0);
  assert.equal(availableTime(p.days[0],undefined,60),'11:25');
  assert.equal(overlaps(p.days[0],undefined,'09:30',45).length,2);
  assert.equal(overlaps(p.days[0],undefined,'10:00',12).length,0);
  assert.equal(legNotice({...p.days[0].items[2],visitTime:{start:'10:05',minutes:15}},p.days[0].items[0])?.risk,true);
  const points=resultPlaces(data);
  assert.equal(nearbyPlaces(points[1],points,[points[0].key])[0].place.key,points[2].key);
  assert.equal(nearbyPlaces(points[0],points,[points[1].key,points[2].key]).length,0);
  assert.equal(subjectCover(points,'想去摄影')?.place.key,points[2].key);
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
  await undoDraft(current);current=await read();
  assert.equal(current.body,'看日落');assert.equal(current.projectTripPlan,undefined);
  await applyDraft(current,turn.id);
  await setFavorite(n.id,points[2].key,true);await setFavorite(n.id,points[2].key,true);
  current=await read();assert.equal(current.studio?.favorites.length,1);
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
  const passPlan=structuredClone(current.projectTripPlan!);
  const through={...item,visitTime:{start:'12:15',minutes:15},journey:{...item.journey!,mode:'walk' as const}};
  passPlan.days[0].items=[through,{...through,id:'nextWalk',visitTime:{start:'12:30',minutes:45},journey:{...through.journey,placeKey:'next'}}];
  assert.equal(plannedVisits(passPlan,points[2].key).length,0);
  const via=routeArrival(passPlan,points[2].key);
  assert.equal(via?.day,0);assert.equal(via?.at,'12:30');
  assert.equal(overlaps(passPlan.days[0],undefined,via!.at,15)[0]?.id,'nextWalk');
  const paper=exportStudio(current,'html');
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
  const sequence=printTrip(offline,{day:3,rows:[1,3,7]});
  assert.match(sequence,/当日停靠顺序图/);
  assert.equal((sequence.match(/<a href="#day3-item/g)||[]).length,3);
  assert.match(sequence,/href="#day3-item7"/);
  assert.match(sequence,/港口 &lt;北&gt; &amp; 晴湾/);
  assert.doesNotMatch(sequence,/<script>|OpenStreetMap|Wikidata|>N</);
  assert.equal((sequence.match(/stroke-dasharray/g)||[]).length,1);
  assert.doesNotMatch(printTrip(offline,{day:3,rows:[-1]}),/href=/);
  assert.match(paper,/aria-label="第 1 站 /);
  assert.match(paper,/地图 ↗/);
  assert.doesNotMatch(exportStudio(current,'html'),/<script>/);
  assert.match(exportStudio(current,'csv'),/"'=SUM/);
  assert.match(exportStudio(current,'md'),/^# 海岸漫游/);
  await assert.rejects(undoDraft(current),/日程已有手动/);
  await assert.rejects(setStudioPlan(current,()=>{},{start,days:1}),/移除已有安排/);
  await scheduleItem(current,item,1,'12:30',25);
  current=await read();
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
