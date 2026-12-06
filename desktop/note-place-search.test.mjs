import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNotePlaceSearch } from './app/note-place-search.mjs';

test('map provider configuration survives restart, submits only explicit queries, and keeps provider coordinate systems',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'quandeck-places-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const vault={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async value=>Buffer.from(value).reverse(),decryptStringAsync:async bytes=>({result:Buffer.from(bytes).reverse().toString()})};
  const calls=[];
  const fetcher=async (resource,options)=>{
    const url=new URL(resource);
    calls.push({url,options});
    return {ok:true,json:async()=>url.host==='restapi.amap.com'
      ? {status:'1',pois:[{name:'测试站',pname:'测试市',cityname:'测试市',adname:'东区',address:'样例街1号',location:'120.987,31.234'}]}
      : {places:[{id:'sample-id',displayName:{text:'测试站'},formattedAddress:'样例街1号'}]}};
  };
  let maps=createNotePlaceSearch(directory,vault,fetcher);
  assert.deepEqual(maps.configured(),{google:false,amap:false});
  await assert.rejects(maps.search('amap','测试站'),/Key/);
  assert.throws(()=>maps.configure('other','bad'),/未知/);
  await maps.configure('google','google-sample-key');
  await maps.configure('amap','amap-sample-key');
  assert.equal((await readFile(path.join(directory,'note-map-google.key'))).includes('google-sample-key'),false);
  maps=createNotePlaceSearch(directory,vault,fetcher);
  assert.deepEqual(maps.configured(),{google:true,amap:true});
  assert.equal(calls.length,0);
  const [google]=await maps.search('google','测试站');
  assert.equal(calls[0].url.href,'https://places.googleapis.com/v1/places:searchText');
  assert.equal(calls[0].options.headers['X-Goog-Api-Key'],'google-sample-key');
  assert.equal(JSON.parse(calls[0].options.body).textQuery,'测试站');
  assert.equal(new URL(google.url).searchParams.get('query_place_id'),'sample-id');
  const [amap]=await maps.search('amap','测试站');
  assert.equal(calls[1].url.origin,'https://restapi.amap.com');
  assert.equal(calls[1].url.searchParams.get('keywords'),'测试站');
  const marker=new URL(amap.url);
  assert.equal(marker.searchParams.get('coordinate'),'gaode');
  assert.equal(marker.searchParams.get('position'),'120.987,31.234');
  assert.equal(amap.address,'测试市东区样例街1号');
  assert.equal(amap.lat,undefined);
  assert.equal(JSON.stringify([google,amap]).includes('sample-key'),false);
  const denied=createNotePlaceSearch(directory,vault,async()=>({ok:true,json:async()=>({status:'0',info:'INVALID_USER_KEY'})}));
  await assert.rejects(denied.search('amap','测试站'),/Web 服务 Key/);
  await maps.configure('amap','');
  assert.deepEqual(maps.configured(),{google:true,amap:false});
});
