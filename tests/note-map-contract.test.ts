import assert from 'node:assert/strict';
import {routeLegs, routeStops, type GoogleNoteRoute} from '../src/data/noteMap';
import {combinedMap} from '../src/data/maps/replyMapLayers';
import {mapRequest} from '../src/data/maps/documentMapRoutes';

const stops = ['车站', '博物馆', '码头'].map(label => ({label}));
const route:GoogleNoteRoute = {from:stops[0],to:stops[2],mode:'transit',stops};
const adjacent = [{from:0,to:1,mode:'transit'},{from:1,to:2,mode:'transit'}];
assert.deepEqual(routeLegs(route), adjacent);
assert.deepEqual(JSON.parse(mapRequest(route)).legs, adjacent);
assert.deepEqual(combinedMap(undefined, [], [route])?.legs, adjacent);
assert.deepEqual(routeStops({...route, stops:[]}), [stops[0],stops[2]]);
assert.deepEqual(routeLegs({...route, to:undefined}), []);
assert.deepEqual(JSON.parse(mapRequest({...route, legs:[]})).legs, []);
const sparse = {...route, legs:[{from:2,to:0,mode:'walking' as const}]};
assert.deepEqual(routeLegs(sparse), sparse.legs);
