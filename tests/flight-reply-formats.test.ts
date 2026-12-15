import assert from 'node:assert/strict';
import {completeFlightOffer,embeddedFlightCards,needsFlightFormat,textFlightPlans} from '../src/data/flightReplyFormats';

const request='比较航班';
const leg={airline:'Sample Air',from:'SIN',to:'HKG',departure:'2031-07-02T7:25',arrival:'2031-07-02T12:00',number:'XY125'};
const offer={segments:[leg],price:112,currency:'USD',priceBasis:'单程'};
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
