import assert from 'node:assert/strict';
import {readAgentFlightCard, type ReceiptFlightResults} from '../src/data/receiptFlightResults';
import {matchingReturns,quoteLabel,quoteProvider,selectReference} from '../ui/workbench/flightReferenceSelection';
import {boundFromOffer,readFlightItinerary,savedFlightFields} from '../ui/workbench/flightItinerary';
import {savedReceiptFlightQueries,saveReceiptFlightInBody,storedSearchResults} from '../src/data/flightSearchContext';
import {referenceLabel} from '../src/data/flightReferenceFare';
import {fareScope,flightChoice} from '../src/data/flightChoices';
import {cardEvidence,flightEvidence} from '../src/data/projections/chatCards';

const fields={from:'AAA',to:'BBB'};
const date='2027-04-01',returnDate='2027-04-12';
const row={airline:'Fixture Air',flightNumber:'QA11',departure:'23:45',arrival:'01:30',arrivalDayOffset:1,stops:0,
  price:180,currency:'AED',priceBasis:'每人单程',sourceUrl:'https://example.org/price',
  otherQuotes:[{price:52,currency:'USD',priceBasis:'每人单程',sourceUrl:'https://example.test/option'}]};
const one:ReceiptFlightResults={...fields,date,directOnly:true,offers:[row]};
const selected=selectReference(one,row,fields)!;
assert.equal(selected.offer.arrival,'2027-04-02T01:30');
assert.deepEqual(selected.fares.map(f=>[f.currency,f.price,f.canBook]),[['AED',180,false],['USD',52,false]]);
assert.equal(quoteLabel(selected.fares[0],2),'每人报价');
assert.equal(quoteLabel({...selected.fares[0],priceBasis:'展示价'},2),'来源展示价');
const fare=selected.fares[1],saved=readFlightItinerary(savedFlightFields({version:1,outbound:boundFromOffer(selected.offer),fare}))!;
assert.equal(saved.fare?.sourceUrl,'https://example.test/option');
assert.equal(saved.fare?.price,52);
assert.equal(selectReference(one,{...row,arrivalDayOffset:undefined},fields),undefined);
assert.equal(selectReference(one,{...row,sourceUrl:'javascript:void(0)',otherQuotes:[]},fields),undefined);

const leg={from:'BBB',to:'AAA',airline:'Fixture Air',number:'QA12',departure:returnDate+'T17:30',arrival:returnDate+'T20:10'};
const paired={...row,price:350,priceBasis:'往返合计',returnSegments:[leg]};
const parsed=readAgentFlightCard({...one,kind:'flights',returnDate,offers:[paired,
  {...paired,price:380,returnSegments:[{...leg,number:'QA14',departure:returnDate+'T19:30'}]},
  {...paired,flightNumber:'QA13',departure:'22:00'}]})!;
const result={...parsed,directOnly:true};
const sourceUrl='https://www.google.com.hk/travel/flights/search?tfs=fixture';
{
  const referenceFare={price:32900,currency:'JPY',priceBasis:'往返 · 网页展示价',sourceUrl:'https://example.org/fares'};
  const tentative={...paired,price:undefined,currency:undefined,priceBasis:undefined,referenceFare};
  const card={...one,kind:'flights',returnDate,adults:2,cabin:1,offers:[tentative]};
  const read=readAgentFlightCard(card)!;
  assert.deepEqual(read.offers[0].referenceFare,referenceFare);
  assert.equal(read.offers[0].price,undefined);
  assert.equal(fareScope(read.offers[0],read),undefined);
  assert.equal(selectReference({...read,directOnly:true},read.offers[0],fields),undefined);
  assert.equal(flightChoice([read],'price'),undefined);
  assert.equal(referenceLabel(referenceFare),'往返参考价');
  for(const currency of ['CNY','JPY']){
    const amount={...referenceFare,price:'¥32,900',currency};
    const cardRow=readAgentFlightCard({...card,offers:[{...tentative,referenceFare:amount}]})!.offers[0];
    assert.equal(cardRow.referenceFare?.currency,currency);
    assert.equal(cardRow.referenceFare?.price,32900);
    assert.equal(cardRow.price,undefined);
  }
  assert.equal(quoteProvider('https://www.kayak.co.jp/flights/AAA-BBB'),'KAYAK');
  const search={...fields,date,end:returnDate,adults:'2',cabin:'1',flightReference:JSON.stringify(read)};
  const restored=storedSearchResults(search)!;
  const referenceId = 'b'.repeat(64);
  const body = saveReceiptFlightInBody('出行方案',referenceId,search);
  assert.equal(saveReceiptFlightInBody(body,referenceId,search),body);
  assert.deepEqual(savedReceiptFlightQueries(body).get('receipt-flight:'+referenceId),restored);
  assert.equal(savedReceiptFlightQueries(saveReceiptFlightInBody(body,referenceId,{...search,adults:'1'})).size,0);
  assert.deepEqual(restored.offers[0].referenceFare,referenceFare);
  assert.equal(storedSearchResults({...search,adults:'1'}),undefined);
  assert.match(cardEvidence([read]),/参考价.*JPY.*32900/);
  const saved=savedFlightFields({version:1,outbound:boundFromOffer(selected.offer),quote:{
    sources:[{url:referenceFare.sourceUrl,label:'测试'}],notes:[],caveats:[],referenceFare}});
  assert.equal(saved.price,'');
  assert.equal(readFlightItinerary(saved)?.fare,undefined);
  assert.deepEqual(readFlightItinerary(saved)?.quote?.referenceFare,referenceFare);
  assert.match(flightEvidence(saved),/参考价.*JPY.*32900/);
  for(const patch of [{price:0},{price:-1},{price:Infinity},{currency:'¥'},{currency:''},{priceBasis:'补差价'},
    {price:'12,34'},{price:'¥32,900',currency:'USD'},{price:'JPY 32,900',currency:'CNY'},{price:'32,900〜45,000'},
    {priceBasis:'日历起价'},{priceBasis:'优惠金额'},{sourceUrl:'https://localhost/private'},{sourceUrl:'javascript:alert(1)'}]){
    assert.equal(readAgentFlightCard({...card,offers:[{...tentative,referenceFare:{...referenceFare,...patch}}]})?.offers[0].referenceFare,undefined);
  }
  const legacy=readAgentFlightCard({...card,offers:[{...paired,priceBasis:'每人往返参考价'}]})!;
  assert.equal(legacy.offers[0].price,undefined);
  assert.equal(legacy.offers[0].referenceFare?.price,350);
  const partial=readAgentFlightCard({...card,offers:[{...paired,priceBasis:'每人往返参考价',segments:selected.offer.segments,returnSegments:[]}]})!;
  assert.equal(partial.offers[0].referenceFare?.priceBasis,'每人往返 · 返程未选');
  for(const priceBasis of ['往返补差价','往返日历起价','单程折扣金额']){
    const adjustment=readAgentFlightCard({...card,offers:[{...paired,priceBasis}]})!.offers[0];
    assert.equal(adjustment.price,undefined);
    assert.equal(adjustment.referenceFare,undefined);
  }
  assert.deepEqual(readAgentFlightCard(legacy)?.offers[0].referenceFare,legacy.offers[0].referenceFare);
  assert.equal(readAgentFlightCard({...card,offers:[{...paired,referenceFare}]})?.offers[0].referenceFare,undefined);
}
assert.equal(quoteProvider(sourceUrl),'Google Flights');
const minimum={...row,price:undefined,currency:'HKD',startingPrice:220,priceBasis:'2 人往返起价',sourceUrl};
const draft={...one,kind:'flights',adults:2,returnDate,offers:[minimum]};
const reloaded=readAgentFlightCard(JSON.parse(JSON.stringify(draft)))!.offers[0];
assert.equal(reloaded.startingPrice,220);
assert.equal(reloaded.currency,'HKD');
assert.equal(reloaded.price,undefined);
assert.equal(selectReference(result,reloaded,fields),undefined);
assert.equal(selectReference(result,{...paired,startingPrice:210},fields),undefined);
for(const bad of [{adults:1},{returnDate:undefined},{offers:[{...minimum,returnSegments:[leg]}]},
   {offers:[{...minimum,sourceUrl:'javascript:void(0)'}]},{offers:[{...minimum,startingPrice:-3}]}]){
  assert.equal(readAgentFlightCard({...draft,...bad})!.offers[0].startingPrice,undefined);
}
const choice=selectReference(result,result.offers[0],fields)!;
assert.deepEqual(choice.fares.map(f=>f.price),[350]); // An alternative one-way quote cannot price these two bounds.
assert.deepEqual(matchingReturns(result,choice,fields).map(item=>[item.returning?.number,item.fares[0].price]),[['QA12',350],['QA14',380]]);
assert.equal(selectReference(result,{...paired,returnSegments:undefined},fields),undefined);
assert.equal(selectReference(result,{...paired,returnSegments:[{...leg,from:'CCC'}]},fields),undefined);
assert.equal(selectReference(result,{...paired,priceBasis:'每人单程'},fields),undefined);
assert.equal(selectReference(result,{...paired,returnSegments:[{...leg,departure:'2027-04-11T17:30'}]},fields),undefined);
assert.equal(readAgentFlightCard({...one,kind:'flights',offers:[{...row,segments:[leg,{...leg,from:'CCC'}]}]}),undefined);
console.log('Verified source-bound selection, party and currency labels, valid return pairings and saved quote provenance.');
