import assert from 'node:assert/strict';
import {readAgentFlightCard, type ReceiptFlightResults} from '../src/data/receiptFlightResults';
import {matchingReturns,quoteLabel,quoteProvider,selectReference} from '../ui/workbench/flightReferenceSelection';
import {boundFromOffer,readFlightItinerary,savedFlightFields} from '../ui/workbench/flightItinerary';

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
