import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import links from './app/travel-guide-links.json' with {type:'json'};
import {queryPlaces,lookupStops} from './app/travel-search.mjs';
import {areaOf,queryAreas,destinationArea} from './app/travel-query.mjs';
import {publicKey,venueIdentity,permitSearch,filterKey,guidePaused} from './app/travel-place-keys.mjs';
import {directLookup,resolveName} from './app/travel-name-lookup.mjs';
import {placeCommands} from './app/travel-place-command.mjs';
import {readPlaceGroups} from './app/travel-place-groups.mjs';
import {guideKeys} from './app/travel-guide-routing.mjs';
import {selection} from './app/travel-catalog.mjs';

const gate=permitSearch(JSON.parse(readFileSync(new URL('./app/travel-search-allow.json',import.meta.url))));
const search=(catalog,question,page=0)=>queryPlaces(catalog,{kind:'catalog',question,page},AbortSignal.timeout(2200));
const entry=name=>links.find(row=>row.forms[0]===name);
const now=()=>Math.floor(Date.now()/1000);
const city='乳头温泉乡';
const directory='https://www.city.odate.lg.jp/city/kankou/onsen_shukuhaku/onsenkyo/yukisawa';
const inn='妙乃汤温泉旅馆';
const lodging='https://tazawako-kakunodate.com/spots/5994/';

// Only approved, public identities are real. All prose and responses
// below are synthetic. No network or local trip is needed for these tests.
function guideRow(name=inn,source=lodging){
  const {region,guide:key}=entry(name);
  const guide={checked:now(),references:[['测试案内',source]],activity:'合成说明用于单测。先在测试展厅了解线路。',
    food:'按示例活动选午餐。',transit:'从示例站步行抵达。',stay:'选择示例住宿点。',caution:'本案例仅限核对规则。'};
  const row={key,atlas:1,recorded:now(),name,local:'',region,source,guide};
  assert.equal(gate.approved('guide',venueIdentity(row)),key);
  return row;
}
function sample(rows,reads=[]){
  return {async search(keys,signal,page=0){
    signal.throwIfAborted();
    assert(keys.length>0&&keys.length<=4&&new Set(keys).size===keys.length);
    assert(keys.every(k=>/^[a-f0-9]{64}$/.test(k)));
    reads.push({keys,page});
    return {items:page?[]:rows.filter(r=>keys.includes(r.key))};
  }};
}

test('public area spellings do not turn an ordinary verb into a destination or an area filter into a misspelt inn',async()=>{
  for(const [q,area]of [['能带','能代'],['能帶','能代'],['Noshiro','能代'],['八戸','八户'],['大館','大馆'],
    ['五能線','五能线'],['田沢湖','田泽湖'],['奥入瀬渓流','奥入濑溪流'],['乳頭温泉郷',city],['八甲田','八甲田山']]){
    assert.equal(areaOf(q),area);
    assert.equal(destinationArea(q).city,area);
  }
  for(const text of ['能带孩子去吗','能带上飞机吗','我能带','不能带','能带宠物吗'])assert.deepEqual(queryAreas(text),[]);
  assert(!queryAreas('香港大館').includes('大馆'));
  for(const name of ['青森','大馆','弘前','秋田市','八户','田泽湖']){
    const reads=[];
    assert.equal(directLookup(name+'温泉'),undefined);
    await search(sample([],reads),name+'温泉');
    assert.equal(reads[0].keys[0],filterKey({city:name,labels:['onsen']}));
  }
  assert.equal(areaOf('日本·秋田·田泽湖·乳头温泉乡'),city);
  assert.equal(areaOf('日本·青森·五能线·秋田'),'五能线');
});

test('every guide route is an allowed key with a full public identity and no local response data',()=>{
  assert.equal(new Set(links.map(row=>row.guide)).size,links.length);
  for(const x of links){
    assert(gate.includesKey(x.guide)&&x.region.startsWith('日本·')&&x.forms[0]);
    assert(Object.keys(x).every(k=>['guide','region','forms','kind','topics','stay','pause'].includes(k)));
    assert.equal(resolveName(x.forms[0],x.region,false)?.items[0].name,x.forms[0],x.forms[0]);
  }
  assert.equal(directLookup('查一下鶴の湯別館').primary,'鹤之汤别馆 山之宿');
  assert.equal(directLookup('查一下鶴の湯温泉本館').primary,'鹤之汤温泉本馆');
  assert.equal(directLookup('蟹場温泉').primary,'蟹场温泉');
  assert.equal(directLookup('孫六温泉').primary,'孙六温泉 六庵');
  assert.equal(directLookup('カフェ＋ペンション サウンズグッド').primary,'田泽湖 Sounds Good 民宿');
  assert.equal(directLookup('STAND UP! TAZAWAKO').primary,'田泽湖立桨体验');
});

test('guide-only responses require the exact row and a current authorized response on every read',async()=>{
  const row=guideRow();
  const ok=await search(sample([row]),'妙乃湯');
  assert.equal(ok.rows.length,1);
  const [card]=ok.rows;
  assert.equal(card.play,'先在测试展厅了解线路。');
  assert.equal(card.source,lodging);
  assert(!card.point&&!card.photo);
  assert.deepEqual((await queryPlaces(sample([row]),{kind:'guide',area:card.region,center:card.source,question:card.name})).guide,row.guide);
  for(const records of [[],[row,row],...[{name:'附近分馆'},{recorded:now()-181*86400},{source:'https://example.com/'},
    {point:[140,40]},{atlas:0},{region:'日本·青森'},{photo:{url:'https://example.com/c.jpg'}},
    {guide:{...row.guide,checked:now()-181*86400}},{guide:{...row.guide,activity:'https://example.com/'}}
  ].map(p=>[{...row,...p}])])assert.deepEqual((await search(sample(records),inn)).rows,[]);
  const denied=await search({search:async()=>{throw Object.assign(Error('forbidden'),{status:403})}},inn);
  assert.equal(denied.issue,'denied');
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(queryPlaces(sample([row]),{kind:'catalog',question:inn},controller.signal),{name:'AbortError'});
});

test('two inns on the same public page keep separate names and sources after exact lookup',async()=>{
  const names=['雪泽温泉 大雪旅馆','雪泽温泉 清风庄'];
  const rows=names.map(name=>guideRow(name,directory));
  const result=await lookupStops(sample(rows),names.map((n,i)=>['p'+i,n,rows[i].region]),AbortSignal.timeout(1000));
  assert.deepEqual(result.map(r=>r.name),names);
  assert.notEqual(venueIdentity(result[0]),venueIdentity(result[1]));
  for(const row of rows){
    const [hit]=(await search(sample(rows),row.name)).rows;
    assert.equal(hit.name,row.name);
    assert.equal(hit.source,directory);
  }
});

test('a paused property stays addressable with the warning but is absent from general and inn searches',async t=>{
  t.mock.method(Date,'now',()=>Date.parse('2027-01-01T02:00:00Z'));
  const closed=guideRow('大釜温泉','https://tazawako-kakunodate.com/accommodation/11073/');
  const row=guideRow(),reads=[];
  const cat=sample([closed,row],reads);
  const hit=await search(cat,closed.name);
  assert.equal(hit.rows[0].play,closed.guide.caution);
  reads.length=0;
  for(const request of ['乳头温泉乡旅馆','乳頭温泉郷の旅館','乳头温泉乡温泉旅馆','田泽湖和八户的温泉旅馆']){
    let page=0;
    const found=[];
    do{
      const reply=await search(cat,request,page);
      found.push(...reply.rows.map(c=>c.name));
      page=reply.nextPage;
    }while(page!==undefined);
    assert.deepEqual(found,[inn]);
  }
  assert(!reads.flatMap(x=>x.keys).includes(closed.key));
  assert(!guideKeys({city,labels:['onsen'],stay:true},gate).includes(entry('黑汤温泉').guide));
  assert(!guideKeys({city:'田泽湖',labels:['onsen'],stay:true},gate).includes(entry('秋田玉川温泉').guide));
  assert(guideKeys({city:'田泽湖',labels:['onsen'],stay:true},gate).includes(entry('新玉川温泉').guide));
});

test('route and outline selection apply the local closure calendar before taking available places',async t=>{
  t.mock.method(Date,'now',()=>Date.parse('2027-01-01T02:00:00Z'));
  const source='https://ja.wikipedia.org/wiki/'+encodeURIComponent('黒湯温泉');
  const closed={...guideRow('黑汤温泉',source),point:[140,40],kind:'温泉',reason:'示例地点说明。',play:'示例推荐内容。',
    photo:{url:'https://example.com/fixture.jpg',page:'https://example.com/fixture',credit:'测试署名'}};
  const other={...closed,name:'测试市立展馆',kind:'展馆',source:'https://ja.wikipedia.org/wiki/Example'};
  const group={city:'田泽湖',key:closed.key};
  assert.deepEqual(selection([closed,other],[group],1).map(r=>r.name),[other.name]);
  assert.equal(selection([closed],[{...group,named:true}],1)[0].play,closed.guide.caution);
  assert.deepEqual(selection([{...closed,guide:null}],[{...group,named:true}],1),[]);
  const catalog={async search(keys){return {items:[closed,other].map(row=>({...row,key:keys[0]}))}}};
  const route=await queryPlaces(catalog,{kind:'chat',question:'田泽湖到青森'},AbortSignal.timeout(2000),
    undefined,undefined,{cities:['田泽湖','青森'],labels:[]});
  assert.deepEqual(route.rows.map(r=>r.name),[other.name]);
  const range={pause:['2027-01-12','2027-01-13']};
  for(const [utc,paused]of [['11T14:59:59',false],['11T15:00:00',true],['13T14:59:59',true],['13T15:00:00',false]])
    assert.equal(guidePaused(range,Date.parse('2027-01-'+utc+'Z')),paused);
});

test('an embedded 和 in a town survives lodging searches on either side of a conjunction',async()=>{
  const row=guideRow('十和田湖湖畔酒店','https://aomori-tourism.com/spot/detail_9316.html');
  const reads=[],cat=sample([row],reads);
  for(const q of ['十和田湖旅馆','十和田湖周边温泉旅馆','八户和十和田湖旅馆','十和田湖和田泽湖旅馆']){
    const result=await search(cat,q);
    assert.deepEqual(result.rows.map(x=>x.name),[row.name],q);
    assert(reads.at(-1).keys.includes(row.key));
  }
});

test('a short regional onsen alias keeps its own card and the other baths without a duplicate',async()=>{
  const lead={...guideRow('秋田温泉 里美旅馆','https://ja.wikipedia.org/wiki/'+encodeURIComponent('秋田温泉')),
    point:[140,40],kind:'温泉',reason:'示例地点说明。',play:'示例推荐内容。',
    photo:{url:'https://example.com/sample.jpg',page:'https://example.com/guide',credit:'测试署名'}};
  const bath=guideRow('秋田温泉 Relax 日归馆','https://satomionsen.com/');
  const key=filterKey({city:'秋田',labels:['onsen']});
  const reads=[],cat=sample([lead,bath,{...lead,key}],reads);
  const hit=await search(cat,'秋田温泉');
  assert.equal(reads[0].keys[0],key);
  assert.deepEqual(hit.rows.map(row=>row.name),[lead.name,bath.name]);
  assert(!hit.named);
  const direct=await search(cat,lead.name);
  assert(direct.named);
  assert(!reads.at(-1).keys.includes(key));
});

test('a topic and its guide pages stay bounded and keep the ordinary page ordinal',async()=>{
  const reads=[],cat=sample([],reads);
  let page=0;
  do{
    const reply=await search(cat,'田泽湖玩法',page);
    assert(!reply.unavailable);
    page=reply.nextPage;
    assert(reads.length<32);
  }while(page!==undefined);
  assert.equal(reads[0].page,0);
  assert.equal(reads.at(-1).page,1);
  assert.equal(reads[0].keys[0],reads.at(-1).keys[0]);
  assert(reads.slice(1,-1).every(r=>r.page===0));
  const extra=reads.slice(0,-1).flatMap(r=>r.keys);
  assert.equal(new Set(extra).size,extra.length);
  assert(extra.includes(publicKey('name','田泽湖')));
  assert(extra.includes(entry('田泽湖青荷山庄').guide));
});

test('inn menu observes record-only, network vetoes, exclusions, scope and no unauthorised fallback',async()=>{
  const row=guideRow(),reads=[],catalog=sample([row],reads);
  for(const text of ['只记录田泽湖温泉旅馆','大馆温泉旅馆下次再查','禁止联网查妙乃汤','只查本机地图，能代住宿',
    '排除乳头温泉乡','个人资料 田泽湖','田泽湖有私汤的旅馆','能带孩子吗'])await search(catalog,text);
  assert.equal(reads.length,0);
  const question='只查云库，推荐乳头温泉乡温泉旅馆';
  const input={mode:'explore',question,noteId:'fixture',requestId:'one',revision:1};
  const scope={question,catalog},cmd=placeCommands(scope);
  assert(!cmd.resolve({areas:'能代',terms:'inn'}));
  const choice=cmd.resolve({areas:city,terms:'inn'});
  assert(choice);
  assert.equal(reads.length,0);
  const hit=await readPlaceGroups(input,scope,{city,groups:[choice]},null,AbortSignal.timeout(2200),()=>{},()=>{});
  assert.equal(reads.length,1);
  assert.deepEqual(hit.shape.places.map(r=>r[1]),[inn]);
  assert(reads[0].keys.every(k=>links.some(l=>l.guide===k&&l.stay&&l.topics.includes('onsen'))));
});
