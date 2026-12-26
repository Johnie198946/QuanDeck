import assert from 'node:assert/strict';
import test from 'node:test';
import {travelTopics,travelRequest,matchesCity} from './app/travel-topics.mjs';
import {venueFacts,withTravelCatalog} from './app/travel-catalog.mjs';
import {pagePhotos} from './app/travel-gallery.mjs';
import {readIdeas,findIdeaSources,addedIdeaPages} from './app/travel-ideas.mjs';

const question='我想去曼谷和大城，看高棉风建筑';
const topics=travelTopics(question);
const input={question,mode:'ideas',noteId:'new-note',revision:5,requestId:'holder'};
const now=()=>Math.floor(Date.now()/1000);
const source='https://guide.example.org/venue';
const photo={url:source+'.jpg',page:source,credit:'Guide',caption:'塔身',
  license:'https://creativecommons.org/licenses/by/4.0/',lic:'CC BY 4.0'};
function record(i=0,fields={}){
  return {key:topics[i].key,name:i?'古城砖塔':'临河古塔',local:i?'Town Tower':'River Tower',
    region:topics[i].city,kind:'古迹',photo,reason:'塔身保留层叠式纹饰',play:'沿步道观察砖塔',
    source,fee:'成人 60 THB',hours:'08:00–17:00',feeSource:source,hoursSource:source,
    recorded:now(),...fields};
}
const forbidden=()=>{throw Error('unexpected provider request')};
function options(items){
  return {publicTrip:{topics,catalog:{search:async()=>({items}),publish:forbidden}},
    current:()=>true,signal:new AbortController().signal,connection:{connectionId:'sample'}};
}
function fresh(c,job,evidence=true){
  const shape=readIdeas({picks:[[c.name,c.play,c.region,c.kind,c.local,'只留在本地的私人推荐理由']]});
  const p=shape.profiles[0];
  p.ideaProof={source:'ref1',matched:evidence,quote:'public record'};
  p.photos=c.photo?[c.photo]:[];
  p.fee=c.fee;p.hours=c.hours;
  p.sources=shape.places[0][5]='ref1';
  shape.sources=[['ref1','古塔',c.source]];
  const {reason,play,source,fee,hours,feeSource,hoursSource}=c;
  job.facts.set(p.id,{reason,play,source,fee,hours,feeSource,hoursSource});
  return {...input,shape,raw:'私人原稿',stats:[{provider:'sample'}]};
}

test('city aliases, word order, language and common descriptions give the same public keys',()=>{
  const keys=q=>travelTopics(q)?.map(t=>t.key).sort();
  assert.deepEqual(topics.map(t=>t.city),['曼谷','大城']);
  for(const text of ['我想去泰国，曼谷、大城，想看高棉式古建筑。','大城府与曼谷有哪些吴哥风格的寺庙值得一去？',
    '想去曼谷和大城看高棉建筑，包含图片、推荐理由、怎么玩、门票和开放时间',
    '去曼谷和阿瑜陀耶看看高棉风格的古迹','I want to see Khmer-style architecture in Bangkok and Ayutthaya.'])
    assert.deepEqual(keys(text),keys(question),text);
  assert.deepEqual(keys('曼谷高棉建筑推荐'),[topics[0].key]);
  assert.notDeepEqual(keys('曼谷和大城夜市推荐'),keys(question));
  assert.notDeepEqual(keys('想去曼谷和大城看现代建筑'),keys(question));
  assert.notDeepEqual(keys('推荐京都看红叶的地方'),keys('推荐京都看樱花的地方'));
  assert.deepEqual(keys('去苏州看园林'),keys('想去苏州看看园林'));
  assert.ok(keys('去苏州看园林')?.length);
  assert.equal(matchesCity('大城','泰国 · Ayutthaya'),true);
  assert.equal(matchesCity('大城','大城市'),false);
  assert.equal(matchesCity('京都','京都府宇治市'),true);
  assert.equal(matchesCity('曼谷','Bangkoknoi'),false);
});

test('a lookup needs a real eligible turn, not private attachments, calendar or project instructions',()=>{
  for(const text of [question+'，下周二去',question+'，带孩子',question+'，结合我的笔记',
    question+'，只去免费的',question+'。不要寺庙','去大城市看建筑','我想去小明家看建筑','日本大城看古迹',
    '找曼谷的民国建筑','把曼谷的夜市做成报告','曼谷夜市 12 月 1 号开吗','我想去曼谷看夜市，预算50',
    '曼谷和大城高棉建筑，给我最新票价','去曼谷看建筑 https://example.org','去曼谷买衣服',
    '曼谷和大城高棉风建筑，别去寺庙','曼谷高棉建筑，帮我再推荐更多'])assert.equal(travelTopics(text),undefined,text);
  const turn={id:input.requestId,question,mode:input.mode};
  const studio={kind:'travel',turns:[turn]};
  assert.deepEqual(travelRequest({studio},input),topics);
  for(const extra of [{clips:[{}]},{collected:[{}]},{work:{refs:['x']}},{dates:{start:'2027-01-01'}},
    {trip:{days:8}},{trip:{companions:'家人'}},{trip:{destination:'上海'}}])
    assert.equal(travelRequest({studio:{...studio,...extra}},input),undefined);
  for(const extra of [{reference:'q'},{operation:{}},{expansion:true},{result:{}},{question:'已编辑'},{stopped:true},
    {dismissed:true},{media:{imageIds:['x']}},{originalId:'x'},{workspace:{}}])
    assert.equal(travelRequest({studio:{...studio,turns:[{...turn,...extra}]}},input),undefined);
  for(const extra of [{workspace:{}},{work:{}},{expandIdeas:{}},{imageIds:['id']},{direct:true},{flight:{}},
    {pictures:['id']},{planBrief:{}},{interpret:{scope:'trip',itinerary:true}},{comment:'x',mode:'write'}])
    assert.equal(travelRequest({studio},{...input,...extra}),undefined);
});

test('a complete hit never requests an agent, rebinds to the current note and retains credit',async()=>{
  const opts=options([record(0,{owner:'x',raw:'not returned'}),record(0,{name:'第二座古塔'}),record(1)]);
  opts.connection=undefined;
  const out=await withTravelCatalog(input,opts,forbidden);
  assert.deepEqual(out.sourceIds,['new-note@5']);
  assert.deepEqual(out.shape.places.map(r=>r[2]),['曼谷','大城','曼谷']);
  assert.deepEqual(out.shape.profiles[0].photos,[photo]);
  assert.equal(out.shape.profiles[0].fit.reason,record().reason);
  assert.equal(out.catalog.reused,3);
  assert.equal(out.raw,'');
  assert.deepEqual(out.stats,[]);
  assert.doesNotMatch(JSON.stringify(out),/not returned|owner/);
});

test('publisher host credit works with www and only a verified attribution survives',async()=>{
  const artwork={...photo,page:'https://www.example.org/tower',credit:'www.example.org'};
  const opts=options([record(0,{photo:artwork}),record(1)]);
  const out=await withTravelCatalog(input,opts,forbidden);
  assert.equal(out.shape.profiles[0].photos[0].credit,'example.org');
  assert.equal(out.shape.profiles[0].photos[0].page,artwork.page);
});

test('a partial hit leaves room for the missing city and only contributes confirmed public fields',async()=>{
  const opts=options([record(),record(0,{name:'石刻塔'}),record(0,{name:'旧城古塔'})]);
  const saved=[],updates=[];
  opts.progress=e=>{if(e.preview)updates.push(e.preview.shape.places.map(r=>r[2]))};
  opts.publicTrip.catalog.publish=async items=>{saved.push(...items);return {saved:items.length}};
  const out=await withTravelCatalog(input,opts,async(_,o)=>{
    assert.equal(o.catalogJob.limit,1);
    assert.match(o.catalogJob.guide,/只补这些目的地：大城。/);
    const result=fresh(record(1,{region:'大城府',kind:'某人私有分类'}),o.catalogJob);
    o.progress({preview:result});
    return result;
  });
  assert.deepEqual(out.shape.places.map(r=>r[2]),['曼谷','曼谷','大城府']);
  assert.deepEqual(updates,[['曼谷','曼谷'],['曼谷','曼谷','大城府']]);
  assert.equal(out.catalog.saved,1);
  assert.equal(out.catalog.reused,2);
  assert.equal(saved.length,1);
  assert.equal(saved[0].key,topics[1].key);
  assert.equal(saved[0].kind,'景点');
  assert.doesNotMatch(JSON.stringify(saved),/私人|私有|请求|holder|new-note|sample/);
  for(const [index,row] of out.shape.places.entries()){
    assert.equal(row[0],out.shape.profiles[index].id);
    assert.ok(row[5].split(',').every(id=>out.shape.sources.some(s=>s[0]===id)));
  }
});

test('old facts disappear even if the server sent them and only the affected venue gets a refresh',async()=>{
  const opts=options([record(),record(1,{recorded:now()-8*86400})]);
  let saved;
  opts.publicTrip.catalog.publish=async items=>{saved=items;return {saved:items.length}};
  const out=await withTravelCatalog(input,opts,(_,o)=>{
    const {seed}=o.catalogJob;
    assert.deepEqual(seed.picks.map(p=>p[0]),['古城砖塔']);
    return fresh(record(1,{fee:'成人 80 THB',photo:null}),o.catalogJob);
  });
  assert.equal(out.shape.profiles[1].fee,'成人 80 THB');
  assert.deepEqual(saved[0].photo,photo);
  assert.equal(out.catalog.reused,2);
  assert.equal(out.catalog.saved,1);
  const fallback=await withTravelCatalog(input,opts,forbidden);
  assert.equal(fallback.shape.profiles[1].fee,'');
  assert.equal(fallback.shape.profiles[1].hours,'');
  assert.ok(fallback.shape.check.length>0);
});

test('stale, malformed, unrelated, private and unconfirmed records never become complete hits or writes',async()=>{
  for(const fields of [{recorded:now()-31*86400},{recorded:now()+600},{region:'东京'},
    {name:'旅行者的私人住处'},{reason:'我的个人介绍'},{source:'https://local.test/private'},
    {play:'联系 traveler@example.org'},{source:source+'?user=99'},{source:'file:///notes'},
    {photo:{...photo,url:source+'?signature=x'}},{photo:{...photo,license:'https://my.local/a'}},
    {hoursSource:source+'?token=private'},{fee:'待核实'}]){
    const opts=options([record(0,fields),record(1)]);
    let calls=0,posts=0;
    opts.publicTrip.catalog.publish=async()=>{posts++;return {saved:1}};
    await withTravelCatalog(input,opts,(_,o)=>{calls++;return fresh(record(),o.catalogJob,false)});
    assert.equal(calls,1,JSON.stringify(fields));
    assert.equal(posts,0);
  }
});

test('a lost session or stopped turn never retries the contribution as a new owner',async()=>{
  const opts=options([]);
  let sends=0,reads=0;
  opts.publicTrip.catalog.search=async()=>{reads++;throw Error('offline')};
  opts.publicTrip.catalog.publish=async()=>{sends++;throw Error('offline')};
  let out=await withTravelCatalog(input,opts,(_,o)=>fresh(record(),o.catalogJob));
  assert.equal(out.catalog.offline,'connection');
  assert.deepEqual([reads,sends],[1,1]);
  opts.publicTrip.canPublish=()=>false;
  out=await withTravelCatalog(input,opts,(_,o)=>fresh(record(),o.catalogJob));
  assert.equal(sends,1);
  opts.publicTrip.catalog=undefined;
  out=await withTravelCatalog(input,opts,(_,o)=>fresh(record(),o.catalogJob));
  assert.equal(out.catalog.offline,'signed-out');
  assert.equal(reads,2);
  const controller=new AbortController();
  const stopped=options([]);
  stopped.signal=controller.signal;
  stopped.publicTrip.catalog.search=async()=>{controller.abort();return {items:[record(),record(1)]}};
  await assert.rejects(withTravelCatalog(input,stopped,forbidden),{name:'AbortError'});
  let current=true;
  const pending=options([]);
  pending.current=()=>current;
  await assert.rejects(withTravelCatalog(input,pending,(_,o)=>{
    current=false;return fresh(record(),o.catalogJob);
  }),/笔记已经变化/);
});

test('amounts, currencies, hours, quotes and explicit free admission must agree with a readable source',async()=>{
  const item={highlight:'沿岸保留古塔',fee:'成人 60 THB',hours:'08:00-17:00'};
  const proof={play:'沿岸走近砖塔',matched:true};
  const check=(text,fields={})=>venueFacts({...item,...fields},proof,source,{text});
  const good=await check('Admission 60 baht. Open 8:00 AM to 5:00 PM.');
  assert.equal(good.fee,item.fee);
  assert.equal(good.hours,item.hours);
  assert.equal((await check('料金 60バーツ')).fee,item.fee);
  assert.equal((await check('Adult 160 THB. 08:30-17:00')).fee,undefined);
  assert.equal((await check('Adult 60 USD. 08:30-17:00')).fee,undefined);
  assert.equal((await check('Adult 60 THB. 08:30-17:00')).hours,undefined);
  assert.equal((await check('Adult 60 THB.',{feeQuote:'Admission 60 baht'})).fee,undefined);
  assert.equal((await check('Free admission.',{fee:'免费'})).fee,'免费');
  assert.equal((await check('Children under 12: free admission.',{fee:'免费'})).fee,undefined);
  assert.equal((await check('Children: no ticket.',{fee:'免费'})).fee,undefined);
  assert.equal((await check('Adults 60 THB',{feeSource:source+'?token=secret'})).fee,undefined);
  assert.equal((await venueFacts(item,{...proof,matched:false},source,{text:'Adult 60 THB'})).fee,undefined);
});

test('responsive images keep the complete transformed CDN path and skip social badges',()=>{
  const row=['p1','临河古塔','曼谷','古迹','','','River Tower'];
  const photo='https://cdn.example.org/venue/v1/w_800,h_600,quality_auto/tower.jpg';
  const html='<title>River Tower</title><main><img srcset="'+photo+' 1x, /large.jpg 2x" alt="River Tower">'+
    '<img src="/tiktok_x.png"><img alt="Vote for us - Review" src="/vote-review.jpg"></main>';
  assert.deepEqual(pagePhotos({html,page:source},row).map(p=>p.url),[photo]);
});

test('a second source can verify admission, cannot replace the cover page, and must name the right venue',async()=>{
  const quote='Walk around the red brick towers';
  const item={...record(),id:'p1',title:'River Tower',url:source,quote,play:'绕塔漫步',highlight:'沿岸保留古塔',
    feeSource:source+'/tickets',hoursSource:source+'/other'};
  const shape=readIdeas({picks:[[item.name,item.play,item.region,item.kind,item.local]]});
  const review={signal:new AbortController().signal,offers:new Map(),facts:new Map(),page:async page=>({
    page,html:'<title>'+(page===item.hoursSource?'Other Temple':'River Tower')+'</title><main>'+
      (page===source?quote+' in the riverside tower courtyard.':'Admission ticket 60 baht. Opening hours 08:00-17:00 daily.')+'</main>',
  })};
  await findIdeaSources(shape,async()=>({answer:JSON.stringify({profiles:[item]})}),review);
  assert.equal(shape.profiles[0].fee,'成人 60 THB');
  assert.equal(shape.profiles[0].hours,'');
  assert.equal(review.facts.get('p1').feeSource,item.feeSource);
  assert.deepEqual(shape.sources.map(s=>s[2]),[source,item.feeSource]);
  assert.deepEqual(addedIdeaPages(shape,shape.places).sources.map(s=>s[2]),[source]);
});
