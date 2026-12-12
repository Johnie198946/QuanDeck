import assert from 'node:assert/strict';
import test from 'node:test';
import { publicTransitShape } from './app/public-transit-shape.mjs';

const road={name:'Valley Road',ref:'361',highway:'secondary'};
const node=(id,x,y=0)=>({id,type:'node',lat:35+y,lon:135+x});
const way=(id,nodes,tags=road)=>({id,type:'way',tags,nodes});
const member=(type,ref,role='')=>({type,ref,role});
const ref='33';
const stops=[node(1,0),node(2,.003,.001),node(3,.0032,.001),node(4,.006)];
const start=[135,35],end=[135.006,35];
const relation=(ways,options={})=>({id:7,type:'relation',tags:{type:'route',route:options.mode??'bus',ref:options.ref??ref},
  members:[member('node',1,'platform_entry_only'),member('node',4,'platform_exit_only'),...ways.map(w=>member('way',w.id))]});
function fixture({ways,extra=[],mode='bus',ref,found,core=false,second=found}){
  const calls=[],rel=relation(ways,{mode,ref});
  const fetcher=async url=>{
    url=new URL(url);calls.push(url);
    if(url.host==='overpass-api.de')return core?new Response('maintenance',{status:503}):Response.json({elements:found??[rel]});
    if(url.pathname.endsWith('/relation/7/full.json'))return Response.json({elements:[rel,...stops,...ways]});
    if(url.pathname.endsWith('/map.json')){
      const [x0,,x1]=url.searchParams.get('bbox').split(',').map(Number),middle=(x0+x1)/2;
      const entries=core&&Math.abs(middle-start[0])<.00001?(found??[rel]):
        core&&Math.abs(middle-end[0])<.00001?(second??[rel]):[...stops,...extra];
      return Response.json({elements:entries});
    }
    throw Error('Unexpected fixture request '+url.pathname);
  };
  return {calls,fetcher};
}
const connected=[way(20,[2,1]),way(21,[2,3,4])];
const split=[way(20,[1,2]),way(21,[3,4])];
test('clips the declared public line on shared nodes and honors stop order and role',async()=>{
  const {fetcher}=fixture({ways:connected});
  let source;
  const points=await publicTransitShape(start,end,'bus','33号公交',fetcher,e=>{source=e;});
  assert.deepEqual(points,[start,[135.003,35.001],[135.0032,35.001],end]);
  assert.deepEqual(source,{relationId:7,service:'33',complements:[]});
  assert.deepEqual(await publicTransitShape(end,start,'bus','33',fetcher),[]);
});
test('an advertised 133 or a different transit mode cannot satisfy 33',async()=>{
  for(const config of [{ref:'133'},{mode:'train'}]){
    const {fetcher,calls}=fixture({ways:connected,...config});
    assert.deepEqual(await publicTransitShape(start,end,'bus','Bus 33',fetcher),[]);
    assert.equal(calls.length,1);
  }
});
test('Overpass fallback intersects the relation IDs around both stops',async()=>{
  const {fetcher,calls}=fixture({ways:connected,core:true,second:[]});
  assert.deepEqual(await publicTransitShape(start,end,'bus','33',fetcher),[]);
  assert.equal(calls.filter(u=>u.pathname.endsWith('/map.json')).length,2);
  assert(!calls.some(u=>u.pathname.includes('/relation/')));
});
test('bus bridge completion requires one independently mapped shared-node way on the same public road',async()=>{
  let source;
  const extra=[way(99,[2,3])];
  const {fetcher}=fixture({ways:split,extra});
  assert.equal((await publicTransitShape(start,end,'bus','33',fetcher,e=>{source=e;})).length,4);
  assert.deepEqual(source.complements,[99]);
  for(const links of [[],[...extra,way(100,[2,3])],[way(99,[2,3],{...road,name:'Walk',ref:'18'})],
    [way(99,[2,3],{...road,access:'private'})],[way(99,[3,2],{...road,oneway:'yes'})]]){
    assert.deepEqual(await publicTransitShape(start,end,'bus','33',fixture({ways:split,extra:links}).fetcher),[]);
  }
});
test('a gap on a railway stays a gap even when a road connects both node IDs',async()=>{
  const {fetcher,calls}=fixture({ways:split,extra:[way(99,[2,3])],mode:'train'});
  assert.deepEqual(await publicTransitShape(start,end,'rail','33',fetcher),[]);
  assert(!calls.some(u=>u.pathname.endsWith('/map.json')));
});
