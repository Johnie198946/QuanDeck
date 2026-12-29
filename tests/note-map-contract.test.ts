import assert from 'node:assert/strict';
import {routeLegs, routeStops, type GoogleNoteRoute} from '../src/data/noteMap';
import {combinedMap} from '../src/data/maps/replyMapLayers';
import {mapRequest} from '../src/data/maps/documentMapRoutes';
import {visitMapUrl} from '../src/data/maps/readingPlace';
import type {VisitLocation} from '../src/data/tripAtlas';

const ref:VisitLocation={scope:'site',label:'公共展馆',source:'https://example.org/hall',system:'WGS84',xy:[120.2,23.4]};
const marker=new URL(visitMapUrl(ref,'中国·台湾'));
assert.equal(marker.searchParams.get('position'),'120.2,23.4');
assert.equal(marker.searchParams.get('coordinate'),'wgs84');
const overseas=new URL(visitMapUrl({...ref,xy:[12.1,41.2]},'意大利·罗马'));
assert.equal(overseas.searchParams.get('query'),'41.2,12.1');
assert.equal(overseas.hostname,'www.google.com');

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
