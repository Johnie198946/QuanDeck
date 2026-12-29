import assert from 'node:assert/strict';
import { readJourneyPlans, readPublishedPlan } from '../src/data/noteTimetable';
import { readTravelRoute } from '../src/data/travelRoute';

const route={version:1,stops:[{id:'a',label:'京都站',kind:'station'},{id:'b',label:'贵船口',kind:'station'}]};
const ride={line:'列车',board:'出町柳',alight:'贵船口',departure:'2026-12-04T23:50:00+09:00',
  arrival:'2026-12-05T00:20:00+09:00',source:'https://example.org/timetable'};
function leg(timetable:unknown) {
  return readTravelRoute({...route,legs:[{from:'a',to:'b',timetable}]}).legs[0];
}
assert.equal(leg(undefined).timetable,undefined);
assert.equal(leg([{...ride,source:'file:///test'}]).timetable,undefined);
assert.equal(leg([{...ride,departure:'2026-02-30T08:00:00+09:00'}]).timetable,undefined);
assert.equal(leg([ride,ride]).timetable,undefined);
const published=readPublishedPlan(leg([ride]).timetable!);
assert.deepEqual([published.rides[0].start?.date,published.rides[0].end?.date],['2026-12-04','2026-12-05']);
const transitDetails={stopDetails:{departureTime:'2026-12-04T15:01:00Z',departureStop:{name:'A'},arrivalStop:{name:'B'}},
  localizedValues:{departureTime:{timeZone:'Asia/Tokyo'}},transitLine:{name:'Express',color:'red',vehicle:{type:'INTERCITY_BUS'}}};
const plans=readJourneyPlans({routes:[{duration:'6000s'},{routeLabels:['DEFAULT_ROUTE'],duration:'1200s',
  legs:[{steps:[{travelMode:'WALK',staticDuration:'0s'},{travelMode:'TRANSIT',transitDetails}]}]}]});
assert.equal(plans[0].duration,20);
assert.equal(plans[0].walking,0);
assert.equal(plans[0].rides[0].vehicle,'INTERCITY_BUS');
assert.equal(plans[0].rides[0].start?.date,'2026-12-05');
assert.equal(plans[0].rides[0].start?.clock,'00:01');
assert.equal(plans[0].rides[0].end,undefined);
assert.equal(plans[0].rides[0].color,undefined);
assert.equal(readJourneyPlans({routes:[]}).length,0);
console.log('note timetable verified');
