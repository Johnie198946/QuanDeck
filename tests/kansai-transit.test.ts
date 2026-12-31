import assert from 'node:assert/strict';
import { independentGrounding } from '../src/data/maps/atlasOpenRoute';
import { kansaiTransitReference } from '../src/data/maps/atlasKansaiTransit';
import { atlasStopForName, type AtlasService, type AtlasRouteInput } from '../src/data/maps/confirmedRoute';
import type { LonLat } from '../src/data/maps/atlasProjection';
import { routeAtlasKey } from '../src/data/maps/routeAtlasArtwork';

const kix:LonLat=[135.244,34.435],kyoto:LonLat=[135.759,34.986],gion:LonLat=[135.775,35.003];
function confirmed(mode:'rail'|'bus',name:string):AtlasService {
  return {mode,google:{status:'summary',sourceUrl:'https://maps.google.com/',checkedAt:'fixture',coordinates:[],
    steps:[{text:name,service:name,mode}]}};
}
const haruka=confirmed('rail','ＨＡＲＵＫＡ'),ex100=confirmed('bus','Ltd. Exp. EX100 City Bus');
const rail=kansaiTransitReference(kix,kyoto,haruka,'kansai-airport','kyoto-station');
assert.equal(rail?.relation,18635200);assert.equal(rail?.boarding,'関西空港');assert.equal(rail?.points.length,185);
assert.equal(kansaiTransitReference(kyoto,kix,haruka,'kyoto-station','kansai-airport')?.relation,6665863);
const outbound=kansaiTransitReference(kyoto,gion,ex100,'kyoto-station','gion')!;
assert.equal(outbound.relation,3646364);assert.equal(outbound.boarding,'京都駅前');assert.equal(outbound.alighting,'祇園');
assert.deepEqual(outbound.alight,[135.7774488,35.0045523]);assert.equal(outbound.points.length,38);
assert.equal(kansaiTransitReference(gion,kyoto,ex100,'gion','kyoto-station')?.relation,20667291);
assert.equal(kansaiTransitReference(kyoto,gion,ex100,'kyoto-station','yasaka-shrine'),undefined);
assert.equal(kansaiTransitReference(kyoto,gion,confirmed('bus','EX1000'),'kyoto-station','gion'),undefined);
assert.equal(kansaiTransitReference(kix,kyoto,confirmed('rail','Nankai Rapid'),'kansai-airport','kyoto-station'),undefined);
assert.equal(kansaiTransitReference(kyoto,gion,{mode:'bus',google:{...ex100.google!,status:'unavailable'}},'kyoto-station','gion'),undefined);

async function verifyGrounding(){
  const queries:{from:LonLat;to:LonLat;mode:string}[]=[];
  Object.defineProperty(globalThis,'window',{configurable:true,value:{quandeckDesktop:{atlasArtTrack:async (query:typeof queries[number])=>{
    queries.push(query);return [];
  }}}});
  try{
    const stops=['大阪关西机场','京都站','祇园','Rinnホテル 祇園花とうろ'].map((name,i)=>atlasStopForName(name,String(i)));
    const route:AtlasRouteInput={title:'接驳',stops,legs:[
      {...haruka,from:'0',to:'1'},{...ex100,from:'1',to:'2'},{mode:'walking',from:'2',to:'3'}]};
    const data=await independentGrounding(route);
    assert.deepEqual(data.tracks.map(t=>t.publicService?.relation),[18635200,3646364,undefined]);
    assert.deepEqual(data.points[2],outbound.alight);
    assert.deepEqual(queries.map(q=>[q.mode,q.from]),[['walking',outbound.alight]]);
    const key=await routeAtlasKey(route);
    route.legs[1].google!.checkedAt='refreshed';assert.equal(await routeAtlasKey(route),key);
    route.legs[1]={...confirmed('bus','205 City Bus4 City Bus'),from:'1',to:'2'};
    assert.notEqual(await routeAtlasKey(route),key);
    queries.length=0;
    const transfer=await independentGrounding(route);
    assert.equal(transfer.tracks[1].source,'schematic');assert.equal(transfer.tracks[1].publicService,undefined);
    assert.deepEqual(transfer.tracks[1].points,[]);
    assert.deepEqual(transfer.tracks[2].points,[]);
    assert.deepEqual(transfer.points[2],gion);assert.deepEqual(queries.map(q=>q.mode),['walking']);
  }finally{Reflect.deleteProperty(globalThis,'window');}
}
verifyGrounding().catch(e=>{console.error(e);process.exitCode=1;});
