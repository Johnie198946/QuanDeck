import assert from 'node:assert/strict';
import {readAgentTravelReply} from '../src/data/agentTravelCards';
import {readAgentFlightCard,receiptFlightResults} from '../src/data/receiptFlightResults';

import {originalReceiptFlight,receiptFlightKey} from '../src/data/noteFlightReferences';
import type {NoteReceipt,ReceiptAnchor} from '../src/data/noteReceipts';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';

const body=[
  '出发机场：LHR，目的地：CDG。均为单程参考价。',
  '| 航司 | 当地时间 | 时长 | 单程价格 |','|---|---|---|---|',
  '| **示例航空直飞** | 09:10 出发，11:25 抵达 | 1 小时 15 分 | **EUR 207** |',
  '| **连接航空，经样例港转机** | 19:10 出发，**次日** 06:00 抵达 | 9 小时 50 分 | EUR 160 |',
  '', '以上两项来自[查询结果](https://example.org/flights/lookup)。',
  '', '另有折扣页只有 EUR 90 起，未提供航班。'
].join('\n');
const context='下周一从 LHR 到 CDG，帮我看看机票。';
const dated={body,createdAt:'2028-03-04T12:00:00+04:00',context};
const all=receiptFlightResults(dated)!;
assert.equal(all.offers.length,2);
assert.deepEqual([all.from,all.to,all.date],['LHR','CDG','2028-03-06']);
assert.equal(all.offers[0].airline,'示例航空');assert.equal(all.offers[0].durationMinutes,75);
assert.equal(all.offers[0].price,207);assert.equal(all.offers[0].currency,'EUR');
assert.equal(all.offers[1].arrivalDayOffset,1);assert.equal(all.offers[1].via,'样例港');
assert.equal(all.sourceUrl,'https://example.org/flights/lookup');
assert.deepEqual(receiptFlightResults({...dated,request:'希望直飞，列出来！'})?.offers,[all.offers[0]]);
assert.deepEqual(receiptFlightResults({...dated,request:'不限直飞，中转也可以'})?.offers,all.offers);
const listed=receiptFlightResults({...dated,body:'可直飞的航司如下：\n1. **示例航空（Example Air）**\n2. **样例航空公司（Sample Air）**',request:'只要直飞，列出来'})!;
assert.deepEqual(listed.offers.map(o=>[o.airline,o.stops,o.price,o.departure]),[['示例航空',0,undefined,undefined],['样例航空公司',0,undefined,undefined]]);
assert.equal(receiptFlightResults({...dated,body:'没有查到直飞航班。',request:'只要直飞'})?.offers.length,0);
assert.equal(receiptFlightResults({...dated,body:'上轮只有示例航空符合直飞，价格以航司为准。',context:context+'\n'+body,request:'仅直飞，列出来'})?.offers.length,1);
assert.equal(receiptFlightResults({body:'| 选择 | 单程价格 |\n|---|---|\n| 巴士 | EUR 3 |',request:'公交车票列出来'}),undefined);
const structured={kind:'flights',date:'2028-02-30',offers:[{airline:'Example Air',stops:0,price:100,sourceUrl:'javascript:alert(1)',departure:'25:60'},
  {airline:'Example Air',stops:0,via:'B',price:0,currency:'USD'}, {airline:'Secondary Air'}]};
const incoming=readAgentFlightCard(structured)!;
assert.equal(incoming.date,undefined);assert.equal(incoming.offers[0].departure,undefined);
assert.equal(incoming.offers[0].sourceUrl,undefined);assert.equal(incoming.offers[0].price,undefined);
assert.equal(receiptFlightResults({structured,body:'',request:'只要直飞'})?.offers.length,1);
const next=receiptFlightResults({structured:{kind:'flights',offers:[{airline:'Example Air',stops:0}]},body:'上轮有直飞。',
  context:'下周一香港往返。原始出发机场：LHR。伦敦至香港。',request:'具体哪些航司？我希望直飞，列出来！',createdAt:dated.createdAt});
assert.equal(next?.from,'LHR');assert.equal(next?.to,'香港');
assert.equal(receiptFlightResults({context,request:'附近的穿梭巴士，列出来',body:'| 选择 | 单程价格 |\n|---|---|\n| 巴士 | EUR 3 |'}),undefined);
const roundtrip=readAgentFlightCard({kind:'flights',date:'2028-04-03',returnDate:'2028-04-14',adults:2,cabin:3,offers:[]});
assert.deepEqual([roundtrip?.returnDate,roundtrip?.adults,roundtrip?.cabin],['2028-04-14',2,3]);
const bad=readAgentFlightCard({kind:'flights',date:'2028-04-03',returnDate:'2028-04-02',adults:-3,cabin:5,offers:[]});
assert.deepEqual([bad?.returnDate,bad?.adults,bad?.cabin],[undefined,undefined,undefined]);
assert.ok(!readAgentFlightCard({kind:'flights',offers:[{}]}));
assert.ok(!readAgentFlightCard({kind:'flights',offers:42}));
console.log('Flight receipt cards · legacy tables, offers, direct-only follow-ups, carrier lists, dates and sources passed');

// Previously saved cards hold the identity for one reply and one card, even when two quotes share a route.
const ticketNote:KnowledgeNote={id:'test-note',title:'Test note',expansions:[]} as unknown as KnowledgeNote;
const ticketRow:NoteReceipt={id:'reply-1',kind:'回复',title:context,at:dated.createdAt,text:body,
  projectId:'p',projectName:'project',taskId:'task',replyTurn:{sessionId:'s',runId:'run',roundId:'r',confirmed:true}};
const sibling={...ticketRow,id:'reply-2',text:body.replace('207','404'),replyTurn:{...ticketRow.replyTurn!,roundId:'different'}};
const anchor:ReceiptAnchor={key:'a',quote:'query',lineIndex:0,noteId:ticketNote.id,receipts:[sibling,ticketRow]};
const blockId='receipt-flight:'+receiptFlightKey(ticketRow,-1);
assert.equal(originalReceiptFlight(blockId,ticketNote,[anchor])?.offers[0].price,207);
assert.equal(originalReceiptFlight(blockId,ticketNote,[{...anchor,noteId:'other-note'}]),undefined);
assert.equal(originalReceiptFlight(blockId,ticketNote,[{...anchor,receipts:[sibling]}]),undefined);
assert.equal(originalReceiptFlight(blockId,{...ticketNote,receiptEdits:{'reply-1':'会议结束'}},[anchor]),undefined);
const structuredRow={...ticketRow,travelCards:[readAgentFlightCard({...roundtrip,from:'LHR',to:'CDG',offers:[{airline:'Sample Air'}]})!]};
assert.equal(originalReceiptFlight('receipt-flight:'+receiptFlightKey(ticketRow,0),ticketNote,[{...anchor,receipts:[structuredRow]}])?.offers[0].airline,'Sample Air');

// The first mentioned return leg must not turn into an outbound flight.
const ticketRequest='查机票，从甲地或乙地到丙地，返程从丁地或丙地出发。';
const calendar=[
  '只查到一段。','| 航段 | 查到的参考价 | 来源说明 |','|---|---:|---|',
  '| 4 月 12 日，丁地 DDD → 乙地 BBB | **US$209 单程** | 价格日历，需核价。[查看来源](https://example.org/price) |'
].join('\n');
const inbound=receiptFlightResults({request:ticketRequest,context:'上次查 AAA → BBB，2026-01-01',body:calendar})!;
assert.equal(inbound.queryText,ticketRequest);
assert.deepEqual([inbound.from,inbound.to,inbound.date,inbound.adults,inbound.cabin],Array(5).fill(undefined));
assert.deepEqual(inbound.offers,[]);
assert.deepEqual(inbound.references,[{route:'4 月 12 日，丁地 DDD → 乙地 BBB',fare:'US$209 单程',
  detail:'价格日历，需核价。',sourceUrl:'https://example.org/price'}]);
const routes=receiptFlightResults({request:ticketRequest,body:[
  '| 行程组合 | 4 月 5 日去程 | 4 月 12 日回程 | 两段参考合计 |','|---|---|---|---|',
  '| 乙地 → 丙地；丁地 → 乙地 | USD 100 | USD 209 | **USD 309** |',
  '| 甲地 → 丙地；丁地 → 甲地 | USD 110 | USD 210 | USD 320 |',
].join('\n')})!;
assert.deepEqual(routes.references?.map(r=>r.fare),['USD 309','USD 320']);
assert.equal(routes.references?.[0].detail,'两段参考合计 · 4 月 5 日去程 USD 100 · 4 月 12 日回程 USD 209');
assert.equal(routes.from,undefined);
assert.deepEqual(routes.offers,[]);
const single=receiptFlightResults({request:ticketRequest,body:'[丁地 → 乙地单程约 US$209](https://example.org/price)\n| 方案 | 查询链接 |\n|---|---|\n| 甲地 → 丙地 | [查看往返价格](https://example.org/search) |'})!;
assert.equal(single.references?.length,1);
assert.equal(single.references?.[0].fare,'US$209');
assert.equal(single.references?.[0].sourceUrl,'https://example.org/price');
const datedReference=readAgentFlightCard({kind:'flights',offers:[],references:[
  {route:'A → B',fare:'USD 120',airline:'Example',date:'2030-02-03',returnDate:'2030-02-30'}]});
assert.equal(datedReference?.references?.[0].date,'2030-02-03');
assert.equal(datedReference?.references?.[0].returnDate,undefined);
assert.equal(datedReference?.references?.[0].airline,'Example');
const refCard={kind:'flights',references:[{route:'A → B',fare:'JPY 23400',sourceUrl:'javascript:alert(1)'},{route:'B → A'}]};
const ref=readAgentFlightCard(refCard)!;
assert.equal(ref.references?.length,1);
assert.equal(ref.references?.[0].sourceUrl,undefined);
assert.deepEqual(ref.offers,[]);
assert.equal(receiptFlightResults({body:'',structured:ref})?.references?.[0].fare,'JPY 23400');
assert.equal(receiptFlightResults({body:'需要确认人数。',request:ticketRequest,allowQueryOnly:true})?.queryText,ticketRequest);
assert.equal(receiptFlightResults({body:'住宿报价',request:'看下住宿',context:ticketRequest,allowQueryOnly:true}),undefined);
assert.equal(receiptFlightResults({body:'没有报价',request:'查询巴士',allowQueryOnly:true}),undefined);

const faresOnly=receiptFlightResults({request:'比较机票',body:'| 去程 | 返程 | 合计/人 | 备注 |\n|---|---|---|---|\n| A → B | C → A | ¥1,750 | 转机 |'});
assert.deepEqual(faresOnly?.offers,[]);
assert.equal(faresOnly?.references?.[0].route,'A → B · C → A');
assert.equal(faresOnly?.references?.[0].detail,'合计/人 · 转机');

const scheduleRequest='有没有其他飞机？把当天全部航班列出来';
const partial=receiptFlightResults({request:scheduleRequest,body:[
  '| 航司 | 航班号 | 起飞 | 抵达 | 票价 |','|---|---|---|---|---|',
  '| 香港航空 | HX 310 | 07:20 | 10:30 | HK$123 |',
  '| 香港快运 | UO318 | 08:20 | 11:30 | 待核实 |',
  '',
  '- HX320：13:30–16:00 暂无报价',
  '- UO321 15:50–18:15 HK$200',
].join('\n')});
assert.deepEqual(partial?.offers.map(o=>[o.airline,o.flightNumber,o.departure,o.price]),[
  ['香港航空','HX310','07:20',123],['香港快运','UO318','08:20',undefined],
  ['香港航空','HX320','13:30',undefined],['香港快运','UO321','15:50',200],
]);
assert.equal(receiptFlightResults({request:scheduleRequest,body:'| 航班 | 时间 |\n|---|---|\n| 测试 | 16:45 |'}),undefined);
const broad=receiptFlightResults({request:scheduleRequest,body:'',structured:{kind:'flights',directOnly:true,
  offers:[{flightNumber:'HX301',departure:'11:15'},{flightNumber:'UO302',departure:'18:10',stops:0}]}});
assert.equal(broad?.offers.length,2);
assert.equal(broad?.directOnly,false);
const calendarOnly=receiptFlightResults({request:scheduleRequest,body:[
  '| 航司 | 航线 | 日期 | 价格 |','|---|---|---|---|',
  '| 香港航空 | AAA → BBB | 2031-04-03 | HKD 123 |',
].join('\n')});
assert.equal(calendarOnly?.offers.length,0);
assert.equal(calendarOnly?.references?.[0].fare,'HKD 123');

// A timetable can carry the old prompt's explicit empty return array. It
// still has a dated outbound, but nothing with which to substantiate a fare.
{
  const leg={from:'AAA',to:'BBB',airline:'示例航空',number:'QA314',
    departure:'2031-12-30T22:15',arrival:'2031-12-31T01:10'};
  const offer={segments:[leg],returnSegments:[],sourceUrl:'https://example.org/timetable',
    price:1350,currency:'USD',priceBasis:'1 人往返总价',additionalPrice:'USD 25',
    otherQuotes:[{price:1320,currency:'USD',sourceUrl:'https://example.org/offer'}]};
  const route={kind:'flights',from:'AAA',to:'BBB',date:'2031-12-30',returnDate:'2032-01-05',adults:1,cabin:1};
  const card={...route,offers:[offer,{...offer,segments:[{...leg,number:'QB312',airline:'示范航空'}]}]};
  const envelope=JSON.stringify({version:1,cards:[card]});
  const parsed=readAgentTravelReply(['尚未核实往返报价。','```quandeck-travel',envelope,'```'].join('\n'));
  assert.equal(parsed.reply,'尚未核实往返报价。');
  const result=parsed.travelCards?.[0];
  assert.ok(result?.kind==='flights');
  assert.deepEqual(result.offers.map(o=>o.flightNumber),['QA314','QB312']);
  for(const o of result.offers){
    assert.equal(o.segments?.[0].arrival,leg.arrival);
    assert.equal(o.sourceUrl,offer.sourceUrl);
    assert.ok(!o.returnSegments&&!o.price&&!o.currency&&!o.otherQuotes&&!o.additionalPrice&&!o.startingPrice);
  }
  for(const edit of [{segments:[]},{segments:[{...leg,departure:'yesterday'}]},
    {returnSegments:null},{returnSegments:[{}]},{returnSegments:'none'}]){
    assert.equal(readAgentFlightCard({...card,offers:[{...offer,...edit}]}),undefined);
  }
  const oneWay=readAgentFlightCard({...card,returnDate:undefined,offers:[{...offer,priceBasis:'1 人单程总价'}]});
  assert.equal(oneWay?.offers[0].price,1350);
}
