import assert from 'node:assert/strict';
import {matchLandscapeSeed,registerLandscapeSeed,transformedPoint} from '../src/data/maps/atlasLandscapeSeed';
import kansai from '../src/assets/route-landscapes/kansai-kyoto-gion.json';
import entry from '../src/assets/route-landscapes/kyoto-gion-kifune.json';
const seeds=[{...entry,id:'kyoto-gion-kifune'}];
const p=entry.parameters;
assert.equal(matchLandscapeSeed(p,entry.style,seeds)?.id,'kyoto-gion-kifune');
const translated={...p,geography:['Alternative label'],stops:p.stops.map(s=>({...s,name:'Localized name'}))};
assert.equal(matchLandscapeSeed(translated,entry.style,seeds)?.id,'kyoto-gion-kifune');
const withFrame=(change:Partial<typeof p.frame.viewport>)=>({...p,frame:{...p.frame,viewport:{...p.frame.viewport,...change}}});
for(const wrong of [withFrame({west:p.frame.viewport.west+.12}),withFrame({angle:0}),withFrame({sizeX:p.frame.viewport.sizeX*1.02}),
  {...p,stops:[...p.stops].reverse()},{...p,stops:p.stops.slice(1)},{...p,modes:p.modes.slice(1)},{...p,season:'winter'}])
  assert.equal(matchLandscapeSeed(wrong,entry.style,seeds),undefined);
assert.equal(matchLandscapeSeed(p,'future-style',seeds),undefined);
assert.equal(matchLandscapeSeed({...p,frame:{...p.frame,safeBox:[0,0,1,1]}},entry.style,seeds),undefined);
assert.equal(matchLandscapeSeed({},entry.style,seeds),undefined);

// Actual public rail and EX100 platforms changed the WGS84 framing of the Kansai itinerary.
const platform={...kansai.parameters,
  frame:{...kansai.parameters.frame,viewport:{"west":0.8747562738248159,"north":0.39614349505674673,"sizeX":0.003373914006348807,"sizeY":0.0018403167307357129,"angle":0.9146510127681614}},
  stops:[{"name":"大阪关西机场","anchor":[0.1400000000000013,0.4862754948750272]},{"name":"京都站","anchor":[0.8359341183230398,0.48521197828682555]},{"name":"祇园","anchor":[0.859974156098649,0.4862021624469869]},{"name":"Rinnホテル 祇園花とうろ","anchor":[0.8568264794679543,0.48450422140898497]}]
};
const plates=[{id:'kansai-kyoto-gion',...kansai}];
assert.equal(matchLandscapeSeed(platform,kansai.style,plates),undefined);
const registered=registerLandscapeSeed(platform,kansai.style,plates);
assert.equal(registered?.seed.id,'kansai-kyoto-gion');
assert.ok(registered&&registered.coverage>.88&&registered.coverage<.99);
const normalized=(a:number[],box:number[])=>[(a[0]-box[0])/box[2],(a[1]-box[1])/box[3]] as [number,number];
const start=normalized(kansai.parameters.stops[0].anchor,kansai.parameters.frame.safeBox);
const targetStart=normalized(platform.stops[0].anchor,platform.frame.safeBox);
const mapped=transformedPoint(registered!.matrix,...start);
assert.ok(Math.hypot(mapped[0]-targetStart[0],mapped[1]-targetStart[1])<1e-8);
const oldGion=normalized(kansai.parameters.stops[2].anchor,kansai.parameters.frame.safeBox);
const newGion=normalized(platform.stops[2].anchor,platform.frame.safeBox);
const oldGround=transformedPoint(registered!.matrix,...oldGion);
assert.ok(Math.hypot(oldGround[0]-newGion[0],oldGround[1]-newGion[1])>.001);
for(const other of [
  {...platform,stops:platform.stops.map((v,i)=>i===2?{...v,name:'Another station'}:v)},
  {...platform,frame:{...platform.frame,regions:['Dubai']}},
  {...platform,stops:[...platform.stops].reverse()},
  {...platform,season:'winter'},
  {...platform,frame:{...platform.frame,viewport:{...platform.frame.viewport,angle:platform.frame.viewport.angle+.03}}},
  {...platform,frame:{...platform.frame,viewport:{...platform.frame.viewport,west:platform.frame.viewport.west+.08}}}
])assert.equal(registerLandscapeSeed(other,kansai.style,plates),undefined);
