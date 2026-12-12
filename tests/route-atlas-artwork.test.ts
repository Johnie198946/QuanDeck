import assert from 'node:assert/strict';
import { layoutRouteAtlas, atlasFlightProjection } from '../src/data/maps/routeAtlasLayout';
import { routeAtlasKey } from '../src/data/maps/routeAtlasArtwork';
import { type AtlasRouteInput, type AtlasStop, type AtlasMode } from '../src/data/maps/confirmedRoute';
import { atlasPlaces } from '../src/data/maps/atlasPlaces';
import { eraseKnowledgeNote, unreferencedNoteFiles } from '../src/data/deleteKnowledgeNote';
import { emptyKnowledge, type KnowledgeNote } from '../src/data/knowledgeNotes';

function route(stops:AtlasStop[], mode:AtlasMode):AtlasRouteInput {
  return {title:'行程',stops,legs:stops.slice(1).map((stop,i)=>({from:stops[i].id,to:stop.id,mode}))};
}
const stops=(...keys:string[])=>keys.map(key=>atlasPlaces.find(p=>p.id===key)!);
const flight=route(stops('hong-kong','seoul','osaka'),'flight');
const local=route(stops('rinn-gion-hanatouro','gion-shijo','demachiyanagi-keihan','demachiyanagi-eizan',
  'kibuneguchi','eiden-kibuneguchi-bus','kibune','kifune-shrine'),'walking');
const air=layoutRouteAtlas(flight).nodes;
assert.deepEqual(air.map(p=>p.motif),['hong-kong','seoul','osaka']);
assert.ok(air[0].x<air[1].x && air[1].x<air[2].x && air[1].y<air[2].y && air[2].y<air[0].y);
assert.ok(!atlasFlightProjection(route([{id:'a',label:'A',lat:33,lon:130},{id:'b',label:'B',lat:33,lon:130}],'flight')));
assert.ok(!atlasFlightProjection(route([{id:'a',label:'A',lat:5,lon:179},{id:'b',label:'B',lat:6,lon:-179}],'flight')));
const land=layoutRouteAtlas(local);
assert.equal(land.height,840);
assert.equal(land.nodes.length,8);
assert.equal(land.nodes[6].motif,'kibune-somen');
assert.equal(land.nodes[7].motif,'kifune-shrine');
for(const node of [...air,...land.nodes]) {
  const box=node.artBox;
  assert.ok(box.x>=0 && box.y>=0 && box.x+box.width<=1 && box.y+box.height<=1);
}
const custom=route([{id:'a',label:'石堡',landmark:'石砌城堡与枫林'},{id:'b',label:'溪谷',landmark:'有竹林、瀑布及朱红灯笼'}],'walking');
const motifs=layoutRouteAtlas(custom).nodes;
assert.deepEqual(motifs.map(n=>n.motif),['castle','waterfall']);
assert.ok(motifs[0].details.includes('maples'));
assert.deepEqual(motifs[1].details,['bamboo','lanterns']);
assert.ok(motifs.every(n=>n.illustration==='described'));
assert.ok(layoutRouteAtlas(route([{id:'x',label:'X'},{id:'y',label:'Y'}],'walking')).nodes.every(n=>n.illustration==='category'));

const hotel={id:'out',label:'铜牌酒店',lat:25.12,lon:55.13,travelGuide:{id:'specific-hotel',revision:'one',activity:'入住',hasImage:true,feature:'双楼'}};
const returning=route([hotel,{id:'visit',label:'海滩',lat:25.115,lon:55.133},{...hotel,id:'return'}],'walking');
const portraits=layoutRouteAtlas(returning).nodes;
assert.equal(portraits[2].portraitOf,'out');
assert.deepEqual(portraits[2].artBox,portraits[0].artBox);
assert.deepEqual(portraits.map(node=>node.stopId),['out','visit','return']);
assert.equal(layoutRouteAtlas({...returning,stops:[hotel,returning.stops[1],{...hotel,id:'return',travelGuide:{...hotel.travelGuide,id:'a-different-experience'}}]}).nodes[2].portraitOf,undefined);

const drive=route([{id:'a',label:'Dukes The Palm, a Royal Hideaway Hotel, Dubai'},
  {id:'b',label:'Sheikh Zayed Grand Mosque, Abu Dhabi'}],'driving');
assert.equal(layoutRouteAtlas(drive).registeredPlate,'palm-mosque.webp');
assert.equal(layoutRouteAtlas({...drive,instructions:'驾车路线：绕行 → 避开 E11 公路。'}).registeredPlate,undefined);
assert.equal(layoutRouteAtlas({...drive,legs:[{...drive.legs[0],alternatives:[{mode:'bus'}]}]}).registeredPlate,undefined);

function note(id:string) {
  return {id,title:id,body:'',attachments:[],records:[],expansions:[],history:[],revision:1,createdAt:'',updatedAt:'',
    projectTripPlan:{ideas:[],days:[{items:[{routeAtlas:{artwork:{noteId:id,file:{id:'same-content'},diagram:{file:{id:'shared-poster'}}}}}]}]}} as unknown as KnowledgeNote;
}
const library=emptyKnowledge();
library.notes=[note('first'),note('second')];
eraseKnowledgeNote(library,'first');
assert.deepEqual(unreferencedNoteFiles(library),[]);
eraseKnowledgeNote(library,'second');
assert.deepEqual(unreferencedNoteFiles(library),['same-content','shared-poster']);

async function keys() {
  const key=await routeAtlasKey(flight);
  assert.match(key,/^[0-9a-f]{64}$/u);
  const reordered={...flight,stops:flight.stops.map(stop=>({landmark:stop.landmark,...stop}))};
  assert.equal(await routeAtlasKey(reordered),key);
  for(const change of [{...flight,season:'夏'},{...flight,instructions:'经停'},
    {...flight,stops:flight.stops.map((stop,i)=>i===0?{...stop,landmark:'另一处地标'}:stop)},
    {...flight,legs:flight.legs.map((leg,i)=>i===0?{...leg,alternatives:[{mode:'rail' as const}]}:leg)}]) {
    assert.notEqual(await routeAtlasKey(change),key);
  }
}
keys().catch(error=>{console.error(error);process.exitCode=1;});
