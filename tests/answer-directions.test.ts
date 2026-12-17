import assert from 'node:assert/strict';
import {readAgentTravelReply} from '../src/data/agentTravelCards';
import {hasDirections,readReceiptRoute} from '../src/data/maps/confirmedRoute';
import {receiptMapData} from '../src/data/maps/receiptMapData';
import type {ReceiptAnchor} from '../src/data/noteReceipts';
import {noteDispatchGuide,noteTravelCardInstructions,noteTravelFollowup} from '../src/data/noteTravelContext';

for(const q of ['停靠站和酒店步行几分钟？如果我想坐大巴车怎么办？','怎么去？','如何选择交通工具？','电车怎么乘坐？','坐什么车？','那走多久？','在哪换乘？']){
  for(const prompt of [noteDispatchGuide(q),noteTravelCardInstructions(q)]){
    assert.match(prompt,/操作浏览器.*Google Maps.*高德地图/);
    assert.match(prompt,/下车点到门口的步行用时和距离/);
    assert.match(prompt,/换乘.*步行.*legs.*minutes.*distanceMeters.*coordinates/);
    assert.match(prompt,/quandeck-travel[\s\S]*"kind":"route"/);
    assert.doesNotMatch(prompt,/去程和返程|住宿建议/);
  }
}
for(const request of ['第一次去京都，建议去哪里合适？','推荐去哪里玩','附近值得去的餐厅']){
  const prompt=noteDispatchGuide(request);
  assert.match(prompt,/逐个放入 places 卡/);
  assert.match(prompt,/"kind":"places"/);
  assert.match(prompt,/原始来源页 sourceUrl/);
}
assert.equal(noteDispatchGuide('把这段文字改短'), '');
assert.match(noteDispatchGuide('按刚才的飞机安排第一天接驳和住宿'), /行程依据.*接驳安排.*住宿建议/);

const at='2026-12-15T11:00:00Z';
const follow=noteTravelFollowup(
  {title:'海边周末',inputs:[{id:'x',at,text:'晚上住哪里？',noteSource:{selection:{quote:'晚上住哪里？'}}}]} as Parameters<typeof noteTravelFollowup>[0],
  {startedAt:at,rounds:[{id:'first',at,reply:'首选港湾饭店。',travelCards:[{kind:'route',title:'首选',stops:[{id:'a',label:'栈桥站'},{id:'b',label:'港湾饭店'}],legs:[{from:'a',to:'b',mode:'walking',minutes:6}]}]}]} as Parameters<typeof noteTravelFollowup>[1],
  {taskInputIds:['x']} as Parameters<typeof noteTravelFollowup>[2],
  '坐什么车？');
assert.match(follow,/Google Maps.*高德地图[\s\S]*首选港湾饭店[\s\S]*栈桥站/);
const route={kind:'route',title:'到酒店',provider:'google',checkedAt:at,sourceUrl:'https://www.google.com/maps/dir/airport/hotel',
  stops:[{id:'a',label:'晨湾机场一层',lat:34.1,lon:135.1},{id:'b',label:'栈桥巴士站',lat:34.2,lon:135.22},{id:'c',label:'港湾饭店',lat:34.198,lng:135.223}],
  legs:[{from:'a',to:'b',mode:'bus',label:'机场大巴',durationMinutes:35,detail:'在 2 号站台乘车。'},
    {from:'b',to:'c',mode:'walking',minutes:'6分钟',distanceMeters:400,coordinates:[[135.22,34.2],[135.221,34.198],[135.223,34.198]]}]};
const answer='从栈桥巴士站步行 6 分钟。';
const fence=String.fromCharCode(96).repeat(3);
const parsed=readAgentTravelReply(answer+'\n\n'+fence+'quandeck-travel\n'+JSON.stringify({version:1,cards:[route]})+'\n'+fence);
assert.equal(parsed.reply,answer);
const card=parsed.travelCards?.[0];
assert.ok(card && card.kind==='route' && hasDirections(card));
assert.equal(card.sourceUrl,route.sourceUrl);
assert.equal(card.checkedAt,at);
assert.equal(card.stops[2].lon,135.223);
assert.deepEqual(card.legs.map(l=>l.minutes),[35,6]);
assert.equal(card.legs[0].detail,route.legs[0].detail);
assert.equal(card.legs[1].distanceMeters,400);
assert.deepEqual(card.legs[1].coordinates,route.legs[1].coordinates);
const persisted=JSON.parse(JSON.stringify(card));
assert.deepEqual(readReceiptRoute(persisted),readReceiptRoute(card));
for(const sourceUrl of ['https://www.google.com/maps/dir/a/b?key=secret','https://maps.google.com.bad.test/maps/dir/','http://maps.google.com/','https://www.amap.com/dir','javascript:alert(1)']){
  assert.equal(readReceiptRoute({...route,sourceUrl})?.sourceUrl,undefined);
}
const domestic=readReceiptRoute({...route,provider:'amap',sourceUrl:'https://uri.amap.com/navigation?from=a&to=b'})!;
assert.equal(domestic.provider,'amap');
assert.ok(domestic.sourceUrl);
const anchor:ReceiptAnchor={key:'x',noteId:'n',lineIndex:1,quote:'怎么走',receipts:[{id:'r',at,kind:'回复',projectId:'p',projectName:'旅行',taskId:'t',title:'路线',text:answer,travelCards:[card,{...domestic,kind:'route'}]}]};
assert.equal(receiptMapData([anchor]).routes.length,1);
assert.equal(receiptMapData([{...anchor,receipts:[{...anchor.receipts[0],travelCards:[{...domestic,kind:'route'}]}]}]).routes.length,0);
const degraded=readReceiptRoute({...route,legs:[route.legs[0],{...route.legs[1],coordinates:[[135,300],[135,302]],distanceMeters:-3}]})!;
assert.equal(degraded.legs[1].coordinates,undefined);
assert.equal(degraded.legs[1].distanceMeters,undefined);
assert.equal(degraded.legs[1].minutes,6);
console.log('Walking and transit prompts, travel-card persistence, map fallback and source validation passed.');
