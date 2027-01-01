import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {queryPlaces,placeReader} from './app/travel-search.mjs';
import {visitNotes} from './app/travel-catalog.mjs';
import {fixtureCatalog} from '../tests/fixtures/atlas/catalog.mjs';
import {buildTopics} from '../scripts/build-travel-topics.mjs';
import {browseQuery,areaOf,destinationArea,matchesCity,publicQuery,routeQuery} from './app/travel-query.mjs';
import {venueTopic} from './app/travel-topics.mjs';
import {filterKey,publicKey,venueIdentity,permitSearch} from './app/travel-place-keys.mjs';
import {composeStudio} from './app/travel-studio.mjs';
import {APP_FILES} from '../scripts/clean-release.mjs';

const request={question:'小众温泉',area:'日本'};
const key=filterKey({city:'日本',labels:['onsen'],secluded:true});

test('live results only, including a specific name or a previous successful hit',async()=>{
  for(const name of ['travel-index.json','travel-atlas.json','travel-recommendations.json'])assert(!APP_FILES.has(name));
  const data=JSON.parse(readFileSync(new URL('./app/travel-search-allow.json',import.meta.url)));
  assert.deepEqual(Object.keys(data),['allowed','hints']);
  assert(data.allowed.every(d=>/^[a-f0-9]{32}$/.test(d)));
  assert(data.hints.every(Number.isSafeInteger));
  const good=fixtureCatalog.search([key]);
  const first=good.items[0];
  let count=0;
  const reader=placeReader(()=>({search:async keys=>{
    count++;assert.deepEqual(keys,[key]);
    if(count===1)return good;
    if(count===2)return {items:good.items.slice(2,5)};
    if(count===3)return {items:[]};
    if(count===4)return {...good,local:true};
    throw Error('offline');
  }}));
  const [a,b]=await Promise.all([reader(request),reader(request)]);
  assert.equal(a.rows.length,6);assert.deepEqual(a,b);assert.equal(count,1);
  assert.equal((await reader(request)).rows[0].source,good.items[2].source);
  assert.deepEqual((await reader(request)).rows,[]);
  assert((await reader(request)).unavailable);
  assert.deepEqual(await reader(request),{rows:[],unavailable:true});
  assert.equal(count,5);
  for(const patch of [{atlas:0},{recorded:1},{key:'0'.repeat(64)},{point:null},{photo:null}]){
    const result=await queryPlaces({search:()=>({items:[{...first,...patch}]})},request);
    assert.deepEqual(result.rows,[]);
  }
  const offline={search(){throw Error('down')}};
  for(const question of ['小众温泉','平湯温泉','京都寺庙','东京']){
    const result=await queryPlaces(offline,{question,area:'日本'});
    assert.deepEqual(result,{rows:[],unavailable:true});
  }
});

test('a disputed point cannot become a route or discard the public photograph',async()=>{
  const row={...fixtureCatalog.search([key]).items[0],name:'海口假日海滩',kind:'海滩',region:'中国·海南·海口',
    local:'Holiday Beach, Hainan',source:'https://zh.wikipedia.org/wiki/'+encodeURIComponent('假日海滩'),
    point:[110.38916667,20.07916667]};
  const read=async patch=>(await queryPlaces({search:keys=>({items:[{...row,key:keys[0],...patch}]})},
    {kind:'catalog',question:'中国'})).rows;
  const [item]=await read({});
  assert.equal(item.name,row.name);
  assert.equal(item.photo.url,row.photo.url);
  assert.equal(item.point,undefined);
  assert.equal(item.timing,undefined);
  const point=[110.232,20.039];
  assert.deepEqual((await read({point}))[0].point,point);
  assert.deepEqual((await read({source:row.source+'2'}))[0].point,row.point);
  assert.deepEqual(await read({unlocated:true,point:undefined}),[]);
  assert.deepEqual(await read({photo:null}),[]);
});

test('the exact old Asuka record uses coordinates from its own article while other pins remain untouched',async()=>{
  const row={...fixtureCatalog.search([key]).items[0],name:'明日香石舞台古坟',kind:'遗址',region:'日本·奈良',
    local:'Ishibutai Kofun',source:'https://zh.wikipedia.org/wiki/'+encodeURIComponent('石舞台古墳'),
    point:[135.82615,34.41678889]};
  const read=async patch=>(await queryPlaces({search:keys=>({items:[{...row,key:keys[0],...patch}]})},
    {kind:'catalog',question:'奈良'})).rows[0];
  const item=await read({});
  assert.deepEqual(item.point,[135.82615,34.46678889]);
  assert.equal(item.source,row.source);
  assert.equal(item.photo.url,row.photo.url);
  for(const patch of [{local:'Ishibutai'},{name:'明日香古坟'},{source:row.source+'2'},{point:[135.82,34.4]}])
    assert.deepEqual((await read(patch)).point,patch.point??row.point);
  assert.deepEqual(row.point,[135.82615,34.41678889]);
});

test('only approved public tokens leave the client, including material mentions and nearby queries',async t=>{
  // The fixture stamps each response to the second. Compare the full and
  // paged reads against the same instant, including their recorded dates.
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const calls=[];
  const catalog={search(keys,stop,page){
    assert(keys.length<=4&&keys.every(k=>/^[0-9a-f]{64}$/.test(k)));
    calls.push(keys);
    return fixtureCatalog.search(keys,stop,page);
  }};
  for(const q of ['不要温泉','私人地址','查今天的温泉票价','我上次去过的温泉','我的个人收藏','写一份日本温泉行业研究报告']){
    assert.equal((await queryPlaces(catalog,{...request,question:q})).rows.length,0);
  }
  assert.equal(calls.length,0);
  assert.deepEqual((await queryPlaces(catalog,{kind:'material',question:'https://example.org/?secret=清水寺'})).rows,[]);
  assert.equal(calls.length,0);
  const clips=await queryPlaces(catalog,{kind:'material',question:'京都先看清水寺，下一站改道顿堀，避开大阪城。'});
  assert.deepEqual(clips.rows.map(r=>r.name),['清水寺','道顿堀']);
  const [pin]=(await queryPlaces(catalog,{question:'平湯温泉'})).rows;
  assert.equal(pin.name,'平汤温泉');
  const near=await queryPlaces(catalog,{kind:'near',question:'',center:pin.source});
  assert(near.rows.some(r=>r.name==='平汤民俗馆'));
  assert(!near.rows.some(r=>r.source===pin.source));
  const center={kind:'near',question:'',center:pin.source};
  const all=[];
  const start=calls.length;
  for(let nearPage=0;nearPage<4;nearPage++){
    const next=await queryPlaces(catalog,{...center,nearPage});
    assert.equal(calls.length,start+1+nearPage);
    all.push(...next.rows);
    if(!next.nextNearPage)break;
    assert.equal(next.nextNearPage,nearPage+1);
  }
  assert.deepEqual(all,near.rows);
  const count=calls.length;
  for(const nearPage of [-1,1.2,4,'1'])assert.deepEqual(await queryPlaces(catalog,{...center,nearPage}),{rows:[]});
  assert.deepEqual(await queryPlaces(catalog,{...request,nearPage:1}),{rows:[]});
  assert.equal(calls.length,count);
  assert((await queryPlaces(catalog,{...request,area:'英国'})).rows.length===0);
  const a=await queryPlaces(catalog,request);
  assert.equal(a.rows.length,6);
  assert.deepEqual(calls.at(-1),[key]);
  const b=await queryPlaces(catalog,request,undefined,a.rows.map(r=>[r.name,r.region,r.local]));
  assert.equal(b.rows.length,6);
  assert(b.rows.every(row=>!a.rows.some(first=>first.source===row.source)));
});

test('a slow endpoint releases a guest with an honest network message and no local preview',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let seen;
  const input={question:request.question,noteId:'test',revision:1,requestId:'test1',mode:'consult',dialogue:true};
  const catalog={search(keys,signal){seen=signal;return new Promise(()=>{})}};
  const pending=composeStudio(input,{discovery:{...request,catalog},trip:true,current:()=>true,
    signal:new AbortController().signal,progress(){assert.fail('never invent a batch')}});
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(2200);
  await assert.rejects(pending,/在线地点库/);
  assert(seen.aborted);
});

test('reviewed guides bind name, area and source, without accepting visitor text, stale or swapped answers',async()=>{
  const first=fixtureCatalog.search([key]).items[0];
  const guide={
    checked:Math.floor(Date.now()/1000),food:'站前热茶和当地的荞麦面。',activity:'可以继续走山脚开放的步道。',
    transit:'确认旅馆的接车站后乘车。',stay:'在车站或山麓选择适合的汤宿。',caution:'雪后出发先核实交通条件。',
    references:[['公开资料',first.source]],
  };
  const input={question:first.name,area:first.region,kind:'guide',center:first.source};
  const approved=publicKey('guide',venueIdentity(first));
  const calls=[];
  let patch={};
  const catalog={search(keys){
    calls.push(keys);
    return {items:[{...first,key:approved,guide,...patch}]};
  }};
  assert.deepEqual(await queryPlaces(catalog,input),{rows:[],guide});
  assert.deepEqual(calls,[[approved]]);
  for(const change of [{question:'新的个人地点'},{area:first.region+'·附注'},{center:first.source+'?token=bad'},{center:'file:///bad'}]){
    assert.deepEqual(await queryPlaces(catalog,{...input,...change}),{rows:[]});
  }
  assert.equal(calls.length,1);
  for(patch of [{name:'其他地点'},{region:'其他地区'},{key},{source:'https://example.org/other'},
    {atlas:0},{recorded:1},{guide:{...guide,checked:1}},{guide:{...guide,checked:guide.checked+1000}},
    {guide:{...guide,stay:'个人笔记的住址'}},{guide:{...guide,caution:''}},
    {guide:{...guide,references:[['说明','javascript:alert(1)']]}}]){
    assert.deepEqual(await queryPlaces(catalog,input),{rows:[]});
  }
  assert.deepEqual(await queryPlaces({search(){throw Error('closed')}},input),{rows:[],unavailable:true});
});

test('reviewed map references retain their datum without trusting arbitrary links or copied fields',()=>{
  const source='https://m.ctrip.com/webapp/you/sight/example/123.html';
  const location={label:'示例公园',scope:'context',system:'GCJ02',xy:[111.25,30.25],source};
  const gallery=['查看营地实景',source];
  const notes={checked:Math.floor(Date.now()/1000),references:[['场地资料','https://example.org/park']],
    food:'车站附近补给饮水。',activity:'先看园内导览图。',stay:'可在镇上住宿。',
    transit:'搭车前核准落客点。',caution:'点位仅供辨认方向。'};
  assert.deepEqual(visitNotes({...notes,location:{...location,point:[0,0]},gallery,photo:source}),{...notes,location,gallery});
  const osm={...location,source:'https://www.openstreetmap.org/way/123',system:'WGS84'};
  assert.deepEqual(visitNotes({...notes,location:osm}).location,osm);
  const park='https://www.necoast-nsa.gov.tw/Attraction-Content.aspx?a=191&l=1';
  const photos=['管理处照片',park];
  const official={...notes,references:[['管理处',park]],gallery:photos};
  assert.deepEqual(visitNotes(official),official);
  assert.deepEqual(visitNotes({...notes,gallery:photos}),notes);
  for(const link of [park+'&user=1',park.replace('gov.tw','gov.tw.example.org'),park.replace('191','NaN')]){
    assert.equal(visitNotes({...notes,references:[['管理处',link]]}),undefined);
  }
  for(const changes of [{scope:'auto'},{system:'BD09'},{system:'GCJ02',source:osm.source},
    {xy:[NaN,22]},{xy:[31,111]},{xy:[111,31,3]},{xy:['111',31]},{xy:[0,0]},
    {source:'https://m.ctrip.com.evil.org/webapp/you/sight/demo/123.html'},{label:'私人地址'}]){
    assert.deepEqual(visitNotes({...notes,location:{...location,...changes}}),notes);
  }
  for(const link of ['file:///demo','https://example.org/unverified','https://m.ctrip.com/account/',source+'?token=test']){
    assert.deepEqual(visitNotes({...notes,gallery:['图库',link]}),notes);
  }
});

test('a shared reference is not a unique venue, a mention of a ban is not a camp',()=>{
  const source='https://www.mct.gov.cn/sample';
  const common={source,region:'中国·浙江·杭州',local:'',play:'这里不能露营。',guide:true,reason:'看水面和倒影。'};
  const rows=['演示北区','演示南区','另一个公园'].map((name,i)=>({...common,id:String(i),name,
    kind:i===2?'公园':'露营地',tags:i===2?['quiet']:['camp']}));
  const detail={...common,id:'extra',name:'示例餐厅',guideOnly:true};
  const {entries,permits}=buildTopics([...rows,detail]);
  const gate=permitSearch(permits);
  for(const token of ['source','near'])assert.equal(gate.approved(token,source),undefined);
  const result=k=>entries.filter(row=>row[0]===k).map(row=>row[1]);
  assert.deepEqual(result(filterKey(browseQuery('浙江露营地'))),['0','1']);
  assert.deepEqual(result(filterKey(browseQuery('浙江小众秘境'))),['2']);
  assert.equal(gate.approved('name',detail.name),undefined);
  for(const row of [...rows,detail]){
    const identity=venueIdentity(row);
    assert.deepEqual(result(gate.approved('guide',identity)),[row.id]);
    assert.equal(!!gate.approved('area',identity),!row.guideOnly);
  }
});

test('natural scenery is a reviewed theme, including quiet requests, independent of descriptions',()=>{
  const common={region:'中国·贵州·黔南',local:'',guide:true,kind:'公园',play:'看自然风光主题展。',reason:'观察地貌模型。'};
  const rows=['演示展馆','演示湿地','演示石林'].map((name,i)=>({...common,id:String(i),name,
    source:'https://example.org/'+i,tags:i===0?['quiet']:i===1?['nature','quiet']:['nature']}));
  const {entries}=buildTopics(rows);
  const result=q=>entries.filter(row=>row[0]===filterKey(browseQuery(q))).map(row=>row[1]);
  assert.deepEqual(result('贵州自然风景区'),['1','2']);
  assert.deepEqual(result('黔南小众自然景点'),['1']);
  assert.deepEqual(result('贵州自然风光'),['1','2']);
  for(const q of ['我的自然景点收藏','不要自然景点','自然风光照片','研究自然景观保护','贵州自然景区开放吗']){
    assert.equal(browseQuery(q),undefined);
  }
});

test('public searches in each Chinese region keep administrative scope and reject private qualifiers',()=>{
  const areas='北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆 香港 澳门 台湾'.split(' ');
  for(const city of areas)for(const [label,tag] of [['景区','scenic'],['露营点','camp'],['网红打卡地','hotspot'],['小众秘境',''],['自然地点','nature']]){
    const q=browseQuery(city+label);
    assert.equal(q?.city,city);
    assert.deepEqual(q.labels,tag?[tag]:[]);
    assert.equal(q.secluded,!tag);
  }
  assert.equal(areaOf('中国·四川·眉山'),'眉山');
  assert.equal(areaOf('中国·广西·北海'),'北海');
  assert.equal(browseQuery('广东省露营地').city,'广东');
  assert.equal(matchesCity('北海','日本·北海道·札幌'),false);
  assert.equal(matchesCity('海南','中国·青海·海南州'),false);
  assert.equal(matchesCity('中国','中国·广东·杭州'),false);
  for(const q of ['我家附近的营地','不要去四川露营地','浙江露营地今晚还有位置吗','云南小众艺术家','上海露营订单号12345678']){
    assert.equal(browseQuery(q),undefined,q);
  }
});

test('public destination aliases resolve to the same region for discovery and travel ideas',()=>{
  const labels=[
    ['意大利','佛罗伦萨','Firenze'],['西班牙','圣塞巴斯蒂安','Donostia'],
    ['波兰','克拉科夫','Kraków'],['匈牙利','布达佩斯','Budapest'],
    ['美国','华盛顿特区','Washington, D.C.'],['摩洛哥','马拉喀什','Marrakech'],
    ['埃及','开罗','Cairo'],['南非','花园大道','Garden Route'],
    ['坦桑尼亚','塞伦盖蒂','Serengeti National Park'],['肯尼亚','内罗毕','Nairobi'],
    ['纳米比亚','埃托沙','Etosha National Park'],['墨西哥','墨西哥城','Mexico City'],
    ['秘鲁','马丘比丘','Machu Picchu'],['巴西','伊瓜苏市','Foz do Iguaçu'],
    ['阿根廷','伊瓜苏港','Puerto Iguazú'],['哥伦比亚','波哥大','Bogotá'],
    ['智利','百内国家公园','Torres del Paine'],
  ];
  for(const [country,city,alias] of labels){
    assert.deepEqual(destinationArea(alias),{city,country},alias);
    assert.equal(areaOf(country+'·'+city),city);
    assert.equal(matchesCity(country,country+'·'+city),true);
    assert.deepEqual(publicQuery(alias+'旅行攻略')?.cities,[city],alias);
    assert.equal(browseQuery(alias+'博物馆')?.city,city,alias);
  }
  assert.equal(browseQuery('United States of America museums')?.city,'美国');
  assert.equal(browseQuery('埃及神庙')?.city,'埃及');
  assert.equal(browseQuery('南非花园路线景区')?.city,'花园大道');
  assert.deepEqual(browseQuery('黄石国家公园徒步')?.labels,['hiking']);
  assert.deepEqual(browseQuery('花园大道上的花园'),undefined);
  assert.deepEqual(browseQuery('花园大道公园')?.labels,['garden']);
  assert.equal(areaOf('华盛顿 DC'),'华盛顿特区');
  assert.deepEqual(routeQuery('佛罗伦萨到威尼斯有哪些景点'),['佛罗伦萨','威尼斯']);
});

test('parent areas narrow the scope without accepting a conflicting country',()=>{
  for(const [country,parent,city] of [
    ['意大利','托斯卡纳','锡耶纳'],['美国','夏威夷','欧胡岛'],
    ['匈牙利','多瑙河湾','维谢格拉德'],['哥伦比亚','咖啡区','萨伦托'],
    ['秘鲁','的的喀喀湖','普诺'],['阿根廷','巴塔哥尼亚','埃尔卡拉法特'],
  ]){
    const label=[country,parent,city].join('·');
    assert.equal(areaOf(label),city);
    assert.deepEqual(destinationArea(label),{city,country});
    assert.deepEqual(publicQuery(label+'旅游攻略')?.cities,[city]);
    assert.equal(matchesCity(parent,label),true);
    assert.equal(destinationArea(['中国',parent,city].join('·')),undefined);
  }
  assert.equal(matchesCity('墨西哥城','秘鲁·墨西哥城'),false);
  assert.equal(matchesCity('墨西哥','秘鲁·墨西哥城'),false);
  assert.equal(matchesCity('伊瓜苏港','巴西·伊瓜苏市'),false);
  assert.equal(matchesCity('伊瓜苏市','阿根廷·伊瓜苏港'),false);
  assert.equal(matchesCity('中国','中国·夏威夷·欧胡岛'),false);
  for(const s of ['秘鲁墨西哥城','智利巴塔哥尼亚','华盛顿州','佩奇的同事','上次住的纽约酒店']){
    assert.equal(publicQuery(s+'旅行攻略'),undefined,s);
  }
});

test('only public location keys leave the client and a park name never adds a garden filter',async()=>{
  const seen=[];
  const catalog={search(keys){seen.push(keys);return {items:[]}}};
  for(const question of ['华盛顿 DC','Egypt','Yellowstone National Park','花园大道']){
    await queryPlaces(catalog,{question,kind:'suggest'});
  }
  assert.deepEqual(seen.map(keys=>keys[0]),['华盛顿特区','埃及','黄石国家公园','花园大道'].map(name=>venueTopic(name,[])));
  for(const question of ['我的纽约旅行笔记','查开罗今天门票价格','住过的里约酒店','别去意大利','我家附近的公园']){
    await queryPlaces(catalog,{question});
  }
  assert.equal(seen.length,4);
  assert(seen.flat().every(s=>/^[0-9a-f]{64}$/.test(s)));
});

test('Guangdong destinations use one public scope per place, including the Shunde district of Foshan',()=>{
  for(const [city,roman] of Object.entries({广州:'Guangzhou',惠州:'Huizhou',顺德:'Shunde',中山:'Zhongshan',珠海:'Zhuhai',
    潮州:'Chaozhou',汕头:'Shantou',揭阳:'Jieyang',清远:'Qingyuan',阳江:'Yangjiang'})){
    const region='中国·广东·'+(city==='顺德'?'佛山·':'')+city;
    for(const name of [city,roman,region,city+(city==='顺德'?'区':'市')]){
      assert.deepEqual(destinationArea(name),{city,country:'中国'},name);
      assert.equal(areaOf(name),city,name);
      assert.equal(browseQuery(name+'景区')?.city,city,name);
      assert.deepEqual(publicQuery(name+'旅行攻略')?.cities,[city],name);
    }
    for(const key of ['中国','广东',city])assert.equal(matchesCity(key,region),true);
  }
  for(const label of ['佛山市顺德区','佛山顺德','广东省佛山市顺德区','佛山·顺德'])
    assert.equal(browseQuery(label+'园林')?.city,'顺德',label);
  assert.deepEqual(routeQuery('广州到顺德到中山到珠海有哪些景点'),['广州','顺德','中山','珠海']);
  assert.equal(matchesCity('佛山','中国·广东·佛山·顺德'),true);
  assert.equal(matchesCity('顺德','中国·广东·佛山'),false);
  assert.equal(matchesCity('顺德','中国·广东·佛山','顺德古园'),true);
  assert.equal(matchesCity('顺德','中国·广东·佛山','佛山古园'),false);
  for(const region of ['中国·广东·广州·顺德','中国·广东·佛山·珠海','中国·广西·佛山·顺德','中国·广东·佛山·顺德·大良']){
    assert.equal(matchesCity('中国',region),false,region);
    assert.equal(destinationArea(region),undefined,region);
  }
  assert.equal(destinationArea('顺德市'),undefined);
  assert.equal(routeQuery('顺德市到广州有哪些景点'),undefined);
  for(const label of ['孙中山故居','中山路','南京中山陵','武汉中山公园','广州中山纪念堂','厦门中山路']){
    assert.notEqual(areaOf(label),'中山',label);
    assert.notEqual(browseQuery(label)?.city,'中山',label);
    assert(!publicQuery(label+'旅行攻略')?.cities.includes('中山'),label);
  }
  for(const phrase of ['我家附近的中山景区','惠州明天的门票','顺德餐馆预订','清远露营订单号12345678'])
    assert.equal(browseQuery(phrase),undefined,phrase);
});

test('prefecture suffixes normalize only within closed public scope, preserving Japanese cities and private text',async()=>{
  const cities='北海道 青森 岩手 宫城 秋田 山形 福岛 茨城 栃木 群马 埼玉 千叶 东京 神奈川 新潟 富山 石川 福井 山梨 长野 岐阜 静冈 爱知 三重 滋贺 京都 大阪 兵库 奈良 和歌山 鸟取 岛根 冈山 广岛 山口 德岛 香川 爱媛 高知 福冈 佐贺 长崎 熊本 大分 宫崎 鹿儿岛 冲绳'.split(' ');
  const suffixes={北海道:[''],东京:['都'],京都:['府'],大阪:['府']};
  for(const city of cities)for(const suffix of suffixes[city]??['县','縣','県']){
    const prompt=city+suffix+'有什么好玩的';
    assert.deepEqual(publicQuery(prompt)?.cities,[city],prompt);
  }
  const logs=[];
  const catalog={search:keys=>{logs.push(keys);return {items:[]}}};
  for(const name of ['岐阜县','岐阜県','岐阜縣','Gifu Prefecture']){
    await queryPlaces(catalog,{question:name+'有什么好玩的',area:'日本'});
  }
  assert.equal(logs.length,4);
  assert.equal(new Set(logs.flat()).size,1);
  for(const question of ['岐阜市有什么好玩的','岐阜县私人住址','岐阜县昨天营业吗','不去岐阜县','翻译“岐阜县有什么好玩的”']){
    await queryPlaces(catalog,{question,area:'日本'});
  }
  assert.equal(logs.length,4);
  assert.equal(routeQuery('名古屋到岐阜市沿途有什么好玩的'),undefined);
});

test('manual catalogue search understands requests for more places without relaxing the chat rules',async()=>{
  const sent=[];
  const db={search(keys,signal,page){
    sent.push({keys,page});
    return fixtureCatalog.search(keys,signal,page);
  }};
  const find=(question,area='日本',page=0)=>queryPlaces(db,{kind:'catalog',question,area,page});
  const kyoto=venueTopic('京都',[]);
  for(const question of ['京都可玩地方再多一些','日本京都府京都市附近还有哪些值得去的？','想知道 Kyoto 有什么可玩的','京都还有没有更多地方']){
    const batch=await find(question);
    assert.equal(batch.city,'京都');
    assert.equal(batch.rows.length,6);
    assert.equal(batch.nextPage,1);
    assert.deepEqual(sent.at(-1),{keys:[kyoto],page:0});
  }
  assert.equal(publicQuery('京都可玩地方再多一些'),undefined);
  const first=await find('我还想要了解当地有没有更多','京都');
  const second=await find('我还想要了解当地有没有更多','京都',1);
  assert.deepEqual(sent.at(-1),{keys:[kyoto],page:1});
  assert.equal(second.rows.length,6);
  assert(second.rows.every(row=>!first.rows.some(p=>p.source===row.source)));
  assert(first.rows.every(row=>row.region.includes('京都')&&row.point&&row.photo));
  assert.equal((await find('还有啥好玩的','京都')).city,'京都');
  assert.equal((await find('大阪附近的夜景呢？','京都')).city,'大阪');
  assert.deepEqual(sent.at(-1).keys,[filterKey({city:'大阪',labels:['night']})]);
  const quiet=await find('想看看京都还有哪些小众寺院');
  assert(quiet.secluded&&quiet.rows.length);
  assert.deepEqual(sent.at(-1).keys,[filterKey({city:'京都',labels:['temple'],secluded:true})]);
  assert.equal((await find('我想找一下京都的清水寺')).rows[0].name,'清水寺');
  assert.equal((await find('东京和京都还有什么好玩的？')).city,'东京、京都');
  assert.deepEqual(sent.at(-1).keys,[venueTopic('东京',[]),kyoto]);
  await find('中国广东深圳有什么好玩的');
  assert.deepEqual(sent.at(-1).keys,[venueTopic('深圳',[])]);
  assert.equal((await find('北京都有哪些公园？')).city,'北京');
  assert.deepEqual(sent.at(-1).keys,[filterKey({city:'北京',labels:['garden']})]);
});

test('a travel season in the search box keeps the whole destination unless an activity is requested',async()=>{
  const sent=[];
  const db={search(keys,signal,page){
    sent.push({keys,page});
    return fixtureCatalog.search(keys,signal,page);
  }};
  const find=(question,page=0)=>queryPlaces(db,{kind:'catalog',area:'京都',question,page});
  const city=venueTopic('京都',[]);
  for(const question of ['樱花季京都有什么好玩的','京都樱花季有什么好去处？','枫叶季京都怎么玩','赏樱季当地还有什么好玩的','京都の桜シーズン','cherry blossom season in Kyoto']){
    const batch=await find(question);
    assert.deepEqual(sent.at(-1),{keys:[city],page:0},question);
    assert.equal(batch.rows.length,6,question);
    assert.equal(batch.nextPage,1);
    assert.deepEqual(batch.labels,[]);
  }
  await find('樱花季京都有什么好玩的',1);
  assert.deepEqual(sent.at(-1),{keys:[city],page:1});
  for(const [question,label] of [['京都只想赏樱','sakura'],['樱花季在京都看樱花','sakura'],['京都樱花季有哪些寺庙','temple'],['京都赏枫去哪里','autumn'],['京都滑雪场','snow']]){
    await find(question);
    assert.deepEqual(sent.at(-1),{keys:[filterKey({city:'京都',labels:[label]})],page:0},question);
  }
  const prior=sent.length;
  for(const question of ['樱花季火星有什么好玩的','京都樱花季不要去清水寺','京都樱花季我家附近','京都验证码 123456']){
    assert.equal((await find(question)).unrecognized,true);
  }
  assert.equal(sent.length,prior);
});

test('reviewed subregions remain searchable only through the correct city and province',()=>{
  for(const [city,local] of [['厦门','鼓浪屿'],['福州','平潭'],['漳州','东山岛'],['南平','武夷山']]){
    const region='中国·福建·'+city+'·'+local;
    for(const scope of ['中国','福建',city])assert(matchesCity(scope,region),scope);
    assert(!matchesCity('中国','中国·福建·泉州·'+local));
    assert(!matchesCity(city,'中国·广东·'+city+'·'+local));
    assert(!matchesCity(city,region+'·游客中心'));
    assert(!matchesCity(city,region+'附近'));
  }
});

test('the complete public name wins over a city fragment, theme or nearby suffix',async()=>{
  const sent=[];
  const sample=fixtureCatalog.search([venueTopic('京都',[])]).items[0];
  const source='https://zh.wikipedia.org/wiki/'+encodeURIComponent('日光岩');
  const guide={checked:Math.floor(Date.now()/1000),references:[['公开介绍',source]],
    food:'在码头附近补给饮水。',activity:'沿步道观赏岩景。',transit:'先核对轮渡班次。',
    stay:'可在市区安排住宿。',caution:'步道湿滑时注意安全。'};
  const row={...sample,source,name:'日光岩',local:'Sunlight Rock',region:'中国·福建·厦门·鼓浪屿',
    point:undefined,guide,photo:{...sample.photo,caption:'测试封面'}};
  const find=(question,overrides={})=>queryPlaces({search(keys){
    sent.push(keys);
    return {items:[{...row,key:keys[0],...overrides}]};
  }},{kind:'catalog',question,area:'京都'});
  const result=await find('日光岩');
  assert.deepEqual(sent.at(-1),[publicKey('name','日光岩')]);
  assert.deepEqual(result.rows.map(r=>[r.name,r.photo?.url,r.point]),[['日光岩',row.photo.url,undefined]]);
  for(const change of [{source:sample.source},{guide:null},{region:'中国·福建·福州·鼓浪屿'}]){
    assert.deepEqual((await find('日光岩',change)).rows,[]);
  }
  for(const name of ['城崎温泉','北海公园','吴哥窟','祁连县卓尔山一带']){
    await find(name);
    assert.deepEqual(sent.at(-1),[publicKey('name',name)]);
  }
  await find('京都');
  assert.deepEqual(sent.at(-1),[venueTopic('京都',[])]);
  assert.deepEqual((await find('京都的日光岩')).rows,[]);
});

test('reviewed Kyoto covers without a single arrival point survive both area and name queries',async()=>{
  const key=venueTopic('京都',[]),sample=fixtureCatalog.search([key]).items[0];
  const name='京都南座',region='日本·京都',source='https://ja.wikipedia.org/wiki/'+encodeURIComponent('南座');
  const guide={checked:Math.floor(Date.now()/1000),references:[['公开介绍',source]],
    food:'在河原町附近用餐。',activity:'从桥边看剧场轮廓。',transit:'乘电车到附近车站。',
    stay:'可在市区安排住宿。',caution:'提前核对当天演出。'};
  const row={...sample,name,local:'南座',source,region,point:undefined,guide};
  const find=(question,change={})=>queryPlaces({search(keys){
    assert.deepEqual(keys,[question===name?publicKey('name',name):key]);
    return {items:[{...row,key:keys[0],...change}]};
  }},{kind:'catalog',question});
  for(const term of ['樱花季京都有什么好玩的',name]){
    const {rows}=await find(term);
    assert.deepEqual(rows.map(r=>[r.name,r.photo?.url,r.point]),[[name,sample.photo.url,undefined]]);
    for(const change of [{source:sample.source},{guide:null},{region:'日本·大阪'},{atlas:0}]){
      assert.deepEqual((await find(term,change)).rows,[]);
    }
  }
});

test('manual search distinguishes a local follow-up, an exclusion and the area around a public landmark',async()=>{
  const sent=[];
  const db={search(keys,signal,page){
    sent.push({keys,page});
    return fixtureCatalog.search(keys,signal,page);
  }};
  const find=(question,area='京都',page=0)=>queryPlaces(db,{kind:'catalog',question,area,page});
  for(const question of ['我觉得AI推荐的不够，我还想要了解当地有没有更多','这附近还有什么值得去的景点','有更多当地的好去处吗？','除了你推荐的还有什么好玩的？','香港大阪往返，我想知道京都还有哪些好玩的']){
    assert.equal((await find(question)).city,'京都');
    assert.deepEqual(sent.at(-1).keys,[venueTopic('京都',[])]);
  }
  const excluded=await find('京都除了清水寺，还有什么好玩的？');
  assert.equal(excluded.rows.length,5);
  assert(excluded.rows.every(r=>r.name!=='清水寺'));
  assert.deepEqual(sent.at(-1),{keys:[venueTopic('京都',[])],page:0});
  const landmark=await find('我想看看清水寺');
  const near=await find('京都清水寺附近还有什么好玩的？','东京');
  assert.equal(near.city,'京都');
  assert.equal(near.around,'清水寺');
  assert.equal(near.rows.length,6);
  assert(near.rows.every(r=>r.name!=='清水寺'&&r.point));
  assert.deepEqual(sent.at(-1),{keys:[publicKey('near',landmark.rows[0].source)],page:0});
  const next=await find('清水寺周围有哪些好玩的？','京都',1);
  assert(next.rows.length&&next.rows.every(r=>!near.rows.some(p=>p.source===r.source)));
  assert.equal(sent.at(-1).page,1);
  const museums=await find('清水寺周边有哪些博物馆');
  assert.deepEqual(museums.rows.map(row=>row.name),['京都国立博物馆']);
  const count=sent.length;
  assert((await find('除了火星以外还有哪里值得去？')).unrecognized);
  assert((await find('附近有哪些温泉？','')).unrecognized);
  assert.equal(sent.length,count);
  const farther=await find('清水寺附近还有哪些景点','京都',4);
  assert.equal(farther.around,'清水寺');
  assert(farther.rows.length&&farther.rows.every(row=>!near.rows.some(p=>p.source===row.source)));
  assert.deepEqual(sent.at(-1),{keys:[publicKey('near',landmark.rows[0].source)],page:4});
});

test('manual search continues across full public topics without sending a page over 31',async()=>{
  const key=venueTopic('京都',[]);
  const item=fixtureCatalog.search([key]).items[0];
  const venues=Array.from({length:391},(_,i)=>{
    const id=String(i).padStart(3,'0'),name='演示公园'+id;
    return {...item,id,name,local:name,region:'日本·京都',source:'https://ja.wikipedia.org/wiki/Park_'+id,
      tags:['scenic'],point:undefined,guide:undefined};
  });
  const {entries}=buildTopics(venues);
  const sent=[];
  const db={search(keys,signal,page){
    sent.push({keys,page});
    const [topic]=keys;
    const group=entries.filter(([k])=>k===topic).sort((a,b)=>b[2]-a[2]);
    return {items:group.slice(page*6,page*6+6).map(([,id])=>({...venues[Number(id)],key:topic,point:item.point}))};
  }};
  const names=[];
  for(let page=0;page!==undefined;){
    assert(page<70);
    const result=await queryPlaces(db,{kind:'catalog',question:'京都还有哪些景点？',page});
    assert(!result.unavailable);
    names.push(...result.rows.map(r=>r.name));
    page=result.nextPage;
  }
  assert.deepEqual(names,venues.map(v=>v.name));
  assert.equal(sent.length,66);
  for(const [i,call] of sent.entries()){
    const window=Math.floor(i/32);
    assert.deepEqual(call,{keys:[window?publicKey('catalog-window',key,window):key],page:i%32});
  }
});

test('manual catalogue pages cannot forward text, invent a place, reuse a stale response or escape the service bounds',async()=>{
  const sent=[];
  const db={search(keys,signal,page){sent.push({keys,page});return {items:[]}}};
  const base={kind:'catalog',question:'京都还有什么好玩的？',area:'日本'};
  for(const question of ['火星还有什么好玩的？','不想去京都','https://example.org/京都','仅在本机查京都','我家附近的京都清水寺','京都验证码 123456','京都\n清水寺','京','京'.repeat(111)]){
    assert.deepEqual((await queryPlaces(db,{...base,question})).rows,[],question);
  }
  for(const page of [-1,Number.MAX_SAFE_INTEGER+1,Infinity,0.1,'1',true,null]){
    assert.deepEqual((await queryPlaces(db,{...base,page})).rows,[]);
  }
  assert.deepEqual((await queryPlaces(db,{...base,kind:'suggest',page:1})).rows,[]);
  assert.equal(sent.length,0);
  const reply=await queryPlaces(db,{...base,page:31});
  assert.equal(reply.nextPage,undefined);
  assert.equal(reply.unavailable,undefined);
  assert.deepEqual(sent,[{keys:[venueTopic('京都',[])],page:31}]);
  assert((await queryPlaces({search(){throw Error('offline')}},base)).unavailable);
  assert((await queryPlaces({search(){return {local:true,items:[]}}},base)).unavailable);
  const invalid={search(keys){return {items:Array(7).fill({key:keys[0],atlas:1})}}};
  assert((await queryPlaces(invalid,base)).unavailable);
});
