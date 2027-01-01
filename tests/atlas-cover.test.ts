import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {atlasCover,createAtlasPreviews} from '../src/data/placePreview';
import {createAtlasThumbnails} from '../src/data/maps/atlasThumbnails';

const url=(n:number)=>'https://www.t-react.com/quandeck/v1/travel/media/'+n.toString(16).padStart(64,'0')+'.jpg';
const image='data:image/jpeg;base64,aW1hZ2U=';
let clock=1;
const memory=createAtlasPreviews(2*image.length,()=>clock);
for(const ext of ['webp','png','jpg'])assert(atlasCover(url(0).replace('.jpg','.'+ext)));
for(const bad of [url(1).replace('www.t-react.com','cdn.example.org'),url(2).replace('https:','http:'),
  url(1).replace('/media/','/materials/'),url(2).replace('000','00'),url(1)+'?lang=zh',url(1)+'#fragment',
  url(1).replace('.jpg','.svg'),url(1).replace('www.','user@www.'),image]){
  assert(!atlasCover(bad));
  memory.put(bad,image);
  assert.equal(memory.get(bad),undefined);
}
for(const data of ['',url(3),'data:image/svg+xml;base64,YQ==','data:image/jpeg;base64,%00',image.repeat(4)]){
  memory.put(url(1),data);
  assert.equal(memory.get(url(1)),undefined);
}
memory.put(url(1),image);
memory.put(url(1),image);
memory.put(url(2),image);
assert.equal(memory.get(url(1)),image);
memory.put(url(3),image);
assert.equal(memory.get(url(1)),undefined);
assert.equal(memory.get(url(2)),image);
memory.remove(url(2));
assert.equal(memory.get(url(2)),undefined);
clock+=600_000;
assert.equal(memory.get(url(3)),undefined);
const bounded=createAtlasPreviews();
for(let i=0;i<=64;i++)bounded.put(url(i),image);
assert.equal(bounded.get(url(0)),undefined);
assert.equal(bounded.get(url(1)),image);
assert.equal(bounded.get(url(64)),image);
assert.equal(createAtlasPreviews().get(url(64)),undefined);
console.log('Public travel previews · fixed media names, memory isolation, size, eviction and expiry passed');

test('a late native image survives an HTTPS failure in either order, but cannot replace a decoded original',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const order of ['native-first','https-fails-first','https-decodes']){
    let resolve!:(data:string)=>void;
    const read=createAtlasThumbnails(()=>new Promise(done=>{resolve=done}));
    const sources:string[]=[];
    const card=read(url(0),value=>sources.push(value),()=>assert.fail('lost a usable image'));
    t.mock.timers.tick(1800);
    assert.deepEqual(sources,['']);
    if(order==='https-fails-first')card.broken('');
    if(order==='https-decodes')assert(card.decoded(''));
    resolve(image);await tick();
    if(order==='native-first')card.broken('');
    if(order==='https-decodes')assert.deepEqual(sources,['']);
    else{
      assert.deepEqual(sources,['',image]);
      assert(!card.decoded(''));
      assert(card.decoded(image));
    }
    t.mock.timers.tick(12000);
  }
});

test('visible copies share a bounded queue, withdrawn cards cannot trigger fallbacks or occupy queued slots',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const pending=new Map<string,(value:string)=>void>();
  const sent:string[]=[],received:string[]=[];
  const watch=createAtlasThumbnails(src=>new Promise(resolve=>{sent.push(src);pending.set(src,resolve)}));
  assert.throws(()=>watch('https://example.org/photo',assert.fail,assert.fail));
  const cards=Array.from({length:1200},()=>watch(url(0),v=>received.push(v),()=>assert.fail()));
  assert.deepEqual(sent,[url(0)]);
  cards[0].close();
  const other=[1,2,3,4,5].map(n=>watch(url(n),v=>received.push(v),()=>assert.fail()));
  other[3].close();
  assert.deepEqual(sent,[0,1,2,3].map(url));
  pending.get(url(0))!(image);await tick();
  assert.deepEqual(sent,[0,1,2,3,5].map(url));
  assert.equal(received.length,1199);
  for(const card of cards.slice(1))assert(card.decoded(image));
  const cached=watch(url(0),v=>received.push(v),()=>assert.fail());
  assert(cached.decoded(image));
  assert.equal(sent.length,5);
  for(const card of other)card.close();
  t.mock.timers.tick(13000);
  assert.equal(received.length,1200);
  assert(received.every(v=>v===image));
});

test('a refused or mismatched native file releases its slot without trying the same URL again',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let failures=0;
  const read=createAtlasThumbnails(async src=>{
    if(src===url(2))return image;
    throw Error('Error invoking remote method: QD_ATLAS_MEDIA_BLOCKED 429');
  },1);
  const sources:string[]=[];
  const open=(n:number)=>read(url(n),v=>sources.push(v),()=>failures++);
  open(1);open(1);
  const good=open(2);
  await tick();
  assert(good.decoded(image));
  t.mock.timers.tick(13000);
  assert.deepEqual(sources,[image]);
  assert.equal(failures,2);
});

test('disconnected native reads release their slot, corrupt images are not cached and failures fire once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let calls=0,failures=0;
  const read=createAtlasThumbnails(()=>++calls===1?new Promise(()=>{}):Promise.resolve(image),1);
  const sources:string[]=[];
  const open=(n:number)=>read(url(n),v=>sources.push(v),()=>failures++);
  const first=open(1),second=open(2);
  t.mock.timers.tick(1800);
  first.broken('');
  assert.equal(failures,0);
  t.mock.timers.tick(9200);await tick();
  assert.equal(calls,2);
  assert.equal(failures,1);
  second.broken(image);
  assert.deepEqual(sources,['',image,'']);
  second.broken('');second.broken('');
  assert.equal(failures,2);
  const again=open(2);await tick();
  assert.equal(calls,3);
  assert(again.decoded(image));
  t.mock.timers.tick(13000);
  assert.equal(failures,2);
});
