import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {registerRouteArtService} from './app/route-art-service.mjs';
import {atlasPrompt} from './app/route-art-prompts.mjs';
import {kyotoRailAlignment} from './app/kyoto-rail-reference.mjs';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';
test('geographic prompt binds the region and the painted image is reusable with the model disabled',async()=>{
  const profileDir=mkdtempSync(join(tmpdir(),'qd-art-test-')),handlers=new Map();
  const fetchBefore=globalThis.fetch,keyBefore=process.env.QUANDECK_ATLAS_OPENAI_KEY;
  let calls=0,close;
  try{
    globalThis.fetch=async(url,options)=>{
      assert.equal(url,'https://api.openai.com/v1/images/edits');assert.equal(options.body.get('size'),'1536x1024');
      assert.ok(options.body.get('image'));calls++;
      return Response.json({data:[{b64_json:png}]});
    };
    close=registerRouteArtService((key,fn)=>handlers.set(key,fn),{profileDir,safeStorage:{}});
    const draw=handlers.get('route-art-image');
    const input={frame:{region:'Luzern'},geography:['Lake Lucerne'],stops:[],modes:['driving'],season:'summer'};
    const swiss={kind:'landscape',identity:'viewport',guide:png,input};
    const prompt=atlasPrompt('landscape',input);
    assert.ok(prompt.includes('Luzern')&&!prompt.includes('{{'));
    assert.ok(atlasPrompt('landscape',{...input,frame:{region:'Kyoto'}}).includes('Kyoto'));
    delete process.env.QUANDECK_ATLAS_OPENAI_KEY;
    assert.equal((await draw({...swiss,lookupOnly:true})).origin,'unconfigured');
    assert.equal(calls,0);
    process.env.QUANDECK_ATLAS_OPENAI_KEY='local-fixture-key';
    const pair=await Promise.all([draw(swiss),draw(swiss)]);assert.equal(calls,1);assert.equal(pair[0].origin,'generated');
    delete process.env.QUANDECK_ATLAS_OPENAI_KEY;
    const cached=await draw({...swiss,lookupOnly:true});assert.equal(cached.cached,true);assert.equal(cached.image,png);assert.equal(calls,1);
    const landmark={kind:'landmark',identity:'station',input:{place:'Station',kind:'station',features:'Surveyed buildings',season:'daylight'}};
    assert.equal((await draw({...landmark,terrain:png})).origin,'terrain');
    assert.equal((await draw(landmark)).cached,true);
  }finally{
    globalThis.fetch=fetchBefore;if(keyBefore===undefined)delete process.env.QUANDECK_ATLAS_OPENAI_KEY;else process.env.QUANDECK_ATLAS_OPENAI_KEY=keyBefore;
    close?.();rmSync(profileDir,{recursive:true,force:true});
  }
});
test('landmarks survive restart and are reused across notes, aliases and source changes',async()=>{
  const profileDir=mkdtempSync(join(tmpdir(),'qd-landmark-test-'));
  const previousKey=process.env.QUANDECK_ATLAS_OPENAI_KEY,previousFetch=globalThis.fetch;
  let close,calls=0;
  function start(){
    const handlers=new Map();
    close=registerRouteArtService((key,fn)=>handlers.set(key,fn),{profileDir,safeStorage:{}});
    return handlers.get('route-art-image');
  }
  const request=(name,id,point,season='summer')=>({
    kind:'landmark',identity:JSON.stringify([name,point,'https://example.org/'+encodeURIComponent(name)]),
    landmarkPlaceId:id,input:{place:name,kind:'shrine',features:'Vermilion lanterns and stone stairs',season}
  });
  try{
    delete process.env.QUANDECK_ATLAS_OPENAI_KEY;
    globalThis.fetch=async(url)=>{
      calls++;assert.ok(url.endsWith('/images/edits')||url.endsWith('/images/generations'));
      return Response.json({data:[{b64_json:png}]});
    };
    let draw=start();
    const point=[135.763,35.122], original=request('貴船神社','place-A',point);
    assert.equal((await draw({...original,lookupOnly:true})).image,undefined);
    const fallback=await draw({...original,terrain:png,terrainOnly:true});
    assert.equal(fallback.origin,'terrain');
    close(); draw=start();
    const alias=request('Kifune Shrine','place-A',[135.76301,35.12201]);
    assert.equal((await draw(alias)).key,fallback.key);
    assert.equal((await draw(alias)).cached,true);
    assert.equal((await draw({...original,landmarkPlaceId:undefined})).cached,true);
    assert.equal((await draw({...original,landmarkPlaceId:'place-B',lookupOnly:true})).image,undefined);
    assert.equal((await draw({...request('貴船神社',undefined,[139.7,35.6]),lookupOnly:true})).image,undefined);
    const autumn=request('Kifune Shrine','place-A',point,'autumn');
    assert.equal((await draw({...autumn,lookupOnly:true})).image,undefined);
    assert.equal(calls,0);
    process.env.QUANDECK_ATLAS_OPENAI_KEY='isolated-test';
    const [first,second]=await Promise.all([draw(alias),draw(alias)]);
    assert.equal(calls,1);assert.equal(first.origin,'generated');assert.equal(first.image,second.image);
    assert.equal((await draw(original)).cached,true);
    await Promise.all([draw({...autumn,lookupOnly:true}),draw(autumn)]);
    assert.equal(calls,2);assert.equal((await draw(autumn)).origin,'generated');
    const curated=await draw({...original,bundled:png});
    const other=await draw({...alias,bundled:png});
    assert.equal(curated.origin,'curated');assert.equal(curated.key,other.key);assert.equal(other.cached,true);
    delete process.env.QUANDECK_ATLAS_OPENAI_KEY;
    close();draw=start();
    const generic={...alias,input:{...alias.input,kind:'station',features:'geographic setting only'}};
    assert.equal((await draw({...generic,lookupOnly:true})).key,curated.key);
    assert.equal((await draw({...generic,lookupOnly:true})).origin,'curated');
    assert.equal((await draw({...original,landmarkPlaceId:undefined})).key,curated.key);
    const neighboring={...original,landmarkPlaceId:'place-B'};
    assert.equal((await draw({...neighboring,lookupOnly:true})).image,undefined);
    assert.equal((await draw({...neighboring,bundled:png})).key,curated.key);
    assert.equal((await draw({...neighboring,lookupOnly:true})).origin,'curated');
    assert.equal((await draw({...original,landmarkPlaceId:'place-C',lookupOnly:true})).image,undefined);
    assert.equal((await draw({...original,landmarkPlaceId:undefined,lookupOnly:true})).image,undefined);
    assert.equal((await draw({...original,input:{...original.input,season:'winter'},lookupOnly:true})).image,undefined);
    assert.equal((await draw({...autumn,lookupOnly:true})).origin,'generated');
    assert.equal((await draw({...autumn,bundled:png})).key,curated.key);
    assert.equal((await draw({...autumn,lookupOnly:true})).origin,'curated');
    assert.equal((await draw({...autumn,landmarkPlaceId:'place-B',lookupOnly:true})).image,undefined);
    assert.equal(calls,2);
  }finally{
    close?.();globalThis.fetch=previousFetch;
    if(previousKey===undefined)delete process.env.QUANDECK_ATLAS_OPENAI_KEY;else process.env.QUANDECK_ATLAS_OPENAI_KEY=previousKey;
    rmSync(profileDir,{recursive:true,force:true});
  }
});
test('upgrades a previous desktop cache with a geolocated curated scene',async()=>{
  const profileDir=mkdtempSync(join(tmpdir(),'qd-landmark-upgrade-'));
  const handlers=new Map();
  const request={kind:'landmark',identity:JSON.stringify(['貴船神社',[135.763,35.122],'original']),
    input:{place:'貴船神社',kind:'shrine',features:'Stone steps',season:'summer'}};
  let close;
  try{
    const boot=()=>registerRouteArtService((name,fn)=>handlers.set(name,fn),{profileDir,safeStorage:{}});
    close=boot();
    const saved=await handlers.get('route-art-image')({...request,bundled:png});
    close();close=undefined;
    const old=new DatabaseSync(join(profileDir,'route-artwork.sqlite3'));
    old.exec('DROP TABLE landmark_scenes; DELETE FROM landmark_refs');old.close();
    close=boot();
    const restored=await handlers.get('route-art-image')({...request,landmarkPlaceId:'place-A',lookupOnly:true,
      identity:JSON.stringify(['貴船神社',[135.763,35.122],'new source']),input:{...request.input,features:'Unspecified'}});
    assert.equal(restored.key,saved.key);
    assert.equal(restored.origin,'curated');
    const foreign=await handlers.get('route-art-image')({...request,landmarkPlaceId:'place-B',lookupOnly:true});
    assert.equal(foreign.image,undefined);
  }finally{close?.();rmSync(profileDir,{recursive:true,force:true});}
});
test('published rail alignment respects service, coverage and direction',()=>{
  const a=[135.772,35.004],b=[135.773,35.03];
  const forward=kyotoRailAlignment(a,b,'京阪本线');
  const demachiyanagi=[135.77324,35.0305],kibuneguchi=[135.764,35.106];
  const eizan=kyotoRailAlignment(demachiyanagi,kibuneguchi,'叡山電鉄');
  assert.ok(eizan.length>200);
  assert.deepEqual(kyotoRailAlignment(demachiyanagi,kibuneguchi,'睿山电铁本线'),eizan);

  assert.ok(forward.length>20);assert.deepEqual(kyotoRailAlignment(b,a,'京阪本线'),[...forward].reverse());
  assert.deepEqual(kyotoRailAlignment(a,b,'叡山电铁'),[]);assert.deepEqual(kyotoRailAlignment([0,0],b,'京阪本线'),[]);
});

test('settings distinguish a system-provided illustration key from the one the user can clear', async t => {
  const profileDir=mkdtempSync(join(tmpdir(),'qd-art-settings-'));
  const previous=process.env.QUANDECK_ATLAS_OPENAI_KEY;
  const handlers=new Map();
  delete process.env.QUANDECK_ATLAS_OPENAI_KEY;
  t.after(()=>{
    if(previous===undefined)delete process.env.QUANDECK_ATLAS_OPENAI_KEY;
    else process.env.QUANDECK_ATLAS_OPENAI_KEY=previous;
    rmSync(profileDir,{recursive:true,force:true});
  });
  registerRouteArtService((name,handler)=>handlers.set(name,handler),{profileDir,safeStorage:{
    isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>Buffer.from(value).reverse()
  }});
  const status=handlers.get('route-art-status'),configure=handlers.get('route-art-configure');
  assert.deepEqual(status(),{enabled:false,external:false,stored:false});
  await assert.rejects(configure(' '.repeat(260)));
  assert.deepEqual(await configure('synthetic-illustration'),{enabled:true,external:false,stored:true});
  await assert.rejects(configure(undefined));
  process.env.QUANDECK_ATLAS_OPENAI_KEY='fixture-from-environment';
  assert.deepEqual(status(),{enabled:true,external:true,stored:true});
  assert.deepEqual(await configure(''),{enabled:true,external:true,stored:false});
  delete process.env.QUANDECK_ATLAS_OPENAI_KEY;
  assert.deepEqual(status(),{enabled:false,external:false,stored:false});
});
