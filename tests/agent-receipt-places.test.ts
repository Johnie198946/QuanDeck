import assert from 'node:assert/strict';
import {legacyReceiptPlaces,readReceiptPlaces,receiptPlacePoint} from '../src/data/maps/receiptPlaces';
import {readReceiptRoute} from '../src/data/maps/confirmedRoute';
import {receiptMapData} from '../src/data/maps/receiptMapData';
import {receiptRouteFigures} from '../src/components/results/receiptRouteFigures';
import type {ReceiptAnchor} from '../src/data/noteReceipts';

const card=readReceiptPlaces({kind:'places',title:'京都赏秋',places:[
  {name:'清水寺',description:'沿石阶赏枫',sourceUrl:'https://example.org/kiyomizu',photoUrl:'https://example.org/trees.jpg',placeId:'k1'},
  {name:'清水寺',placeId:'k1'},
  {name:'第二地点',lat:123,lon:-301,sourceUrl:'javascript:alert(1)',photoUrl:'https://user:pass@example.org/one.jpg'},
]});
assert.equal(card?.places.length,2);
assert.deepEqual(card?.places[1],{name:'第二地点'});
assert.deepEqual(receiptPlacePoint(card!.places[0],'京都'),{label:'清水寺',placeId:'k1',receiptPhotos:['https://example.org/trees.jpg']});
const old=legacyReceiptPlaces('几个适合拍照的地点\n\n### 1. The View at The Palm｜看棕榈岛全景\n可拍完整岛形。\n![The View at The Palm 视角](https://example.org/palm.jpg)\n\n2. **Palm West Beach**：看海边日落\n3. **注意事项**：避开正午', '推荐迪拜游玩点');
assert.deepEqual(old?.places.map(x=>x.name),['The View at The Palm','Palm West Beach']);
assert.equal(old?.places[0].photoUrl,'https://example.org/palm.jpg');
assert.equal(old?.places[1].photoUrl,undefined);
assert.equal(old?.places[1].description,'看海边日落');
const table=legacyReceiptPlaces('| 地点 | 玩法 |\n| --- | --- |\n| 清水寺 | 看红叶 |\n| 伏见稻荷 | 走鸟居 |','京都有哪些游玩点，列出来');
assert.deepEqual(table?.places.map(p=>p.name),['清水寺','伏见稻荷']);
assert.equal(legacyReceiptPlaces('1. **安装**：完成安装\n2. **测试**：运行测试','部署步骤'),undefined);
assert.equal(legacyReceiptPlaces('示例\n```text\n### 1. 清水寺\n```','列出景点'),undefined);
assert.equal(legacyReceiptPlaces('| 选择 | 当地时间 |\n| --- | --- |\n| 航司 | 10:35 |','查机票'),undefined);

const route=readReceiptRoute({title:'寺庙之间步行',stops:[{id:'one',label:'东门寺'},{id:'two',label:'西门寺'}],legs:[{from:'one',to:'two',mode:'walking'}]})!;
assert.ok(route);assert.equal(readReceiptRoute({...route,legs:[{...route.legs[0],to:'absent'}]}),undefined);
const anchor:ReceiptAnchor={key:'x',noteId:'n',lineIndex:1,quote:'列出景点和路线',receipts:[{id:'r',at:'2026-01-15',kind:'回复',projectId:'p',projectName:'旅行',taskId:'t',title:'推荐',text:'建议游玩',travelCards:[card!,{...route,kind:'route'}]}]};
const layers=receiptMapData([anchor],'京都');assert.deepEqual(layers.places.map(p=>p.label),['清水寺','第二地点']);assert.equal(layers.routes.length,1);
const legacy=receiptMapData([{...anchor,receipts:[{...anchor.receipts[0],travelCards:undefined,text:'- **祇园白川**：沿河散步\n- **三条大桥**：看鸭川'}]}],'京都');
assert.deepEqual(legacy.places.map(p=>p.label),['祇园白川','三条大桥']);
const edited=receiptMapData([anchor],'京都',{r:'已经改为文字'});assert.deepEqual(edited,{places:[],routes:[]});

type Block={type:string;tagName?:string;value?:string;children?:Block[]};
const el=(tagName:string,...children:Block[]):Block=>({type:'element',tagName,children});
const text=(value:string):Block=>({type:'text',value});
const tree={type:'root',children:[el('ul',el('li',text('旅馆 → 京都站 → 祇园')),el('li',text('清水寺值得拍照')))]};
receiptRouteFigures()(tree,{value:'以下是游玩路线'});assert.equal(tree.children.filter(b=>b.tagName==='pre').length,1);
console.log('Agent sightseeing cards, structured routes, legacy place lists, directions and map projections passed.');

const clustered='**建议优先清水寺、伏见稻荷大社和二条城**\n\n1. 东山：清水寺 + 三年坂、二年坂 + 八坂神社\n2. **二条城**：看建筑';
const question='第一次来这里，建议去哪里合适？';
const highlights=legacyReceiptPlaces(clustered,question);
assert.deepEqual(highlights?.places.map(p=>p.name),['清水寺','伏见稻荷大社','二条城','三年坂','二年坂','八坂神社']);
assert.equal(highlights?.places[0].area,'东山');
const guided=receiptMapData([{...anchor,quote:question,receipts:[{...anchor.receipts[0],text:clustered,travelCards:undefined}]}]);
assert.deepEqual(guided.places.map(point=>point.label),highlights?.places.map(p=>p.name));
assert.deepEqual(guided.routes,[]);
