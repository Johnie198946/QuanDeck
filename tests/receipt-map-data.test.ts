import assert from 'node:assert/strict';
import {receiptMapData} from '../src/data/maps/receiptMapData';
import type {NoteReceipt,ReceiptAnchor} from '../src/data/noteReceipts';

const routeUrl='https://www.google.com/maps/dir/?api=1&origin=East+Pier&destination=City+Museum&travelmode=walking';
const image='![城市博物馆入口](https://example.org/museum.jpg)';
const reply:NoteReceipt={id:'sights',kind:'回复',title:'推荐景点',text:[
  '### 1. 城市博物馆｜参观',image,
  '### 2. 河岸公园｜散步','在东门开放。',
  '### 3. 沙漠日落之旅','![越野车](https://example.org/tour.jpg)',
].join('\n\n'),at:'2026-12-01',taskId:'t',projectId:'p',projectName:'旅行'};
const route={...reply,id:'journey',title:'查询路线',text:'[步行导航]('+routeUrl+')'};
const anchor:ReceiptAnchor={key:'a',noteId:'n',lineIndex:0,quote:'哪里好玩',receipts:[reply,route]};
const layers=receiptMapData([anchor,anchor],'测试市');
assert.deepEqual(layers.places.map(p=>[p.label,p.address]),[['城市博物馆','城市博物馆 测试市'],['河岸公园','河岸公园 测试市']]);
assert.deepEqual(layers.places[0].receiptPhotos,['https://example.org/museum.jpg']);
assert.equal(layers.places[1].receiptPhotos,undefined,'never borrow a photo from another venue');
const bilingual=receiptMapData([{...anchor,receipts:[{...reply,text:['### 1. 城市博物馆｜参观',image,
  '[Google Maps](https://www.google.com/maps/search/?api=1&query=City+Museum&query_place_id=MuseumId)',
  '![其他角度](<https://example.org/east-entrance.jpg>)','![无效](https://user:pass@example.org/private.jpg)'].join('\n')}]}]);
assert.deepEqual(bilingual.places.map(p=>[p.label,p.placeId,p.receiptPhotos]),[
  ['城市博物馆','MuseumId',['https://example.org/museum.jpg','https://example.org/east-entrance.jpg']]]);
assert.equal(layers.routes.length,1);
assert.deepEqual(layers.routes[0].legs,[{from:0,to:1,mode:'walking'}]);
assert.deepEqual(layers.routes[0].stops?.map(s=>s.label),['East Pier','City Museum']);
const codeFence=String.fromCharCode(96).repeat(3);
const text=[codeFence+'text','[示例路线]('+routeUrl+')',codeFence,
  '[地图位置](https://www.google.com/maps/search/?api=1&query=Named+Park&query_place_id=Place123)'].join('\n');
const explicit=receiptMapData([{...anchor,receipts:[{...reply,text}]}]);
assert.equal(explicit.routes.length,0);
assert.deepEqual(explicit.places.map(p=>[p.label,p.placeId]),[['Named Park','Place123']]);
assert.deepEqual(receiptMapData([{...anchor,receipts:[{...route,kind:'提醒'},{...route,id:'silent',silent:true}]}]),{places:[],routes:[]});
console.log('Note reply map data: named topics, standalone pins, explicit route legs, deduplication and ignored non-results passed.');


const edited=receiptMapData([anchor], '测试市', {sights:'### 1. 新城公园｜参观'});
assert.deepEqual(edited.places.map(p=>p.label),['新城公园']);
assert.equal(edited.routes.length,1);
