import assert from 'node:assert/strict';
import {atlasCover,createAtlasPreviews} from '../src/data/placePreview';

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
