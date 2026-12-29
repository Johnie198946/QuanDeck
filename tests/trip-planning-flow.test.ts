import {mapStationName,pinMode} from '../src/data/maps/personalPin';
import {uncheckedStations,applyStations} from '../src/data/maps/uncheckedStations';
import {invalidateService,priorRideTime} from '../src/data/studioSchedule';
import {checkedDraft} from '../src/data/itineraryDraft';
import {planFromResult} from '../src/data/travelStudio';
import {checkWindow} from '../src/data/visitWindow';
import {settledPlan} from '../src/data/maps/settledPlan';
import {dailyExpense,rangeGroup,recordDaily} from '../src/data/dailyCosts';
import {tripRows,csvTravel} from '../src/data/studioTable';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {budgetFor} from '../src/data/studioBudget';
import {activityPhotos,tripPhotos,type StudioPlace} from '../src/data/travelStudio';
import {replaceVisit,visitLinks} from '../src/data/visitLinks';
import {enteredClock} from '../src/data/travelTime';
import assert from 'node:assert/strict';
import {newTripDay,newTripItem,type TripItem,type TripPlan} from '../src/data/tripPlan';
import {createStudio,editStudio,acceptItinerary,linkedGuide,publishGuide,scheduleItem,scheduleFavorite,updateBrief,
  undoScheduleEdit,writeStudioText,writeStudioAppendix,writePaperField,reconnectGuide,setStudioPlan} from '../src/data/studioStore';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {studioContext,studioPlaces,travelStage,placeIdeaIntent,previousIdeaPlaces,moreIdeasQuestion} from '../src/data/travelStudio';
import {inspirationRequest} from '../src/data/inspirationRequest';
import {findVenue,sceneHint,relatedViewpoints} from '../src/data/placeContinuity';
import {adoptedPhotoPass,appendIdeaPhotos,canFinishInBackground,placePreview,withLiveCovers,withOpenedAlbums} from '../src/data/placePreview';
import {dailyJourney} from '../src/data/maps/studioRoute';
import {detachedTime} from '../src/data/guideRecovery';
import {suggestBrief,tripWindow,checkedBrief,checkProposal,nextProposal} from '../src/data/tripBrief';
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
for(const [input,place] of [
 ['我一个人从厦门出发，2028年5月10日至16日去日本五能线旅行，7天，留完整一天在青森散步','日本五能线'],
 ['和朋友从广州飞往大阪，春节去玩','大阪'],
 ['从北京去成都，五一出发','成都'],
 ['我从南京出发，想去京都旅行','京都'],
 ['深圳出发，2027年2月7日到札幌看雪','札幌'],
 ['北海道，留一天去小樽散步','北海道'],
 ['过年我一个人从香港往返日本，2027 年 2 月 10 日到 20 日共 11 天。想去只见线拍火车、看雪，最后在东京购物。','只见线'],
 ['我和朋友从广州往返日本，春节。主要想去秋田看雪，留一天去东京。','秋田'],
 ['我从伦敦往返巴黎，玩 4 天，留一天去凡尔赛','巴黎'],
 ['从上海往返札幌，想去看雪。','札幌'],
 ['京都，留一天去大阪购物。想去宇治玩半天','京都'],
 ['再看一下白塔古城','白塔古城'],
 ['古城有哪些好去处？','古城'],
 ['去白塔古城逛一逛','白塔古城'],
 ['京都有啥好玩的','京都'],
 ['海岛可以玩什么','海岛'],
 ['老城怎么玩？','老城'],
 ['推荐几个小众景点',''],
 ['What to see in the old town','the old town'],
 ['我一个人从香港出发',''],
])assert.equal(suggestBrief(input).destination,place,input);
assert.equal(seed.when,'过年 · 11 天');
assert.equal(seed.days,11);
assert.equal(seed.start,undefined);
assert.throws(()=>checkedBrief(seed),/同行人/);
assert.equal(suggestBrief('我和朋友去京都，留一天去大阪购物').days,undefined);
assert.equal(suggestBrief('京都，第一天去拍火车').days,undefined);
assert.equal(suggestBrief('我打算去大阪，明年春节玩十一天').days,11);
assert.equal(suggestBrief('12月29日到1月4日，去东京',new Date('2026-12-01')).days,7);
assert.equal(suggestBrief('2027年2月31日去大阪').start,undefined);
const singleDay=suggestBrief('我一个人计划 2027 年 2 月 15 日去日本山形玩一天');
assert.deepEqual([singleDay.destination,singleDay.start,singleDay.days],['日本山形','2027-02-15',1]);
const spaced=suggestBrief('我和朋友想去长野，2027 年 2 月 10 日 至 20 日，最后留一天购物');
assert.deepEqual([spaced.start,spaced.days],['2027-02-10',11]);
assert.equal(suggestBrief('到大阪，2 月 10 日落地，2 月 18 日购物').days,undefined);
assert.equal(suggestBrief('2027 - 02 - 10 到 2027 - 02 - 20，去东京').days,11);
const brief=checkedBrief(suggestBrief('我和朋友想去京都旅行，2027年2月5日至6日，住京都站附近'));
assert.deepEqual([brief.destination,brief.start,brief.days,brief.companions],['京都',start,2,'和朋友']);

function event(title:string,start:string,minutes:number,mode:JourneyDetail['mode']='visit'):TripItem{
  const journey:JourneyDetail={mode,from:'车站',to:'酒店',end:'',turn:'t1',fare:'待核实',basis:'plan',backup:'',sources:[]};
  return {...newTripItem(title),visitTime:{start,minutes},journey};
}
{
 const place=(name:string,kind='摄影')=>({name,local:name,key:name,region:'甲县乙町',kind,sources:[['s','说明','https://example.org/landmark']]} as StudioPlace);
 const saved=place('观湖铁桥观景点');
 const camera=place('观湖铁桥观景点B地点');
 const shot=event('拍摄','10:00',45);
 shot.journey!.placeKey=camera.key;
 const plan:TripPlan={revision:1,title:'机位',ideas:[],days:[{...newTripDay('一天'),items:[shot]}]};
 const view=(p:StudioPlace)=>relatedViewpoints(plan,[saved,p],saved);
 assert.equal(view(camera)[0].label,'B 机位');
 assert.deepEqual(view({...camera,local:'观湖铁桥观景点入口'}),[]);
 assert.deepEqual(view({...camera,region:'另一县'}),[]);
 assert.deepEqual(view({...camera,sources:[]}),[]);
 assert.deepEqual(view({...camera,local:'观湖铁桥2号桥观景点'}),[]);
 shot.journey!.mode='walk';
 assert.deepEqual(view(camera),[]);
}
{
 // The user saved the village, but will stand at the rail lookout twice.
 const source=['a','市町村案内','https://example.org/lookout'];
 const saved={name:'河畔村落',local:'川沿い集落',key:'village',kind:'集落',region:'甲县乙町',sources:[source]} as StudioPlace;
 const camera={name:'交流广场',local:'広場',key:'hill',kind:'铁路摄影点',region:'甲県乙町',sources:[source]} as StudioPlace;
 const shots=[event('拍河畔村落与上行列车','11:55',45),event('拍摄川沿い集落下行列车','14:35',45)];
 for(const shot of shots)shot.journey!.placeKey=camera.key;
 const plan:TripPlan={revision:1,title:'散步',ideas:[],days:[{...newTripDay('一天'),items:shots}]};
 const views=(p:StudioPlace)=>relatedViewpoints(plan,[saved,p],saved);
 assert.deepEqual(views(camera).map(v=>[v.item.visitTime?.start,v.target.key,v.label]),[['11:55','hill','机位'],['14:35','hill','机位']]);
 assert.equal(saved.key,'village');
 assert.deepEqual(views({...camera,kind:'餐厅'}),[]);
 assert.deepEqual(views({...camera,region:'另一町'}),[]);
 assert.deepEqual(views({...camera,sources:[['a','别处','https://example.org/elsewhere']]}),[]);
 const root:StudioPlace['sources'][number]=['a','站点','https://example.org/'];
 assert.deepEqual(relatedViewpoints(plan,[{...camera,sources:[root]}],{...saved,sources:[root]}),[]);
 shots[1].journey!.mode='walk';
 for(const title of ['拍河畔村落酒店','拍河畔村落公园','拍河畔村落的邻村','取消拍摄河畔村落','拍河畔村落（备选）','经过河畔村落','返回车站']){
   shots[0].title=title;
   shots[0].body='拍河畔村落';
   assert.deepEqual(views(camera),[],title);
 }
}

{
 const spa={name:'山村共同浴场',kind:'日归温泉',key:'spa',point:{label:'山村共同浴场'},profile:{photos:[
   '共同浴场外观','通往浴室的馆内楼梯','共同浴场浴室','更衣区','接待处旁的休息空间'
 ].map(caption=>({caption}))}} as unknown as StudioPlace;
 const walk=event('去温泉','09:00',15,'walk');
 Object.assign(walk.journey!,{to:spa.name,placeKey:spa.key});
 assert.equal(tripPhotos(spa,walk)[0].caption,'共同浴场外观');
 assert.deepEqual(activityPhotos(spa,'条件允许时入浴').map(p=>p.caption),['共同浴场浴室']);
 assert.deepEqual(activityPhotos(spa,'条件允许时室内休息').map(p=>p.caption),['接待处旁的休息空间']);
 const hotel={...spa,name:'酒店',kind:'住宿建议',profile:{...spa.profile,photos:[
   '旅馆温泉卫浴','浴场（浴室入口）','旅馆客房','男浴池','早餐区','酒店前台','酒店外观','大堂休息区'
 ].map(caption=>({...spa.profile.photos[0],caption}))}};
 assert.equal(activityPhotos(hotel,'入住与晚餐准备')[0].caption,'酒店前台');
 assert.equal(activityPhotos(hotel,'退房并取行李')[0].caption,'酒店前台');
 assert.equal(activityPhotos(hotel,'候车前室内休息')[0].caption,'大堂休息区');
 assert.equal(activityPhotos(hotel,'泡温泉')[0].caption,'男浴池');
 const sparse={...hotel,profile:{...hotel.profile,photos:hotel.profile.photos.slice(0,3)}};
 assert.equal(activityPhotos(sparse,'入住及确认餐食')[0].caption,'旅馆客房');
 for(const title of ['取暖','退房','入浴'])assert.deepEqual(activityPhotos(sparse,title),[]);
 assert.equal(hotel.profile.photos[0].caption,'旅馆温泉卫浴');
}

{
 const bath=event('入浴','10:00',80),walk=event('回站','11:20',20,'walk');
 const train=event('列车','12:10',60,'train');
 const plan:TripPlan={revision:1,title:'核对间隔',ideas:[],days:[{...newTripDay('一天'),items:[bath,walk,train]}]};
 walk.body='最迟11:40到站，距发车30分钟。';
 assert.match(reviewDay(plan,bath,0,'10:00',90).issues.join(' '),/11:40/);
 walk.body='步行20分钟，11:40到站后距列车30分钟。';
 rescheduleDay(plan,bath,0,'10:00',90,false);
 assert.equal(walk.body,'步行20分钟，11:50到站后距列车20分钟。');
 walk.journey!.customDetail=true;
 rescheduleDay(plan,plan.days[0].items[0],0,'10:00',95,false);
 assert.equal(walk.body,'步行20分钟，11:50到站后距列车20分钟。');
}
{
 const eat=event('午饭','10:00',45),walk=event('回到车站','10:45',15,'walk');
 const gate=event('取票、进站与候车','11:00',50);
 gate.body='11:50前完成进站准备，距开车20分钟。';
 const train=event('列车','12:10',80,'train');
 const plan:TripPlan={revision:1,title:'校验',ideas:[],days:[{...newTripDay('一天'),items:[eat,walk,gate,train]}]};
 const blocked=reviewDay(plan,eat,0,'10:00',60);
 assert.match(blocked.issues.join(' '),/11:50/);
 assert.equal(blocked.gate?.minutes,35);
 assert.ok(reviewDay(plan,eat,0,'10:00',75,true,{keepGateTime:true}).issues.length);
 assert.ok(reviewDay(plan,gate,0,'11:15',50).issues.length);
 gate.body+='取票至少30分钟。';
 assert.equal(reviewDay(plan,eat,0,'10:00',60).gate,undefined);
 gate.body=gate.body.split('。')[0];
 rescheduleDay(plan,eat,0,'10:00',60,false,true,{keepGateTime:true});
 assert.equal(gate.journey?.end,'11:50');
 assert.deepEqual(gate.visitTime,{start:'11:15',minutes:35});
 assert.equal(train.visitTime?.start,'12:10');
}
{
 const before=event('午餐','10:45',60),buffer=event('室内休息与核对列车','11:45',90);
 buffer.body='13:15前确认列车、步道及返程巴士。';
 const hill=event('步行至观景台','13:15',30,'walk');
 const photo=event('列车摄影','13:45',43);
 photo.body='提前至少15分钟架机。下行约14:23过桥，14:28最迟开始下山。';
 const draft:TripPlan={revision:1,title:'雪景',ideas:[],days:[{...newTripDay('一天'),items:[before,buffer,hill,photo]}]};
 const normal=reviewDay(draft,before,0,'10:45',75);
 assert.equal(normal.wait,buffer.title);
 assert.ok(normal.photo);
 const edits=reviewDay(draft,before,0,'10:45',75,true,{shortenWait:true});
 assert.deepEqual(edits.shifts.map(r=>[r.title,r.to,r.minutes]),[[buffer.title,'12:00',75]]);
 assert.equal(edits.issues.length,0);
 assert.match(reviewDay(draft,before,0,'10:45',150).issues.join(' '),/核对/);
 buffer.timeLocked=true;
 assert.equal(reviewDay(draft,before,0,'10:45',75).wait,undefined);
 const shop={kind:'购物中心',local:'站前商场',key:'mall',point:{label:'站前商场'},profile:{
   photos:['面包店柜台','咖啡店餐厅','商场入口','服饰卖场'].map(caption=>({caption}))}} as unknown as StudioPlace;
 assert.equal(activityPhotos(shop,'上午购物')[0].caption,'商场入口');
 assert.equal(activityPhotos(shop,'下午购物')[0].caption,'服饰卖场');
 assert.deepEqual(activityPhotos(shop,'午餐').map(p=>p.caption),['咖啡店餐厅']);
 hill.journey!.placeKey='mall';
 assert.deepEqual(tripPhotos(shop,hill),[]);
 hill.journey!.to='站前商场';
 assert.deepEqual(tripPhotos(shop,hill).map(p=>p.caption),['商场入口']);
 const airport={...shop,key:'air',name:'京成机场站',profile:{...shop.profile,photos:[
   '停靠的京成3100系列车','JR 机场站检票口','京成站检票口','到站的 Skyliner'].map(caption=>({caption,page:''}))}} as StudioPlace;
 const rail=event('Skyliner','08:00',44,'train');
 Object.assign(rail.journey!,{placeKey:airport.key,to:airport.name});
 assert.deepEqual(tripPhotos(airport,rail).map(p=>p.caption),['到站的 Skyliner','京成站检票口']);
 rail.journey!.to='另一站';
 assert.deepEqual(tripPhotos(airport,rail),[]);
}
{
 const bus=event('短接驳','08:10',5,'bus');
 const earlier={...newTripDay('早班车'),items:[bus]};
 const days:TripPlan={revision:1,title:'接驳',ideas:[],days:[earlier,newTripDay('当天')]};
 const byBus=()=>priorRideTime(days,1,'bus','车站','酒店');
 assert.deepEqual(byBus(),{day:0,minutes:5});
 assert.equal(priorRideTime(days,0,'bus','车站','酒店'),undefined);
 assert.equal(priorRideTime(days,1,'bus','酒店','车站'),undefined);
 assert.equal(priorRideTime(days,1,'bus','车站','另一家酒店'),undefined);
 assert.equal(priorRideTime(days,1,'train','车站','酒店'),undefined);
 earlier.items.push(event('晚班车','17:00',25,'bus'));
 assert.equal(byBus(),undefined);
 const venue={key:'rest',name:'酒店',local:'旅館',kind:'旅馆',point:{label:'酒店'},profile:{
   photos:['列车外观','酒店正门','温泉内景','步行入口','进站巴士外观'].map(caption=>({caption,page:''}))}} as StudioPlace;
 bus.journey!.placeKey='rest';
 assert.deepEqual(tripPhotos(venue,bus).map(p=>p.caption),['酒店正门']);
 assert.deepEqual(tripPhotos(venue,{...bus,journey:{...bus.journey!,to:'码头'}}),[]);
 assert.deepEqual(tripPhotos(venue,{...bus,journey:{...bus.journey!,mode:'flight'}}),[]);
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
{
 const lunch=event('在市场午餐','11:00',40);
 lunch.journey!.personalFare={amount:1420,unit:'person',currency:'JPY'};
 const manuallyMoved=placePlan(lunch);
 const csv=csvTravel(tripRows({projectTripPlan:manuallyMoved} as KnowledgeNote));
 assert.equal(csv.split('\r\n').filter(t=>t.includes('"1420"')).length,1);
 assert.ok(!dailyExpense(budgetFor(manuallyMoved).prices[0]));
 const stay=(i:number)=>({category:'stay',label:'山川旅舍',day:'2027-02-0'+(5+i),key:'room-'+i,i,k:-1});
 const plan:TripPlan={revision:3,title:'旅行',ideas:[],days:[0,1,2].map(()=>({...newTripDay(),advice:{base:'山川旅舍',food:'',tip:''}})),
   schedule:{startDate:start,dayCount:3,automaticIds:[],heldIdeaIds:[]}};
 const raw={shape:{start,days:plan.days.map(d=>d.advice)},budget:{prices:[],passes:[],missing:[stay(0),stay(1)]}} as unknown as StudioResult;
 const {daily}=budgetFor(plan,raw);
 assert.equal(daily.length,2);
 const group=rangeGroup(daily,daily[0]);
 assert.equal(group.length,2);
 assert.throws(()=>recordDaily(plan,group,{low:900,high:0,currency:'JPY',unit:'room'}),/币种和金额/);
 recordDaily(plan,group,{low:5000,high:7000,currency:'JPY',unit:'room'});
 assert.deepEqual(budgetFor(plan,raw).totals,[{unit:'room',currency:'JPY',count:2,low:10000,high:14000}]);
 assert.equal(budgetFor(plan,raw).missing.length,0);
 const filled=budgetFor(plan,raw).daily;
 assert.equal(rangeGroup(filled,filled[0]).length,2);
 const separate=structuredClone(plan);
 recordDaily(separate,[group[1]],{low:5000,high:6000,currency:'JPY',unit:'room'});
 const noted=structuredClone(plan);
 recordDaily(noted,[group[0]],{low:5000,high:7000,currency:'JPY',unit:'room',memo:'参考去年报价'});
 const updated=budgetFor(noted,raw);
 assert.match(updated.prices[0].note,/参考去年报价/);
 assert.equal(rangeGroup(updated.daily,updated.daily[0]).length,1);
 const split=budgetFor(separate,raw).daily;
 assert.equal(rangeGroup(split,split[0]).length,1);
 recordDaily(separate,rangeGroup(split,split[0]));
 assert.equal(budgetFor(separate,raw).prices.length,1);
 const changed=structuredClone(plan);
 changed.days[1].advice!.base='另一家旅馆';
 assert.equal(budgetFor(changed,raw).prices.length,1);
 assert.equal(budgetFor(changed,raw).missing[0].label,'另一家旅馆');
 changed.schedule!.startDate='2027-02-15';
 assert.equal(budgetFor(changed,raw).prices.length,0);
 recordDaily(plan,[group[1]]);
 assert.equal(budgetFor(plan,raw).missing.length,1);
}
{
 const soak=event('日归入浴','10:00',105);
 const url='https://example.com/price';
 const fare='普通成人3小时700日元';
 const price={i:0,k:0,day:start,key:'soak',source:url,category:'ticket',unit:'person',low:700,high:700,currency:'JPY',note:'普通成人3小时券，约1小时45分钟的停留'};
 Object.assign(soak.journey!,{original:[0,0],from:'湯',to:'湯',placeKey:'湯|镇',fare,sources:[['s','票价',url]]});
 const result={requestId:'t1',shape:{start,days:[{events:[['10:00','11:45','visit',soak.title,'湯','湯',soak.body,'p1','s','plan',fare,'']]}]},
   budget:{prices:[price]}} as unknown as StudioResult;
 const itinerary=placePlan(soak);
 itinerary.schedule={startDate:start,dayCount:2,automaticIds:[],heldIdeaIds:[]};
 rescheduleDay(itinerary,soak,0,'10:00',125,false);
 const adjusted=itinerary.days[0].items[0];
 assert.equal(adjusted.journey!.original,undefined);
 assert.equal(budgetFor(itinerary,result).totals[0].low,700);
 assert.match(budgetFor(itinerary,result).prices[0].note,/125 分钟/);
 price.note='指定10:00时段的3小时券';
 assert.equal(budgetFor(itinerary,result).prices.length,0);
 price.note='3小时券';
 rescheduleDay(itinerary,adjusted,0,'10:00',185,false);
 assert.equal(budgetFor(itinerary,result).prices.length,0);
 assert.match(budgetFor(itinerary,result).missing[0].lead!,/超过原票/);
 rescheduleDay(itinerary,itinerary.days[0].items[0],0,'10:00',135,false);
 assert.equal(budgetFor(itinerary,result).prices.length,1);
 itinerary.days[0].items[0].journey!.to='别家温泉';
 assert.equal(budgetFor(itinerary,result).prices.length,0);
}
const plan=placePlan(lunch,walk,wait,ride,shop);
// Delayed entry: compare published departures without moving a protected seat.
{
 const baggage=event('行李提取','08:00',35);
 const train=event('机场列车','08:50',45,'train');
 const last=event('走到旅馆','09:35',10,'walk');
 Object.assign(train.journey!,{from:'甲駅',to:'乙駅',end:'09:35',original:[0,1]});
 const draft=placePlan(baggage,train,last);
 draft.schedule={startDate:start,dayCount:2,heldIdeaIds:[],automaticIds:[]};
 const conflict=reviewDay(draft,baggage,0,'08:30',35);
 assert.ok(conflict.issues.length);
 assert.equal(conflict.transfer?.after,'09:20');
 const offer={dep:'09:21',arr:'10:01',line:'空港特急',train:'特急 7 号',fare:1200,icFare:1190,
   url:'https://www.keisei.co.jp/times',tariff:'https://www.keisei.co.jp/cost'};
 const departure={...conflict.transfer!,offer};
 // Directly replacing a suggested train before there is any missed connection.
 const direct=structuredClone(draft);
 const chosen=direct.days[0].items[1];
 const select={service:departure};
 assert.ok(reviewDay(direct,chosen,0,'09:21',39,true,select).issues.length);
 assert.ok(reviewDay(direct,{...chosen,journey:{...chosen.journey!,to:'西駅'}},0,'09:21',40,true,select).issues.length);
 chosen.confirmedBooking=true;
 assert.throws(()=>rescheduleDay(direct,chosen,0,'09:21',40,false,true,select));
 delete chosen.confirmedBooking;
 const personal={amount:920,unit:'person' as const,currency:'JPY'};
 const custom=structuredClone(direct);
 const original=custom.days[0].items[1];
 rescheduleDay(custom,{...original,journey:{...original.journey!,personalFare:personal}},0,'09:21',40,true,true,select);
 assert.deepEqual(budgetFor(custom).prices.map(q=>q.low),[920]);
 rescheduleDay(direct,chosen,0,'09:21',40,false,true,select);
 const changed=direct.days[0].items[1];
 assert.equal(changed.journey!.replacement?.offer.url,offer.url);
 assert.equal(changed.journey!.end,'10:01');
 assert.equal(direct.days[0].items[2].visitTime!.start,'10:01');
 assert.deepEqual(budgetFor(direct).prices.map(q=>[q.low,q.high]),[[1190,1200]]);
 const verify=()=>reviewDay(draft,baggage,0,'08:30',35,true,{departure});
 const trial=verify();
 assert.deepEqual(trial.issues,[]);
 assert.deepEqual(trial.shifts.map(s=>s.to),['09:21','10:01']);
 assert.ok(reviewDay(draft,baggage,0,'08:45',35,true,{departure}).issues.length);
 const invalid=[{id:'different'},{day:'2020-01-02'},{to:'丙駅'},{offer:{...offer,dep:'09:10'}},
   {offer:{...offer,arr:'08:01'}},{offer:{...offer,url:'https://example.com'}}];
 for(const change of invalid)
   assert.ok(reviewDay(draft,baggage,0,'08:30',35,true,{departure:{...departure,...change}}).issues.length);
 train.confirmedBooking=true;
 assert.equal(verify().transfer,undefined);
 assert.ok(verify().issues.length);
 delete train.confirmedBooking;train.timeLocked=true;
 assert.ok(verify().issues.length);
 delete train.timeLocked;last.timeLocked=true;
 assert.ok(verify().issues.length);
 delete last.timeLocked;
 rescheduleDay(draft,baggage,0,'08:30',35,false,true,{departure});
 assert.equal(train.journey!.end,'10:01');
 assert.equal(last.visitTime!.start,'10:01');
 assert.equal(train.journey!.sources[0][2],offer.url);
 const updated=budgetFor(draft);
 assert.deepEqual(updated.prices.map(q=>[q.low,q.high]),[[1190,1200]]);
 draft.schedule.startDate='2028-11-11';
 assert.equal(budgetFor(draft).prices.length,0);
}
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

{
 const earlyMeal=event('午餐','11:00',35);
 earlyMeal.category='food';
 earlyMeal.journey!.personalFare={category:'meal',amount:1250,currency:'JPY',unit:'person'};
 const camera=event('桥上摄影','13:45',43);
 camera.body='提前架机，14:23过桥；14:28最迟开始下山。';
 assert.ok(checkWindow(camera,14*60+5,26)?.issue.includes('14:28'));
 assert.ok(checkWindow(camera,14*60+15,13)?.issue.includes('15 分钟'));
 assert.equal(checkWindow(camera,14*60+5,23),undefined);
 const path=event('上山','11:35',25,'walk'),site=event('桥头摄影','12:00',60);
 site.body='预留至少15分钟架机。旧资料参考：12:57过桥。最迟13:00开始下山。';
 const descent=event('返回服务区','13:00',20,'walk');
 const hike=placePlan(earlyMeal,path,site,descent);
 const check=reviewDay(hike,earlyMeal,0,'11:00',65);
 assert.match(check.issues.join(' '),/13:00/);
 assert.equal(check.photo?.minutes,30);
 assert.throws(()=>rescheduleDay(hike,earlyMeal,0,'11:00',90,false,true,{keepPhotoWindow:true}),/拍摄时点/);
 assert.deepEqual(hike.days[0].items.map(x=>x.visitTime!.start),['11:00','11:35','12:00','13:00']);
 rescheduleDay(hike,earlyMeal,0,'11:00',65,false,true,{keepPhotoWindow:true});
 assert.deepEqual(hike.days[0].items.map(x=>x.visitTime!.start),['11:00','12:05','12:30','13:00']);
 assert.equal(hike.days[0].items[2].visitTime!.minutes,30);
 const budget=budgetFor(hike);
 assert.equal(budget.prices[0].category,'meal');
 assert.equal(budget.totals[0].low,1250);
 const other=event('休息','13:30',45);
 other.body='若放弃14:00的巴士，改坐出租车。';
 assert.equal(reviewDay(placePlan(other),other,0,'13:35',45).issues.length,0);
}
{
 const stop=event('下午继续购物','13:45',270);
 const visit=placePlan(stop);
 visit.days=visit.days.slice(0,1);
 stop.journey!.fare='按个人消费';
 assert.equal(budgetFor(visit).missing.length,0);
 stop.journey!.fare='按个人消费，另收门票';
 assert.equal(budgetFor(visit).missing[0].category,'ticket');
}
{
 const original=event('上午购物','10:00',90);
 const replacing=event('参观','11:30',120);
 const lunch=event('午餐','13:30',60);
 for(const v of [original,replacing,lunch]){
   v.map={from:{label:'商场'},mode:'walking'};v.journey!.placeKey='mall';v.journey!.from=v.journey!.to='商场';
 }
 const revised={...replacing,map:{from:{label:'小街'},mode:'walking' as const},journey:{...replacing.journey!,to:'小街',from:'小街',placeKey:'street'}};
 const plan=placePlan(original,replacing,lunch),opts={arriveWalk:15,departWalk:25};
 const check=reviewDay(plan,revised,0,'11:30',120,true,opts);
 assert.deepEqual(check.slot,{start:'11:45',minutes:80,end:'13:05'});
 assert.equal(check.crossings?.length,2);
 assert.match(check.crossings![0].url,/travelmode=walking/);
 assert.throws(()=>rescheduleDay(plan,revised,0,'11:30',120,false,true,{arriveWalk:100,departWalk:30}),/整分钟/);
 assert.equal(plan.days[0].items.length,3);
 rescheduleDay(plan,revised,0,'11:30',120,false,true,opts);
 assert.deepEqual(plan.days[0].items.map(t=>[t.journey!.mode,t.visitTime!.start,t.visitTime!.minutes]),
   [['visit','10:00',90],['walk','11:30',15],['visit','11:45',80],['walk','13:05',25],['visit','13:30',60]]);
 assert.equal(plan.days[0].items[1].map?.to?.label,'小街');
 assert.equal(plan.days[0].items[3].map?.to?.label,'商场');
 assert.ok(!plan.days[0].items[3].journey!.personalFare);
}
{
 const car=event('从车站出发','10:10',20,'car');
 const stop=event('入住','10:30',45);stop.journey!.placeKey='old';
 const after=event('到广场','11:15',20,'walk');
 after.journey!.from='酒店';after.journey!.to='广场';
 const tour=placePlan(car,stop,after);
 const target={key:'visit',name:'新馆',kind:'商场',local:'新馆',region:'郊区',point:{label:'新馆',lat:40,lon:140},
   turn:'new',profile:{photos:[{url:'https://example.org/a.jpg',caption:'文具楼层'},{url:'https://example.org/b.jpg',caption:'餐厅'}]}} as unknown as StudioPlace;
 const moved=replaceVisit(stop,target);
 const food=event('午餐','11:15',45);food.journey!.placeKey='old';
 const exit=event('去新馆','12:00',15,'walk');
 exit.journey!.from='酒店';exit.journey!.to='新馆';
 const detour=structuredClone(placePlan(car,stop,food,exit));
 detour.schedule={startDate:'2027-02-10',dayCount:2,automaticIds:[],heldIdeaIds:[]};
 detour.days[0].advice={base:'酒店',food:'原餐厅午餐',tip:'留意积雪'};
 assert.ok(reviewDay(detour,moved,0,'10:30',45).nearbyMeal);
 assert.ok(!visitLinks(detour.days[0],moved).edits.has(food.id));
 const accepted=visitLinks(detour.days[0],moved,true,true);
 assert.equal(accepted.edits.get(food.id)?.journey?.to,'新馆');
 assert.equal(accepted.edits.get(exit.id)?.title,'同址机动时间');
 const fullMenu=structuredClone(detour);
 fullMenu.days[0].items[1].title='上午购物';
 fullMenu.days[0].advice!.food='早餐可用酒店早餐。午餐原餐厅，晚餐已在另一家店预订。';
 rescheduleDay(fullMenu,moved,0,'10:30',45,false,true,{moveMeal:true});
 assert.equal(fullMenu.days[0].advice!.food,'早餐可用酒店早餐；午餐 · 新馆；晚餐已在另一家店预订');
 rescheduleDay(detour,moved,0,'10:30',45,false,true,{moveMeal:true});
 assert.equal(detour.days[0].items[2].title,'午餐');
 assert.equal(detour.days[0].items[2].map?.from.label,'新馆');
 assert.equal(detour.days[0].items[3].journey?.mode,'visit');
 assert.equal(detour.days[0].advice?.food,'午餐 · 新馆');
 assert.equal(detour.days[0].advice?.tip,'留意积雪');
 const oldMenu={requestId:'t1',shape:{start:'2027-02-10',days:[{food:'原餐厅午餐',base:'酒店'}]},
   budget:{prices:[{i:0,k:-2,category:'meal',day:'2027-02-10',low:2000,high:2000,currency:'JPY',unit:'person',source:'https://example.org/old'}],missing:[]}} as unknown as StudioResult;
 const mealLedger=budgetFor(detour,oldMenu);
 assert.ok(!mealLedger.prices.some(p=>p.source==='https://example.org/old'));
 assert.deepEqual(mealLedger.missing.filter(x=>x.category==='meal').map(p=>[p.label,p.leadUrl]),[['午餐 · 新馆',undefined]]);
 assert.deepEqual(activityPhotos(target,'同址机动时间'),[]);
 const prior=placePlan(stop,food);
 food.confirmedBooking=true;
 assert.ok(!visitLinks(prior.days[0],moved,true,true).edits.has(food.id));
 const a={label:'馆',address:'镇 3 号'},b={label:'小店',address:'街 4 号'};
 const stops=[{...stop,map:{from:a,mode:'walking' as const}},{...food,map:{from:b,mode:'walking' as const}}];
 assert.deepEqual(dailyJourney(stops).route?.legs,[]);
 const delayed={requestId:'t1',shape:{days:[{}],places:[['p1','馆','镇','场馆','','','馆',null,null]],profiles:[{id:'p1',address:'镇3号',photos:[]}],sources:[]},
  ground:{points:[{id:'p1',xy:[139,36],reference:'https://www.openstreetmap.org/node/1'}],media:[]}} as unknown as StudioResult;
 const late=placePlan(...stops);
 const pins=settledPlan(late,delayed);
 assert.equal(pins.days[0].items[0].map?.from.lon,139);
 assert.equal(late.days[0].items[0].map?.from.lon,undefined);
 assert.equal(settledPlan(pins,delayed),pins);
 assert.equal(settledPlan(late,{...delayed,requestId:'t2'}),late);
 a.address='另一家';
 assert.equal(settledPlan(late,delayed),late);
 assert.equal(activityPhotos(target,'午餐')[0].caption,'餐厅');
 assert.equal(activityPhotos(target,'购物')[0].caption,'文具楼层');
 assert.equal(visitLinks(tour.days[0],moved).edits.size,2);
 car.confirmedBooking=true;
 assert.equal(visitLinks(tour.days[0],moved).edits.size,1);
 car.confirmedBooking=false;
 rescheduleDay(tour,moved,0,'10:30',45,false);
 const [to,visit,from]=tour.days[0].items;
 assert.equal(visit.map?.from.label,'新馆');
 assert.equal(to.map?.to?.lat,40);assert.equal(from.map?.from.lat,40);
 assert.equal(to.journey?.to,'新馆');assert.equal(from.journey?.from,'新馆');
 assert.equal(to.journey?.original,undefined);
}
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
{
 const r=proposal('n',1);
 r.shape.start='';
 r.raw='只允许通过最终回执保存';
 r.planning={total:3,area:'京都',selected:1,scheduled:1,fixed:1,sourced:0,flexible:true,sample:false,
   companions:'两人',sources:'running',route:'running',costs:'running'};
 const event:StudioProgress={stage:'searching',preview:r,planning:r.planning};
 const studio:Studio={kind:'travel',seed:'京都',turns:[],favorites:[],clips:[]};
 const partial=placePreview(event,draft,'n',1)!;
 assert.equal(partial.raw,'');
 assert.equal(partial.shape.places.length,0);
 assert.equal(placePreview(event,draft,'other',1),undefined);
 assert.equal(placePreview(event,draft,'n',2),undefined);
 assert.equal(placePreview(event,{...draft,id:'other'},'n',1),undefined);
 assert.equal(placePreview({...event,preview:{...r,sourceIds:['n@2']}},draft,'n',1),undefined);
 assert.equal(canFinishInBackground({...draft,candidates:partial}),false);
 assert.match(checkProposal(studio,undefined,{...draft,result:partial}),/2 \/ 3 天/);
 r.planning.total=2;
 const ready=placePreview(event,draft,'n',1)!;
 const turn={...draft,candidates:ready};
 assert.equal(canFinishInBackground(turn),true);
 assert.equal(checkProposal(studio,undefined,{...draft,result:ready}),'');
 const plan=planFromResult(ready);
 const initial=JSON.stringify(plan);
 const priced=structuredClone(ready);
 priced.budget={prices:[{i:0,k:0,key:'d1_1',category:'meal',day:'',label:'午餐',currency:'JPY',unit:'person',low:800,high:900,
   source:'https://example.org/meal',note:'常规价'}],passes:[],missing:[]};
 assert.equal(budgetFor(plan,priced).prices.length,1);
 plan.schedule!.startDate='2032-03-08';
 assert.equal(budgetFor(plan,priced).prices.length,0);
 plan.schedule!.startDate=undefined;
 const revised=structuredClone(priced);
 revised.shape.days[0].events[0][0]='11:30';
 const kept=checkedDraft({...turn,applied:true},revised);
 assert.deepEqual(kept.shape.days,ready.shape.days);
 assert.equal(kept.budget?.prices.length,0);
 assert.ok(kept.shape.check.some(s=>s.includes('保留')));
 assert.equal(checkedDraft(turn,revised),revised);
 assert.equal(checkedDraft({...turn,applied:true},priced),priced);
 assert.equal(initial,JSON.stringify(plan));
 assert.match(checkProposal(studio,plan,{...turn,result:ready}),/修改/);
}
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
const repaired=structuredClone(safeIdeas);
appendIdeaPhotos(repaired,'p',[cleanPhoto],true);
const repairedAfterSource=withOpenedAlbums(structuredClone(safeIdeas),repaired);
assert.deepEqual(repairedAfterSource.shape.profiles[0].photos,[cleanPhoto]);
assert.equal(repairedAfterSource.shape.profiles[0].albumLoaded,undefined);
const differentBranch=structuredClone(safeIdeas);
differentBranch.shape.places[0][6]='另一个分店';
assert.deepEqual(withOpenedAlbums(differentBranch,repaired).shape.profiles[0].photos,[]);
const moved=structuredClone(safeIdeas),oldBranch=structuredClone(repaired);
oldBranch.shape.profiles[0].address='东街 1 号';
moved.shape.profiles[0].address='北街 2 号';
assert.deepEqual(withOpenedAlbums(moved,oldBranch).shape.profiles[0].photos,[]);
assert.deepEqual(withOpenedAlbums({...structuredClone(safeIdeas),revision:2},repaired).shape.profiles[0].photos,[]);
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
assert.ok(!canFinishInBackground({...draft,candidates}));
{
 const applied={...draft,candidates,applied:true,planRevision:1};
 assert.equal(adoptedPhotoPass({...draft,candidates}),false);
 assert.ok(adoptedPhotoPass(applied));
 const staged={...applied,candidates:{...candidates,planning:{
   total:candidates.shape.days.length,area:'会津',selected:1,scheduled:1,fixed:0,sourced:0,flexible:false,sample:false,
   companions:'一人',sources:'running',route:'running',costs:'running'
 } as const}};
 assert.equal(adoptedPhotoPass(staged),false);
 assert.equal(canFinishInBackground(staged),true);
 assert.equal(canFinishInBackground({...staged,candidates:{...staged.candidates,
   planning:{...staged.candidates.planning,total:staged.candidates.planning.total+1}}}),false);
 for(const invalid of [{applied:false},{planRevision:undefined},{dismissed:true},{stopped:true},{id:'t2'},
   {candidates:{...candidates,review:undefined}},{candidates:{...candidates,shape:{...candidates.shape,days:[]}}}]){
    assert.equal(adoptedPhotoPass({...applied,...invalid}),false);
 }
}
assert.ok(!canFinishInBackground(ideaTurn));
assert.ok(canFinishInBackground({...ideaTurn,candidates:safeIdeas}));
for(const mode of ['consult','explore'] as const){
  const request={...ideaTurn,mode};
  const preview=placePreview({stage:'photos',preview:{...ideaReceipt,mode}},request,'n',1)!;
  const inProgress={...request,candidates:preview};
  assert.equal(canFinishInBackground(inProgress),true);
  assert.equal(canFinishInBackground({...inProgress,id:'other'}),false);
  assert.equal(canFinishInBackground({...inProgress,mode:'note'}),false);
  assert.equal(canFinishInBackground({...inProgress,error:'已停止'}),false);
  assert.equal(canFinishInBackground({...inProgress,result:preview}),false);
  assert.equal(canFinishInBackground({...inProgress,reference:{} as StudioTurn['reference']}),false);
  assert.equal(canFinishInBackground({...inProgress,work:{} as StudioTurn['work']}),false);
  const next:Studio={kind:'travel',seed:'搭车去京都',turns:[inProgress],favorites:[],clips:[]};
  next.favorites.push(studioPlaces(next)[0].key);
  // A new plan sees the user's current selection even before photo completion.
  next.turns.push({...draft,id:'new-plan'});
  preview.shape.answer='周一暂不能入馆';
  preview.shape.profiles[0].hours='每周一休馆';
  preview.shape.sources=[['s1','场馆','https://example.org/museum']];
  const context=studioContext({...blankNote(),studio:next},'plan');
  assert.match(context,/用户想去.*京都/);
  assert.match(context,/周一暂不能入馆/);
  assert.match(context,/每周一休馆/);
  assert.doesNotMatch(studioContext({...blankNote(),studio:{...next,favorites:[]}},'plan'),/每周一休馆/);
  assert.doesNotMatch(studioContext({...blankNote(),studio:next},'ideas'),/每周一休馆|周一暂不能入馆/);
}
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

{
  // A second search for photos returned a prefixed municipality but the
  // identical geocoded feature. Keep the old favorite in the chat and brief.
  const [a,b]=structuredClone([temporary,more]);
  for(const x of [a,b]){
    const row=x.shape.places[0];
    row[1]=row[6]='海岸の鉄橋';row[3]='铁路摄影';
    x.ground={media:[],rail:[],windows:[],shuttles:[],holidays:[],points:[{id:row[0],name:row[1],matched:row[1],labels:[],
      xy:[138,36],reference:'https://example.org/features/71'}]};
  }
  a.shape.places[0][2]='山川町';a.shape.profiles[0].address='';
  const one:Studio={...merged,turns:[{...draft,mode:'ideas',result:a}],favorites:[]};
  const original=studioPlaces(one)[0];
  one.favorites=[original.key];
  one.turns.push({...draft,id:b.requestId,mode:'explore',result:b});
  const compact=studioPlaces(one);
  assert.equal(compact.length,1);
  assert.equal(compact[0].key,original.key);
  assert.equal(compact[0].profile.photos.length,2);
  const latest=studioPlaces({...one,turns:one.turns.slice(1)})[0];
  assert.equal(findVenue(compact,latest)?.key,original.key);
  assert.equal(studioPlaces({...one,favorites:[original.key,latest.key]}).length,2);
  const different=(overrides:Partial<StudioPlace>)=>assert.equal(findVenue([original],{...latest,...overrides}),undefined);
  different({point:{...latest.point,openSource:'https://example.org/features/72'}});
  different({point:{...latest.point,lon:138.001}});
  different({point:{...latest.point,personalPin:true}});
  different({name:'海岸の鉄橋摄影点'});
  different({region:'海岸県北山川町'});
  different({local:'川口鉄橋'});
  different({kind:'餐馆'});
  a.shape.profiles[0].address='海岸県海郡山川町橋611';
  assert.equal(studioPlaces(one).length,2);
}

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

{
  // Another language, same outdoor facility by ID and attributed photo.
  const [a,b]=structuredClone([temporary,more]);
  a.shape.profiles[0].address='Umigun, Yamakawa, Kaigan Prefecture 111-2222';
  b.shape.profiles[0].address='海岸県海郡山川町橋610';
  const photo={url:'https://example.org/view.jpg',caption:'冬景',page:'https://example.org/photo',credit:'A'};
  for(const [x,label] of [[a,'snow-view'],[b,'yuki-view']] as const){
    x.shape.profiles[0].photos=[photo];
    x.shape.places[0][3]='火车摄影';
    x.shape.sources=[['land','指南','https://example.org/spot/'+label+'/81']];
    x.shape.profiles[0].sources='land';
  }
  const run=()=>studioPlaces({...merged,turns:[{...draft,result:a},{...draft,result:b}]});
  assert.equal(run().length,1);
  assert.equal(run()[0].profile.photos.length,1);
  assert.equal(run()[0].key,id);
  b.shape.sources[0][2]='https://example.org/spot/other-site/82';
  assert.equal(run().length,2);
  b.shape.sources[0][2]='https://example.org/spot/yuki-view/81';
  b.shape.profiles[0].photos=[{...photo,credit:'Other author'}];
  assert.equal(run().length,2);
  const station=run()[0],bath={...station,key:'new',kind:'温泉',local:'白滝の湯',profile:{...station.profile,photos:[]}};
  const pics=inspirationRequest([station,bath],'拍火车看雪',[id]);
  assert.match(pics.label,/2 处/);
  assert.ok(pics.question.indexOf(bath.local)<pics.question.indexOf(station.local));
  assert.doesNotMatch(inspirationRequest([station,bath],'',[],station).question,/白滝の湯/);
  assert.match(inspirationRequest([station,bath],'',[],undefined,'海边车站').question,/海边车站/);
}

{
  const reference=studioPlaces(merged)[0];
  const link='https://www.town.akita.example.jp/';
  const base:StudioPlace={...reference,name:'秋叶温泉山之汤',key:'inbox',kind:'日归温泉',local:'Akiba Onsen Yamanoyu',
    region:'秋田县花见町',profile:{...reference.profile,address:'秋田県花見郡花見町秋葉湯平123'},
    sources:[['p1','町',link+'spot/spa-yamanoyu.html']],point:{label:'Akiba Onsen'},pinLabel:undefined};
  const detail:StudioPlace={...base,key:'research',name:'秋叶温泉やまの湯',local:'秋葉温泉やまの湯',
    region:'秋田县花见郡花见町',profile:{...base.profile,address:'秋田県花見郡花見町大字秋葉字湯平123'},
    sources:[['p2','町',link+'spa/1'],['p3','施設','https://www.yamanoyu.example.jp/']]};
  assert.equal(findVenue([base],detail),base);
  assert.equal(findVenue([detail],base),detail);
  for(const change of [{point:{label:'个人',personalPin:true as const}},{kind:'酒店'},
    {sources:detail.sources.slice(1)},{sources:detail.sources.slice(0,1)},{region:'另一町'},
    {profile:{...detail.profile,address:detail.profile.address+'4'}},{name:'红叶温泉やまの湯'}])
    assert.equal(findVenue([base],{...detail,...change}),undefined);
  const short={...base,name:'红叶寺',kind:'寺院文化',local:'Koyo Temple'};
  const full={...short,key:'second',name:'金山红叶寺',local:'Kinzan Koyo Temple',kind:'寺院'};
  assert.equal(findVenue([short],full),short);
  assert.equal(findVenue([short],{...full,name:'金山寺'}),undefined);
  assert.equal(findVenue([short],{...full,sources:detail.sources}),undefined);
  assert.equal(findVenue([{...short,point:{label:'原处',lat:37,lon:139}}],
    {...full,point:{label:'另一处',lat:37.01,lon:139}}),undefined);
}

async function favoriteSchedule(){
  const capture=await createStudio(blankNote(),'我一个人 2032 年 2 月 10 日到 20 日去日本，想拍雪和火车，全程 11 天公共交通。',true,false);
  assert.ok(!capture.studio!.trip&&!capture.projectTripPlan);
  const range=tripWindow(capture.studio!);
  assert.deepEqual(range,{start:'2032-02-10',days:11});
  assert.deepEqual(tripWindow({...capture.studio!,fromExisting:true}),{});
  assert.ok(!capture.projectTripPlan);
  const last=await setStudioPlan(capture,p=>{p.days[10].items.push(event('返回机场','11:00',35))});
  assert.equal(last.projectTripPlan?.days[10].items[0].title,'返回机场');
  assert.equal(last.projectTripPlan?.schedule?.startDate,range.start);
  assert.deepEqual(tripWindow({...capture.studio!,dates:{start:'2032-02-11',days:9}}),{start:'2032-02-11',days:9});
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
  assert.equal('cached' in withLiveCovers(studio,places,ideaTurn.id,covers)[0].profile.photos[0],true);
  assert.equal('cached' in withLiveCovers(studio,places,ideaTurn.id,[{...covers[0],displayed:true}])[0].profile.photos[0],false);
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
  const withPlace={...first,studio:{...first.studio,turns:[{...ideaTurn,result:ideaReceipt}]}};
  const focus=studioPlaces(withPlace.studio)[0];
  const request=inspirationRequest([focus],withPlace.studio.seed,[],focus);
  const album=studioContext(withPlace,'explore',undefined,request.question);
  assert.ok(album.includes(focus.local)&&album.includes('待查地点')&&album.includes('看星星'));
  assert.doesNotMatch(album,/无关的正文|转乘余量|当前日程|已看过的地点/);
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

{
  const walk=event('步行前往车站','08:10',20,'walk');
  Object.assign(walk.journey!,{from:'旅馆',to:'甲駅',end:'08:30'});
  const train=event('乘坐列车','08:50',110,'train');
  Object.assign(train.journey!,{from:'甲駅',to:'乙駅',end:'10:40'});
  const trip=placePlan(walk,train,event('午餐','11:00',55));
  const before=structuredClone(trip);
  const offer=reviewDay(trip,train,0,'07:41',86);
  assert.ok(offer.issues.length);
  assert.equal(offer.earlier?.at,'06:51');
  assert.equal(offer.earlier?.margin,30);
  assert.deepEqual(trip,before);
  const opt={earlierWalk:true};
  for(const spare of [0,2,9]){
    const at='08:3'+spare;
    const tight=reviewDay(trip,train,0,at,86);
    assert.equal(tight.boardingGap,spare);
    assert.equal(tight.issues.length,0);
    assert.equal(reviewDay(trip,train,0,at,86,true,opt).boardingGap,undefined);
  }
  assert.equal(reviewDay(trip,train,0,'08:40',86).boardingGap,10);
  assert.equal(reviewDay(trip,train,0,'08:45',86).boardingGap,undefined);
  // The planner can use a real station name, without the generic word 车站.
  for(const stop of ['东京站','東京駅','Tokyo Station']){
    const there={...walk,title:'前往'+stop,journey:{...walk.journey!,to:stop}};
    const rail={...train,journey:{...train.journey!,from:stop}};
    const pair=placePlan(there,rail);
    assert.equal(reviewDay(pair,rail,0,'07:41',86,true,opt).earlier?.at,'06:51');
    assert.equal(reviewDay(placePlan({...there,title:'看老站房'},rail),rail,0,'07:41',86).earlier,undefined);
  }
  for(const locked of [{...walk,timeLocked:true},{...walk,confirmedBooking:true},
    {...walk,journey:{...walk.journey!,to:'其他车站'}}]){
    const guard=placePlan(locked,train);
    const result=reviewDay(guard,train,0,'07:41',86,true,opt);
    assert.ok(!result.earlier&&result.issues.length);
  }
  const early=placePlan({...event('早餐','06:40',25),timeLocked:true},walk,train);
  assert.ok(!reviewDay(early,train,0,'07:41',86,true,opt).earlier);
  assert.throws(()=>rescheduleDay(early,train,0,'07:41',86,false,true,opt));
  assert.ok(!reviewDay(trip,train,0,'00:20',86,true,opt).earlier);
  rescheduleDay(trip,train,0,'07:41',86,false,true,opt);
  assert.deepEqual(trip.days[0].items.map(i=>i.visitTime!.start),['06:51','07:41','11:00']);
  assert.equal(trip.days[0].items[0].journey!.end,'07:11');
  assert.equal(trip.days[0].items[1].journey!.end,'09:07');
  assert.deepEqual(trip.days[1],before.days[1]);
}

{
  const first=event('往山口','11:50',150,'train'),next=event('往湖岸','14:45',135,'train');
  Object.assign(first.journey!,{from:'湖畔站',to:'山口站',end:'14:20'});
  Object.assign(next.journey!,{from:'山口站',to:'湖岸站',end:'17:00'});
  const end=event('步行去旅馆','17:15',20,'walk');
  const draft=placePlan(first,next,end);
  draft.schedule={startDate:'2027-02-15',dayCount:2,automaticIds:[],heldIdeaIds:[]};
  const risk=reviewDay(draft,first,0,'16:31',76);
  assert.equal(risk.transfer?.after,'18:02');
  const url='https://transit.yahoo.co.jp/search/result?from=a&to=b';
  const change={station:'中央',reach:'18:41',leave:'18:57',first:'JR谷線',second:'JR新幹線7号',inPlatform:'4',outPlatform:'11'};
  const offer={change,dep:'18:32',arr:'19:31',fare:4940,base:2300,extra:2640,url,tariff:url,line:'JR谷線 → JR新幹線7号'};
  const departure={...risk.transfer!,offer};
  const wrong=(offer2:typeof offer)=>reviewDay(draft,first,0,'16:31',76,true,{departure:{...departure,offer:offer2}});
  assert.ok(wrong({...offer,change:{...change,leave:'18:55'}}).issues.length);
  assert.ok(wrong({...offer,fare:4800}).issues.length);
  assert.ok(wrong({...offer,change:{...change,reach:'16:10'}}).issues.length);
  assert.equal(wrong(offer).issues.length,0);
  rescheduleDay(draft,first,0,'16:31',76,false,true,{departure});
  const moved=draft.days[0].items[1];
  assert.equal(moved.visitTime?.start,'18:32');
  assert.equal(moved.journey?.end,'19:31');
  assert.equal(draft.days[0].items[2].visitTime?.start,'19:31');
  const report=tripRows({...blankNote(),projectTripPlan:draft});
  assert.equal(report.ledger.prices.length,1);
  assert.equal(report.ledger.totals[0].high,4940);
  assert.deepEqual([report.ledger.railCount,report.ledger.datedRails,report.ledger.allRails],[1,1,2]);
  const r=report.rows[1];
  assert.match(r.body,/中央站换乘 16 分钟，18:41 到（4 站台），18:57 发（11 站台）/);
  assert.equal(r.changes?.length,2);
  assert.equal(new URL(r.changes![0].url).searchParams.get('destination'),'中央駅');
  assert.equal(new URL(r.changes![1].url).searchParams.get('origin'),'中央駅');
  assert.match(csvTravel(report),/中央站换乘 16 分钟/);
  assert.deepEqual(dailyJourney([moved]).stops.map(p=>p.label),['山口站','中央駅','湖岸站']);
  assert.ok(uncheckedStations(draft).has('中央駅'));
  assert.equal(mapStationName('中央駅',[moved]),'JR中央駅（谷線）');
  assert.equal(mapStationName('中央駅',[moved,first]),'中央駅');
  assert.equal(mapStationName('GALA汤泽站',[moved]),'ガーラ湯沢駅');
  const air=structuredClone(moved),terminal='成田机场第一航站楼';
  air.journey!.from=terminal;
  assert.equal(pinMode([air],{label:terminal}),undefined);
  air.journey!.replacement!.from=terminal;
  assert.equal(mapStationName(terminal,[air]),'成田空港駅');
  assert.equal(pinMode([air],{label:terminal}),'rail');
  assert.equal(pinMode([air,end],{label:terminal}),undefined);
  assert.equal(mapStationName('成田机场',[air]),'成田机场');
  delete air.journey!.chosenService;
  assert.equal(pinMode([air],{label:terminal}),undefined);
  applyStations(draft,{} as Studio,[{label:'中央駅',lines:['谷線'],lat:37,lon:139}]);
  assert.equal(dailyJourney([moved]).stops[1].lat,37);
  assert.equal(uncheckedStations(draft).has('中央駅'),false);
  assert.equal(moved.journey!.replacement?.offer.fare,4940);
  invalidateService(moved);
  assert.equal(moved.journey!.sources.length,0);
  assert.equal(moved.map!.stops!.length,2);
  assert.doesNotMatch(csvTravel(tripRows({...blankNote(),projectTripPlan:draft})),/中央駅|18:41|18:57|4,940|4940/);
}
