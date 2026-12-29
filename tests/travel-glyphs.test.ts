import assert from 'node:assert/strict';
import symbols from '../desktop/app/travel-symbols.json';
import {travelIcons,itemIcon,modeIcon,journeyIcon,legIcon} from '../src/data/maps/transportShapes';
import {stayAccessMode} from '../src/data/maps/confirmedRoute';
import {cardPlaceIcon} from '../src/data/maps/placeSymbol';
import {mapLineStyle} from '../desktop/app/trip-map-link.mjs';

assert.deepEqual(Object.keys(travelIcons.placeShapes).sort(),Object.keys(symbols).sort());
for(const [key,path] of Object.entries(symbols)){
  const shapes=travelIcons.placeShapes[key as keyof typeof symbols];
  assert.equal(shapes[0].attrs.d,path,key);
}
assert.deepEqual(Object.keys(travelIcons.transportShapes).sort(),Object.keys(modeIcon).sort());
for(const [mode,shapes] of Object.entries(travelIcons.transportShapes)){
  assert.ok(shapes.some(({tag,attrs})=>tag==='path'&&String(attrs.d).length>8),mode);
}
const modes={train:'rail',tram:'rail',subway:'rail',walking:'walking',bus:'bus',driving:'driving',
  ferry:'ferry',cycling:'cycling',motorcycle:'motorcycle',transit:'transit'} as const;
for(const vehicle of Object.keys(modes) as (keyof typeof modes)[]){
  assert.ok(travelIcons.labels[vehicle]);
  assert.equal(travelIcons.modeFor(vehicle),modes[vehicle]);
}
assert.equal(travelIcons.modeFor('constructor' as 'train'),'transit');
assert.equal(legIcon('transit','INTERCITY_BUS'),modeIcon.bus);
assert.equal(legIcon('transit','HEAVY_RAIL'),modeIcon.rail);
assert.equal(legIcon('transit','FERRY'),modeIcon.ferry);
assert.equal(legIcon('transit'),modeIcon.transit);
assert.equal(stayAccessMode('距地铁站步行 8 分钟'),'walking');
assert.equal(stayAccessMode('搭乘接驳车'),'bus');
assert.equal(stayAccessMode('车站边打车'),'taxi');
assert.equal(stayAccessMode('先乘地铁后步行'),'transit');
assert.equal(stayAccessMode('渡月桥南侧'),'transit');
assert.equal(stayAccessMode('乘坐渡轮'),'ferry');
assert.equal(legIcon('bicycling'),journeyIcon.bike);
assert.equal(itemIcon({category:'food',title:'河畔咖啡'}),'coffee');
assert.equal(itemIcon({title:'大阪站 → 京都站',map:{from:{label:'大阪站'},to:{label:'京都站'},mode:'driving'}}),modeIcon.driving);
assert.equal(itemIcon({category:'stay',title:'北山温泉'}),'bed');
assert.equal(itemIcon({category:'transport',title:'渡轮'}),journeyIcon.boat);
assert.equal(itemIcon({category:'transport',title:'换乘',map:{
  mode:'transit',from:{label:'车站'},legs:[{from:0,to:1,mode:'transit',style:mapLineStyle('bus')}]}}),journeyIcon.bus);
assert.equal(cardPlaceIcon('visit','月见神社'),'shrine');
assert.equal(cardPlaceIcon('food','夜间酒吧'),'bar');
assert.equal(cardPlaceIcon('stay','森林旅馆'),'bed');
assert.equal(cardPlaceIcon('schedule','客户会议'),undefined);
console.log('All bundled travel glyphs, route vehicles, calendar and itinerary card roles passed.');
