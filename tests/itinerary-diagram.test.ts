import assert from 'node:assert/strict';
import { matchesPalmMarinaItinerary, renderItineraryDiagram } from '../src/components/runtime/itineraryDiagram';
import type { PhotoRouteFolio } from '../src/components/runtime/photoRouteFolio';

const gulf: PhotoRouteFolio = {
  subject: '拍照路线', title: 'Palm Jumeirah', note: '按游玩顺序排列', optionalLabel: 'Optional', optional: ['A & B'],
  routes: [
    { key: 'A', title: 'The Palm', stops: ['The View at the Palm','Palm West Beach','seaside dinner'] },
    { key: 'B', title: 'Marina', stops: ['Dubai Marina','JBR Beach','Bluewaters'] },
  ],
};
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
const svg=renderItineraryDiagram(gulf,{coast:png});
assert.ok(matchesPalmMarinaItinerary(gulf));
assert.equal((svg.match(/<image /g) || []).length,1);
assert.ok(svg.includes('photo-itinerary-v1') && svg.includes('quandeck-photo-itinerary'));
assert.ok(svg.includes('Venue') && svg.includes('TBD') && svg.includes('A &amp; B'));
assert.equal(renderItineraryDiagram(gulf,{coast:png}),svg);

const generic={...gulf,title:'<Lake & Town>',routes:[
  {key:'A',title:'Village',stops:['Pier','Viewpoint','Lake','A very long name at a fourth destination','Pier']},
  {key:'B',title:'Forest',stops:['River','<North>']},
]};
assert.equal(matchesPalmMarinaItinerary(generic),false);
assert.equal(matchesPalmMarinaItinerary({...gulf,routes:[gulf.routes[0],{...gulf.routes[1],stops:['Dubai Marina','JBR Hotel','Bluewaters']}]}),false);
const ribbon=renderItineraryDiagram(generic,{coast:png,A:'https://example.com/script',B:png});
assert.ok(ribbon.includes('&lt;Lake &amp; Town&gt;') && ribbon.includes('&lt;North&gt;'));
assert.ok(!ribbon.includes('example.com') && !ribbon.includes('Venue TBD'));
assert.equal((ribbon.match(/<image /g) || []).length,1);
assert.equal((ribbon.match(/r="15"/g) || []).length,7);
assert.equal((ribbon.match(/data-place-icon=/g)||[]).length,7);
assert.equal((svg.match(/data-place-icon=/g)||[]).length,6);
assert.match(ribbon,/data-place-icon="ferry"/);
assert.match(ribbon,/data-place-icon="camera"/);
assert.match(ribbon,/data-place-icon="coast"/);
console.log('Illustrated itinerary: scoped landmark registration, ordered generic routes, embedded images and source escaping passed.');
