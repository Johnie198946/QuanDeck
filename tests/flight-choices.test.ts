import assert from 'node:assert/strict';
import {displayFlights,flightChoice,fareScope} from '../src/data/flightChoices';
import type {AgentFlightCard,ReceiptFlightOption as Offer} from '../src/data/receiptFlightResults';

const date='2034-12-29',returnDate='2035-01-09';
const depart={from:'HKG',to:'BKK',departure:date+'T07:50',arrival:date+'T09:55',airline:'测试航空',number:'QA100'};
const returnLeg={...depart,from:'BKK',to:'HKG',departure:returnDate+'T10:40',arrival:returnDate+'T14:35',number:'QA122'};
const lateLeg={...returnLeg,departure:returnDate+'T12:00',arrival:returnDate+'T15:55',number:'QA124'};
const one:Offer={airline:depart.airline,flightNumber:depart.number,segments:[depart],durationMinutes:185,departure:depart.departure,
  arrival:depart.arrival,stops:0,sourceUrl:'https://example.org/itinerary'};
const early:Offer={...one,returnSegments:[returnLeg],returnDurationMinutes:175,
  price:2300,currency:'HKD',priceBasis:'2 人往返总价'};
const late:Offer={...early,returnSegments:[lateLeg]};
const card=(...offers:Offer[]):AgentFlightCard=>({kind:'flights',from:'HKG',to:'BKK',date,returnDate,adults:2,cabin:1,offers});
const base=card(early,late);
const original=JSON.stringify(base);
const tied=flightChoice([base])!;
assert.equal(tied.pick,late);
assert.equal(tied.title,'QA100 + QA124');
assert.match(tied.reason,/同价.*多留 1 小时 20 分钟/);
assert.equal(tied.lowest,undefined);
assert.equal(JSON.stringify(base),original);
const costly={...late,price:2500};
const secondOut={...early,departure:date+'T09:15',flightNumber:'QA102'};
const secondLate={...secondOut,returnSegments:[lateLeg]};
const spread=card(early,late,one,secondOut,secondLate);
assert.deepEqual(displayFlights(spread,late),[late,secondOut,early,secondLate,one]);
assert.deepEqual(displayFlights(card(one,late,early,secondOut),costly),[late,secondOut,early,one]);
assert.deepEqual(displayFlights(card(one,costly,early),costly),[costly,early,one]);
assert.deepEqual(displayFlights(card(one,costly,early)),[early,costly,one]);
assert.deepEqual(displayFlights(card(one)),[one]);
assert.deepEqual(spread.offers,[early,late,one,secondOut,secondLate]);
assert.equal(flightChoice([card(costly,early)])?.pick,early);
assert.match(flightChoice([card(costly,early)])!.reason,/少 HKD 200/);
assert.equal(flightChoice([card(costly,early)],'return-late')?.pick,costly);
assert.match(flightChoice([card(costly,early)],'return-late')!.reason,/最晚.*多 HKD 200/);
assert.equal(flightChoice([card(costly,early)],'price')?.pick,early);
const other={...one,departure:date+'T09:00',flightNumber:'QA131',durationMinutes:151};
const pick=flightChoice([card(one,other)]);
assert.ok(pick&&pick.pick===other&&pick.reason.includes('按时刻'));
const faster={...early,durationMinutes:130};
assert.equal(flightChoice([card(faster,other)])?.pick,faster);
assert.match(flightChoice([card(faster,other)])!.reason,/已核实去返程和总价/);
assert.match(flightChoice([card({...faster,price:undefined},other)])!.reason,/时刻选去程/);
const unconfirmed={...other,price:2300,currency:'USD',priceBasis:'估价'};
const tagged=flightChoice([card(costly,early,unconfirmed)],'return-late')!;
assert.equal(tagged.lowest?.has(early),true);
assert.equal(tagged.lowest?.has(unconfirmed),false);
for(const mixed of [{currency:'USD'},{priceBasis:'每人往返'},{priceBasis:'往返参考区间'},{priceBasis:'3 人往返总价'},
  {price:undefined},{price:0},{priceBasis:''},{priceBasis:'2 人单程总价'}]){
  const diff={...late,...mixed};
  assert.equal(flightChoice([card(early,diff)],'price'),undefined);
  assert.doesNotMatch(flightChoice([card(early,diff)])?.reason||'',/低|便宜|同价|HKD/);
}
assert.equal(fareScope(early,base),'HKD|2|1|2人往返总价');
assert.equal(flightChoice([card(early)]),undefined);
assert.equal(flightChoice([card(early,{...early})]),undefined);
assert.equal(flightChoice([card(early,one)],'return-late'),undefined);
assert.equal(flightChoice([card(one,early)])?.pick,early);
assert.match(flightChoice([card(early,one)])!.reason,/已核实去返程和总价/);
assert.equal(flightChoice([card(early,one)],'price'),undefined);
assert.equal(flightChoice([card(early,{...late,sourceUrl:'javascript:void(0)'})]),undefined);
assert.equal(flightChoice([card(early),{...card(late),to:'KIX'}]),undefined);
assert.equal(flightChoice([card(early),{...card(late),adults:1}]),undefined);
assert.equal(flightChoice([card(early),{...card(late),cabin:2}]),undefined);
console.log('Flight choices compare complete fares, flag actual tradeoffs and preserve alternative times.');
