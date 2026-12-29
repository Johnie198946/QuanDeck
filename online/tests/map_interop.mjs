// Real desktop reader, CAS outbox, encrypted material protocol and ASGI store.
// The fixture process uses disposable accounts, a temporary DB and no sockets.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createOnlineClient} from '../../desktop/app/online-client.mjs';
import {createTripMapSync} from '../../desktop/app/trip-map-sync.mjs';
import {createMapImporter} from '../../desktop/app/trip-map-import.mjs';
import {mapLineStyle} from '../../desktop/app/trip-map-link.mjs';
import {openMaterial} from '../../desktop/app/online-materials.mjs';

const child=spawn(process.env.PYTHON||'python3',['-m','online.tests.interop'],{stdio:['pipe','pipe','inherit']});
const exit=once(child,'exit');
const reader=createInterface({input:child.stdout})[Symbol.asyncIterator]();
async function call(data){
  child.stdin.write(JSON.stringify(data)+'\n');
  const line=await reader.next();
  if(line.done)throw Error('fixture exited');
  return JSON.parse(line.value);
}
const origin='/quandeck/v1',keys=new Map(),published=[],results=[];
let online=true,actor='q',lose=0,ref;
const client=createOnlineClient({
  devices:{
    generate:async()=>randomBytes(32),
    async exportKey(owner,key){keys.set(owner,Buffer.from(key));return true},
    async load(owner){return Buffer.from(keys.get(owner))},
    async unlock(owner){return Buffer.from(keys.get(owner))},
  },
  async fetcher(url,{method,body,headers,credentials}){
    assert.equal(credentials,'omit');
    const path=new URL(url).pathname;
    if(path==='/api/v1/auth/phone/login')return Response.json({success:true,token:actor.repeat(32)});
    if(!online)throw Error('offline');
    if(path.startsWith(origin+'/travel/')){
      assert.equal(headers.Authorization,undefined);
      if(path.endsWith('/cards'))published.push(JSON.parse(body));
    }else if(method==='PUT'){
      assert.ok(headers.Authorization);
      assert.deepEqual(Object.keys(JSON.parse(body)).sort(),['contentTag','header','keyId','payload']);
      assert.doesNotMatch(body,/bay-note|account-private|PRIVATE-ROUTE|PRIVATE-EDIT/);
    }
    const {data,status}=await call({path,method,headers,body});
    if(method==='PUT'){
      results.push([status,data.revision,data.unchanged]);
      if(lose>0){lose--;throw Error('lost acknowledgement')}
    }
    if(path.endsWith('/cards'))ref=data.key;
    return Response.json(data,{status});
  }
});
const login=async who=>{actor=who;assert.equal((await client.command({op:'login',phone:'13800000000',code:'000000'})).signedIn,true)};
const id='bay-note',root={schema:1,notes:[{id,body:'PRIVATE-UNRELATED',attachments:[],studio:{kind:'travel',favorites:[],userPlaces:[],mapRoutes:[]}}]};
const bytes=Buffer.concat([Buffer.from([255,216,255]),Buffer.from('account-private-pixels'),randomBytes(512)]);
const url='https://www.google.com/maps/place/Bay+Museum/data=!1s0x11:0x22!3d34.5!4d135.61';
const routeUrl='https://www.google.com/maps/dir/South/North/data=!1d135.5!2d34.7!1d135.76!2d34.98!3e3';
let library=root,queue={},tick=Date.now();
const create=()=>createTripMapSync({
  online:client,readKnowledge:()=>structuredClone(library),readQueue:()=>structuredClone(queue),
  writeQueue:state=>{queue=structuredClone(state)},now:()=>tick,
  commitSave:(data,state)=>{library=JSON.parse(data);queue=structuredClone(state)},
  readAttachment:async file=>{assert.equal(file,'pic1');return bytes}
});
let sync=create();
const save=edit=>{
  const next=structuredClone(library);edit(next.notes[0].studio,next.notes[0]);
  assert.ok(sync.save(id,library,next,JSON.stringify(next)));
  assert.doesNotMatch(JSON.stringify(queue),/PRIVATE-|account-private|bay-note|\/maps\/|pic1/);
};
const wait=async fn=>{
  for(let i=0;i<300;i++){
    if(fn(sync.status(id)))return;
    await delay(25);
  }
  assert.fail('Timed out at '+JSON.stringify(sync.status(id)));
};
const done=()=>wait(s=>s.state==='done'&&s.shared!=='waiting');
const open=async item=>{
  const owner=client.mapAccount().subject;
  const res=await call({method:'GET',path:origin+'/materials/'+item.id,headers:{Authorization:'Bearer '+actor.repeat(32)}});
  assert.equal(res.status,200);
  return openMaterial(keys.get(owner),owner,res.data,true).bytes;
};
try{
  const importer=createMapImporter({rememberVenue:sync.rememberVenue,browse:async()=>({
    final:url,name:'Bay Museum',category:'博物馆',address:'Bay Rd',description:'public',images:[],
  })});
  await importer.read(url);
  assert.equal(published.length,0);
  save((s,n)=>{
    n.attachments.push({id:'pic1',type:'image/jpeg',size:bytes.length});
    s.userPlaces.push({key:'v',name:'PRIVATE-EDIT',profile:{intro:'account-private-text'},
      capture:{version:'1',url,album:{photos:[{fileId:'pic1',credit:'private-credit'}]}}});
    s.favorites.push('v');
  });
  await wait(s=>s.shared==='accepted'&&s.state==='signin');
  assert.deepEqual(published,[{venue:{provider:'google',id:'cid:34',name:'Bay Museum',category:'博物馆',lat:34.5,lon:135.61}}]);
  assert.equal((await client.travelCatalog().search([ref])).mapVenues[0].name,'Bay Museum');
  const backup=createMapImporter({catalog:client.travelCatalog,browse:async()=>{throw Error('unavailable')}});
  assert.match((await backup.read(url)).notice,/共享地点库/);
  await login('q');
  sync.resume();
  assert.equal(sync.status(id).state,'claim');
  assert.deepEqual((await client.command({op:'list'})).files,[]);
  sync.status(id,'claim');
  await done();
  let files=(await client.command({op:'list'})).files;
  assert.equal(files.length,2);
  const photo=files.find(f=>f.name.endsWith('.jpg'));
  assert.deepEqual(await open(photo),bytes);
  const place=files.find(f=>f.name.endsWith('.json'));
  const card=JSON.parse(await open(place));
  assert.equal(card.files[0].id,photo.id);
  assert.equal(card.data.intro,'account-private-text');
  assert.ok(!JSON.stringify(card).includes('PRIVATE-UNRELATED'));
  save(s=>{s.userPlaces[0].capture.version='2'});
  await done();
  assert.equal(sync.status(id).shared,'duplicate');
  assert.equal(results.at(-1)[2],true);
  assert.equal((await client.command({op:'list'})).files.length,2);
  save(s=>{s.userPlaces[0].profile.tips='edited-private-field';s.userPlaces[0].capture.version='3'});
  await done();
  assert.equal((await client.command({op:'list'})).files.find(f=>f.id===place.id).revision,2);
  online=false;
  save(s=>s.mapRoutes.push({version:'route-1',url:routeUrl,stops:[{label:'PRIVATE-ROUTE'},{label:'North'}],
    selected:0,options:[{fare:'¥5',steps:[{style:mapLineStyle('bus',{color:'117533'})}]}]}));
  await wait(s=>s.state==='retry');
  sync.close();client.logout();online=true;tick+=120001;
  await login('w');
  sync=create();sync.resume();
  assert.equal(sync.status(id).state,'account');
  sync.status(id,'claim');
  assert.deepEqual((await client.command({op:'list'})).files,[]);
  client.logout();
  await login('q');sync.resume();await done();
  files=(await client.command({op:'list'})).files;
  const route=files.find(f=>f.name.startsWith('路线'));
  assert.equal(JSON.parse(await open(route)).data.options[0].steps[0].style.color,'#117533');
  assert.equal(published.length,3);
  lose=2;
  save(s=>{s.mapRoutes[0].version='route-2';s.mapRoutes[0].selected=1;s.mapRoutes[0].options.push({fare:'¥8',steps:[]})});
  await wait(s=>s.state==='retry');
  tick+=120001;sync.resume();await done();
  files=(await client.command({op:'list'})).files;
  assert.equal(files.find(f=>f.id===route.id).revision,2);
  assert.equal(JSON.parse(await open(route)).data.selected,1);
  save(s=>delete s.mapRoutes);
  await done();
  assert.equal((await client.command({op:'list'})).files.length,2);
  assert.equal((await call({op:'inspect',absent:['PRIVATE-EDIT','PRIVATE-ROUTE','private-credit','edited-private-field',
    'account-private-text','account-private-pixels','PRIVATE-UNRELATED','bay-note',url,routeUrl]})).data.ok,true);
  console.log('PASS map import → transactional save → anonymous venue + private card, deduped photo, route, edit, delete, isolated accounts, reconnect and lost responses.');
}finally{
  sync.close();client.logout();child.stdin.end();
  assert.equal((await exit)[0],0);
}
