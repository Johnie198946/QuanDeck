import assert from 'node:assert/strict';
import {noteTravelCardInstructions} from '../src/data/noteTravelContext';
import {receiptFlightResults} from '../src/data/receiptFlightResults';
import {readAgentTravelReply} from '../src/data/agentTravelCards';
import {readAgentFlightReply,combineReplyPlans,orderTimetable,timetableGroups,completeFlightOffer,embeddedFlightCards,needsFlightFormat,textFlightPlans} from '../src/data/flightReplyFormats';

const request='比较航班';
const leg={airline:'Sample Air',from:'SIN',to:'HKG',departure:'2031-07-02T7:25',arrival:'2031-07-02T12:00',number:'XY125'};
const offer={segments:[leg],price:112,currency:'USD',priceBasis:'单程'};
const tripUrl='https://www.trip.com/flights/showfarefirst?dcity=SIN&acity=HKG';
const tripReply=(fields:Record<string,unknown>)=>{
  const row={kind:'flights',from:'SIN',to:'HKG',date:'2031-07-02',offers:[{...offer,source:'trip-mcp',sourceUrl:tripUrl,...fields}]};
  const parsed=readAgentTravelReply(['候选航班','```quandeck-travel',JSON.stringify({version:1,cards:[row]}),'```'].join('\n'));
  assert.equal(parsed.reply,'候选航班');
  const card=parsed.travelCards![0];
  if(card.kind!=='flights')throw Error('Missing flight card');
  return card.offers[0];
};
const cached=tripReply({priceBasis:'1 人单程总价',additionalPrice:'USD 20',otherQuotes:[offer]});
assert.equal(cached.price,undefined);
assert.equal(cached.otherQuotes,undefined);
assert.equal(cached.additionalPrice,undefined);
assert.equal(cached.referenceFare?.price,112);
assert.equal(cached.referenceFare?.sourceUrl,tripUrl);
assert.match(cached.referenceFare!.priceBasis!,/Trip.com 缓存/);
assert.equal(tripReply({source:undefined,priceBasis:'Trip.com MCP 单程 USD'}).price,undefined);
const nested=tripReply({source:undefined,referenceFare:cached.referenceFare});
assert.equal(nested.price,undefined);
assert.deepEqual(nested.referenceFare,cached.referenceFare);
const cachedCard={kind:'flights',source:'trip-mcp',from:'SIN',to:'HKG',date:'2031-07-02',offers:[{...offer,sourceUrl:tripUrl}],
  references:[{route:'SIN → HKG',fare:'USD 90 起',sourceUrl:tripUrl},{route:'SIN → HKG',fare:'USD 80 起',sourceUrl:tripUrl+'&sessionId=extra'}]};
for(const code of ['json','quandeck-travel']){
  const answer=['当天有一班。','```'+code,JSON.stringify({version:1,cards:[cachedCard]}),'```'].join('\n');
  const decoded=readAgentFlightReply(answer);
  assert.equal(decoded.flights.length,1);
  assert.equal(decoded.flights[0].references?.length,1);
  assert.equal(decoded.flights[0].offers[0].referenceFare?.price,112);
  assert.equal(decoded.flights[0].offers[0].price,undefined);
}
const unmarked=JSON.stringify({...cachedCard,source:undefined});
const tripOnly=readAgentFlightReply(unmarked,true).flights[0].offers[0];
assert.equal(tripOnly.referenceFare?.price,112);
assert.equal(tripOnly.price,undefined);
assert.equal(readAgentFlightReply(unmarked).flights[0].offers[0].price,112);
const mixedSources=readAgentFlightReply(JSON.stringify({...cachedCard,source:undefined,sourceUrl:'https://example.org/other',
  offers:[{...offer,source:'trip-mcp'}]})).flights[0];
assert.equal(mixedSources.sourceUrl,undefined);
assert.equal(mixedSources.offers[0].referenceFare,undefined);
assert.equal(readAgentFlightReply('Trip.com MCP 服务暂停。').flights.length,0);
assert.equal(readAgentFlightReply(JSON.stringify({...cachedCard,kind:'places'})).flights.length,0);
const tableReply=readAgentFlightReply(['2031-07-02 SIN 到 HKG','| 航司 | 当地时间 | 时长 | 单程价格 |','|---|---|---|---|',
  '| 示例航空直飞 | 09:10 出发，11:25 抵达 | 1 小时 15 分 | EUR 207 |'].join('\n'));
assert.equal(tableReply.flights[0].offers[0].airline,'示例航空');
for(const sourceUrl of ['https://trip.com.evil.example/flights','https://www.trip.com/flights?sessionId=abc',
  'https://ext-agent-api.trip.com/mcp','https://fly.trip.com/flight/mcp','https://localhost/flights']){
  const row=tripReply({sourceUrl});
  assert.equal(row.sourceUrl,undefined);
  assert.equal(row.referenceFare,undefined);
  assert.equal(row.flightNumber,'XY125');
}
assert.match(noteTravelCardInstructions('搜一下香港到迪拜的飞机'),/Trip\.com 官方 MCP.*search_flights.*referenceFare/);
assert.doesNotMatch(noteTravelCardInstructions('查一下高铁票价'),/search_flights/);
const card={kind:'flights',offers:[offer]};
const raw=JSON.stringify(card);
const json='查询结果\n\x60\x60\x60json\n'+raw+'\n\x60\x60\x60\n请核对报价';
for(const body of [raw,json,json.replace(/\n/g,'\r\n'),JSON.stringify({version:1,cards:[card]}),JSON.stringify([{offers:[offer]}])]){
  const flights=embeddedFlightCards(body,request);
  assert.equal(flights.length,1);
  const row=flights[0].offers[0];
  assert.equal(row.segments![0].departure,'2031-07-02T07:25');
  assert.equal(completeFlightOffer(flights[0],row),true);
  assert.equal(completeFlightOffer({returnDate:'2031-07-06'},row),false);
  assert.equal(completeFlightOffer({},{...row,priceBasis:'往返'}),false);
  assert.equal(needsFlightFormat(request,body),false);
}
assert.equal(embeddedFlightCards(json,'讲解一段 JS').length,0);
assert.equal(embeddedFlightCards(raw.replace('flights','hotels'),request).length,0);
assert.equal(embeddedFlightCards(JSON.stringify({version:2,cards:[card]}),request).length,0);
assert.equal(embeddedFlightCards(raw.replace('SIN',''),request).length,0);
assert.equal(embeddedFlightCards(raw.slice(0,-3),request).length,0);
assert.equal(needsFlightFormat(request,'未查到对应的报价。'),true);
assert.equal(needsFlightFormat('请整理笔记','内容'),false);
assert.equal(needsFlightFormat(request,'收到',[card]),false);
assert.equal(textFlightPlans('2029年5月2日去程 SQ123 SIN 08:10 → HKG 12:00，5月8日返程 SQ124 HKG 14:00 → SIN 18:00。往返含税 CNY 2200。')?.plans.length,1);
const flat={kind:'flights',from:'SIN',to:'HKG',date:'2031-07-02',offers:[{
  airline:'Sample Air',flightNumber:'XY125',departure:'22:10',arrival:'01:55',arrivalDayOffset:1,stops:0,
}]};
assert.equal(embeddedFlightCards(JSON.stringify(flat),request)[0].offers[0].segments?.[0].arrival,'2031-07-03T01:55');
assert.equal(embeddedFlightCards(JSON.stringify(flat).replace('"stops":0','"stops":1'),request).length,0);
assert.equal(embeddedFlightCards(JSON.stringify(flat).replace('"arrivalDayOffset":1,',''),request).length,0);
assert.ok(needsFlightFormat(request,raw.replace('XY125','待确认')));
console.log('JSON, prose and unrecognized replies share a safe card fallback.');

// A search may return a card per departure or one large timetable.
const fullDay=Array.from({length:128},(_,index)=>({
  segments:[{...leg,airline:undefined,number:(index%2?'HX':'UO')+(700+index)}],
}));
const manyCards=embeddedFlightCards(JSON.stringify(fullDay.map(row=>({offers:[row]}))),request);
assert.equal(manyCards.length,128);
const manyOffers=embeddedFlightCards(JSON.stringify({offers:fullDay}),'还有飞机吗？请全部列出');
assert.equal(manyOffers[0].offers.length,128);
assert.equal(manyOffers[0].offers[0].airline,'香港快运');
assert.equal(manyOffers[0].offers.at(-1)?.airline,'香港航空');
assert.equal(manyOffers[0].offers.at(-1)?.price,undefined);
assert.ok(completeFlightOffer(manyOffers[0],manyOffers[0].offers[127]));

const packed=[
  '**7 月 8 日：香港 → 大阪关西机场**','',
  '| 航空公司 | 航班号与起降时间 |','|---|---|',
  '| 香港航空 | HX701 08:10–12:00；HX703 10:30–14:50；HX705 13:05–17:00；HX707 16:05–20:30 |',
  '| 测试航空 | XY904 08:35–12:15；XY904 08:35–12:15；XY905 25:40–16:30 |','',
  '以上为直飞班次。[去程时刻表](https://example.org/daily-out)','',
  '**7 月 17 日：大阪关西机场 → 香港**','',
  '| 航空公司 | 航班号与起降时间 |','|---|---|',
  '| 香港快运 | UO810 20:55–次日 01:05；UO812 18:30–23:10 |','',
  '[返程时刻表](https://example.org/daily-back)',
].join('\n');
const hints=['2034-07-08','2034-07-17','2034-07-17'];
const timetable=textFlightPlans(packed,hints)!.plans;
assert.deepEqual(timetable.map(p=>p.result.offers[0].flightNumber),['HX701','HX703','HX705','HX707','XY904','UO810','UO812']);
assert.ok(timetable.every(p=>p.result.offers[0].price===undefined));
assert.ok(timetable.slice(0,5).every(p=>p.result.date==='2034-07-08' && p.result.from==='HKG' &&
  p.result.to==='KIX' && p.result.offers[0].sourceUrl==='https://example.org/daily-out' && p.result.offers[0].stops===0));
assert.ok(timetable.slice(5).every(p=>p.result.date==='2034-07-17' && p.result.from==='KIX' &&
  p.result.to==='HKG' && p.result.offers[0].sourceUrl==='https://example.org/daily-back'));
assert.equal(timetable[5].result.offers[0].arrival,'2034-07-18T01:05');
assert.equal(textFlightPlans(packed),undefined);
assert.equal(textFlightPlans(packed,['2034-07-09']),undefined);
assert.equal(textFlightPlans(packed,[...hints,'2033-07-08'])?.plans.length,2);
assert.equal(textFlightPlans(packed.replace('次日 ',''),hints)?.plans.length,6);

const scheduledLine='- **7 月 17 日从大阪返回香港**，香港航空时刻表有三班：HX811 **08:00–11:35**、HX813 **14:05–18:15**、HX815 **21:05–次日 00:50**。如需从机场去市区，请注意末班车时间。[返程时刻](https://example.org/schedules/kix_hkg)';
const routes=[{from:'HKG',to:'KIX',date:'2034-07-08'},{from:'KIX',to:'HKG',date:'2034-07-17'}];
const fromLine=(body:string)=>textFlightPlans(body,hints,routes)?.plans;
const listed=fromLine(scheduledLine)!;
assert.deepEqual(listed.map(p=>p.result.offers[0].flightNumber),['HX811','HX813','HX815']);
assert.ok(listed.every(p=>p.result.date==='2034-07-17' && p.result.from==='KIX' && p.result.to==='HKG'
  && p.result.offers[0].airline==='香港航空' && p.result.offers[0].sourceUrl==='https://example.org/schedules/kix_hkg'));
assert.equal(listed[2].result.offers[0].arrival,'2034-07-18T00:50');
assert.equal(fromLine(scheduledLine.replace('大阪','东京')),undefined);
assert.equal(fromLine(scheduledLine.replace('kix_hkg','hkg_kix')),undefined);
assert.equal(fromLine(scheduledLine.replace('7 月 17 日','7 月 19 日')),undefined);
assert.equal(textFlightPlans(scheduledLine,hints,[...routes,{...routes[1],date:'2035-07-17'}]),undefined);
assert.equal(textFlightPlans(scheduledLine,hints),undefined);

const backLeg={...leg,from:'HKG',to:'SIN',number:'XY126',departure:'2031-07-06T13:25',arrival:'2031-07-06T17:25'};
const inboundCard={kind:'flights',returnDate:'2031-07-06',offers:[{returnSegments:[backLeg]}]};
assert.equal(embeddedFlightCards(JSON.stringify(inboundCard),request).length,1);
const separate=receiptFlightResults({body:'',request:'只看直飞航班',structured:{...inboundCard,offers:[
  ...inboundCard.offers,{segments:[leg],returnSegments:[{...backLeg,to:'KUL'},
    {...backLeg,from:'KUL',departure:'2031-07-06T19:30',arrival:'2031-07-06T20:30'}]},
  {...offer,priceBasis:'往返'},offer,
]}})!;
assert.equal(separate.offers.length,3);
const legs=timetableGroups(separate);
assert.equal(legs[0].offers[0].flightNumber,'XY126');
assert.equal(legs[0].offers[0].stops,0);
assert.equal(legs[0].offers[0].departure,'2031-07-06T13:25');
assert.match(legs[0].references![0].fare,/USD 112 往返/);
assert.equal(legs[1].offers[0].price,undefined);
assert.equal(legs[1].offers[1].price,112);
const mixed=[timetable[5],timetable[0]];
assert.equal(orderTimetable(mixed,new Set()).has(timetable[5]),true);
assert.equal(mixed[0],timetable[0]);
const quotedPlan={...mixed[0],result:{...mixed[0].result,offers:[{...mixed[0].result.offers[0],price:345,currency:'USD'}]}};
const combined=combineReplyPlans(mixed,[quotedPlan]);
assert.equal(combined.length,2);
assert.equal(combined[0].result.offers[0].price,345);
assert.equal(combined[1].result.offers[0].price,undefined);
assert.equal(mixed[0].result.offers[0].price,undefined);

const bulletTimetable=[
  '- 去程：香港航空 HX616，2034年1月1日 02:40 香港 → 07:15 大阪关西，直飞。',
  '- 返程：香港航空 HX617，2034年1月10日 09:50 大阪关西 → 13:40 香港，直飞。单程 HKD 1822',
  '- 返程：香港航空 HX615，2034年1月10日 14:15 大阪关西 → 18:10 香港，直飞。',
].join('\n');
const bulletPlans=textFlightPlans(bulletTimetable)!.plans;
assert.deepEqual(bulletPlans.map(p=>[p.result.date,p.result.from,p.result.to,p.result.offers[0].price]),[
  ['2034-01-01','HKG','KIX',undefined],['2034-01-10','KIX','HKG',1822],['2034-01-10','KIX','HKG',undefined],
]);
const listedPrice='**7 月 17 日：大阪关西机场 → 香港**\n\n| 航司 | 航班号与起降时间 | 单程票价 |\n|---|---|---|\n| 香港航空 | HX617 09:50–13:40 | HKD 1822 |';
assert.equal(textFlightPlans(listedPrice,hints)?.plans[0].result.offers[0].price,1822);
assert.equal(textFlightPlans(listedPrice.replace('单程票价','往返票价'),hints)?.plans[0].result.offers[0].price,undefined);
assert.ok(textFlightPlans(listedPrice.replace('13:40','13:40；HX615 14:15–18:10'),hints)?.plans.every(p=>p.result.offers[0].price===undefined));
for(const query of ['香港航空从大阪回香港的票价','查一下 HX617 价格','airfare HKG to KIX']){
  assert.match(noteTravelCardInstructions(query),/使用浏览器打开航空公司或订票网站[\s\S]*去程和返程都要逐班列入卡片/);
}
assert.doesNotMatch(noteTravelCardInstructions('查一下高铁票价'),/使用浏览器打开航空公司或订票网站/);
