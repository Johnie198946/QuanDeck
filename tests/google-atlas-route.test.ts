import {officialAtlasService} from '../src/data/maps/officialAtlasService';
import {atlasPlaces} from '../src/data/maps/atlasPlaces';
import assert from 'node:assert/strict';
import {resolveGoogleAtlasRoute} from '../src/data/maps/googleAtlasRoute';
import {atlasNoteMap,type AtlasRouteInput} from '../src/data/maps/confirmedRoute';
import type {MapBridge} from '../src/integration/mapBridge';
import type {JourneyQuery} from '../src/data/noteTimetable';

async function run(){
  const route:AtlasRouteInput={title:'换乘',stops:[{id:'a',label:'A',lat:35,lon:135,placeId:'ChIJ-a'},
    {id:'b',label:'B',lat:36,lon:136,placeId:'ChIJ-b'}],legs:[{from:'a',to:'b',mode:'rail',alternatives:[{mode:'bus'}]}]};
  const queries:JourneyQuery[]=[];
  let publicReads=0;
  const host:MapBridge={noteRouteChoices:async query=>{
    queries.push(query);
    return {source:'Google Maps',routes:[{duration:'200s',distanceMeters:1234,polyline:{geoJsonLinestring:{coordinates:[[135,35],[135.4,35.8],[136,36]]}},
      legs:[{steps:[{travelMode:'TRANSIT',transitDetails:{transitLine:{nameShort:'33',vehicle:{type:'BUS'}}}}]}]}]};
  }};
  Object.defineProperty(globalThis,'window',{configurable:true,value:{quandeckDesktop:host}});
  const both=await Promise.all([resolveGoogleAtlasRoute(route),resolveGoogleAtlasRoute(route)]);
  assert.equal(queries.length,2);
  assert.deepEqual(queries.map(q=>q.transitMode),['RAIL','BUS']);
  assert.equal(queries.every(q=>q.googleOnly),true);
  const leg=both[0].legs[0];
  assert.equal(leg.google?.status,'unavailable');
  assert.equal(leg.alternatives?.[0].google?.status,'verified');
  assert.equal(leg.alternatives?.[0].google?.coordinates.length,3);
  assert.equal(leg.alternatives?.[0].google?.steps[0].service,'33');
  assert.deepEqual(both[0].stops[0].originPoint,{label:'A'});
  assert.equal(atlasNoteMap(both[0]).legs?.[0].transitMode,'RAIL');
  host.noteRouteChoices=async()=>({routes:[],issue:'quota'});
  host.readGoogleAtlasSummary=async()=>{publicReads++;return {options:[{eta:'1 小时 2 分钟',length:'67.3 公里',via:'A8'}],
    places:['A','B'],sourceUrl:'https://www.google.com/maps/dir/',checkedAt:'2026-12-12T00:00:00Z'};};
  const drive={...route,legs:[{from:'a',to:'b',mode:'driving' as const}]};
  const fallback=(await resolveGoogleAtlasRoute(drive)).legs[0].google!;
  assert.deepEqual([fallback.status,fallback.distanceMeters,fallback.durationSeconds],['summary',67300,3720]);
  assert.deepEqual(fallback.coordinates,[]);
  const flying=(await resolveGoogleAtlasRoute({...drive,legs:[{...drive.legs[0],mode:'flight'}]})).legs[0].google!;
  assert.equal(flying.status,'unsupported');
  assert.equal(publicReads,1);
  host.googleMapsStatus=async()=>({configured:false,automatic:false});
  let textLookups=0;
  host.noteRouteChoices=async query=>{
    textLookups++;
    assert.equal(query.from.label,'Origin');
    assert.equal(query.to.label,'Destination');
    return {source:'Google Maps',geocodingResults:{origin:{placeId:'ChIJ-origin'},destination:{placeId:'ChIJ-dest',partialMatch:true}},
      routes:[{distanceMeters:20,polyline:{geoJsonLinestring:{coordinates:[[1,2],[3,4]]}}}]};
  };
  const textRoute={...drive,stops:[{id:'a',label:'Origin'},{id:'b',label:'Destination'}]};
  const textResult=await resolveGoogleAtlasRoute(textRoute);
  const fromText=textResult.legs[0].google!;
  assert.equal(textResult.stops[1].placeId,'ChIJ-dest');
  assert.equal(fromText.status,'verified');
  assert.equal(textLookups,1);
  assert.equal(new URL(fromText.sourceUrl).searchParams.get('destination_place_id'),'ChIJ-dest');
  host.noteRouteChoices=async()=>({source:'Google Maps',routes:[]});
  host.readGoogleAtlasSummary=async()=>({places:['Origin','Destination'],checkedAt:'2026-12-12T00:00:00Z',sourceUrl:'https://www.google.com/maps/dir/',
    options:[{eta:'3 分钟',rides:[{mode:'bus',service:'32'}]},{eta:'5 分钟',rides:[{mode:'bus',service:'３３'}]}]});
  const bus=(await resolveGoogleAtlasRoute({...textRoute,legs:[{from:'a',to:'b',mode:'bus',label:'33号公交车'}]})).legs[0].google!;
  assert.equal(bus.status,'summary');
  assert.equal(bus.durationSeconds,300);
  assert.equal(bus.steps[0].service,'３３');
  const localName=(await resolveGoogleAtlasRoute({...textRoute,legs:[{from:'a',to:'b',mode:'bus',label:'京都バス33系統'}]})).legs[0].google!;
  assert.equal(localName.steps[0].service,'３３');

  host.readGoogleAtlasSummary=async()=>({places:['Origin','Destination'],checkedAt:'2026-12-12T00:00:00Z',sourceUrl:'https://www.google.com/maps/dir/',
    options:[
      {eta:'2 分钟',rides:[{mode:'rail',service:'Hankyu Kyoto Line'}]},
      {eta:'3 分钟',rides:[{mode:'rail',service:'Keihan Main Line'},{mode:'bus',service:'33'}]},
      {eta:'4 分钟',rides:[{mode:'rail',service:'Keihan Main Line'},{mode:'rail',service:'Oto Line'}]},
    ]});
  const named=(await resolveGoogleAtlasRoute({...textRoute,legs:[{from:'a',to:'b',mode:'rail',label:'京阪本线'}]})).legs[0].google!;
  assert.equal(named.durationSeconds,240);
  const wrongLine=(await resolveGoogleAtlasRoute({...textRoute,legs:[{from:'a',to:'b',mode:'rail',label:'叡山电铁'}]})).legs[0].google!;
  assert.equal(wrongLine.status,'unavailable');

  const stations=atlasPlaces.filter(p=>['eiden-kibuneguchi-bus','kibune-bus'].includes(p.id));
  const busLeg={from:stations[0].id,to:stations[1].id,mode:'bus' as const,label:'33号公交车'};
  const operatorRoute={title:'bus',stops:stations,legs:[busLeg]};
  assert.match(officialAtlasService(operatorRoute,busLeg)!.url,/6293_1$/);
  assert.match(officialAtlasService(operatorRoute,{...busLeg,from:busLeg.to,to:busLeg.from})!.url,/6292_1$/);
  assert.equal(officialAtlasService(operatorRoute,{...busLeg,label:'133路'}),undefined);
  assert.equal(officialAtlasService(operatorRoute,{...busLeg,to:busLeg.from}),undefined);
  assert.equal(officialAtlasService({...operatorRoute,stops:[{...stations[0],lat:34},stations[1]]},busLeg),undefined);

  // A qualified local anchor must survive an unrelated provider result with the same translated nickname.
  host.atlasArtGuides=async({stops})=>stops.map(s=>s.label==='River Shrine'?{id:'fixture-river',revision:'1',feature:'A riverfront tower',activity:'View from the opposite bank',hasImage:true,
    anchor:{label:'River Shrine',lat:13.74361,lon:100.48889,source:'https://example.org/shrine'}}:null);
  host.searchNotePlace=async()=>[{label:'River Stone',lat:36.32798,lon:117.50438,placeId:'wrong-country',url:'https://example.org/unrelated'}];
  const anchored=await resolveGoogleAtlasRoute({title:'River visit',stops:[{id:'a',label:'River Shrine'},route.stops[1]],legs:[{from:'a',to:'b',mode:'ferry'}]});
  assert.equal(anchored.stops[0].lon,100.48889);
  assert.equal(anchored.stops[0].placeId,undefined);
  assert.equal(anchored.stops[1].placeId,route.stops[1].placeId);
  assert.equal(new URL(anchored.legs[0].google!.sourceUrl).searchParams.get('origin'),'13.74361,100.48889');
  Reflect.deleteProperty(globalThis,'window');
}
void run().catch(error=>{console.error(error);process.exitCode=1;});
