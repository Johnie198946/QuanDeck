import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {createTripMapSync} from './app/trip-map-sync.mjs';
import {createMaterialSession} from './app/online-materials.mjs';
import {mapLink} from './app/trip-map-link.mjs';
import {mapVenue,sharedVenue} from './app/trip-map-venue.mjs';
import {createHash,randomBytes} from 'node:crypto';

const url='https://www.google.com/maps/place/Ocean+Museum/data=!1s0x12:0x22!3d34.5!4d135.61';
const facts={provider:'google',id:'cid:34',name:'Ocean Museum',category:'博物馆',lat:34.5,lon:135.61};
const route='https://www.google.com/maps/dir/North/South/data=!1d135.1!2d34.1!1d135.2!2d34.2!3e3';
const id='test-trip';
const publicKey=createHash('sha256').update(JSON.stringify(['qd.map.1','google','cid:34'])).digest('hex');
const place={key:'site',name:'personal',profile:{intro:'personal notes'},capture:{url,version:'v1'}};
const add=s=>s.userPlaces.push(structuredClone(place));
function fixture(options={}){
  const sent=[],privateSaves=[];
  let library={notes:[{id,studio:{kind:'travel',userPlaces:[],favorites:['site'],mapRoutes:[]}}]};
  let queue={},subject=options.subject;
  const online={
    mapAccount:()=>subject&&{subject,storage:async interactive=>({
      save:async(ref,revision,bytes)=>{
        privateSaves.push({subject,interactive,revision,ref,card:JSON.parse(bytes)});
        await options.wait?.(privateSaves.length);
        return {revision:revision+1};
      },
    })},
    travelCatalog:()=>({saveVenue:async raw=>{
      sent.push(raw);
      const key=createHash('sha256').update(JSON.stringify(['qd.map.1',raw.provider,raw.id])).digest('hex');
      return {status:sent.length>1?'duplicate':'accepted',key};
    }}),
  };
  const sync=createTripMapSync({online,readKnowledge:()=>structuredClone(library),
    readQueue:()=>structuredClone(queue),writeQueue:value=>{queue=structuredClone(value)},
    commitSave:(value,rows)=>{
      if(options.fail)throw Error('CAS failed');
      library=JSON.parse(value);queue=structuredClone(rows);
    }});
  const edit=(change,interactive=true)=>{
    const next=structuredClone(library);
    change(next.notes[0].studio);
    assert.ok(sync.save(id,library,next,JSON.stringify(next),interactive));
  };
  return {edit,sync,privateSaves,sent,info:()=>sync.status(id),archive(){library.notes[0].archivedAt='removed'},
    switchTo(owner){subject=owner;sync.resume(true)}};
}

test('only evidence from the matching public POI can go to the catalogue',async()=>{
  const result={kind:'place',provider:'google',fields:{name:facts.name,address:'personal'}};
  const raw={final:url,name:facts.name,category:facts.category,description:'personal',images:['personal']};
  assert.deepEqual(mapVenue(result,raw),facts);
  assert.equal(mapVenue(result,{...raw,name:'Other name'}),undefined);
  assert.equal(mapVenue(result,{...raw,category:'我家 公园'}),undefined);
  assert.equal(mapVenue(result,{...raw,final:url.replace('!1s0x12:0x22','')}),undefined);
  const catalog={search:async keys=>{
    assert.deepEqual(keys,[publicKey]);
    return {mapVenues:[{...facts,key:publicKey}]};
  }};
  assert.deepEqual(await sharedVenue(mapLink(url),catalog),facts);
  assert.equal(await sharedVenue(mapLink(url.replace('34.5','35.5')),catalog),undefined);
  assert.equal(await sharedVenue(mapLink(url.replace('Ocean','Forest')),catalog),undefined);
});

test('AMap child evidence is public, while pins, fares, links and personal edits stay with their account',async()=>{
  const {readAmap}=await import('./app/trip-amap.mjs');
  const {shares,service,pois}=await import('../tests/fixtures/amap-service.mjs');
  const info=await readAmap(mapLink(shares[5]),'example-only',service);
  const plan=await readAmap(mapLink(shares[7]),'example-only',service);
  const f=fixture({subject:'one'});
  try{
    assert.equal(info.venue.id,pois[5].id);
    f.sync.rememberVenue(info.venue,[info.url]);
    f.edit(s=>{
      s.userPlaces.push({...place,capture:{url:info.url,version:'a'}});
      s.mapRoutes.push({...plan,version:'b',selected:1});
    });
    await nextTurn();
    assert.deepEqual(f.sent,[info.venue]);
    assert.doesNotMatch(JSON.stringify(f.sent),/personal|我的位置|https:|BEXAMPLE00|照片|showpic|fare|origin/);
    assert.equal(f.privateSaves.length,2);
    assert.ok(f.privateSaves.every(item=>item.subject==='one'));
    const cards=f.privateSaves.map(s=>s.card);
    assert.equal(cards.find(c=>c.type==='route').data.options[1].fare,'¥7');
    assert.equal(cards.find(c=>c.type==='place').data.intro,'personal notes');
    f.edit(s=>{s.userPlaces[0].profile.intro='private revision'});
    await nextTurn();
    assert.deepEqual(f.sent,[info.venue,info.venue]);
    assert.equal(f.info().state,'done');
  }finally{f.sync.close()}
});

test('late provider proof is tied to a still-saved card, never published on failed CAS or archived note',async()=>{
  const bad=fixture({fail:true,subject:'one'});
  bad.sync.rememberVenue(facts,[url]);
  assert.throws(()=>bad.edit(add),/CAS/);
  await nextTurn();
  assert.equal(bad.info(),undefined);
  assert.equal(bad.sent.length+bad.privateSaves.length,0);
  bad.sync.close();
  for(const archived of [false,true]){
    const f=fixture();f.edit(add);
    f.sync.rememberVenue(facts,[url.replace('Ocean','Other')]);
    assert.equal(f.sent.length,0);
    if(archived)f.archive();
    f.sync.rememberVenue(facts,[url]);
    await nextTurn();
    assert.deepEqual(f.sent,archived?[]:[facts]);
    assert.equal(f.privateSaves.length,0);
    f.sync.close();
  }
});

test('anonymous edit and late photo update need confirmation, account changes cannot transfer ownership',async()=>{
  const f=fixture();
  f.edit(add);f.switchTo('one');
  f.edit(s=>{s.userPlaces[0].profile.intro='late'},false);
  assert.equal(f.info().state,'claim');
  assert.equal(f.privateSaves.length,0);
  f.sync.status(id,'claim');await nextTurn();
  assert.equal(f.privateSaves[0].card.data.intro,'late');
  f.switchTo('two');
  f.edit(s=>{s.userPlaces[0].profile.intro='revised'});
  assert.equal(f.info().state,'account');
  f.sync.status(id,'claim');await nextTurn();
  assert.equal(f.privateSaves.length,1);
  f.switchTo('one');await nextTurn();
  assert.equal(f.info().state,'claim');
  f.sync.status(id,'claim');await nextTurn();
  assert.deepEqual(f.privateSaves.map(s=>s.subject),['one','one']);
  assert.equal(f.info().state,'done');
  f.sync.close();
});

test('a slow upload and a new selection preserve the CAS revision and the newest route',async()=>{
  let release;
  const f=fixture({subject:'one',wait:n=>n===1?new Promise(resolve=>{release=resolve}):undefined});
  f.edit(s=>s.mapRoutes.push({url:route,version:'1',selected:0,stops:[{label:'A'},{label:'B'}]}));
  await nextTurn();
  f.edit(s=>{s.mapRoutes[0].selected=1;s.mapRoutes[0].version='2'});
  assert.equal(f.privateSaves.length,1);
  f.sync.rememberVenue(facts,[url]);f.edit(add);
  await nextTurn();
  assert.deepEqual(f.sent,[facts]);
  release();await nextTurn();
  assert.deepEqual(f.privateSaves.map(s=>s.revision),[0,1,0]);
  assert.equal(f.privateSaves[0].ref,f.privateSaves[1].ref);
  assert.equal(f.privateSaves[1].card.data.selected,1);
  assert.equal(f.info().state,'done');
  f.sync.close();
});

test('passive startup never opens a recovery dialog and cancellation never writes a material',async()=>{
  let requests=0,prompts=0;
  const common={subject:'a'.repeat(64),active:()=>{},request:async(path,params)=>{
    assert.equal(params.method,undefined);requests++;return {items:[]};
  }};
  const session=createMaterialSession({...common,devices:{generate:async()=>randomBytes(32),exportKey:async()=>{prompts++;return false}}});
  await assert.rejects(session.mapStorage(),{sync:'key'});
  assert.equal(prompts,0);
  await assert.rejects(session.mapStorage(true),{sync:'key'});
  assert.equal(requests,1);assert.equal(prompts,1);
  const locked=createMaterialSession({...common,
    request:async()=>({items:[{id:'b'.repeat(32),keyId:'c'.repeat(32)}]}),
    devices:{unlock:async()=>{prompts++;throw Error('cancelled')}}});
  await assert.rejects(locked.mapStorage(),{sync:'key'});assert.equal(prompts,1);
  await assert.rejects(locked.mapStorage(true),{sync:'key'});assert.equal(prompts,2);
});
