import assert from 'node:assert/strict';
import type {GoogleNoteRoute} from '../src/data/noteMap';
import {drivingRouteStory} from '../src/data/maps/drivingRouteStory';
import palm from '../src/data/maps/illustratedRoutes/palm-mosque.json';
import kyoto from '../src/data/maps/illustratedRoutes/umeda-kyoto.json';

const japan:GoogleNoteRoute={from:{label:'大阪梅田站'},to:{label:'京都站'},mode:'driving'};
const coast:GoogleNoteRoute={from:{label:'Dukes The Palm, a Royal Hideaway Hotel, Dubai'},to:{label:'Sheikh Zayed Grand Mosque, Abu Dhabi'},mode:'driving'};
const description='驾车大致路线：酒店出发 → 沿棕榈岛主路离岛 → 上 **E11 公路**往 Abu Dhabi 方向 → 按导航前往大清真寺。';
const coastline=drivingRouteStory(coast,description);
assert.equal(coastline.absorbed,true);
assert.deepEqual(coastline.story.stages.map(p=>p.markdown),palm.input.authoredRouteSteps);
const japanSummary=drivingRouteStory(japan,'驾车路线：大阪梅田站出发 → 驶向京都 → 按导航前往京都站。');
assert.equal(japanSummary.story.scene,'umeda-kyoto');
assert.equal(japanSummary.absorbed,false,'Keep original text when the map adds researched steps');
const drivingPlan='驾车路线：阪急大阪梅田站出发 → 驶入 **第二京阪道路** → 沿油小路通驶向京都站 → 抵达京都站。';
assert.equal(drivingRouteStory(japan,drivingPlan).absorbed,true);
for(const [manifest,example] of [[palm,coastline.story],[kyoto,japanSummary.story]] as const) {
  const canonical='驾车路线：'+manifest.derived.stages.map(stage=>stage.markdown).join(' → ');
  assert.equal(drivingRouteStory(manifest===palm?coast:japan,canonical).story.scene,manifest.scene);
  const geometry=manifest.fetched.geometry;
  assert.ok(geometry.pointCount>500);
  assert.equal(geometry.coordinates.length,geometry.pointCount);
  assert.equal(example.path.length,geometry.pointCount);
  assert.equal(example.stages.length,4);
  assert.deepEqual(example.stages.map(s=>s.stopIndex),[0,undefined,undefined,1]);
  for(const [i,stage] of manifest.derived.stages.entries()) {
    const actual=example.path[stage.geometryVertex];
    assert.ok(Math.abs(actual.x-stage.anchor.x)<1e-9 && Math.abs(actual.y-stage.anchor.y)<1e-9);
    assert.deepEqual(example.stages[i].anchor,stage.anchor);
    for(const source of stage.sourceIds)assert.ok(manifest.sources.some(s=>s.id===source));
  }
  assert.ok(example.path.every(p=>p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1));
}

for(const text of ['驾车路线：大阪梅田站出发 → 经奈良公园 → 京都站。','驾车路线：大阪梅田站出发 → 经 E1 名神高速 → 京都站。','驾车路线：大阪梅田站出发 → 避开第二京阪道路 → 京都站。'])
  assert.equal(drivingRouteStory(japan,text).story.scene,'schematic');
assert.equal(drivingRouteStory({...japan,from:japan.to!,to:japan.from}).story.scene,'schematic');
assert.equal(drivingRouteStory({...japan,from:{...japan.from,lat:20,lon:120}}).story.scene,'schematic');
const via={label:'中间车站'};
const multi={...japan,stops:[japan.from,via,japan.to!]};
const custom=drivingRouteStory(multi,'驾车路线：从大阪出发 → 沿河岸公路北行 → 前往京都。');
assert.equal(custom.story.scene,'schematic');
assert.equal(custom.absorbed,true);
assert.deepEqual(custom.story.stages.map(x=>x.markdown),['从大阪出发','沿河岸公路北行','前往京都。']);
assert.deepEqual(custom.story.unplacedStops,[{label:via.label,stopIndex:1}]);
assert.deepEqual(drivingRouteStory(multi).story.stages.map(x=>x.stopIndex),[0,1,2]);
console.log('Illustrated routes register source geometry to artwork, preserve source instructions, and use real itinerary stops.');
