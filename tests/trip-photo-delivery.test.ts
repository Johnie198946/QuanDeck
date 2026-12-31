import assert from 'node:assert/strict';
import type {Studio,StudioTurn,TravelPhotoRef} from '../src/data/travelStudio';
import {attachPlacePhotos} from '../src/data/tripPhotoDelivery';
import {pinnedAlias} from '../desktop/app/travel-place-names.mjs';

const receipt={noteId:'note-a',requestId:'turn-a',revision:3};
const source='https://www.openstreetmap.org/way/21';
const photo:TravelPhotoRef={url:'https://upload.wikimedia.org/wikipedia/commons/thumb/0/00/Sannei.jpg/960px-Sannei.jpg',
  caption:'三年坂',credit:'Synthetic Photographer',page:'https://commons.wikimedia.org/wiki/File:Sannei.jpg',
  license:'https://creativecommons.org/licenses/by-sa/4.0/',lic:'CC BY-SA 4.0'};
const scene={page:'https://www.mapillary.com/app/?pKey=100001',caption:'周边街景',credit:'Example · Mapillary',
  license:photo.license,lic:photo.lic};
const patch={source,photo,name:'三年坂',region:'日本·京都',scene};
function sample(){
  const turn={id:'turn-a',mode:'ideas',dialogue:true,basedOnBrief:2,question:'京都的三宁坂值得去吗？',
    result:{...receipt,catalog:{providers:['cloud','open'],reused:1,saved:0},shape:{
      sources:[['srcA','地点',source],['srcB','附近地点','https://www.openstreetmap.org/way/22']],
      places:[['p','産寧坂','日本·京都','街区','散步','srcA','産寧坂'],['near','二年坂','日本·京都','街区','散步','srcB','二寧坂']],
      profiles:[{id:'p',catalogAt:'2026-01-01',links:[],photos:[]},{id:'near',catalogAt:'2026-01-01',links:[],photos:[]}]
    }}} as unknown as StudioTurn;
  const studio={kind:'travel',briefRevision:2,turns:[turn],favorites:['saved-key'],clips:[]} as unknown as Studio;
  return {turn,studio,profile:turn.result!.shape.profiles[0],shape:turn.result!.shape};
}
{
  const {studio,profile,shape}=sample();
  const previous=structuredClone(shape.places);
  attachPlacePhotos(studio,receipt,[patch,patch]);
  assert.deepEqual(profile.photos,[photo]);
  assert.deepEqual(profile.streetScene,scene);
  assert.deepEqual(shape.places,previous);
  assert.deepEqual(studio.favorites,['saved-key']);
  assert.deepEqual(shape.profiles[1].photos,[]);
  const reread:Studio=JSON.parse(JSON.stringify(studio));
  assert.deepEqual(reread.turns[0].result!.shape.profiles[0].photos,[photo]);
  attachPlacePhotos(studio,receipt,[{...patch,photo:{...photo,url:'https://example.org/replacement.jpg'}}]);
  assert.deepEqual(profile.photos,[photo]);
}
for(const change of [
  ({studio}:ReturnType<typeof sample>)=>{studio.briefRevision=3},
  ({studio})=>{studio.membershipRevision=3},
  ({studio})=>{studio.turns.push({id:'new'} as StudioTurn)},
  ({turn})=>{turn.stopped=true},
  ({turn})=>{turn.dismissed=true},
  ({turn})=>{turn.question='禁止联网'},
  ({turn})=>{turn.question='只查OpenStreetMap'},
  ({turn})=>{turn.result!.catalog!.partial='denied'},
  ({turn})=>{turn.result!.revision++},
  ({turn})=>{turn.result!.noteId='note-b'},
  ({turn})=>{turn.result!.requestId='turn-b'},
  ({profile})=>{profile.localPicturesOnly=true},
  ({profile})=>{profile.mapMarker={url:'https://maps.google.com/'}},
  ({shape})=>{shape.places[0][1]=shape.places[0][6]='二寧坂'},
  ({shape})=>{shape.places[0][2]='日本·大阪'},
  ({shape})=>{shape.places[1][5]='srcA'},
  ({shape})=>{shape.sources[0][2]='https://www.openstreetmap.org/way/224'}
] as ((s:ReturnType<typeof sample>)=>void)[]){
  const state=sample();
  change(state);
  attachPlacePhotos(state.studio,receipt,[patch]);
  assert.deepEqual(state.profile.photos,[]);
  assert.equal(state.profile.streetScene,undefined);
}
{
  const {studio,profile}=sample();
  profile.albumLoaded=true;
  attachPlacePhotos(studio,receipt,[{...patch,scene:{...scene,page:'https://www.mapillary.com/app/?pKey=10&signed=secret'}}]);
  assert.deepEqual(profile.photos,[]);
  assert.equal(profile.streetScene,undefined);
}
{
  const a={name:'三宁坂',local:'産寧坂',kind:'街区',region:'日本·京都',source,x:135.7809,y:34.99647};
  const b={...a,name:'三年坂',local:'三年坂',source:'https://example.org/kyoto',x:135.7811};
  assert(pinnedAlias(a,b));
  assert(!pinnedAlias(a,{...b,x:135.97}));
  assert(!pinnedAlias(a,{...b,kind:'咖啡店'}));
  assert(!pinnedAlias(a,{...b,region:'日本·大阪'}));
  assert(!pinnedAlias(a,{...b,name:'二年坂'}));
}
console.log('Travel photo delivery, source binding and offline recovery passed');
