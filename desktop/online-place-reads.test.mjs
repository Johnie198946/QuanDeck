import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {createOnlineClient} from './app/online-client.mjs';

const keys=n=>[n.toString(16).padStart(64,'0')];
const reply=n=>Response.json({items:[{n}]});
function stall(){
  const sent=[];
  const client=createOnlineClient({fetcher(url,{body,signal,headers}){
    assert.equal(url,'https://www.t-react.com/quandeck/v1/travel/mcp');
    assert(!headers.Authorization);
    const {resolve,promise}=Promise.withResolvers();
    const rpc=JSON.parse(body);
    sent.push({body:rpc.params.arguments,signal,resolve:async res=>{
      resolve(res.ok?Response.json({jsonrpc:'2.0',id:rpc.id,result:{
        resultType:'complete',content:[],isError:false,structuredContent:await res.json()}}):res);
    }});
    return promise;
  }});
  return {client,sent};
}

test('identical concurrent lookups share one read with independent results and cancellation',async()=>{
  const {client,sent}=stall();
  const stop=new AbortController();
  const leader=client.travelCatalog().search(keys(1),stop.signal);
  const readers=Array.from({length:100},()=>client.travelCatalog().search(keys(1)));
  assert.equal(sent.length,1);
  stop.abort();
  await assert.rejects(leader,{name:'AbortError'});
  assert(!sent[0].signal.aborted);
  sent[0].resolve(reply(1));
  const rows=await Promise.all(readers);
  rows[0].items[0].n=42;
  assert(rows.slice(1).every(v=>v.items[0].n===1));
  const fresh=client.travelCatalog().search(keys(1));
  assert.equal(sent.length,2);
  sent[1].resolve(reply(2));
  assert.equal((await fresh).items[0].n,2);
});

test('page, key order and session isolate in-flight reads and writes never join',async()=>{
  const {client,sent}=stall();
  const pair=[...keys(1),...keys(2)];
  const requests=[client.travelCatalog().search(pair),client.travelCatalog().search(pair,undefined,1),
    client.travelCatalog().search(pair.toReversed())];
  assert.equal(sent.length,3);
  client.logout();
  await Promise.all(requests.map(job=>assert.rejects(job,/登录已结束/)));
  assert(sent.every(item=>item.signal.aborted));
  const next=client.travelCatalog().search(pair);
  for(const item of sent.slice(0,3))item.resolve(reply(0));
  sent[3].resolve(reply(4));
  assert.equal((await next).items[0].n,4);
  let calls=0;
  const writer=createOnlineClient({fetcher:async()=>{calls++;return Response.json({saved:1})}}).travelCatalog();
  await Promise.all([writer.publish([]),writer.publish([])]);
  assert.equal(calls,2);
});

test('a burst stays bounded, drops abandoned jobs and never replays a queued read after logout',async()=>{
  const {client,sent}=stall();
  const api=client.travelCatalog();
  const stops=Array.from({length:24},()=>new AbortController());
  const jobs=stops.map((c,i)=>api.search(keys(i),c.signal));
  assert.equal(sent.length,6);
  await assert.rejects(api.search(keys(24)),/繁忙/);
  stops[6].abort();
  await assert.rejects(jobs[6],{name:'AbortError'});
  const extra=api.search(keys(7));
  sent[0].resolve(reply(0));
  await jobs[0];
  assert.equal(sent.length,7);
  assert.deepEqual(sent[6].body,{keys:keys(7)});
  stops[7].abort();
  await assert.rejects(jobs[7]);
  assert(!sent[6].signal.aborted);
  client.logout();
  const rest=await Promise.allSettled([...jobs.slice(1),extra]);
  assert(rest.every(r=>r.status==='rejected'));
  assert(sent.slice(1).every(r=>r.signal.aborted));
  assert.equal(sent.length,7);
});

test('slow first pages get only one shared spare attempt, never one per worker',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const size of [1,3,6]){
    const {client,sent}=stall();
    const requests=Array.from({length:size},(_,i)=>client.travelCatalog().search(keys(i),new AbortController().signal));
    t.mock.timers.tick(800);
    await tick();
    assert.equal(sent.length,Math.min(6,size+1));
    sent.forEach(({resolve},i)=>resolve(reply(i)));
    await Promise.all(requests);
  }
});

test('a recent throttle or overload suppresses speculative traffic but allows a new explicit read',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const status of [429,503]){
    const {client,sent}=stall(),api=client.travelCatalog(),stop=new AbortController();
    const a=api.search(keys(1),stop.signal),b=api.search(keys(1),stop.signal);
    sent[0].resolve(new Response('',{status}));
    await Promise.all([assert.rejects(a,{status}),assert.rejects(b,{status})]);
    const fresh=api.search(keys(1),stop.signal);
    t.mock.timers.tick(900);
    await tick();
    assert.equal(sent.length,2);
    sent[1].resolve(reply(2));
    assert.equal((await fresh).items[0].n,2);
  }
});

test('an abandoned pair of transports cannot strand a slot or complete a replacement read',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {client,sent}=stall(),api=client.travelCatalog();
  const stop=new AbortController(),old=api.search(keys(1),stop.signal);
  t.mock.timers.tick(800);
  await tick();
  assert.equal(sent.length,2);
  stop.abort();
  await assert.rejects(old);
  assert(sent.every(r=>r.signal.aborted));
  const jobs=Array.from({length:6},(_,i)=>api.search(keys(i)));
  assert.equal(sent.length,8);
  sent.forEach((r,i)=>r.resolve(reply(i)));
  assert.deepEqual((await Promise.all(jobs)).map(r=>r.items[0].n),[2,3,4,5,6,7]);
});
