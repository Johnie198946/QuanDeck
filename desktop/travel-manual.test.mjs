import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureCatalog} from '../tests/fixtures/atlas/catalog.mjs';
import {batches} from '../tests/fixtures/atlas/publications.mjs';
import {desktopPlaceReader} from './app/travel-place-groups.mjs';
import {osmCredit} from './app/travel-open-places.mjs';
import {publicKey} from './app/travel-place-keys.mjs';
import {catalogVenues} from './app/travel-query.mjs';

function setup(cloud=fixtureCatalog,items=[]){
  const sent=[],local=[];
  const read=desktopPlaceReader(()=>({search(keys,...args){
    sent.push(keys);
    return cloud.search(keys,...args);
  }}),{
    find(query){
      local.push(query);
      return {status:'ok',items,city:'大阪市',timestamp:'2026-01-01T00:00:00Z',credit:osmCredit,
        license:'https://www.openstreetmap.org/copyright'};
    },
    search(query){
      local.push(query);
      return {status:'empty',items:[],city:query.area,timestamp:'2026-01-01T00:00:00Z',credit:osmCredit,
        license:'https://www.openstreetmap.org/copyright'};
    }
  });
  return {sent,local,find:(question,area='日本')=>read({kind:'catalog',question,area,page:0})};
}

test('a city or landmark cannot hide an unsupported qualifier in the manual field',async()=>{
  const {find,sent,local}=setup();
  for(const q of ['京都一个不存在的店名','京都超市','东京机场','大阪站','名古屋站','京都地铁站','北京环球影城',
    '京都清水寺的地铁站','清水寺星巴克','清水寺附近超市','京都药妆店','京都站拉面','京都拉面和寿司',
    '京都拉面，禁止联网','京都拉面，只查本机','只查云库，大阪环球影城','京都咖啡，只查云库','京都机场的纪念品店']){
    const reply=await find(q,'京都');
    assert.deepEqual(reply.rows,[],q);
    assert.equal(sent.length+local.length,0,q);
  }
  assert.deepEqual((await find('清水寺旁边的博物馆','京都')).rows.map(r=>r.name),['京都国立博物馆']);
  for(const q of ['日本京都府京都市附近还有哪些值得去的','京都有什么必玩的地方','京都观光攻略','京都日式庭园']){
    assert((await find(q)).rows.length>0,q);
  }
});

test('only manual aliases select existing map categories, with the original source constraints',async()=>{
  const {find,sent,local}=setup();
  await find('京都咖啡和纪念品店');
  assert.deepEqual(local.map(q=>q.topic).sort(),['cafe','gift']);
  await find('只查本机 京都伴手礼');
  assert.deepEqual(local.at(-1),{area:'京都',topic:'gift',limit:3,offset:0});
  await find('京都咖啡，禁止联网');
  assert.deepEqual(local.at(-1),{area:'京都',topic:'cafe',limit:3,offset:0});
  assert.equal(local.length,4);
  assert.deepEqual(sent,[]);
  assert.equal(catalogVenues('京都咖啡','京都'),undefined);
  assert.equal(catalogVenues('京都伴手礼','京都'),undefined);
});

test('manual dish filters apply to the verified publication before truncation and never send the dish',async()=>{
  const {find,sent,local}=setup({search:()=>({items:structuredClone(batches.flat())})});
  for(const [q,expected] of [['东京拉面馆',['六厘舍 东京站店']],['福冈拉面',['博多一双 博多站东本店']],
    ['京都豆腐',['奥丹清水','豆水楼 祇园店']],['京都乌冬面',['京都祇园 Okaru','山元面藏']],['京都寿司',[]]]){
    const reply=await find(q);
    assert.deepEqual(reply.rows.map(r=>r.name),expected,q);
    assert.match(reply.notice,/餐厅名录/);
    assert.deepEqual(sent.at(-1),sent[0]);
  }
  assert.equal(sent.length,5);
  assert(sent[0].length>0&&sent[0].every(key=>/^[a-f0-9]{64}$/.test(key)));
  assert.deepEqual(local,[]);
});

test('short names preserve distinct locations and only use approved keys',async()=>{
  const {find,sent}=setup();
  const parks=await find('东京迪士尼');
  assert.deepEqual(parks.rows.map(r=>r.name),['东京迪士尼乐园','东京迪士尼海洋']);
  assert.equal(parks.city,'千叶');
  assert.deepEqual(sent[0],parks.rows.map(r=>publicKey('name',r.name)));
  assert.equal((await find('京都火车站')).city,'京都');
  const station=sent.at(-1);
  await find('京都站');
  assert.deepEqual(sent.at(-1),station);
  assert.equal((await find('东京火车站')).rows[0].name,'东京站丸之内站舍');
  assert.equal((await find('京都伏见稻荷')).rows[0].name,'伏见稻荷大社');
});

test('an exact Osaka map alias checks the object and both names even when offline',async()=>{
  const raw={id:5695002,type:'relation',lat:34.6657375,lon:135.432598,
    source:'https://www.openstreetmap.org/relation/5695002',
    tags:{name:'ユニバーサル・スタジオ・ジャパン','name:zh':'日本环球影城',tourism:'theme_park'}};
  const {find,local,sent}=setup(fixtureCatalog,[raw]);
  const result=await find('大阪的环球影城，禁止联网');
  assert.deepEqual(result.rows.map(r=>r.name),['日本环球影城']);
  assert(result.rows[0].localPicturesOnly);
  assert.deepEqual(local,[{area:'大阪',name:'日本环球影城',limit:6}]);
  assert.deepEqual(sent,[]);
  for(const other of [{id:1,source:'https://www.openstreetmap.org/relation/1'},
    {tags:{...raw.tags,name:'別館'}},{tags:{...raw.tags,'name:zh':'环球影城站'}}]){
    const wrong=setup(fixtureCatalog,[{...raw,...other}]);
    assert.deepEqual((await wrong.find('USJ','大阪')).rows,[]);
    assert.equal(wrong.local.length,1);
    assert.deepEqual(wrong.sent,[]);
  }
});
