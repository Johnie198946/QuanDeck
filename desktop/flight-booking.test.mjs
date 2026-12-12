import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlightBooking, lookupFlightReferences, createDirectFareLookup, priceNoteFlights } from './app/flight-booking.mjs';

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
  const [out] = await service.search({...query,nonstop:true});
  assert.equal(calls[0].get('stops'),'1');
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
      {together:{book_with:'Route search',price:3100,booking_request:{url:'https://www.google.com/travel/flights?q=AAA+BBB'}}},
      {departing:{book_with:'Separate ticket',price:123}},
    ]})};
  }});
  const fares = await service.fares({...query,bookingToken:'booking'});
  assert.equal(fares.length,4);
  assert.equal(fares[3].canBook,false);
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

test('preserves a carrier logo supplied only on a flight leg', async () => {
  const logo='https://www.gstatic.com/flights/airline_logos/70px/KE.png';
  const leg={...flight.flights[0],airline:'Korean Air',airline_logo:logo};
  const service=createFlightBooking({getKey:()=> 'test-key',fetcher:async()=>({
    ok:true,json:async()=>({best_flights:[{...flight,flights:[leg]}]})
  })});
  const [offer]=await service.search(query);
  assert.equal(offer.airlineLogo,undefined);
  assert.equal(offer.segments[0].airlineLogo,logo);
});

test('unkeyed public lookup accepts only a matching sourced flight from the requested Agent session', async () => {
  const criteria = {...query, nonstop:true};
  const source = 'https://www.example.com/flights';
  const candidate = {airline:'Fixture Air',departure:'10:20',stops:0,sourceUrl:source};
  const card = {kind:'flights', ...query, offers:[
    {...candidate,stops:1}, {...candidate,sourceUrl:'http://localhost/internal'},
    {airline:'Route minimum only',price:50,sourceUrl:source}, candidate,
  ]};
  let searched = true, returned = card;
  const dependencies = {
    connection:{connectionId:'test',tool:'codex'}, flightSearchLinks:()=>({google:source}),
    noteTravelCardInstructions:()=>'flight cards', readAgentTravelReply:()=>({travelCards:[returned]}),
    async assist(request) {
      assert.equal(request.kind,'flight-lookup');
      assert.deepEqual(request.noteLinks,[source]);
      assert.equal(request.noteThread,undefined);
      return {...request,sourceSessionId:'isolated',contextPolicy:'new-isolated-session',toolPolicy:'native-web-search',
        webLookupCompleted:searched,output:{answer:'source result'}};
    },
  };
  const result = await lookupFlightReferences(criteria, dependencies);
  assert.deepEqual(result.card.offers,[candidate]);
  assert.equal(result.card.directOnly,true);
  searched = false;
  assert.equal((await lookupFlightReferences(criteria, dependencies)).card,undefined);
  searched = true;
  for (const patch of [{from:'NRT'},{date:'2027-01-16'},{returnDate:undefined},{adults:1},{cabin:2}]) {
    returned = {...card,...patch};
    assert.equal((await lookupFlightReferences(criteria, dependencies)).card,undefined);
  }
  assert.equal((await lookupFlightReferences(criteria, {...dependencies,connection:undefined})).card,undefined);
  await assert.rejects(lookupFlightReferences({...criteria,from:'unvalidated'}, dependencies), /机场/);
  await assert.rejects(lookupFlightReferences(criteria, {...dependencies,assist:async()=>({output:{answer:'wrong run'}})}), /有效回执/);
});

test('direct lookup keeps all distinct flights and associates competing quotes only with the matching row', async () => {
  const query={from:'NRT',to:'ICN',date:'2028-04-01',nonstop:true};
  const stamp={kind:'flights',from:'NRT',to:'ICN',date:query.date,adults:1,cabin:1,directOnly:true};
  const row={airline:'Test Air',flightNumber:'XX101',departure:'09:00',arrival:'11:00',stops:0,price:150,currency:'AED'};
  const later={...row,flightNumber:'XX103',departure:'13:00',arrival:'15:00',price:190};
  const one='https://one.example.com/day',two='https://two.example.com/day';
  const first={...stamp,sourceUrl:one,offers:[later,row]};
  const second={...stamp,sourceUrl:two,offers:[{...row,price:135},{...later,price:195},{...row,stops:1,price:10}]};
  let calls=0;
  const lookup=createDirectFareLookup([async()=>{calls++;return first;},async()=>second,
    async()=>({...first,date:'2028-04-02'}),async()=>{throw Error('unavailable');}]);
  const [a,b]=await Promise.all([lookup(query),lookup({...query})]);
  assert.equal(calls,1);assert.deepEqual(a,b);assert.ok(a.checkedAt);
  assert.deepEqual(a.offers.map(r=>[r.flightNumber,r.price,r.sourceUrl,r.otherQuotes[0].price,r.otherQuotes[0].sourceUrl]),
    [['XX101',135,two,150,one],['XX103',190,one,195,two]]);
  const saved=await priceNoteFlights([{...stamp,offers:[{...row,price:undefined}]}],lookup);
  assert.equal(saved[0].offers.length,2);
  assert.deepEqual(await priceNoteFlights([first],async()=>undefined),[first]);
  assert.equal(await lookup({...query,returnDate:'2028-04-03'}),undefined);
  assert.equal(await lookup({...query,nonstop:false}),undefined);
  assert.deepEqual((await lookupFlightReferences(query,{directFares:lookup})).card.offers,a.offers);
});

test('the Agent fallback combines dated one-way cards and discards schedule-only offers', async () => {
  const query={from:'NRT',to:'ICN',date:'2028-04-01',adults:1,cabin:1,nonstop:true};
  const card={kind:'flights',...query,sourceUrl:'https://example.com/dated'};
  const first={airline:'Test Air',flightNumber:'XX101',departure:'09:00',stops:0,price:135,currency:'AED'};
  const second={...first,flightNumber:'XX103',departure:'13:00'};
  const deps={connection:{tool:'codex',connectionId:'flight-test'},flightSearchLinks:()=>({google:card.sourceUrl}),noteTravelCardInstructions:()=>'',
    assist:async r=>({...r,sourceSessionId:'lookup',contextPolicy:'new-isolated-session',toolPolicy:'native-web-search',webLookupCompleted:true,output:{answer:'ok'}}),
    readAgentTravelReply:()=>({travelCards:[{...card,offers:[first]},{...card,offers:[second,{...second,flightNumber:'XX109',price:undefined}]}]})};
  const result=await lookupFlightReferences(query,deps);
  assert.deepEqual(result.card.offers.map(o=>o.flightNumber),['XX101','XX103']);
});
