import assert from 'node:assert/strict';
import {atlasStopForName,inferAtlasRoute,type AtlasRouteInput} from '../src/data/maps/confirmedRoute';
import {registeredItineraryPlate} from '../src/data/maps/kifuneDiagramPlate';
import {diagramInks} from '../src/data/maps/itineraryDiagramInk';
import {confirmedDrivingDiagramStory} from '../src/data/maps/confirmedItineraryDiagram';
import {layoutRouteAtlas} from '../src/data/maps/routeAtlasLayout';

const body='我从Rinnホテル 祇園花とうろ出发，先走到祇園四条，搭乘京阪本线前往出町柳，再从出町柳步行4分钟前往出町柳站搭乘叡山电铁，抵达贵船口下车走4分钟到叡電貴船口駅前，坐33号公交车，抵达贵船，步行3分钟抵达贵船神社';
const route=inferAtlasRoute('京都',body)!;
assert.equal(registeredItineraryPlate(route)?.stops.length,8);
assert.equal(registeredItineraryPlate(route)?.paths.length,7);
const inks=diagramInks(route.legs);
assert.equal(new Set(inks.map(i=>i.color)).size,4);
assert.equal(new Set(inks.map(i=>JSON.stringify([i.dash,i.double]))).size,4);
assert.ok(registeredItineraryPlate({...route,legs:route.legs.map((l,i)=>i===3?{...l,label:'睿山电铁本线'}:l)}));
assert.equal(registeredItineraryPlate({...route,legs:route.legs.map((l,i)=>i===5?{...l,label:'133号公交车'}:l)}),undefined);
assert.equal(registeredItineraryPlate({...route,stops:[...route.stops].reverse()}),undefined);
assert.equal(registeredItineraryPlate({...route,stops:[...route.stops,route.stops[0]]}),undefined);
const drive:AtlasRouteInput={title:'大阪到京都',stops:[atlasStopForName('阪急大阪梅田站','a'),atlasStopForName('京都站','b')],
  legs:[{from:'a',to:'b',mode:'driving'}]};
const registered=layoutRouteAtlas(drive).registeredPlate;
assert.ok(registered);
const road=confirmedDrivingDiagramStory(drive,registered);
assert.ok(road && road.path.length>700);
assert.ok(road.stages.some(s=>s.label.includes('第二京阪')));
assert.ok(road.stages.some(s=>s.label.includes('油小路')));
assert.equal(confirmedDrivingDiagramStory(drive,'unrelated.webp'),undefined);
console.log('Itinerary diagrams use distinct mode inks, exact corridor services and registered driving roads.');
