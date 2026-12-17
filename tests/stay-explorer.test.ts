import assert from 'node:assert/strict';
import {noteDispatchGuide,noteTravelFollowup} from '../src/data/noteTravelContext';
import {readAgentTravelReply} from '../src/data/agentTravelCards';
import {legacyReceiptPlaces,readReceiptPlaces} from '../src/data/maps/receiptPlaces';
import {isStay,isStayList,readStay,stayTaskAdvice} from '../src/data/maps/stayInfo';
import {nearbyStays,withStayReference} from '../src/data/maps/stayReferences';
import {latestStays,stayOverview} from '../src/data/maps/stayOverview';
import {receiptMapData} from '../src/data/maps/receiptMapData';
import {routeLegs,routeStops} from '../src/data/noteMap';
import type {ReceiptAnchor} from '../src/data/noteReceipts';

for(const q of ['想看几家旅馆','帮我找和式客房','推荐车站步行五分钟内的酒店','where are the best ryokans?']){
  const guide=noteDispatchGuide(q);
  assert.match(guide,/3–5 家不同旅馆/);
  assert.match(guide,/大浴场.*不能单独证明天然温泉/);
  assert.match(guide,/只问一家/);
  assert.match(guide,/客房.*照片|照片.*客房/);
}
for(const q of ['车站到酒店几分钟步行？','只查明天的机票','周末去看房','把这段文案改短'])assert.doesNotMatch(noteDispatchGuide(q),/3–5 家/);
assert.match(stayTaskAdvice('帮我比较几家酒店'),/3–5 家/);
assert.equal(stayTaskAdvice('查酒店的入口'),'');

const at='2026-01-15T12:00:00Z';
const facts={room:'湖景双床',bath:'公共浴池',spring:'unknown',meals:'早餐另付',amenities:['洗衣','洗衣','接送'],
  checkedAt:'2026-01-15',bookingUrl:'https://inn.example/rooms',price:'双人每晚 700 元',photos:[
    {url:'https://inn.example/b.jpg',kind:'bath'},{url:'https://inn.example/a.jpg',kind:'room',caption:'双床',sourceUrl:'https://inn.example/rooms'},
    {url:'https://inn.example/a.jpg'},{url:'http://inn.example/a.jpg'},{url:'https://user:pass@inn.example/a.jpg'},{url:'https://inn.example/a.jpg?access_token=foo'}]};
const stay=readStay(facts)!;
assert.equal(stay.spring,'unknown');
assert.deepEqual(stay.amenities,['洗衣','接送']);
assert.deepEqual(stay.photos?.map(photo=>photo.kind),['room','bath']);
assert.equal(readStay({checkedAt:'2026-02-30',spring:'yes',bookingUrl:'javascript:void(1)',photos:[{},false]}),undefined);
assert.equal(readStay({bath:'有露天浴池'})?.spring,undefined);
const card={kind:'places',title:'湖岸住宿',places:[
  {name:'湖岸别院',address:'市区湖岸 1 号',lat:21,lng:119,stay:facts},
  {name:'湖岸别院',address:'市区湖岸 1 号',lat:21,lon:119,stay:facts},
  {name:'温泉旅馆',placeId:'p02',lat:0,lon:0},{name:'朝阳山庄',stay:{spring:'none'}}]};
const tick=String.fromCharCode(96).repeat(3);
const reply=readAgentTravelReply('可比较这三家。\n'+tick+'quandeck-travel\n'+JSON.stringify({version:1,cards:[card]})+'\n'+tick);
assert.equal(reply.reply,'可比较这三家。');
const parsed=reply.travelCards?.[0];
assert(parsed?.kind==='places' && isStayList(parsed));
assert.equal(parsed.places.length,3);
assert.deepEqual(parsed.places[0].stay,stay);
assert.equal(parsed.places[0].lon,119);
assert.equal(parsed.places[1].lat,undefined);
assert.deepEqual(readReceiptPlaces(JSON.parse(JSON.stringify(parsed))),parsed);
const task={title:'周末',inputs:[{id:'x',at,text:'请比较',noteSource:{selection:{quote:'请比较'}}}]} as Parameters<typeof noteTravelFollowup>[0];
const session={startedAt:at,rounds:[{id:'one',at,reply:'备选见卡片',travelCards:[parsed]}]} as Parameters<typeof noteTravelFollowup>[1];
const follow=(after=at)=>noteTravelFollowup(task,session,{taskInputIds:['x'],acceptedAt:after} as Parameters<typeof noteTravelFollowup>[2],'范围扩大一点');
assert.match(follow(),/3–5 家[\s\S]*previousStays.*湖岸别院.*朝阳山庄/);
assert.doesNotMatch(follow('2026-01-16T12:00:00Z'),/湖岸别院|previousStays|3–5 家/);
const table=legacyReceiptPlaces('| 酒店 | 客房 | 温泉 | 餐食 | 交通 |\n| --- | --- | --- | --- | --- |\n| 湖滨 | 和室 | 大浴池 | 含早餐 | 接送 |')!;
assert(isStayList(table));
assert.deepEqual(table.places[0].stay,{room:'和室',bath:'大浴池',meals:'含早餐',access:'接送',spring:'unknown'});
assert.equal(legacyReceiptPlaces('1. **住宿建议**：今晚先休息。\n2. **交通**：步行。','看酒店'),undefined);
for(const name of ['温泉车站','雄琴温泉駅','Hotel Airport Station','酒店旁的博物馆','酒店餐厅']){
  const point={name,description:'到酒店可步行'};
  assert.equal(isStay(point),false);
  assert.equal(isStayList({kind:'places',title:'酒店周边',places:[{name:'溪谷旅馆'},point]}),false);
}
const anchor:ReceiptAnchor={key:'r',noteId:'n',lineIndex:0,quote:'住宿',receipts:[
  {id:'a',at,kind:'回复',projectId:'p',projectName:'湖区',taskId:'t',title:'周末',text:reply.reply,travelCards:[parsed]}]};
const points=receiptMapData([anchor]).places;
assert.equal(points.length,3);
assert(points.every(p=>p.kind==='hotel'));
const latest=latestStays([anchor],[])!;
assert.deepEqual(latest,parsed.places);
const overview=stayOverview(latest);
assert.equal(routeStops(overview.mapRoute).length,3);
assert.deepEqual(routeLegs(overview.mapRoute),[]);
assert(overview.routeOnly && overview.readOnly && overview.mapRoute.showSequence);
assert.equal(latestStays([anchor],[],{a:'已编辑'}),undefined);
assert.equal(latestStays([{...anchor,receipts:[{...anchor.receipts[0],silent:true}]}],[]),undefined);
assert.equal(latestStays([anchor],[{id:'more',at:'2026-01-16T14:00:00Z',selection:{quote:'',offset:0,before:'',after:''},
  sourceIds:[],question:'景点',answer:'公园',travelCards:[{kind:'places',places:[{name:'湖畔公园'}]}]}]),undefined);

// The public directory can only enrich an unambiguous property. Never invent a
// price, change the original saved card or use the coordinates of a namesake.
const first={name:'Togetsutei',sourceUrl:'https://www.togetsutei.co.jp/room/'};
const second={name:'Biwako Ryokusuitei',sourceUrl:'https://ryokusuitei.com/'};
const enriched=withStayReference(first);
assert(enriched.lat && enriched.lon && enriched.stay?.photos?.some(photo=>photo.kind==='room'));
assert.equal(enriched.stay?.price,undefined);
assert.equal(enriched.stay?.spring,'natural');
assert.match(enriched.stay?.roomBath??'',/非温泉水/);
assert.match(enriched.stay?.photos?.find(p=>p.kind==='bath')?.caption??'',/非天然温泉/);
assert.equal(withStayReference({...first,sourceUrl:'https://fake.example/'}).lat,undefined);
assert.equal(withStayReference({...first,name:'Togetsutei Annex'}).lat,undefined);
assert.equal(withStayReference({...first,description:'不是天然温泉'}).stay?.spring,undefined);
assert.equal(withStayReference({...first,stay:{spring:'none'}}).stay?.spring,'none');
assert.equal(withStayReference({...first,lat:22,lon:121}).stay,undefined);
assert.equal(nearbyStays([first,second]).length,2);
assert.deepEqual(nearbyStays([first]),[]);
assert.deepEqual(nearbyStays([first,{...first}]),[]);
assert.deepEqual(nearbyStays([first,{name:'旅馆'}]),[]);
assert.deepEqual(nearbyStays([enriched,second]),[]);
assert.deepEqual(Object.keys(first),['name','sourceUrl']);
