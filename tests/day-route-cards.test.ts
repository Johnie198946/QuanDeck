import assert from 'node:assert/strict';
import {scheduledDayRoute,reconcileDayRoutes} from '../src/data/maps/dayRoute';
import {itineraryDrivingSections} from '../src/data/maps/itineraryDrivingCards';
import {tripItemMap} from '../src/data/maps/tripMapData';
import type {TripDay,TripItem} from '../src/data/tripPlan';

const palace={label:'Qasr Al Watan 总统府',lat:24.46,lon:54.30};
const hotel={label:'Dukes The Palm Hotel',lat:25.11,lon:55.14};
const mosque={label:'Sheikh Zayed Grand Mosque',lat:24.41,lon:54.47};
const place=(id:string,p:typeof hotel):TripItem=>({id,title:p.label,body:'',images:[],place:p});
const routeItem:TripItem={id:'drive',title:'酒店 → 大清真寺',body:'',images:[],map:{
  from:hotel,to:mosque,mode:'driving',stops:[palace,hotel,mosque],legs:[{from:1,to:2,mode:'driving'}]}};
const drive=itineraryDrivingSections('',tripItemMap(routeItem))[0].drive!;
assert.deepEqual(drive.route.stops,[hotel,mosque]);
const day:TripDay={id:'d2',title:'',items:[place('palace',palace),routeItem]};
const scheduled=scheduledDayRoute(day)!;
assert.deepEqual(scheduled.route.stops.map(s=>s.label),[palace.label,hotel.label,mosque.label]);
assert.deepEqual(scheduled.route.legs.map(l=>l.mode),['transit','driving']);
assert.equal(scheduledDayRoute({...day,items:[routeItem]}),undefined);
const ready={...scheduled,status:'ready' as const};
assert.equal(reconcileDayRoutes([day],[{...day,routeCard:ready}])[0].routeCard,ready);
const reversed=reconcileDayRoutes([{...day,items:[...day.items].reverse()}],[{...day,routeCard:ready}])[0].routeCard!;
assert.equal(reversed,undefined);
assert.equal(reconcileDayRoutes([day],[])[0].routeCard,undefined);
assert.equal(reconcileDayRoutes([{...day,items:[]}],[{...day,routeCard:ready}])[0].routeCard,undefined);
const repeated=scheduledDayRoute({...day,items:[place('a',hotel),place('b',mosque),place('c',hotel)]})!;
assert.deepEqual(repeated.route.stops.map(s=>s.label),[hotel.label,mosque.label,hotel.label]);
assert.equal(new Set(repeated.route.stops.map(s=>s.id)).size,3);
console.log('day route cards: schedule, reorder, remove, closed loop and card-only scope passed');
