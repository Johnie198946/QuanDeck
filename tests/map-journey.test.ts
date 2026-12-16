import assert from 'node:assert/strict';
import {mapJourney} from '../src/integration/mapJourney';
import {readJourneyPlans,type JourneyQuery,type JourneyReply} from '../src/data/noteTimetable';
import {mapGeometry,mergeMap} from '../src/data/noteTravelSnapshots';

async function verify(){
  const bus:JourneyQuery={from:{label:'A'},to:{label:'B'},mode:'transit',transitMode:'BUS',departure:'2026-11-02T08:00Z'};
  const empty:JourneyReply={routes:[],source:'Google Maps'};
  const coordinates=[[135,34],[135.1,34.1],[135.1,34.2]];
  const polyline={geoJsonLinestring:{coordinates}};
  const success={source:'Google Maps',routes:[{polyline,duration:'900s',distanceMeters:1000}]};
  const calls:JourneyQuery[]=[];
  const get=async(input:JourneyQuery)=>{
    calls.push(input);
    return input.mode==='driving'?success:empty;
  };
  const result=await mapJourney(get,bus);
  assert.deepEqual(calls,[bus,{mode:'driving',from:bus.from,to:bus.to,googleOnly:true}]);
  assert.deepEqual(result,{routes:[{polyline}],source:'Google Maps',roadReference:true});
  assert.deepEqual(readJourneyPlans(result),[],'a driving overview must never supply bus directions');
  const saved=mergeMap({pins:{},journeys:mapGeometry([result])},{pins:{},journeys:[empty]});
  assert.equal(saved.journeys[0].roadReference,true);
  assert.deepEqual(saved.journeys[0].routes[0].legs?.[0]?.steps?.[0].polyline,polyline);
  assert.equal(mergeMap(saved,{pins:{},journeys:mapGeometry([success])}).journeys[0].roadReference,undefined);
  calls.length=0;
  for(const query of [{...bus,transitMode:'RAIL' as const},{...bus,transitMode:undefined},{...bus,mode:'walking' as const}]){
    assert.equal(await mapJourney(get,query),empty);
  }
  assert.equal(calls.length,3);
  for(const reply of [success,{routes:[],issue:'quota'}]){
    const count=calls.length;
    assert.equal(await mapJourney(async q=>{calls.push(q);return reply;},bus),reply);
    assert.equal(calls.length,count+1);
  }
  assert.equal(await mapJourney(async q=>{if(q.mode==='driving')throw Error('no reference');return empty;},bus),empty);
  assert.equal(await mapJourney(async q=>q.mode==='transit'?empty:{...success,routes:[{polyline:{geoJsonLinestring:{coordinates:coordinates.slice(0,2)}}}]},bus),empty);
}
void verify();
