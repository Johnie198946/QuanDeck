import {enteredClock} from '../src/data/travelTime';
import assert from 'node:assert/strict';
import {newTripDay,newTripItem,type TripItem,type TripPlan} from '../src/data/tripPlan';
import {createStudio,editStudio,acceptItinerary,linkedGuide,publishGuide,scheduleItem,scheduleFavorite,updateBrief,
  undoScheduleEdit,writeStudioText,writeStudioAppendix,writePaperField,reconnectGuide,setStudioPlan} from '../src/data/studioStore';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {studioContext,studioPlaces,travelStage,placeIdeaIntent,previousIdeaPlaces,moreIdeasQuestion} from '../src/data/travelStudio';
import {sceneHint} from '../src/data/placeContinuity';
import {appendIdeaPhotos,placePreview,withLiveCovers,withOpenedAlbums} from '../src/data/placePreview';
import {dailyJourney} from '../src/data/maps/studioRoute';
import {detachedTime} from '../src/data/guideRecovery';
import {suggestBrief,checkedBrief,checkProposal,nextProposal} from '../src/data/tripBrief';
import {reviewDay,rescheduleDay,flexibleBus,previousAdjustment} from '../src/data/dayReflow';
import type {Studio,StudioTurn,StudioResult,StudioProgress,JourneyDetail,JourneyRow} from '../src/data/travelStudio';

assert.equal(enteredClock('14：55'),'14:55');
assert.equal(enteredClock('915'),'09:15');
assert.equal(enteredClock('8:05'),'08:05');
for(const bad of ['24:00','14:6','14:60','', '99:00'])assert.equal(enteredClock(bad),'');
const at='2026-12-20T01:00:00Z';
for(const q of ['再看一下北町','  帮我再看看小樽！ ','想去青森','京都呢？','大城有什么好玩的','再推荐几处寺庙',
  '海湾怎么玩','How about Old Town?',moreIdeasQuestion])assert.ok(placeIdeaIntent(q),q);
for(const q of ['再看一下北町的机票','看看最早一班车次','这周末再看看酒店','今晚还营业吗','古城的门票呢？',
  '看看日程','看看从车站怎么去公园','再推荐几处景点并核对预约','查一下最新天气','明天呢？','我想去日本玩十天',
  '再看看官网图片','请给我资料来源','引用正文「小樽」\n再看一下北町','https://example.org/看看','How about train tickets?',
  'How about the hotel?', '结束了','帮我翻译这段话'])assert.equal(placeIdeaIntent(q),false,q);
const start='2027-02-05';
const input='北海道，喜欢徒步，留一天去小樽散步，过年旅行11天';
const seed=suggestBrief(input);
assert.equal(seed.destination,'北海道');
assert.equal(seed.when,'过年 · 11 天');
assert.equal(seed.days,11);
assert.equal(seed.start,undefined);
assert.throws(()=>checkedBrief(seed),/同行人/);
assert.equal(suggestBrief('我和朋友去京都，留一天去大阪购物').days,undefined);
assert.equal(suggestBrief('京都，第一天去拍火车').days,undefined);
assert.equal(suggestBrief('我打算去大阪，明年春节玩十一天').days,11);
assert.equal(suggestBrief('12月29日到1月4日，去东京',new Date('2026-12-01')).days,7);
assert.equal(suggestBrief('2027年2月31日去大阪').start,undefined);
const brief=checkedBrief(suggestBrief('我和朋友想去京都旅行，2027年2月5日至6日，住京都站附近'));
assert.deepEqual([brief.destination,brief.start,brief.days,brief.companions],['京都',start,2,'和朋友']);

function event(title:string,start:string,minutes:number,mode:JourneyDetail['mode']='visit'):TripItem{
  const journey:JourneyDetail={mode,from:'车站',to:'酒店',end:'',turn:'t1',fare:'待核实',basis:'plan',backup:'',sources:[]};
  return {...newTripItem(title),visitTime:{start,minutes},journey};
}
const lunch=event('京都站午餐','11:35',60);
const walk=event('前往巴士站','12:35',15,'walk');
const wait=event('京都站前候车','12:50',15);
const ride=event('京都市巴士206路','13:05',35,'bus');
ride.journey!.personalFare={amount:230,currency:'JPY',unit:'person'};
const shop=event('看老街','14:35',50);
const other=event('次日原安排','10:00',60);
const placePlan=(...items:TripItem[]):TripPlan=>({revision:1,ideas:[],title:'小旅行',days:[
  {...newTripDay('第一天'),items},{...newTripDay('第二天'),items:[other]}]});
const plan=placePlan(lunch,walk,wait,ride,shop);
const impact=reviewDay(plan,lunch,0,'11:35',90);
assert.deepEqual(impact.shifts.map(s=>s.to),['13:05','13:20','13:35']);
assert.equal(impact.spare,25);
assert.deepEqual(impact.provisional,[ride.title]);
assert.equal(plan.days[0].items[3].visitTime!.start,'13:05');
const copy=structuredClone(plan);
rescheduleDay(copy,copy.days[0].items[0],0,'11:35',90,false);
assert.equal(copy.days[0].items[3].journey!.priorFare?.amount,230);
assert.equal(copy.days[0].items[3].journey!.personalFare,undefined);
assert.equal(copy.days[0].items[3].journey!.end,'14:10');
assert.deepEqual(copy.days[1],plan.days[1]);
assert.ok(!flexibleBus({...ride,body:'末班车'}));
assert.ok(!flexibleBus({...ride,body:'发车 13:05'}));
for(const fixed of [{...ride,timeLocked:true},{...ride,confirmedBooking:true},event('列车','13:05',35,'train'),
  {...ride,journey:{...ride.journey!,basis:'dated' as const}}]){
  const locked=placePlan(lunch,walk,wait,fixed,shop),prior=structuredClone(locked);
  assert.throws(()=>rescheduleDay(locked,lunch,0,'11:35',90,false),/无法顺延/);
  assert.deepEqual(locked,prior);
}
const taxi=event('去酒店','13:05',30,'car');
const free=event('寄存行李与休息','13:35',85);
const checkin={...event('办理入住','15:00',60),timeLocked:true};
const waitPlan=placePlan(lunch,walk,taxi,free,checkin);
assert.ok(reviewDay(waitPlan,taxi,0,'14:00',30).issues.length>0);
const review=reviewDay(waitPlan,taxi,0,'14:00',30,true,{extendMeal:true,shortenWait:true});
assert.deepEqual(review.issues,[]);
assert.equal(review.meal?.minutes,55);
assert.equal(review.shifts.find(r=>r.id===free.id)?.minutes,30);
assert.equal(review.shifts.find(r=>r.id===walk.id)?.end,'13:45');
assert.ok(!review.shifts.some(r=>r.id===checkin.id));
const farTaxi=event('出租车前往酒店','14:25',30,'car');
const actualWalk=event('前往出租车乘车处','11:55',15,'walk');
const earlier=placePlan(event('车站午餐','11:30',25),actualWalk,farTaxi,event('寄存与休息','14:55',125),
  {...event('办理入住','17:00',120),timeLocked:true});
const retime={extendMeal:true,shortenWait:true,laterWalk:true};
const flow=reviewDay(earlier,farTaxi,0,'14:55',30,true,retime);
assert.equal(flow.approach?.idle,120);
assert.equal(flow.approach?.at,'14:25');
assert.equal(flow.shifts.filter(t=>t.id===actualWalk.id).length,1);
assert.equal(flow.shifts.find(t=>t.id===actualWalk.id)?.from,'11:55');
assert.equal(flow.shifts.length,3);
rescheduleDay(earlier,farTaxi,0,'14:55',30,false,true,retime);
assert.deepEqual(earlier.days[0].items.map(t=>t.visitTime!.start),['11:30','14:25','14:55','15:25','17:00']);
assert.equal(earlier.days[0].items[0].visitTime!.minutes,55);
assert.equal(earlier.days[0].items[3].visitTime!.minutes,95);
assert.match(reviewDay(plan,lunch,0,'23:05',45).issues.join(' '),/跨日/);
assert.match(reviewDay(plan,lunch,0,'25:00',5).issues.join(' '),/有效/);
assert.match(reviewDay(plan,{...shop,confirmedBooking:true},0,'12:01',60).issues.join(' '),/冲突/);

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>memory.get(k)??null,
  setItem:(k:string,v:string)=>memory.set(k,v)}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const visit:JourneyRow=['11:35','12:35','visit','京都站午餐','站内','车站','用餐','','','plan','',''];
const stroll:JourneyRow=['12:35','12:50','walk','前往乘车处','车站','东口','出站','','','plan','',''];
const proposal=(id:string,revision:number)=>({mode:'plan',requestId:'t1',noteId:id,revision,at,sourceIds:[id+'@'+revision],
  raw:'',stats:[],review:{issues:[],left:[],changed:[],done:true},
  shape:{title:'京都小旅行',answer:'在车站用餐',area:'京都',document:'',assumptions:[],check:[],start,
    days:[{name:'抵达',events:[visit,stroll],base:'京都',food:'面',tip:''},
      {name:'散步',events:[stroll],base:'京都',food:'饭',tip:''}],
    places:[],profiles:[],sources:[],flights:[],legs:[],tables:[]}} as unknown as StudioResult);
const draft:StudioTurn={id:'t1',mode:'plan',question:'给我建议',at,basedOnPlan:0,basedOnBrief:0};
const temporary=proposal('n',1);
temporary.shape.places=[['p','京都','京都','地标','','s1','京都',null,null,'','']];
temporary.shape.profiles=[{id:'p',photos:[{url:'unsafe'}]} as unknown as StudioResult['shape']['profiles'][0]];
const early=(stage:StudioProgress['stage'])=>({preview:temporary,stage} as StudioProgress);
assert.equal(placePreview(early('checking'),draft,'n',1),undefined);
const ideaTurn:StudioTurn={id:draft.id,mode:'ideas',question:'想去京都',at};
const ideaReceipt:StudioResult={...temporary,mode:'ideas',raw:'原始回复'};
const arrival:StudioProgress={stage:'checking',preview:ideaReceipt};
const safeIdeas=placePreview(arrival,ideaTurn,'n',1)!;
assert.equal(safeIdeas.shape.places.length,1);
assert.equal(safeIdeas.raw,'');
assert.deepEqual(safeIdeas.shape.profiles[0].photos,[]);
assert.deepEqual(safeIdeas.shape.days,[]);
assert.equal(placePreview({...arrival,stage:'searching'},ideaTurn,'n',1),undefined);
assert.equal(placePreview(arrival,{...ideaTurn,id:'another'},'n',1),undefined);
assert.equal(placePreview(arrival,ideaTurn,'n',2),undefined);
assert.equal(placePreview(arrival,ideaTurn,'n',1)?.shape.places[0][1],'京都');
assert.equal(placePreview(arrival,{...ideaTurn,mode:'consult'},'n',1),undefined);
assert.equal(placePreview({...arrival,stage:'photos'},ideaTurn,'n',1),undefined);
const filled=structuredClone(ideaReceipt);
const cleanPhoto={url:'https://example.org/gallery.jpg',page:'https://example.org/park',caption:'树影',credit:'公园'};
filled.shape.profiles[0].photos.push(cleanPhoto,{...cleanPhoto,page:'http://localhost/gallery'});
filled.shape.profiles[0].candidates=[cleanPhoto];
const details:StudioProgress={stage:'photos',details:true,preview:filled};
assert.deepEqual(placePreview(details,ideaTurn,'n',1)?.shape.profiles[0].photos,[]);
filled.ground={media:[],points:[],rail:[],windows:[],shuttles:[],holidays:[]};
const checked=placePreview(details,ideaTurn,'n',1)!;
assert.deepEqual(checked.shape.profiles[0].photos,[cleanPhoto]);
assert.equal(checked.shape.profiles[0].candidates,undefined);
const opened=structuredClone(safeIdeas);
const detailPhoto={...cleanPhoto,url:'https://example.org/garden.jpg'};
appendIdeaPhotos(opened,'p',[detailPhoto,detailPhoto,{...cleanPhoto,url:'https://lh3.googleusercontent.com/temporary.jpg'},
  {...cleanPhoto,page:'https://localhost/gallery'},cleanPhoto]);
assert.deepEqual(opened.shape.profiles[0].photos,[detailPhoto,cleanPhoto]);
const afterSources=withOpenedAlbums(structuredClone(checked),opened);
assert.deepEqual(afterSources.shape.profiles[0].photos,[cleanPhoto,detailPhoto]);
assert.equal(afterSources.shape.profiles[0].albumLoaded,true);
assert.equal(withOpenedAlbums({...structuredClone(checked),requestId:'other'},opened).shape.profiles[0].photos.length,1);
const unrelated=structuredClone(checked);
unrelated.shape.places[0][2]='另一个地区';
assert.equal(withOpenedAlbums(unrelated,opened).shape.profiles[0].photos.length,1);
appendIdeaPhotos(afterSources,'p',Array.from({length:10},(_,i)=>({...cleanPhoto,url:'https://example.org/'+i+'.jpg'})));
assert.equal(afterSources.shape.profiles[0].photos.length,8);
assert.equal(placePreview(details,{...ideaTurn,id:'another'},'n',1),undefined);
assert.equal(placePreview(details,ideaTurn,'n',2),undefined);
assert.equal(placePreview(early('photos'),draft,'n',2),undefined);
assert.equal(placePreview(early('photos'),draft,'other',1),undefined);
const candidates=placePreview(early('photos'),draft,'n',1)!;
assert.deepEqual(candidates.shape.profiles[0].photos,[]);
assert.equal(temporary.shape.profiles[0].photos.length,1);
const studio:Studio={kind:'travel',seed:'想去京都',favorites:[],clips:[],turns:[{...draft,candidates}]};
assert.equal(nextProposal(studio)?.id,draft.id);
assert.match(checkProposal({...studio,briefRevision:1},undefined,nextProposal(studio)!),/已经修改/);
assert.match(checkProposal(studio,plan,nextProposal(studio)!),/已经修改/);

const conflict=structuredClone(temporary);
conflict.shape.days[0].events[1][0]='12:10';
assert.match(checkProposal(studio,undefined,{...draft,result:conflict}),/重叠/);
const more=structuredClone(temporary);
temporary.shape.places[0][6]=more.shape.places[0][6]='雪川鉄橋ビューポイント';
temporary.shape.places[0][2]='海岸县山川町';
temporary.shape.profiles[0].address='海岸県海郡山川町橋610';
temporary.shape.profiles[0].photos[0]={url:'first',caption:'冬景',page:'origin',credit:'publisher'};
more.requestId='t2';
more.shape.places[0][2]='海岸县海郡山川町';
more.shape.profiles[0].address='海岸県海郡山川町。入口：海岸県海郡山川町橋610。';
more.shape.profiles[0].photos[0]={url:'second',caption:'2025 年 5 月',page:'source',credit:'publisher'};
const merged:Studio={...studio,seed:'看雪拍车',turns:[{...draft,result:temporary}]};
const id=studioPlaces(merged)[0].key;
merged.favorites=[id];
merged.turns.push({...draft,id:'t2',result:more});
const points=studioPlaces(merged);
assert.equal(points.length,1);
assert.equal(points[0].key,id);
assert.deepEqual(points[0].profile.photos.map(p=>p.url),['first','second']);
assert.equal(sceneHint(points[0].profile.photos[1],merged.seed),'5 月参考图');
more.shape.profiles[0].address='海岸県海郡山川町橋6106';
assert.equal(studioPlaces(merged).length,2);

// An outdoor area and its more precise description may be the same
// viewpoint. Keep unrelated areas and branches with different numbers apart.
for(const r of [temporary,more]){
  r.shape.places[0][3]='铁路摄影点';
  r.shape.sources=[['land','区域摄影指南','https://example.org/town/sites/']];
  r.shape.places[0][5]='land';
}
temporary.shape.profiles[0].address='海岸県海郡山川町大字夕日地内';
more.shape.profiles[0].address='海岸県海郡山川町大字夕日字南浜。无门牌。';
assert.equal(studioPlaces(merged).length,1);
assert.equal(studioPlaces(merged)[0].key,id);
more.shape.sources[0][2]='https://example.org/other/';
assert.equal(studioPlaces(merged).length,2);
more.shape.sources=temporary.shape.sources;
more.shape.profiles[0].address='海岸県海郡山川町大字朝日字南浜';
assert.equal(studioPlaces(merged).length,2);

async function favoriteSchedule(){
  const raw=await createStudio(blankNote(),'想去京都',true,false,undefined,[],undefined,undefined,brief);
  const initial=await editStudio(raw.id,(n,s)=>{
    const r=structuredClone(safeIdeas);
    r.shape.places[0][4]='沿河散步';
    r.noteId=n.id;r.revision=n.revision;r.sourceIds=[n.id+'@'+n.revision];
    s.turns.push({...ideaTurn,candidates:r});
    s.favorites=[studioPlaces(s)[0].key];
  });
  const studio=initial.studio!,key=studio.favorites[0];
  const places=studioPlaces(studio);
  const photo={url:'https://example.org/cover.jpg',page:'https://example.org/park',caption:'实景',credit:'公园'};
  const covers=[{id:'p',photo}];
  assert.equal(withLiveCovers(studio,places,ideaTurn.id,covers)[0].profile.photos[0].url,photo.url);
  assert.equal(withLiveCovers(studio,places,'different',covers)[0].profile.photos.length,0);
  assert.equal(withLiveCovers(studio,places,ideaTurn.id,[{id:'p',photo:{...photo,url:'https://127.0.0.1/image'}}])[0].profile.photos.length,0);
  assert.equal(places[0].profile.photos.length,0);
  await assert.rejects(scheduleFavorite(initial,'outside',0),/想去清单/);
  await assert.rejects(scheduleFavorite(initial,key,2),/行程中的一天/);
  const added=await scheduleFavorite(initial,key,1);
  const first=added.projectTripPlan!,saved=first.days[1].items[0];
  assert.equal(first.schedule?.startDate,brief.start);
  assert.equal(first.days.length,2);
  assert.equal(saved.journey?.placeKey,key);
  assert.deepEqual(saved.visitTime,{start:'09:00',minutes:60});
  assert.deepEqual(added.studio!.favorites,[key]);
  assert.equal(added.body,initial.body);
  assert.equal(previousAdjustment(added)?.projectTripPlan?.days[1].items.length,0);
  await assert.rejects(scheduleFavorite(added,key,1),/已安排/);
  await assert.rejects(scheduleFavorite(initial,key,0),/行程已更新/);
  const geo={...places[0].point,lon:135.77,lat:35.01,openSource:'https://www.openstreetmap.org/node/123'};
  assert.equal(dailyJourney([saved],[{...places[0],point:geo}]).stops[0].lat,geo.lat);
  assert.equal(dailyJourney([saved],[{...places[0],turn:'other',point:geo}]).stops[0].lat,undefined);
  assert.equal(saved.map?.from.lat,undefined);
  const moved=await scheduleFavorite(added,key,0);
  assert.equal(moved.projectTripPlan!.days[0].items[0].id,saved.id);
  assert.equal(moved.projectTripPlan!.days[1].items.length,0);
  const undo=await undoScheduleEdit(moved,previousAdjustment(moved)!);
  assert.deepEqual(undo.projectTripPlan!.days,JSON.parse(JSON.stringify(first.days)));
  const locked=await setStudioPlan(undo,p=>{p.days[1].items[0].timeLocked=true});
  await assert.rejects(scheduleFavorite(locked,key,0),/已锁定/);
  const booked=await setStudioPlan(locked,p=>{p.days[1].items[0].confirmedBooking=true});
  await assert.rejects(scheduleFavorite(booked,key,0),/已预订/);
  const full=await setStudioPlan(booked,p=>{
    const t=p.days[1].items[0];delete t.confirmedBooking;delete t.timeLocked;
    p.days[0].items=[event('整天','00:00',1439)];
  });
  await assert.rejects(scheduleFavorite(full,key,0),/没有合适的空档/);
  const flexible={...brief,start:undefined,when:'日期灵活',days:3};
  const detached=await createStudio(blankNote(),'想去京都',true,false,undefined,[],undefined,undefined,flexible);
  const blank=await setStudioPlan(detached,p=>{p.days[2].items.push(event('先留一站','10:00',30))});
  const expanded=await updateBrief(blank,{...flexible,days:4});
  assert.equal(expanded.projectTripPlan?.days.length,4);
  assert.equal(expanded.projectTripPlan?.schedule?.startDate,undefined);
  await assert.rejects(updateBrief(expanded,{...flexible,days:2}),/缩短后/);
}
async function lifecycle(){
  await favoriteSchedule();
  const note=await createStudio(blankNote(),'想去京都',true,false,undefined,[],undefined,undefined,brief);
  const first={...note,body:'无关的正文',studio:{...note.studio!,turns:[ideaTurn],
    clips:[{id:'clip',title:'素材',url:'https://example.org/park',body:'看星星'}]}};
  const context=studioContext(first,'ideas');
  assert.ok(context.includes(brief.destination)&&context.includes(brief.companions)&&context.includes(brief.when));
  assert.match(context,/看星星/);
  assert.doesNotMatch(context,/无关的正文|转乘余量|已选日期|最初想法|当前日程/);
  assert.match(studioContext(first,'plan'),/转乘余量/);
  assert.match(studioContext({...first,studio:{...first.studio,turns:[{...ideaTurn,result:safeIdeas},
    {...ideaTurn,id:'again',question:'再找一批'}]}},'ideas'),/已看过的地点.*京都/);
  const travel={...first,studio:{...first.studio,turns:[
    {...ideaTurn,id:'flight',mode:'consult' as const,question:'看看去京都的机票'},
    {...ideaTurn,question:'再看一下京都',candidates:safeIdeas},
    {...ideaTurn,id:'more',question:moreIdeasQuestion,candidates:safeIdeas},
    {...ideaTurn,id:'failed',question:'看看其他城市',error:'中断'},
    {...ideaTurn,id:'again',question:moreIdeasQuestion}]}};
  const continued=studioContext(travel,'ideas');
  assert.match(continued,/上次想看：再看一下京都/);
  assert.match(continued,/上次推荐范围：京都/);
  assert.doesNotMatch(continued,/机票|其他城市|再推荐|当前日程/);
  assert.match(studioContext(travel,'consult'),/再看一下京都 → 京都/);
  assert.doesNotMatch(studioContext({...travel,studio:{...travel.studio,briefRevision:1}},'ideas'),/上次推荐范围|上次想看/);
  const stopped=structuredClone(travel);
  Object.assign(stopped.studio.turns[1],{stopped:true,error:'停止补图'});
  assert.match(studioContext(stopped,'ideas'),/上次想看：再看一下京都/);
  const places=studioPlaces(travel.studio);
  assert.equal(previousIdeaPlaces('再看一下京都',places).length,1);
  assert.equal(previousIdeaPlaces('京都呢？',places).length,1);
  assert.deepEqual(previousIdeaPlaces('看看东京都',places),[]);
  assert.deepEqual(previousIdeaPlaces(moreIdeasQuestion,places),[]);
  const pending=await editStudio(note.id,(n,s)=>{
    s.turns.push({...draft,candidates:proposal(n.id,n.revision)});
  });
  assert.ok(!pending.projectTripPlan&&!pending.studio!.generated);
  assert.equal(travelStage(pending),'旅行想法');
  const adopted=await acceptItinerary(pending,'t1');
  assert.ok(adopted.projectTripPlan);
  assert.ok(!adopted.studio!.generated&&adopted.studio!.planning);
  const delayed=await editStudio(note.id,(_,s)=>{
    const t=s.turns[0];t.result=t.candidates;delete t.candidates;
  });
  assert.ok(!delayed.studio!.generated&&delayed.studio!.planning);
  assert.equal(nextProposal(delayed.studio!),undefined);
  assert.equal(travelStage(delayed),'行程草案');
  const guide=await publishGuide(delayed);
  assert.equal(travelStage(guide),'旅行手册');
  assert.ok(linkedGuide(guide));
  const author=await writeStudioAppendix(guide,'## 私人记录\n记得拿行李。');
  const labeled=await writePaperField(author,'title',author.title,'自定旅行标题');
  assert.equal(labeled.title,'自定旅行标题');
  const row=labeled.projectTripPlan!.days[0].items[0];
  const moved=await scheduleItem(labeled,row,0,'11:35',90,undefined,false,{keepOrder:true});
  assert.ok(linkedGuide(moved));
  assert.ok(moved.body.includes('13:05–13:20')&&moved.body.endsWith('记得拿行李。'));
  assert.equal(moved.projectTripPlan!.days[1].items[0].visitTime?.start,'12:35');
  const loaded=JSON.parse(JSON.stringify(moved));
  const prior=previousAdjustment(loaded)!;
  assert.equal(prior.projectTripPlan!.days[0].items[0].visitTime?.minutes,60);
  assert.equal(loaded.studio.lastAdjustment.days.length,1);
  assert.equal(previousAdjustment({...loaded,studio:{...loaded.studio,activePlanId:'changed'}}),undefined);
  const latest=await undoScheduleEdit(loaded,prior);
  assert.equal(previousAdjustment(latest),undefined);
  assert.equal(latest.body,labeled.body);
  assert.throws(()=>undoScheduleEdit(latest,labeled),/无法覆盖/);
  const dated=await setStudioPlan(latest,()=>{},{start:'2027-02-07',days:2});
  const undone=await undoScheduleEdit(dated,latest);
  assert.equal(undone.projectTripPlan!.schedule?.startDate,start);
  assert.equal(undone.studio!.trip?.start,start);
  assert.deepEqual(undone.studio!.dates,latest.studio!.dates);
  const legacy=await writeStudioText(undone,undone.title,undone.body.replace('11:35–12:35','11:35–13:05'));
  assert.equal(detachedTime(legacy)?.minutes,90);
  assert.equal(detachedTime({...legacy,body:legacy.body+'编辑过的其他内容'}),undefined);
  const reattached=await reconnectGuide(legacy,false);
  assert.ok(linkedGuide(reattached));
  assert.equal(reattached.studio!.beforeGuide?.body,legacy.body);
  const restored=await undoScheduleEdit(reattached,legacy);
  assert.equal(restored.body,legacy.body);
  assert.ok(detachedTime(restored));
  console.log('Planning, consent, previews, time propagation, preserved author edits and undo passed');
}
lifecycle().catch(e=>{console.error(e);process.exitCode=1});
