import assert from 'node:assert/strict';
import {consistentAtlasPosition,independentGrounding} from '../src/data/maps/atlasOpenRoute';
import type {AtlasRouteInput} from '../src/data/maps/confirmedRoute';
assert.equal(consistentAtlasPosition([7.869,46.69],[7.87,46.691]),true);
assert.equal(consistentAtlasPosition([-74.006,40.7128],[8.31,47.05]),false);
assert.equal(consistentAtlasPosition([-179.999,15],[179.999,15]),true);
async function mismatchedPublicSearch(){
  const queries:string[]=[];
  const route:AtlasRouteInput={title:'Stations',stops:[
    {id:'first',label:'Central',placeId:'fixture',lat:47.05,lon:8.31,googleName:'Provider name',address:'Provider address',
      originPoint:{label:'Central',region:'Luzern, Schweiz'}},
    {id:'second',label:'Second',lat:46.69,lon:7.869}
  ],legs:[{from:'first',to:'second',mode:'walking'}]};
  Object.defineProperty(globalThis,'window',{configurable:true,value:{quandeckDesktop:{atlasArtPlace:async(q:string)=>{
    queries.push(q);return {coordinate:[-74,40.71],label:'Central',region:'USA'};
  }}}});
  try{
    const geography=await independentGrounding(route);
    assert.deepEqual(queries,['Central, Luzern, Schweiz']);assert.equal(geography.points[0],undefined);assert.equal(geography.tracks.length,0);
  }finally{Reflect.deleteProperty(globalThis,'window');}
}
mismatchedPublicSearch().catch(error=>{console.error(error);process.exitCode=1;});
