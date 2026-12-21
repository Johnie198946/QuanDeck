import assert from 'node:assert/strict';
import test from 'node:test';
import { lookupFlightReferences } from './app/flight-booking.mjs';

const query = {from:'HKG', to:'KIX', date:'2027-02-04'};
const reply = '已查到当天的班次，价格还需要确认。';
const candidate = {airline:'Fixture Air', flightNumber:'XX 31', departure:'09:10', arrival:'13:20', stops:0};
const source = 'https://example.org/flights';

test('public list references remain display-only, including alternatives without an exact party total',async()=>{
  const referenceFare={price:32100,currency:'JPY',sourceUrl:source,priceBasis:'每人单程'};
  const from=offers=>lookupFlightReferences(query,fixture([{kind:'flights',...query,offers}]));
  const result=await from([candidate,{...candidate,referenceFare}]);
  assert.deepEqual(result.card.offers[0].referenceFare,referenceFare);
  assert.equal(result.card.offers[0].price,undefined);
  const confirmed=await from([{...candidate,referenceFare},{...candidate,price:41000,currency:'JPY',sourceUrl:source}]);
  assert.equal(confirmed.card.offers[0].price,41000);
  assert.equal(confirmed.card.offers[0].referenceFare,undefined);
  const invalid=await from([{...candidate,referenceFare:{...referenceFare,sourceUrl:'https://localhost/private'}}]);
  assert.equal(invalid.card.offers[0].referenceFare,undefined);
});

function fixture(cards, tool = 'codex') {
  const requests = [];
  return {
    requests,
    connection:{connectionId:'test', tool},
    flightCardSchema:'flights: fixture',
    readAgentTravelReply:answer=>({reply:answer, travelCards:cards}),
    receiptFlightResults:()=>undefined,
    async assist(request) {
      requests.push(request);
      return {
        ...request, sourceSessionId:'isolated', contextPolicy:'new-isolated-session',
        toolPolicy:tool === 'dsh' ? 'isolated-no-tool-plugins' : 'native-web-search',
        webLookupCompleted:false, output:{answer:reply},
      };
    },
  };
}

test('one-way direct search sends the query only to the Agent and preserves an unpriced timetable and prose', async () => {
  const checkedAt = '2026-12-14T10:15:00Z';
  const deps = fixture([{kind:'flights', ...query, from:'香港 (HKG)', checkedAt, sourceUrl:source, offers:[candidate]}]);
  const result = await lookupFlightReferences({...query,nonstop:true}, deps);
  assert.equal(deps.requests.length,1);
  const [request] = deps.requests;
  assert.equal(request.kind,'flight-lookup');
  assert.equal(request.noteLinks,undefined);
  assert.equal(request.noteThread,undefined);
  assert.match(request.prompt,/2027-02-04 从 HKG 到 KIX 的航班，单程，1 位成人，经济舱，仅直飞/);
  assert.match(request.prompt,/quandeck-travel/);
  assert.match(request.prompt,/先展示卡片，再展示正文/);
  assert.doesNotMatch(request.prompt,/Google Flights|KAYAK|https?:/);
  assert.deepEqual(result.card.offers,[{...candidate,sourceUrl:source}]);
  assert.equal(result.card.directOnly,true);
  assert.equal(result.card.checkedAt,checkedAt);
  assert.equal(result.message,reply);
});

test('round trips pass all preferences and preserve the actual reply even without structured offers', async () => {
  for (const tool of ['codex','claude','dsh']) {
    const deps = fixture(undefined,tool);
    const result = await lookupFlightReferences({...query,returnDate:'2027-02-15',adults:2,cabin:3},deps);
    assert.deepEqual(result,{message:reply});
    assert.match(deps.requests[0].prompt,/往返，2027-02-15 从 KIX 返回 HKG，2 位成人，商务舱，经停不限/);
  }
});

test('extracts a returned table when the Agent omitted the optional card', async () => {
  const deps = fixture();
  deps.receiptFlightResults = input => {
    assert.equal(input.body,reply);
    return {...query,offers:[candidate]};
  };
  const result = await lookupFlightReferences(query,deps);
  assert.equal(result.card.offers[0].flightNumber,candidate.flightNumber);
  assert.equal(result.message,reply);
});

test('travel cards isolate mismatched flights and prevent private sources from becoming quote links', async () => {
  const base = {kind:'flights', ...query, adults:1, cabin:1, offers:[candidate]};
  for (const patch of [{from:'NRT'},{to:'SFO'},{date:'2027-01-16'},{returnDate:'2027-02-15'},{adults:2},{cabin:2}]) {
    const result = await lookupFlightReferences(query,fixture([{...base,...patch}]));
    assert.deepEqual(result,{message:reply});
  }
  const invalid = {price:100,currency:'USD',sourceUrl:'https://localhost/private',additionalPrice:'约 CNY 700'};
  const result = await lookupFlightReferences({...query, nonstop:true},fixture([{...base, offers:[
    {...candidate,stops:1}, {...candidate,departure:'2027-02-05T09:10'},
    {...candidate,segments:[{from:'HKG',to:'NRT',departure:'2027-02-04T09:10'}]},
    {...candidate,...invalid,otherQuotes:[invalid]},
  ]}]));
  assert.equal(result.card.offers.length,1);
  const [row] = result.card.offers;
  assert.equal(row.price,undefined);
  assert.equal(row.sourceUrl,undefined);
  assert.equal(row.additionalPrice,undefined);
  assert.equal(row.otherQuotes.length,0);
});

test('combines competing Agent quotes only for matching flights', async () => {
  const base = {kind:'flights', ...query, sourceUrl:source};
  const first = {...candidate,price:150,currency:'HKD'};
  const second = {...first,price:135,sourceUrl:'https://other.example.org/flights'};
  const later = {...first,flightNumber:'XX 35',departure:'12:35'};
  const result = await lookupFlightReferences(query,fixture([
    {...base,offers:[first,later]}, {...base,offers:[second]},
  ]));
  assert.equal(result.card.offers.length,2);
  const [row] = result.card.offers;
  assert.equal(row.price,135);
  assert.equal(row.otherQuotes[0].price,150);
  assert.equal(row.otherQuotes[0].sourceUrl,source);
});

test('requires valid conditions, a connected Agent and matching receipt identity', async () => {
  const deps = fixture();
  for (const patch of [{from:'invalid'},{date:'2027-02-30'},{adults:0},{cabin:5},{nonstop:1}]) {
    await assert.rejects(lookupFlightReferences({...query,...patch},deps), /请检查/);
  }
  assert.equal(deps.requests.length,0);
  await assert.rejects(lookupFlightReferences(query,{...deps,connection:undefined}),/连接/);
  await assert.rejects(lookupFlightReferences(query,{...deps,assist:async()=>({output:{answer:'wrong run'}})}), /有效回执/);
});
