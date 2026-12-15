import assert from 'node:assert/strict';
import {combinedMap} from '../src/data/maps/replyMapLayers';
import {readPlaceCheck,placeCheckKey,combinePlaceCheck,mapGeometry,validMapPins,mergeMap} from '../src/data/noteTravelSnapshots';

const name='Sample Inn';
const fact={kind:'hours',title:'Sample Inn',text:'入住时间为下午三点。',url:'https://example.org/inn'};
const read=(facts:unknown[])=>readPlaceCheck(name,JSON.stringify({name,facts}));
assert.deepEqual(readPlaceCheck(name,'\x60\x60\x60json\n'+JSON.stringify({name,facts:[fact]})+'\n\x60\x60\x60')?.facts,[fact]);
assert.deepEqual(read([fact,fact,{...fact,kind:'access'},{...fact,kind:'unknown'}])?.facts,[fact]);
assert.equal(readPlaceCheck(name,'没有来源'),undefined);
assert.equal(readPlaceCheck(name,JSON.stringify({name:'Another Inn',facts:[fact]})),undefined);
for(const url of ['https://bing.com/search?q=inn','http://example.org/inn','https://a:b@example.org',
  'javascript:alert(1)','https://127.0.0.1/','https://localhost/','https://host.internal/',
  'https://example.org/?token=wrong','https://example.org/?key=bad']) {
  assert.equal(read([{...fact,url}]),undefined,url);
}
const original=combinePlaceCheck(undefined,read([fact]));
assert.equal(original.status,'ready');
assert.equal(combinePlaceCheck(undefined,read([])).status,'empty');
assert.equal(combinePlaceCheck(undefined,undefined).status,'failed');
assert.deepEqual(combinePlaceCheck(original,undefined).facts,[fact]);
assert.deepEqual(combinePlaceCheck(original,read([])).facts,[fact]);
assert.notEqual(placeCheckKey({label:name,address:'North'}),placeCheckKey({label:name,address:'South'}));
assert.equal(placeCheckKey({label:name}),placeCheckKey({label:name,photoUrl:'different'}));

const trip={from:{label:'Pier'},to:{label:'Gate'},mode:'walking' as const};
assert.deepEqual(combinedMap(trip,[{label:name}],[trip]),combinedMap(undefined,[{label:name}],[trip]));

const pins=validMapPins([[130,40],null,[NaN,3],[400,120],[12,33]],4);
assert.deepEqual(pins,{0:{lon:130,lat:40}});
const path=[[130,40],[130.1,40.1],[130.2,40.3]];
const journeys=mapGeometry([{routes:[{polyline:{geoJsonLinestring:{coordinates:path}},duration:'600s'}],issue:'session-token'}]);
assert.deepEqual(journeys[0].routes[0].legs?.[0].steps?.[0].polyline?.geoJsonLinestring?.coordinates,path);
assert.ok(!JSON.stringify(journeys).includes('session-token'));
assert.deepEqual(mergeMap({pins,journeys},{pins:{},journeys:[{routes:[]}]}),{pins,journeys});
assert.deepEqual(mapGeometry([{routes:[{polyline:{geoJsonLinestring:{coordinates:[[1,2],[3,999]]}}}]}])[0].routes,[]);
console.log('Saved note checks retain prior evidence and only the geometry needed for offline map previews.');
