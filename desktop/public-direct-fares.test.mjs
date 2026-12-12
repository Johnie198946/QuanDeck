import test from 'node:test';
import assert from 'node:assert/strict';
import {cardFromPublicDirectFares,lookupPublicDirectFares} from './app/public-direct-fares.mjs';

const query={from:'LHR',to:'SIN',date:'2027-02-17',currency:'GBP',nonstop:true};
function row(flightNumber, departure, arrival, price) {
  const times=['2027-02-17 '+departure+':00','2027-02-18 '+arrival+':00'];
  return {airline:'Test Air',flightNumber,from:'LHR',to:'SIN',stop:'Nonstop',duration:'13h 10m',times,price,
    label:'Flight departing from London at '+times[0]+' and arriving at Singapore at '+times[1]+'.\nThis is a nonstop flight with a duration of 13h 10m\nOne-way price: '+price};
}
const first=row('QA101','16:30','13:40','GBP 1,234.50');
const second=row('QA115','21:30','18:40','GBP 950');
const response=(rows, extra={})=>({rows,nonstop:true,total:rows.length,completed:true,party:'1 adult · Economy',...extra});

test('returns each distinct same-date nonstop flight with its own price, currency, local arrival date and dated source',()=>{
  const third=row('QA101','16:30','13:40','GBP 1,210.25');
  const card=cardFromPublicDirectFares(query,response([second,first,third]));
  assert.deepEqual(card.offers.map(f=>[f.flightNumber,f.price,f.currency,f.durationMinutes,f.arrivalDayOffset]),[
    ['QA101',1210.25,'GBP',790,1],['QA115',950,'GBP',790,1]]);
  assert.equal(card.offers[0].departure,'2027-02-17 16:30');
  const source=new URL(card.offers[0].sourceUrl);
  assert.equal(source.searchParams.get('ddate'),'2027-02-17');
  assert.equal(source.searchParams.get('nonstoponly'),'on');
  assert.equal(source.searchParams.get('curr'),'GBP');
});

test('does not attach unmatched nearby airports, dates, connecting journeys or another row’s price',()=>{
  for(const invalid of [{from:'LCY'},{to:'XSP'},{times:['2027-02-16 16:30:00',first.times[1]]},{stop:'1 stop'},{price:'GBP 950'},{price:'From GBP 789'},
    {price:'USD 1,234.50'},{label:'One-way price: GBP 1,234.50'},{times:['2027-02-17 26:30:00',first.times[1]]}]) {
    assert.deepEqual(cardFromPublicDirectFares(query,response([{...first,...invalid},second])).offers.map(x=>x.flightNumber),['QA115']);
  }
});

test('ignores incomplete, blocked or mismatched provider pages and unsupported searches',async()=>{
  for(const change of [{challenge:true},{total:3},{completed:false},{nonstop:false},{party:'2 adults · Economy'},{party:'1 adult · Business'}])
    assert.equal(cardFromPublicDirectFares(query,response([first],change)),undefined);
  for(const change of [{returnDate:'2027-02-20'},{nonstop:false},{date:'2027-02-30'},{to:'LHR'},{cabin:9},{adults:0},{from:'LHR&foo'}])
    assert.equal(await lookupPublicDirectFares({...query,...change},{}),undefined);
});
