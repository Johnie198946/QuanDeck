import assert from 'node:assert/strict';
import {readAgentFlightCard,receiptFlightResults} from '../src/data/receiptFlightResults';

import {originalReceiptFlight,receiptFlightKey} from '../src/data/noteFlightReferences';
import {flightSearchLinks} from '../src/data/flightSearchLinks';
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

const liveLinks=flightSearchLinks({from:'LHR',to:'CDG',date:'2028-04-03',returnDate:'2028-04-14',adults:2,cabin:3,nonstop:true});
assert.equal(new URL(liveLinks.kayak).pathname,'/flights/LHR-CDG/2028-04-03/2028-04-14/business/2adults');
assert.equal(new URL(liveLinks.kayak).searchParams.get('fs'),'stops=0');
assert.match(new URL(liveLinks.google).searchParams.get('q')||'',/Nonstop flights from LHR to CDG on 2028-04-03 round trip returning 2028-04-14 2 adults in business class/);
