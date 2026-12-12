import test from 'node:test';
import assert from 'node:assert/strict';
import { googleDirectFareCard, lookupGoogleDirectFares } from './app/google-direct-fares.mjs';

const query = {from:'LAX', to:'NRT', date:'2026-12-14', nonstop:true};
const header = 'One way\n1\nEconomy\nTrack prices from Los Angeles to Tokyo departing 2026-12-14\nPrices include required taxes + fees for 1 adult.';
const text = '11:20 AM\n4:40 PM\nExample Air\n12 hr 20 min\nLAX–NRT\nNonstop\nAED 3,250';
const label = 'From 3250 UAE dirhams. Nonstop flight with Example Air. Leaves Los Angeles at 11:20 AM on Monday, December 14 and arrives at Tokyo Narita at 4:40 PM on Tuesday, December 15. Total duration 12 hr 20 min. Select flight';
const item = {text,label,number:'XX 125'};

test('quotes the specific nonstop itinerary, flight number, fare basis and next-day arrival', () => {
  const cheaper = {text:text.replace('3,250','2,110').replace('11:20','9:15'),label:label.replace('3250','2110').replace('11:20','9:15'),number:'XX 101'};
  const card = googleDirectFareCard(query,{header,items:[item,cheaper]});
  assert.equal(card.offers.length,2);
  assert.deepEqual(card.offers.map(row => [row.flightNumber,row.departure,row.arrival,row.arrivalDayOffset,row.durationMinutes,row.currency,row.price]),
    [['XX125','11:20','16:40',1,740,'AED',3250],['XX101','09:15','16:40',1,740,'AED',2110]]);
  assert.equal(card.offers[0].stops,0);
  assert.equal(card.offers[0].airline,'Example Air');
  assert.match(card.offers[0].priceBasis,/含税/);
  assert.equal(new URL(card.offers[0].sourceUrl).searchParams.get('q'),'Nonstop one-way flights from LAX to NRT on December 14 2026');
});

test('ignores different airports, dates, currency, connections and prices from other rows', () => {
  const wrong = [{...item,text:text.replace('NRT','HND')},{...item,label:label.replace('December 14','December 15')},
    {...item,label:label.replace('Nonstop flight','Connecting flight')},{...item,text:text.replace('3,250','3,254')},
    {...item,text:text.replace('AED','USD')}];
  assert.equal(googleDirectFareCard(query,{header,items:wrong}),undefined);
  for (const changed of [['2026-12-14','2027-12-14'],['1 adult','2 adults'],['One way','Round trip'],['Economy','Business']]) {
    assert.equal(googleDirectFareCard(query,{header:header.replace(...changed),items:[item]}),undefined);
  }
});

test('does not open a provider window for unsupported passenger, cabin, return or airport criteria', async () => {
  const dependencies = {BrowserWindow:class {},session:{fromPartition(){throw Error('unexpected window');}}};
  for(const changes of [{returnDate:'2026-12-18'},{adults:2},{cabin:3},{nonstop:false},{to:'Los Angeles'},{from:'NRT'},{date:'2026-02-30'}]){
    assert.equal(await lookupGoogleDirectFares({...query,...changes},dependencies),undefined);
  }
});
