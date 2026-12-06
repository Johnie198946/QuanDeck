import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlightBooking } from './app/flight-booking.mjs';

const query = { from:'HKG',to:'DXB',date:'2027-01-15',returnDate:'2027-01-22',adults:2,cabin:3 };
const flight = { price:3180,total_duration:545,departure_token:'departure',booking_token:'booking',
  flights:[{airline:'Fixture Air',flight_number:'XX 31',departure_airport:{id:'HKG',time:'2027-01-15 23:30'},
    arrival_airport:{id:'DXB',time:'2027-01-16 04:35'}}] };
const url = 'https://www.google.com/travel/clk/f';

test('search keeps the full local timestamps and forwards selection tokens without mixing stages', async () => {
  const calls = [];
  const service = createFlightBooking({getKey:()=> 'test-key',fetcher:async raw=>{
    calls.push(new URL(raw).searchParams);
    return {ok:true,json:async()=>({best_flights:[flight],other_flights:[flight,{...flight,price:null}]})};
  }});
  await assert.rejects(service.search({...query,date:'2027-02-30'}), /机场/);
  assert.equal(calls.length,0);
  const [out] = await service.search(query);
  assert.equal(out.departureToken,'departure');
  assert.equal(out.arrival,'2027-01-16 04:35');
  assert.deepEqual(out.segments.map(s=>[s.from,s.to]),[['HKG','DXB']]);
  assert.equal(calls[0].get('travel_class'),'3');
  assert.equal(calls[0].get('adults'),'2');
  assert.equal((await service.search({...query,departureToken:out.departureToken})).length,1);
  assert.equal(calls[1].get('departure_token'),'departure');
  assert.equal(calls[1].get('booking_token'),null);
});

test('quotes use the selected flight and permit handoff only for returned validated fares', async () => {
  const opened = [];
  const service = createFlightBooking({getKey:()=> 'test-key',open:async x=>opened.push(x),fetcher:async raw=>{
    const params = new URL(raw).searchParams;
    assert.equal(params.get('booking_token'),'booking');
    assert.equal(params.get('no_cache'),'true');
    return {ok:true,json:async()=>({baggage_prices:{together:['1 carry-on']},booking_options:[
      {together:{book_with:'Fixture Air',price:3500,local_prices:[{currency:'HKD'}],booking_request:{url,post_data:'u=synthetic%3D'}}},
      {together:{book_with:'Invalid',price:3300,booking_request:{url:'http://example.test/checkout'}}},
      {together:{book_with:'Unsupported POST',price:3250,booking_request:{url:'https://example.test/checkout',post_data:'u=secret'}}},
      {departing:{book_with:'Separate ticket',price:123}},
    ]})};
  }});
  const fares = await service.fares({...query,bookingToken:'booking'});
  assert.equal(fares.length,3);
  assert.deepEqual(fares[0].billingCurrencies,['HKD']);
  assert.deepEqual(fares[0].baggage,['1 carry-on']);
  assert.equal(fares[1].canBook,false);
  assert.equal(fares[2].canBook,false);
  await assert.rejects(service.proceed(fares[1].id),/失效/);
  await assert.rejects(service.proceed('arbitrary'),/失效/);
  await service.proceed(fares[0].id);
  assert.deepEqual(opened.map(({url,post})=>({url,post})),[{url,post:'u=synthetic%3D'}]);
});

test('missing credentials and failed requests never produce example prices', async () => {
  const without = createFlightBooking({getKey:()=>undefined});
  await assert.rejects(without.search(query),/未配置/);
  const broken = createFlightBooking({getKey:()=> 'test-key',fetcher:async()=>{ throw new Error('private context'); }});
  await assert.rejects(broken.search(query),error=>/暂时不可用/.test(error.message) && !error.message.includes('private context'));
});
