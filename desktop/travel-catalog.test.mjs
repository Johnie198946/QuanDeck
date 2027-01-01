import assert from 'node:assert/strict';
import test from 'node:test';
import {travelTopics,travelRequest,matchesCity,wantsPlaces} from './app/travel-topics.mjs';
import {discoverySubjects,venueFacts,withTravelCatalog} from './app/travel-catalog.mjs';
import {pagePhotos,pictureCandidates} from './app/travel-gallery.mjs';
import {createTurnCovers,loadIdeaAlbum} from './app/travel-idea-photos.mjs';
import {readIdeas,findIdeaSources,addedIdeaPages} from './app/travel-ideas.mjs';

test('reviewed country guides resolve aliases and everyday questions with no private qualifiers',()=>{
  for(const [country,alias] of [['日本','japan'],['泰国','Thailand'],['马来西亚','Malaysia'],
    ['土耳其','Türkiye'],['英国','United Kingdom'],['德国','Deutschland'],['瑞士','Schweiz'],
    ['捷克','Czechia'],['克罗地亚','Croatia']]){
    const list=travelTopics(country+'旅行攻略');
    assert.deepEqual(list.map(r=>r.city),[country]);
    assert.deepEqual(travelTopics(alias+'旅游攻略'),list);
  }
  for(const [query,city] of [['给我一份大阪旅行攻略','大阪'],['法国巴黎旅行攻略','巴黎'],['英国伦敦有什么好玩的？','伦敦'],
    ['日本北海道札幌旅行攻略','札幌'],['日本只见线铁路摄影','只见线'],['推荐几个Praha景点','布拉格']]){
    const picked=travelTopics(query);
    assert.deepEqual(picked?.map(r=>r.city),[city],query);
    assert.equal(wantsPlaces(query,picked),true);
  }
  for(const query of ['写一篇我的伦敦攻略','公司公寓攻略','日本明天旅行攻略','德国本周末景点攻略',
    '英国东京攻略','看我的收藏做一份大阪攻略','旅行攻略','我的资料有什么好玩的','日本交通攻略',
    '京都行程安排','给我一份英国伦敦私人景点攻略','伦敦夜市开放时间','法国罗马旅行攻略'])
    assert.equal(travelTopics(query),undefined,query);
});

test('the public travel labels round-trip as themes in guide questions and Explore searches',()=>{
  const labels=['高棉风格建筑','寺庙','历史遗迹','现代建筑','建筑','夜市','当地美食','博物馆','艺术','樱花',
    '红叶','雪景','温泉','海滩','徒步','夜景','日落','铁路摄影','摄影','园林','春节出游'];
  for(const label of labels){
    const q='日本'+label;
    const guide=travelTopics(q+'旅行攻略');
    assert.equal(guide?.[0]?.interest,label,q);
    const turn={id:input.requestId,mode:'explore',question:q};
    const studio={kind:'travel',turns:[turn]};
    assert.deepEqual(travelRequest({studio},{...input,...turn}),guide,q);
    assert.equal(travelRequest({studio:{...studio,kind:'note'}},{...input,...turn}),undefined,q);
    assert.equal(travelRequest({studio:{...studio,clips:[{}]}},{...input,...turn}),undefined,q);
  }
  for(const [query,canonical] of [
    ['富良野当地美食旅行攻略','富良野美食'],['富良野本地的美食','富良野美食'],
    ['请推荐几家伦敦的美术馆','伦敦美术馆'],['推荐几座京都历史建筑','京都历史建筑'],
    ['京都当地的小吃','京都小吃'],['日本艺术、园林旅行攻略','日本美术馆和园林'],
    ['札幌艺术','札幌画廊'],['英国伦敦的艺术攻略','伦敦艺术馆'],['泰国春节出游','过年去泰国']
  ])assert.deepEqual(travelTopics(query),travelTopics(canonical),query);
  for(const q of ['京都艺术大学','京都艺术学校旅行攻略','艺术家作品分析','富良野当地美食预算',
    '富良野附近的当地美食','美食小区的艺术','小明艺术','王先生当地美食','东京艺术项目',
    '私人艺术收藏','明天去日本看艺术','日本春节出游开放时间','我的京都笔记里提到的当地美食',
    '我去过哪些历史建筑','上次去京都看过哪些历史遗迹','我历史上去过的博物馆','我看过哪些艺术馆','去年去过哪些寺庙'])
    assert.equal(travelTopics(q),undefined,q);
});

test('only a listed destination in Explore can stand alone, with privacy guards on follow-up',()=>{
  const explore=(question,extra={},mode='explore')=>{
    const turn={id:input.requestId,question,mode};
    return travelRequest({studio:{kind:'travel',turns:[turn],...extra}},{...input,question,mode});
  };
  for(const [q,place] of [['日本','日本'],['京都','京都'],['  Tokyo  ','东京'],['Český Krumlov','捷克克鲁姆洛夫'],
    ['日本东京','东京'],['日本全境','日本'],['英国湖区','英国湖区'],['曼谷','曼谷'],['布拉格？','布拉格'],['伦敦','伦敦'],['苏黎世','苏黎世'],['赫瓦尔岛','赫瓦尔岛']]){
    assert.deepEqual(explore(q),travelTopics(place+'旅行攻略'),q);
    assert.equal(explore(q,{},'ideas'),undefined,q);
    assert.equal(explore(q,{dates:{start:'2028-02-01'}}),undefined,q);
    assert.equal(explore(q,{collected:[{}]}),undefined,q);
    assert.equal(explore(q,{trip:{destination:'上海'}}),undefined,q);
  }
  for(const q of ['陌生地名','家庭','王先生','英国东京','我的京都','客户住址','伦敦明天','东京 3 天','京都/大阪','京都办公室','京都 私人'])
    assert.equal(explore(q),undefined,q);
  for(const [q,place] of [['日本全境旅行攻略','日本'],['英国全国旅游攻略','英国'],['清迈哪些地方值得去','清迈'],
    ['东京的好去处','东京'],['京都有啥值得去的','京都']])
    assert.deepEqual(travelTopics(q),travelTopics(place+'旅行攻略'),q);
  assert.equal(travelTopics('我家旁边有什么好去处'),undefined);
  assert.deepEqual(travelTopics('推荐几个巴黎值得去的景点'),travelTopics('推荐几个巴黎景点'));
  const more='再推荐一些没看过的地点。';
  const studio={kind:'travel',turns:[{id:'base',mode:'explore',question:'京都',result:{catalog:{reused:6}}},
    {id:input.requestId,question:more,mode:'ideas',expansion:true,updateView:'ideas'}]};
  assert.deepEqual(travelRequest({studio},{...input,question:more,expandIdeas:{seen:[['清水寺','日本·京都']]}}),
    travelTopics('京都旅行攻略'));
});

test('a checked guide lasts up to 180 days but does not extend the life of volatile facts',async()=>{
  const checked=[0,1].map(i=>record(i,{source:source+i,atlas:1,recorded:now()-50*86400}));
  const hit=await withTravelCatalog(input,options(checked),forbidden);
  assert.equal(hit.catalog.reused,2);
  assert.ok(hit.shape.profiles.every(p=>!p.fee&&!p.hours&&p.photos[0].url===photo.url));
  for(const list of [checked.map(c=>({...c,recorded:now()-181*86400})),checked.map(c=>({...c,atlas:undefined}))]){
    let invoked=false;
    await withTravelCatalog(input,options(list),(_,o)=>{
      invoked=true;
      return fresh(record(),o.catalogJob,false);
    });
    assert.equal(invoked,true);
  }
  let gaps;
  await withTravelCatalog({...input,dialogue:true,question:question+'，请给门票和开放时间'},options(checked),(_,o)=>{
    gaps=o.catalogJob.guide;
    return fresh(record(),o.catalogJob,false);
  });
  assert.match(gaps,/fee/);
  assert.match(gaps,/hours/);
});

test('More requests the next public page only after excluding the seen venues on device',async()=>{
  const opts=options([]);
  opts.publicTrip.topics=topics.slice(0,1);
  const pages=[];
  const card=i=>record(0,{atlas:1,name:'古塔'+i,local:'Tower '+i,source:source+'/'+i});
  const seen=Array.from({length:6},(_,i)=>[card(i).name,card(i).region,card(i).local]);
  opts.publicTrip.catalog.search=async (keys,stop,page)=>{
    assert.deepEqual(keys,[topics[0].key]);
    assert.equal(stop.aborted,false);
    pages.push(page);
    return {items:Array.from({length:6},(_,i)=>card(i+page*6))};
  };
  const out=await withTravelCatalog({...input,expandIdeas:{seen}},opts,forbidden);
  assert.deepEqual(pages,[0,1]);
  assert.deepEqual(out.shape.places.map(r=>r[1]),Array.from({length:6},(_,i)=>card(i+6).name));
});

test('a large catalogue stays inside the shared media budget without delaying the first row',async()=>{
  const {mediaReadDelay}=await import('./app/card-pictures.mjs');
  let now=0;
  const reserve=mediaReadDelay(()=>now);
  const releases=Array.from({length:134},()=>reserve());
  assert.deepEqual(releases.slice(0,6),[0,0,0,0,0,0]);
  for(const start of releases){
    assert(releases.filter(t=>t>=start&&t<start+1000).length<=25);
  }
  now=releases.at(-1)+1000;
  assert.equal(reserve(),0);
});

test('the native catalogue loader respects refusals and matches the exact media file',async t=>{
  const {loadReferencePicture}=await import('./app/card-pictures.mjs');
  const {createHash}=await import('node:crypto');
  const bytes=Buffer.from([0xff,0xd8,0xff,0xd9]);
  const url='https://www.t-react.com/quandeck/v1/travel/media/'+createHash('sha256').update(bytes).digest('hex')+'.jpg';
  let status=200;
  const calls=t.mock.method(globalThis,'fetch',async(src,init)=>{
    assert.equal(src,url);
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    return new Response(bytes,{status,headers:{'content-type':'image/jpeg'}});
  });
  assert.equal(await loadReferencePicture(url),'data:image/jpeg;base64,'+bytes.toString('base64'));
  bytes[3]=1;
  await assert.rejects(loadReferencePicture(url),/QD_ATLAS_MEDIA_BLOCKED digest/);
  for(status of [403,429])await assert.rejects(loadReferencePicture(url),new RegExp('QD_ATLAS_MEDIA_BLOCKED '+status));
  assert.equal(calls.mock.callCount(),4);
});

test('only exact content-addressed atlas photos use the fixed image loader',async()=>{
  const {fixedPicture}=await import('./app/card-pictures.mjs');
  const url='https://www.t-react.com/quandeck/v1/travel/media/'+'a'.repeat(64)+'.jpg';
  assert.equal(fixedPicture(url),url);
  for(const bad of [url+'?id=x',url+'#preview',url.replace('/travel/','/materials/'),url.replace('https','http'),
    url.replace('t-react.com','t-react.com.example.org'),url.replace('.jpg','.svg'),url.replace('aa','a')])
    assert.equal(fixedPicture(bad),undefined);
});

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

test('railway names survive rewording, never erase a season, different intent, country or private condition',()=>{
  const rail=travelTopics('我想去日本只见线，推荐几个景点');
  assert.equal(rail[0].city,'只见线');
  for(const q of ['计划去日本只见线旅行，有哪些值得去的景点？','日本 JR 只見線沿線有哪些好玩的地方？',
    'JR只见线','只見線','places to visit in the JR Tadami Line']){
    assert.deepEqual(travelTopics(q),rail,q);
    assert.ok(wantsPlaces(q,rail));
  }
  assert.ok(matchesCity('只见线','日本·JR只見線·三島町'));
  assert.notDeepEqual(travelTopics('去日本只见线看雪景'),rail);
  for(const q of ['泰国只见线景点','只见线出行时间','推荐只见线附近的酒店','我想去日本只见线，带孩子']){
    assert.equal(travelTopics(q),undefined,q);
  }
  const lunar='我过年想去日本';
  assert.equal(wantsPlaces(lunar,travelTopics(lunar)),false);
  assert.equal(wantsPlaces(question,topics),true);
  assert.deepEqual(travelTopics('想去泰国大城府和曼谷，有哪些值得看的高棉式古建筑？'),[...topics].reverse());
});

test('a separate public source request uses fixed ids, sanitized names and a single recognized destination',()=>{
  const places=[
    ['p1','临河古塔','泰国曼谷·北岸','古塔','自选活动','','River Tower'],
    ['p2','朋友住处','曼谷'],['p3','古寺','大城和曼谷'],['p4','客户名单','大城'],
    ['p5','南岸寺','大城','备注','私人内容','','person@an.example'],
    ['private-id','东岸寺','大城']
  ];
  assert.deepEqual(discoverySubjects({places},topics),[
    {id:'p1',name:'临河古塔',region:'曼谷',local:'River Tower'},
    {id:'p5',name:'南岸寺',region:'大城',local:''}
  ]);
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
  const opts=options([record(0,{owner:'x',raw:'not returned'}),record(0,{name:'第二座古塔',local:'Second Tower'}),record(1)]);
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

test('aliases in different scripts select a single site in the same city and topic, without collapsing a different temple',async()=>{
  const cards=[
    record(0,{name:'黎明寺',local:'วัดอรุณราชวราราม'}),
    record(0,{name:'郑王庙',local:'ワット・アルン (暁の寺)',source:'https://tour.example.org/temple'}),
    record(1,{name:'古塔寺',local:'Old Town Temple'})
  ];
  const result=await withTravelCatalog(input,options(cards),forbidden);
  assert.equal(result.catalog.reused,2);
  assert.deepEqual(result.shape.places.map(r=>r[1]),['黎明寺','古塔寺']);
});

test('explicit photo repair only fills the existing public card with a verified same-page cover, without a provider',async()=>{
  const cards=[record(0,{photo:null}),record(1)];
  const deps=options(cards),updates=[],published=[];
  deps.nativeImage={};
  deps.progress=e=>updates.push(e);
  deps.publicTrip.catalog.publish=async items=>{published.push(...items);return {saved:items.length}};
  const request={...input,dialogue:true,question:question+'，附上实景照片'};
  const run=()=>withTravelCatalog(request,deps,forbidden,async row=>{
    assert.equal(row.name,cards[0].name);return photo;
  });
  const result=await run();
  assert.deepEqual(result.catalog,{reused:2,saved:1});
  assert.deepEqual(result.stats,[]);
  assert.deepEqual(updates[0].preview.shape.profiles[0].photos,[]);
  assert.equal(result.shape.profiles[0].photos[0].url,photo.url);
  assert.equal(published.length,1);
  assert.equal(published[0].local,cards[0].local);
  assert.equal(published[0].recorded,undefined);
  deps.publicTrip.canPublish=()=>false;
  assert.equal((await run()).catalog.saved,0);
  assert.equal(published.length,1);
});

test('a partial hit leaves room for the missing city and only contributes confirmed public fields',async()=>{
  const opts=options([record(),record(0,{name:'石刻塔',local:'Stone Tower'}),record(0,{name:'旧城古塔',local:'Old Town Spire'})]);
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
  assert.equal(out.catalog.offline,'connection');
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

test('a matched venue uses its landscape, not site-wide social artwork, map pins or contact images',()=>{
  const row=['p1','湖畔广场','只见线','观景台','','','湖畔広場'];
  const main='https://guide.example.org/place/slide/26-1.jpg';
  const skip=['/img/cmn/ogp.png','/common/images/og-image.webp','/shared/%6fgp.PNG?v=1',
    '/icons/pin01.png','/place/pin02.png','/place/map_marker_1.png','/contact/mail-address.png'];
  const html='<title>湖畔広場</title><meta property="og:image" content="'+skip[0]+'"><main>'+
    skip.slice(1).map(url=>'<img alt="湖畔広場" src="'+url+'">').join('')+'<img src="'+main+'"></main>';
  assert.deepEqual(pagePhotos({page:source,html},row).map(p=>p.url),[main]);
  const candidates=skip.concat(['/place/26/ogp.jpg','/album/pine-view.jpg'])
    .map(path=>({...photo,url:new URL(path,source).href}));
  assert.deepEqual(pictureCandidates(candidates),candidates.slice(-2));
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

test('holiday discovery uses public country and season while dates, parties and opening checks stay private',()=>{
  const base=travelTopics('我过年想去日本');
  assert.equal(base?.length,1);
  assert.deepEqual(base.map(t=>[t.city,t.interest]),[['日本','春节出游']]);
  for(const q of ['春节想去日本','想去日本过年','我春节打算去日本旅行','农历新年去日本玩','日本过年去哪玩？'])
    assert.deepEqual(travelTopics(q),base,q);
  for(const q of ['我想去日本','想去日本看雪','过年去北海道','春节去泰国'])
    assert.ok(travelTopics(q)?.length&&travelTopics(q)[0].key!==base[0].key,q);
  for(const q of ['除夕当天去日本','春节日本景点门票','春节去日本带孩子','日本过年开放时间','我过年想去日本，看看笔记','我过年想去日本 7 天','日本春节酒店推荐'])
    assert.equal(travelTopics(q),undefined,q);
  for(const region of ['北海道札幌','小樽','北海道·札幌','日本','Hokkaido Otaru','Sapporo'])assert.ok(matchesCity('日本',region),region);
  for(const region of ['曼谷','日本桥上海','泰国北海道','京都法国','unknown'])assert.equal(matchesCity('日本',region),false,region);
});

test('public parts of holiday picks keep their city and never serialize the travel brief',async()=>{
  const q='我过年想去日本';
  const req={...input,question:q};
  const studio={kind:'travel',trip:{destination:'日本',when:'过年',companions:''},
    turns:[{id:input.requestId,question:q,mode:'ideas'}]};
  const keys=travelRequest({studio},req);
  assert.deepEqual(keys,travelTopics(q));
  for(const change of [{when:'12 月 30 日'},{when:'暑假'},{companions:'家人'},{destination:'泰国'}])
    assert.equal(travelRequest({studio:{...studio,trip:{...studio.trip,...change}}},req),undefined);
  const opts=options([]);
  opts.publicTrip.topics=keys;
  let sent;
  opts.publicTrip.catalog.publish=async items=>{sent=items;return {saved:items.length}};
  const out=await withTravelCatalog(req,opts,(_,o)=>fresh(record(0,{region:'北海道札幌',name:'银湾公园',local:'Silver Bay Park'}),o.catalogJob));
  assert.equal(out.catalog.saved,1);
  assert.equal(sent[0].region,'北海道·札幌');
  assert.equal(sent[0].key,keys[0].key);
  assert.doesNotMatch(JSON.stringify(sent),/我过年想去日本|私人|过年|春节|new-note/);
  opts.publicTrip.catalog.search=async()=>({items:sent.map(c=>({...c,recorded:now()}))});
  const b=await withTravelCatalog({...req,question:'春节去日本玩'},opts,forbidden);
  assert.equal(b.catalog.reused,1);
  assert.equal(b.shape.places[0][2],'北海道·札幌');
});

test('fresh checked public cards without uniform hours or admission avoid an immediate repeat',async()=>{
  const noFee=record(0,{fee:'',feeSource:'',hours:'',hoursSource:''});
  const opts=options([noFee,record(1)]);
  const hit=await withTravelCatalog(input,opts,forbidden);
  assert.equal(hit.catalog.reused,2);
  assert.deepEqual(hit.stats,[]);
  assert.equal(hit.shape.profiles[0].fee,'');
  assert.equal(hit.shape.profiles[0].hours,'');
  const aged=options([{...noFee,recorded:now()-86401},record(1)]);
  const posts=[];
  aged.publicTrip.catalog.publish=async items=>{posts.push(items);return {saved:1}};
  const refreshed=await withTravelCatalog(input,aged,(_,o)=>{
    assert.deepEqual(o.catalogJob.seed.picks.map(p=>p[0]),[noFee.name]);
    return fresh(record(0,{name:'临河塔'}),o.catalogJob);
  });
  assert.equal(refreshed.catalog.saved,1);
  assert.equal(posts[0][0].name,noFee.name);
  assert.equal(posts[0][0].fee,record().fee);
  await withTravelCatalog(input,aged,(_,o)=>fresh(noFee,o.catalogJob));
  assert.equal(posts.length,1);
});

test('a public refresh can fill a missing local spelling from the same page',async()=>{
  const incomplete=record(0,{local:'',fee:'',feeSource:'',recorded:now()-2*86400});
  const opts=options([incomplete,record(1)]);
  const sent=[];
  opts.publicTrip.catalog.publish=async items=>{sent.push(...items);return {saved:items.length}};
  const result=await withTravelCatalog(input,opts,(_,o)=>fresh(record(),o.catalogJob));
  assert.equal(result.catalog.saved,1);
  assert.equal(sent[0].local,record().local);
  assert.equal(sent[0].fee,record().fee);
});

test('More continues the current public question and filters local seen places without uploading them',async()=>{
  const q='再推荐一批没看过的地点，每处一句玩法。';
  const seen=[[record().name,record().region,record().local],[record(1).name,record(1).region,record(1).local]];
  const req={...input,question:q,expandIdeas:{seen}};
  const first={id:'initial',mode:'ideas',question,result:{catalog:{reused:2}}};
  const more={id:input.requestId,mode:'ideas',question:q,expansion:true,updateView:'ideas'};
  const resolve=(turns,extra={})=>travelRequest({studio:{kind:'travel',turns,...extra}},req);
  assert.deepEqual(resolve([first,more]),topics);
  for(const init of [{result:{}},{reference:{}},{stopped:true},{workspace:{}},{basedOnBrief:3},{question:'附近哪里有酒吧'}])
    assert.equal(resolve([{...first,...init},more]),undefined);
  for(const extra of [{dates:{start:'2030-02-01'}},{collected:[{}]},{clips:[{}]},{trip:{days:5}}])
    assert.equal(resolve([first,more],extra),undefined);
  const opts=options([]);
  opts.publicTrip.catalog.search=async keys=>{
    assert.deepEqual(keys,topics.map(t=>t.key));
    return {items:[record(),record(0,{name:'翻译不同的临河塔'}),record(1),record(1,{name:'钟楼',local:'Clock Tower'})]};
  };
  const out=await withTravelCatalog(req,opts,forbidden);
  assert.deepEqual(out.shape.places.map(r=>r[1]),['钟楼']);
  assert.equal(out.catalog.reused,1);
  assert.deepEqual(out.stats,[]);
  let posted;
  const allSeen=options([record(),record(1)]);
  allSeen.publicTrip.catalog.publish=async items=>{posted=items;return {saved:items.length}};
  const contributed=await withTravelCatalog(req,allSeen,(_,o)=>fresh(record(1,{name:'古剧场',local:'Ancient Theatre'}),o.catalogJob));
  assert.equal(contributed.catalog.saved,1);
  assert.deepEqual(posted.map(c=>c.name),['古剧场']);
  assert.doesNotMatch(JSON.stringify(posted),/私人|临河古塔|古城砖塔|River Tower|White Quay/);
});

test('Japanese free admission is bound to the full visitor fee line, not a service or a concession',async()=>{
  const check=async(text,matched=true)=>venueFacts({highlight:'古建'}, {matched,play:'沿庭院步行'},source,{text});
  for(const good of ['料金\n入場料、拝観料無料','拝観料：無料','料金\n入浴料　無料']){
    assert.equal((await check(good)).fee,'免费');
    assert.equal((await check(good,false)).fee,undefined);
  }
  for(const other of ['駐車場\n200台、無料','料金\n送迎バス無料','小学生以下\n入場料無料',
    '料金\n入場料無料（こどものみ）','入場料は有料\n無料バス','入浴料\n幼児無料','料金\n有料','無料']){
    assert.equal((await check(other)).fee,undefined);
  }
});

test('a delayed native cover follows its exact turn, with no access to personal photos or later turns',async()=>{
  const covers=createTurnCovers();
  const grant=covers.begin(7,input);
  const album={noteId:input.noteId,turnId:input.requestId,placeId:'p1',requestId:'album',coverOnly:true};
  const opts=options([]);
  const sent=[];
  opts.publicTrip.cover=grant.read;
  opts.publicTrip.catalog.publish=async items=>{sent.push(...items);return {saved:items.length}};
  await withTravelCatalog(input,opts,async(_,o)=>{
    const result=fresh(record(0,{photo:null}),o.catalogJob);
    result.sourceIds=[input.noteId+'@'+input.revision];
    const turn={id:input.requestId,mode:'ideas',candidates:structuredClone(result)};
    const note={id:input.noteId,studio:{kind:'travel',turns:[turn]}};
    assert.equal(covers.capture(8,album),undefined);
    assert.equal(covers.capture(7,{...album,noteId:'elsewhere'}),undefined);
    const row=result.shape.places[0];
    await loadIdeaAlbum(album,{signal:opts.signal,readNote:()=>note,onCover:covers.capture(7,album),
      cover:async()=>{
        const shape=turn.candidates.shape;
        shape.sources.push(['late','新资料','https://guide.example.org/second']);
        shape.places[0][5]=shape.profiles[0].sources='ref1,late';
        return [{id:'p1',photos:[photo]}];
      }});
    assert.equal(grant.read(row)?.url,photo.url);
    assert.equal(grant.read(['p1','其他地点',...row.slice(2)]),undefined);
    return result;
  });
  assert.equal(sent[0].photo.url,photo.url);
  const late=covers.capture(7,album);
  grant.close();
  const next=covers.begin(7,input);
  late(['p1','临河古塔','曼谷'],photo);
  assert.equal(next.read(['p1','临河古塔','曼谷']),undefined);
  next.close();
});

test('offline public index keeps immutable rows, exact topics and distinct pages until expiry',async()=>{
  const {fixturePage}=await import('../tests/fixtures/atlas/catalog.mjs');
  const checked=Date.parse('2026-12-28T04:00:00Z')/1000;
  const key=travelTopics('日本旅行攻略')[0].key;
  const query=()=>fixturePage([key],0,checked);
  const initial=query();
  assert.equal(initial.local,undefined);assert.equal(initial.items.length,6);
  assert.ok(initial.items.every(r=>r.atlas===1&&r.key===key&&r.recorded<=checked));
  const {name,photo}=initial.items[0];
  const caption=photo.caption;photo.caption='private edit';initial.items[0].name='edited';
  assert.equal(query().items[0].name,name);
  assert.equal(query().items[0].photo.caption,caption);
  const next=fixturePage([key],1,checked);
  assert.ok(next.items.length&&!next.items.some(x=>initial.items.some(y=>x.source===y.source)));
  for(const keys of [[],['private'],[key,key],[key,'1'.repeat(64)]])assert.equal(fixturePage(keys,0,checked),undefined);
  for(const page of [-1,1.5,32])assert.equal(fixturePage([key],page,checked),undefined);
  assert.equal(fixturePage([key],0,checked+181*86400),undefined);
  assert.equal(fixturePage([key],0,1),undefined);
});

test('a private modifier never becomes a destination or a public publication key',()=>{
  const question='小众温泉';
  const input={requestId:'r',question,mode:'consult',dialogue:true};
  const turn={id:'r',mode:'consult',question,dialogue:true};
  const studio={kind:'travel',seed:'我想去日本',turns:[turn]},scope={question,area:'日本'};
  assert.equal(travelTopics(question),undefined);
  assert.equal(travelRequest({studio},input),undefined);
  assert.deepEqual(travelRequest({studio},input,scope),travelTopics('日本温泉'));
  for(const extra of [{trip:{days:11}},{clips:[{}]},{work:{refs:[{}]}},{collected:[{}]},{trip:{destination:'英国'}}])
    assert.equal(travelRequest({studio:{...studio,...extra}},input,scope),undefined);
  assert.equal(travelRequest({studio},input,{...scope,area:'私人小区'}),undefined);
  assert.equal(travelRequest({studio},{...input,workspace:{}},scope),undefined);
  assert.equal(travelRequest({studio},{...input,question:'别的内容'},scope),undefined);
});
