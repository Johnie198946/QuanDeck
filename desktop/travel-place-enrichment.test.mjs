import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {setImmediate as tick} from 'node:timers/promises';
import subjects from '../src/data/atlasSubjects.json' with {type:'json'};
import links from './app/travel-place-links.json' with {type:'json'};
import {areaOf,queryAreas} from './app/travel-query.mjs';
import {nameIdentity,nameNotice,nearSpelling,mappedStops,connectionNote,placeName} from './app/travel-place-names.mjs';
import {directLookup,resolveName,providerName,localLookups} from './app/travel-name-lookup.mjs';
import {placeCommands} from './app/travel-place-command.mjs';
import {queryPlaces} from './app/travel-search.mjs';
import {readPlaceGroups,localNamedCatalog,desktopPlaceReader} from './app/travel-place-groups.mjs';
import {placeAccumulator,samePlace} from './app/travel-fusion.mjs';
import {alreadySeen} from './app/travel-catalog.mjs';
import {openCards,osmCredit} from './app/travel-open-places.mjs';
import coverIndex from '../scripts/open-places/covers.json' with {type:'json'};
import {createPlacePhotos,createPhotoDelivery,photoPolicy} from './app/travel-place-photos.mjs';
import {streetPhoto,streetPreview} from './app/travel-street-photos.mjs';

const area='京都',region='日本·京都';
const signal=()=>new AbortController().signal;
const source='https://www.openstreetmap.org/way/21';
const point=[135.7809,34.9964];
const local=(fields={})=>({name:'産寧坂',region,source,point,kind:'街区',
  open:{source,point,names:['産寧坂','三年坂','Sanneizaka'],...fields}});
const cloud={name:'三年坂',region,source:'https://example.org/slope',point:[135.781,34.9965],
  local:'産寧坂',kind:'景点',photo:{url:'https://example.org/cloud.jpg',credit:'测试作者'}};
const reply=items=>({status:items.length?'ok':'empty',items,city:'京都市',timestamp:'2026-01-01T00:00:00Z',
  credit:osmCredit,license:'https://www.openstreetmap.org/copyright'});
const street=(name,id,tags={})=>({type:'way',id,lat:point[1],lon:point[0],tags:{name,...tags},
  source:'https://www.openstreetmap.org/way/'+id});

test('a walking area and a boarding point are related stops, never the same pin',()=>{
  for(const alias of ['三年坂','产宁坂','三寧坂','三宁坂','Ｓａｎｎｅｉ－Ｚａｋａ','さんねんざか']){
    assert.equal(nameIdentity(alias,region),'三年坂',alias);
  }
  assert.equal(nameIdentity('二寧坂',region),'二年坂');
  assert.deepEqual(mappedStops('三年二坂',area).map(p=>p.name),['三年坂','二年坂']);
  assert.deepEqual(directLookup('三年二坂、三宁坂','京都').items.map(p=>p.name),['三年坂','二年坂']);
  assert.deepEqual(directLookup('大牧温泉和庄川峡游览小牧港','富山').items.map(p=>p.name),['大牧温泉','小牧港']);
  assert.equal(nameIdentity('鹿苑寺',region),'金阁寺');
  assert.equal(nameIdentity('慈照寺',region),'银阁寺');
  assert.notEqual(nameIdentity('金閣',region),'金阁寺');
  assert.equal(directLookup('推荐京都的清水寺').primary,'清水寺');
  assert.equal(directLookup('推荐富山县的大牧温泉').primary,'大牧温泉');
  assert.equal(directLookup('推荐富山市的大牧温泉'),undefined);
  assert.equal(placeName('小牧港','爱知'),undefined);
  assert.equal(placeName('三宁坂','大阪'),undefined);
  assert.equal(placeName('大牧温泉','富山市'),undefined);
  assert.deepEqual(localLookups(['id','庄川峡游览小牧港','日本·富山']).map(q=>[q.area,q.name]),
    [['富山県','小牧港'],['富山県','大牧温泉']]);
  assert.notEqual(nameIdentity('大牧温泉','富山'),nameIdentity('庄川峡游览小牧港','富山'));
  assert.match(connectionNote('大牧温泉','富山').text,/小牧港上船，到大牧港下船/);
  assert.equal(alreadySeen(local(),[['三宁坂',region]]),true);
  assert.equal(alreadySeen(local(),[['二年坂',region]]),false);
});

test('only unique, bounded, city-scoped corrections can narrow the Agent menu',()=>{
  for(const q of ['京都铁道博物管','京都鐵道博物館','Kyoto Railway Musem','京都鉄道博物館','Kyoto Railway Museum']){
    const result=directLookup('推荐'+q,area);
    assert.equal(result.primary,'京都铁道博物馆');
    assert.equal(!!result.approximate,/管|Musem/.test(q));
  }
  assert.equal(providerName('Kyoto Railway Museum',region),providerName('京都鉄道博物館',region));
  assert.equal(resolveName('Kyoto Railway Musem','大阪'),undefined);
  assert(!nearSpelling('中村茶屋南店','中村茶屋北店'));
  assert(!nearSpelling('小牧港','大牧港'));
  assert(!nearSpelling('水族館1号','水族館2号'));
  assert(!nearSpelling('京都铁道','京都铁道博物馆'));
  for(const q of ['只记下三年二坂，下次再找','京都不去三宁坂','推荐京都，排除三年坂','京都订单123456789','我家在三年坂','京都铁道博物管附近的咖啡店']){
    const menu=placeCommands({question:q,area});
    assert(!menu.resolve({areas:area,terms:'named'}),q);
  }
  const commands=placeCommands({area,question:'看看京都的三宁坂'});
  assert.equal(commands.compact.example,'[[qd:places.v1|京都|named]]');
  assert.deepEqual(commands.resolve({areas:area,terms:'named'}).groups[0].named,['三年坂']);
  for(const [areas,terms,parallel] of [['大阪','named'],[area,'all'],[area,'named',true],[area,'named+all',true],[area,'三宁坂']])
    assert.equal(commands.resolve({areas,terms,parallel}),undefined);
});

test('public name, local name and OSM translated labels converge without crossing branches',()=>{
  for(const [first,last] of [[local(),cloud],[cloud,local()]]){
    const store=placeAccumulator();store.add([first]);store.add([last]);
    const [combined]=store.cards;
    assert.equal(store.cards.length,1);
    assert.equal(combined.name,first.name);
    assert.equal(combined.source,first.source);
    assert.deepEqual(combined.point,first.point);
    assert.equal(combined.photo.url,cloud.photo.url);
    assert.deepEqual(new Set(combined.refs),new Set([source,cloud.source]));
  }
  const other={...local({names:['テスト美術館','Artist Museum']}),name:'テスト美術館'};
  assert(samePlace(other,{...cloud,local:'',name:'Artist museum'}));
  assert(!samePlace(other,{...cloud,local:'',name:'Artist museum',kind:'咖啡店'}));
  assert(!samePlace(other,{...cloud,local:'',name:'Artist museum',point:[135.93,34.99]}));
  assert(!samePlace(local(),{...cloud,name:'二年坂'}));
  assert(!samePlace({...cloud,name:'京都铁道博物管',local:''},{...local(),name:'京都铁道博物馆'}));
  assert(!samePlace(local({entity:'Q123'}),local({entity:'Q234'})));
  const draft=placeAccumulator();
  draft.add([cloud,{...cloud,source:'https://example.org/second'}]);draft.add([local()]);
  assert.equal(draft.cards.length,3);
});

test('all reviewed Japanese spellings retain their own area, except a shared station title',()=>{
  const jp=subjects.filter(([,region])=>region.startsWith('日本·'));
  assert(jp.length>500);
  for(const [name,region,,...aliases] of jp){
    const city=region.split('·').at(-1);
    assert.equal(areaOf(region),city,region);
    for(const spelling of new Set([name,...aliases])){
      const question='推荐'+spelling;
      const current=directLookup(question,region);
      const bare=directLookup(question);
      if(spelling==='Tokyo Station'){
        assert(!current&&!bare);
        continue;
      }
      assert.equal(current?.primary,name,spelling);
      assert.equal(bare?.primary,name,spelling);
      assert.equal(current.area,city,spelling);
      assert(!current.approximate);
    }
  }
  assert.deepEqual(queryAreas('北海道和札幌'),['北海道','札幌']);
  assert.notEqual(areaOf('日本·北海道·箱根'),'箱根');
  assert.notEqual(areaOf('日本·神奈川·箱根·另一个地方'),'箱根');
  assert(!directLookup('推荐箱根雕刻之森美术馆的路线','箱根'));
  assert(!directLookup('推荐神奈川、北海道的旅行路线','北海道'));
  assert(!directLookup('推荐东京站，联系人张三','东京'));
  assert(!directLookup('推荐北方文化博物馆','京都'));
});

test('public ID bindings are unique, attributed and refuse a different branch or an outdated pin',async()=>{
  assert.equal(links.map,osmCredit);
  assert.equal(links.license,'https://www.openstreetmap.org/copyright');
  assert(Number.isFinite(Date.parse(links.snapshot)));
  const ids=new Set(),refs=new Set();
  for(const row of links.places){
    assert.match(row.q,/^Q[1-9]\d+$/);
    assert(!ids.has(row.q));ids.add(row.q);
    assert(Number.isSafeInteger(row.rev)&&row.rev>0);
    assert.match(row.source,/^https:\/\/(?:ja|en)\.wikipedia\.org\/wiki\//);
    if(!row.osm)continue;
    assert.match(row.osm.ref,/^(way|node|relation)\/[1-9]\d+$/);
    assert(!refs.has(row.osm.ref));refs.add(row.osm.ref);
    const [x,y]=row.point;
    assert(x>122&&x<154.5&&y>20&&y<46.5);
  }
  const museum=links.places.find(r=>r.name==='北方文化博物馆');
  const [type,id]=museum.osm.ref.split('/');
  const item={type,id:Number(id),source:'https://www.openstreetmap.org/'+museum.osm.ref,
    lon:museum.point[0],lat:museum.point[1],tags:{name:museum.osm.name,wikidata:museum.q,tourism:'museum'}};
  let reads=0,alternate=0;
  const request=async(change={},city=museum.osm.area)=>{
    const open={lookup:async args=>{
      assert.deepEqual(args,{type,id:Number(id),area:museum.osm.area});
      reads++;
      return {...reply([{...item,...change}]),city};
    },find:async()=>{alternate++;return reply([])}};
    return localNamedCatalog(open,{question:'北方文化博物館，禁止联网',area:'新潟'});
  };
  const hit=await request();
  assert.equal(hit.rows[0]?.source,item.source);
  for(const edit of [{tags:{...item.tags,wikidata:'Q118391343'}},{lat:item.lat+.01},
    {tags:{...item.tags,name:'北方文化博物館新潟分館'}},{tags:{...item.tags,branch:'分館'}},
    {id:1,source:'https://www.openstreetmap.org/way/1'}]){
    assert.deepEqual((await request(edit)).rows,[]);
  }
  assert.deepEqual((await request({},'京都市')).rows,[]);
  assert.equal(reads,7);assert.equal(alternate,0);
  const body={...museum,kind:'博物馆'};
  assert.equal(samePlace(body,{...body,source:item.source,open:{source:item.source,entity:'Q118391343'}}),false);
});

test('a child venue cannot become its parent by sharing an entity, article and coordinate',async()=>{
  const parent=links.places.find(p=>p.name==='兴福寺');
  const {ref,name}=parent.related;
  assert.equal(name,'国宝館');
  assert(!parent.osm);
  const nested=street(name,Number(ref.split('/')[1]),{wikidata:parent.q,tourism:'museum'});
  const place={name:parent.name,region:parent.region,kind:'景点',source:parent.source,point};
  const other={...place,source:nested.source,open:{entity:parent.q,source:nested.source,names:[parent.name]}};
  assert(!samePlace(place,other));
  assert(!samePlace(other,place));
  const scoped={find:async()=>({...reply([nested]),city:'奈良市'})};
  assert.deepEqual((await localNamedCatalog(scoped,{question:'兴福寺，禁止联网',area:'奈良'})).rows,[]);
});

test('parallel local aliases must converge on one stable map object',async()=>{
  const question='京都塔，禁止联网',calls=[];
  const lookup=async different=>localNamedCatalog({find:async q=>{
    calls.push(q.name);
    return reply([street(q.name,different&&q.name==='Kyoto Tower'?23:22)]);
  }},{question,area});
  assert.equal((await lookup(false)).rows.length,1);
  assert.deepEqual(calls,['京都塔','Kyoto Tower']);
  assert.equal((await lookup(true)).rows.length,0);
});

test('a confirmed public landmark can have an entrance and a centroid, distant pins remain explicit',()=>{
  const row=links.places.find(v=>v.name==='下鸭神社');
  const item={name:row.name,source:row.source,region,kind:'神社',point};
  const other={name:'下鴨神社',region,kind:'神社',point:[point[0],point[1]+.002],source,
    open:{entity:row.q,source,names:[row.name]}};
  assert(samePlace(item,other));
  assert(!samePlace(item,{...other,open:{...other.open,entity:undefined}}));
  assert(!samePlace(item,{...other,open:{...other.open,storefront:true}}));
  const far={...other,point:[point[0],point[1]+.009]};
  assert(!samePlace(item,far));
  const group={primary:row.name,named:[row.name]};
  assert.match(nameNotice(group,[item,far]),/多个定位/);
  assert.equal(nameNotice(group,[other]),'');
  const names=localLookups(['a','长町武家屋敷迹','日本·金泽']).map(r=>r.name);
  assert(names.includes('長町武家屋敷')&&names.includes('Nagamachi Samurai District'));
});

test('an offline command only submits approved local full names and binds no street or remote cover',async()=>{
  const question='推荐三年二坂，禁止联网',input={question,mode:'ideas',noteId:'n',requestId:'r',revision:1};
  const scope={area,question,catalog:{search(){throw Error('remote should be off')}}};
  const choice=placeCommands(scope).resolve({areas:area,terms:'named'});
  const calls=[],previews=[];
  const result=await readPlaceGroups(input,scope,choice,null,signal(),()=>{},batch=>previews.push(batch),{
    open:{find:async q=>{calls.push(q);return reply([street(q.name,q.name==='産寧坂'?21:22)])}},
    photos:()=>{throw Error('unwanted photo lookup')}
  });
  assert.deepEqual(calls.map(c=>c.name),['産寧坂','二寧坂']);
  assert(previews.length);
  assert.deepEqual(result.catalog.providers,['open']);
  assert.equal(result.shape.places.length,2);
  assert(result.shape.profiles.every(p=>p.localPicturesOnly&&!p.streetScene));
  assert(result.shape.sources.every(s=>s[2].startsWith('https://www.openstreetmap.org/')));
});

test('public media references come from validated tags, never the question',async()=>{
  const tags={wikimedia_commons:'File:Sanneizaka.jpg',wikidata:'Q321',mapillary:'12345678',
    alt_name:'三年坂;Sannen-zaka','name:en':'Sanneizaka'};
  const {rows}=await openCards({find:async()=>reply([street('産寧坂',21,tags)])},{area,name:'産寧坂',limit:6},signal());
  assert.equal(rows[0].open.commons,tags.wikimedia_commons);
  assert.equal(rows[0].open.entity,'Q321');
  assert.equal(rows[0].open.street,'12345678');
  assert(rows[0].open.names.includes('三年坂'));
});

const imagePage=(name,extra={})=>{
  const title='File:'+name;
  const value=value=>({value});
  return {ns:6,title,imagerepository:'local',imageinfo:[{mime:'image/jpeg',width:1900,height:1040,
    thumburl:'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a0/'+name+'/960px-'+name,
    descriptionurl:'https://commons.wikimedia.org/wiki/'+title,
    extmetadata:{Artist:value('<span>Synthetic Author</span>'),LicenseShortName:value('CC BY-SA 4.0'),
      LicenseUrl:value('https://creativecommons.org/licenses/by-sa/4.0/'),...extra}}]};
};
const response=body=>Response.json(body);
const pages=(...list)=>response({query:{pages:list}});
const statement=(property,value)=>({rank:'normal',mainsnak:{property,snaktype:'value',datavalue:{value}}});
const entity=(xy=point)=>response({entities:{Q321:{id:'Q321',claims:{
  P625:[statement('P625',{latitude:xy[1],longitude:xy[0]})],P18:[statement('P18','Primary.jpg')]}}}});
const options=()=>({signal:signal(),question:'看看沿街实景'});

test('Wikidata P18, exact Commons associations and licence must agree, independent of response order',async()=>{
  const calls=[];
  const fill=createPlacePhotos({fetcher:async(url,req)=>{
    const u=new URL(url);calls.push(u);
    assert.equal(req.credentials,'omit');
    assert.equal(req.redirect,'error');
    assert(!req.headers.Authorization);
    assert(!decodeURIComponent(url).includes('沿街'));
    if(u.hostname==='www.wikidata.org'){await tick();return entity()}
    if(u.searchParams.has('generator'))return pages(imagePage('Sanneizaka-park.jpg'));
    return pages(imagePage('Primary.jpg'));
  }});
  const row=local({entity:'Q321'});
  const status=await fill([row],options());
  assert.equal(status.updated,1);assert.equal(calls.length,3);
  assert.equal(row.photo.credit,'Synthetic Author');
  assert.equal(row.photo.lic,'CC BY-SA 4.0');
  assert(row.photo.page.endsWith('Primary.jpg'));
  const existing={...row,photo:cloud.photo};
  await fill([existing],options());
  assert.equal(calls.length,3);assert.equal(existing.photo,cloud.photo);
});

test('an unrelated title, mismatched pin, restrictions, missing attribution and non-free sources are discarded',async()=>{
  for(const meta of [{Artist:{value:''}},{LicenseShortName:{value:'CC BY-NC 4.0'}},{NonFree:{value:'yes'}},
    {LicenseUrl:{value:'https://example.org'}},{Restrictions:{value:'trademark'}}]){
    const row=local({commons:'File:Verified.jpg'});
    const fill=createPlacePhotos({fetcher:()=>pages(imagePage('Verified.jpg',meta))});
    await fill([row],options());assert(!row.photo);
  }
  const row=local({entity:'Q321'});
  const fill=createPlacePhotos({fetcher:url=>url.includes('wikidata.org')?entity([139,36]):pages(imagePage('Other-city.jpg'))});
  await fill([row],options());assert(!row.photo);
});

test('accepted Commons file, exact category or statement can fill a blank independently',async()=>{
  for(const fields of [{commons:'File:Sanneizaka.jpg'},{commons:'Category:Sanneizaka'},{entity:'Q321'}]){
    const row=local(fields);
    const fill=createPlacePhotos({fetcher:url=>url.includes('wikidata.org')?response({}):pages(imagePage('Sanneizaka.jpg'))});
    await fill([row],options());
    assert(row.photo?.page.endsWith('Sanneizaka.jpg'));
  }
});

test('source constraints, cancelled jobs, no photo and offline requests trigger zero photo requests',async()=>{
  let calls=0;
  const fill=createPlacePhotos({fetcher:()=>{calls++;throw Error('unexpected')}});
  for(const question of ['推荐京都，不要联网','京都只查云库','只用本地地图和云库看京都','京都，禁止联网','京都只查 OpenStreetMap','不要补图','京都不要照片','京都，别看街景','京都不查网页','离线推荐京都','京都，断网','京都，纯文字','京都，只要文字','京都，不使用 Mapillary','不要从 Wikimedia 补图','no photos']){
    assert.equal(photoPolicy(question),false,question);
    await fill([local({entity:'Q321'})],{question,signal:signal()});
  }
  await fill([local({entity:'Q321'})],{question:'推荐京都',signal:AbortSignal.abort()});
  assert.equal(calls,0);
});

test('native mailbox cannot replay, switch owners, cross windows or apply when stale',async()=>{
  const sender=new EventEmitter(),noteId='n';
  const input={requestId:'x',revision:2,noteId};
  let live=true,release;
  const delivery=createPhotoDelivery(async(rows,{signal})=>{
    await new Promise(r=>{release=r});
    if(!signal.aborted)rows[0].photo=cloud.photo;
  });
  const begin=()=>delivery.begin(sender,input,signal(),()=>live)([local()],options());
  await begin();
  assert.deepEqual(await delivery.take(new EventEmitter(),input),[]);
  assert.deepEqual(await delivery.take(sender,{...input,revision:5}),[]);
  const first=delivery.take(sender,input);release();
  assert.deepEqual((await first).map(r=>r.source),[source]);
  assert.deepEqual(await delivery.take(sender,input),[]);
  await begin();const stale=delivery.take(sender,input);live=false;release();
  assert.deepEqual(await stale,[]);
  live=true;await begin();const changed=delivery.take(sender,input);
  delivery.begin(sender,{...input,requestId:'other'},signal(),()=>true);
  release();assert.deepEqual(await changed,[]);
  await begin();sender.emit('destroyed');release();
  assert.deepEqual(await delivery.take(sender,input),[]);
});

test('Mapillary keeps an attributed street view separate, checks camera direction and never forwards the token',async()=>{
  const frame={id:'23456789',geometry:{type:'Point',coordinates:[point[0],point[1]-.0001]},
    compass_angle:0,creator:{username:'example'},thumb_1024_url:'https://scontent.example.fbcdn.net/frame.jpg?exp=temporary'};
  const source=local().open;
  let called=0;
  const read=async(url,sig,headers)=>{
    called++;assert.equal(headers.Authorization,'OAuth example_token');
    assert(!url.includes('example_token'));assert(!url.includes('三年坂'));
    return {data:[frame]};
  };
  assert(!await streetPhoto(source,read,'',signal()));assert.equal(called,0);
  const view=await streetPhoto(source,read,'example_token',signal());
  assert.match(view.caption,/周边街景/);assert.match(view.credit,/example · Mapillary/);
  assert(!JSON.stringify(view).includes('temporary'));
  const bytes=Buffer.alloc(4000);bytes.set([255,216,255]);
  const data=await streetPreview(view.page,async(url,options)=>{
    assert.equal(url,frame.thumb_1024_url);assert.equal(options.credentials,'omit');assert(!options.headers);
    return new Response(bytes,{headers:{'content-type':'image/jpeg'}});
  });
  assert.match(data,/^data:image\/jpeg/);
  for(const mod of [{compass_angle:180},{creator:null},{license:'CC BY-NC'},{thumb_1024_url:'https://example.org/frame.jpg'},
    {geometry:{type:'Point',coordinates:[135.2,35.4]}},{thumb_1024_url:'https://s.fbcdn.net/a?access_token=secret'}]){
    assert(!await streetPhoto(source,()=>({data:[{...frame,...mod}]}),'example_token',signal()));
  }
  assert(!await streetPhoto({...source,street:'23456788'},()=>frame,'example_token',signal()));
});

test('manual searches obey offline restrictions before matching an alias or submitting a key',async()=>{
  let calls=0;
  const catalog={search:async()=>{calls++;return {items:[]}}};
  for(const question of ['三年二坂，禁止联网','三宁坂，只查 OpenStreetMap','离线查京都铁道博物管','只记下三年二坂，下次再找']){
    for(const kind of ['suggest','catalog']){
      const reply=await queryPlaces(catalog,{kind,question,area},signal());
      assert.deepEqual(reply.rows,[]);
    }
  }
  assert.equal(calls,0);
  const names=[];
  const open={find:async({name})=>{names.push(name);return reply([street(name,name==='産寧坂'?21:22)])}};
  const result=await localNamedCatalog(open,{question:'三年二坂，禁止联网',area});
  assert.deepEqual(names,['産寧坂','二寧坂']);
  assert(result.rows.every(p=>p.localPicturesOnly&&p.tips.includes('ODbL')));
  assert.match(result.notice,/步行串游/);
  for(const question of ['只记下三宁坂','三宁坂，只查云库','我家在三宁坂，离线','排除二年坂，禁止联网','京都铁道博物管，禁止联网，备注订单1234567']){
    assert.deepEqual((await localNamedCatalog(open,{question,area})).rows,[]);
  }
  assert.equal(names.length,2);
  const other=await localNamedCatalog({find:async()=>({status:'unconfigured'})},{question:'三年二坂，禁止联网',area});
  assert.equal(other.issue,'unavailable');
});

test('the independent field keeps precise map categories, source vetoes, page offsets and object IDs',async()=>{
  const sent=[],remote=[];
  const search=async q=>{
    sent.push(q);
    const {area:city,topic,offset}=q;
    const items=Array.from({length:3},(_,i)=>street('試験店',41+i+offset+(topic==='mall'?100:0),
      {...topic==='mall'?{shop:'mall'}:{amenity:topic},branch:'第'+(i+1)+'支店',opening_hours:'Mo 10:00-12:00'}));
    return {...reply(items),city,timestamp:new Date().toISOString().slice(0,19)+'Z'};
  };
  const read=desktopPlaceReader(()=>({search:async keys=>{remote.push(keys);return {items:[]}}}),{search});
  const find=(question,page=0,area='日本')=>read({kind:'catalog',question,page,area});
  const first=await find('京都有哪些咖啡店？');
  assert.deepEqual(sent,[{area,topic:'cafe',limit:3,offset:0}]);
  assert.equal(first.nextPage,1);
  assert.equal(first.rows.length,3);
  assert(first.rows.every(r=>r.kind==='咖啡'&&r.tips.includes('ODbL')&&r.hours.includes('Mo ')&&!r.open));
  assert.equal(new Set(first.rows.map(r=>r.source)).size,3);
  assert.equal((await find('咖啡馆',1,'京都')).rows.length,3);
  assert.deepEqual(sent.at(-1),{area,topic:'cafe',limit:3,offset:3});
  const malls=await find('大阪购物中心，禁止联网');
  assert(malls.rows.length&&malls.rows.every(r=>r.localPicturesOnly&&r.kind==='购物中心'));
  assert.deepEqual(sent.at(-1),{area:'大阪',topic:'mall',limit:3,offset:0});
  assert.equal((await find('京都的咖啡厅和购物中心')).rows.length,6);
  assert.deepEqual(sent.slice(-2).map(q=>q.topic),['mall','cafe']);
  const count=sent.length;
  for(const q of ['京都的公园里的咖啡店','京都的咖啡馆，不要连锁','京都咖啡馆，只查云库','京都酒吧，只查 Google',
    '东京和大阪的购物中心','京都小众咖啡店','京都商场附近','只记下京都礼品店，下次再找','上海咖啡厅','京都礼品店 订单1234567']){
    assert.equal((await find(q)).rows.length,0,q);
  }
  assert.equal((await find('大阪商场',12)).rows.length,0);
  assert.equal(sent.length,count);
  assert.deepEqual(remote,[]);
  const restaurants=await find('京都餐厅');
  assert.match(restaurants.notice,/餐厅名录/);
  assert.equal(remote.length,1);
  assert(remote[0].every(key=>/^[a-f0-9]{64}$/.test(key)));
  assert.equal(sent.length,count);
});

test('a full city and category beats an approximate landmark across local search and the Agent menu',async()=>{
  const sent=[],names=[],cloud=[];
  const open={search:async q=>{
    sent.push(q);
    return {...reply(Array.from({length:3},(_,i)=>street('公園'+(i+q.offset),81+i+q.offset,{leisure:'park'}))),city:q.area};
  },find:async q=>{names.push(q);return reply([])}};
  const lookup=desktopPlaceReader(()=>({search:async keys=>{cloud.push(keys);return {items:[]}}}),open);
  for(const question of ['大阪公园','大阪公园，禁止联网','禁止联网，找大阪公园','只用本机查大阪公园','奈良的公园，禁止联网']){
    const city=question.includes('奈良')?'奈良':'大阪';
    assert.equal(directLookup(question,'日本'),undefined,question);
    const menu=placeCommands({question,area:'日本'});
    assert.equal(menu.compact?.example,'[[qd:places.v1|'+city+'|park]]',question);
    assert(!menu.resolve({areas:city,terms:'named'}));
    assert(!menu.resolve({areas:city,terms:'all'}));
    for(const page of [0,1]){
      const result=await lookup({kind:'catalog',question,area:'日本',page});
      assert.deepEqual(sent.at(-1),{area:city,topic:'park',limit:3,offset:page*3},question);
      assert.equal(result.rows.length,3);
      assert.equal(result.nextPage,page+1);
      assert(result.rows.every(r=>r.kind==='公园'&&(question==='大阪公园'||r.localPicturesOnly)));
    }
  }
  assert.deepEqual([names,cloud],[[],[]]);
  for(const name of ['大阪城公园','奈良公园','上野公园']){
    const question=name+'，禁止联网';
    assert.deepEqual(placeCommands({question,area:'日本'}).compact?.named,[name]);
    assert.equal(directLookup(question,'日本').approximate,undefined);
  }
});

test('an outdated café pin needs a distinct verified object from the same local snapshot. Do not move photos by name',async()=>{
  const wrong={type:'node',id:5123253922,lat:34.9930405,lon:135.7676239,
    source:'https://www.openstreetmap.org/node/5123253922',tags:{amenity:'cafe',name:'開化堂'}};
  const cafe={type:'node',id:5123266621,lat:34.9898989,lon:135.7644162,
    source:'https://www.openstreetmap.org/node/5123266621',tags:{amenity:'cafe',name:'開化堂カフェ','name:zh':'開化堂咖啡'}};
  const first=street('一号店',10,{amenity:'cafe'});
  const query={area,topic:'cafe',limit:3};
  const search=()=>reply([first,wrong]);
  const requests=[];
  const local={search,find:search,lookup:q=>{requests.push(q);return reply([cafe])}};
  const result=await openCards(local,query,signal());
  assert.equal(coverIndex[wrong.source],undefined);
  assert.deepEqual(requests,[{area,type:'node',id:cafe.id}]);
  assert.deepEqual(result.rows.map(r=>r.source),[first.source,cafe.source]);
  const photo=coverIndex[cafe.source].photo;
  assert.equal(result.rows[1].photo.url,photo.url);
  assert.equal(result.rows[1].photo.page,photo.page);
  assert.deepEqual(result.rows[1].point,[cafe.lon,cafe.lat]);
  const offline=await desktopPlaceReader(()=>({}),local)({kind:'catalog',question:'仅本机查京都咖啡店'});
  assert.equal(offline.rows[1].source,cafe.source);
  assert.equal(offline.rows[1].photo,undefined);
  const count=requests.length;
  const exact=await openCards(local,{area,name:'開化堂',limit:3},signal());
  assert.equal(exact.withheld,1);
  assert.equal(requests.length,count);
  for(const lookup of [undefined,()=>{throw Error('unavailable')},()=>reply([]),()=>reply([wrong]),
    ()=>reply([cafe,cafe]),()=>reply([{...cafe,lat:35.02}]),()=>reply([{...cafe,tags:{...cafe.tags,branch:'本店'}}]),
    ()=>reply([{...cafe,tags:{...cafe.tags,'name:ja':'開化堂'}}]),
    ()=>reply([{...cafe,tags:{...cafe.tags,'name:zh-Hans':'其他分店'}}]),
    ()=>({...reply([cafe]),timestamp:'2026-01-01T00:00:01Z'}),()=>({...reply([cafe]),city:'大阪市'})]){
    const found=await openCards({search,lookup},query,signal());
    assert.equal(found.withheld,1);
    assert.deepEqual(found.rows.map(r=>r.source),[first.source]);
  }
  const stop=new AbortController();
  await assert.rejects(openCards({search,lookup:()=>{stop.abort();return reply([cafe])}},query,stop.signal),{name:'AbortError'});
  const duplicate=await openCards({...local,search:()=>reply([wrong,cafe])},query,signal());
  assert.deepEqual(duplicate.rows.map(row=>row.source),[cafe.source]);
  assert.equal(requests.length,count);
  const elsewhere=await openCards({search:()=>({...reply([cafe]),city:'大阪市'})},{...query,area:'大阪'},signal());
  assert.equal(elsewhere.rows[0].photo,undefined);
});

test('the conflicting Hirano/Kurosaki mall record is withheld only until the name or position is corrected',async()=>{
  const wrong={type:'way',id:525909273,lat:34.63224515,lon:135.55212935,
    source:'https://www.openstreetmap.org/way/525909273',
    tags:{shop:'mall',branch:'平野',name:'イオンタウン黒崎','name:ja':'イオン'}};
  const renamed={...wrong,tags:{...wrong.tags,name:'別の施設'}},relocated={...wrong,lat:34.63};
  const find=item=>openCards({search:()=>({...reply([item]),city:'大阪市'})},{area:'大阪',topic:'mall',limit:3},signal());
  assert.deepEqual(await find(wrong),{rows:[],withheld:1});
  for(const corrected of [renamed,relocated])assert.equal((await find(corrected)).rows[0].source,wrong.source);
});

test('a closed main building is omitted from discovery without losing the next page or suppressing street shops',async()=>{
  const shop={...street('藤井大丸',205749231,{shop:'department_store',opening_hours:'Mo-Su 10:00-20:00'}),
    lon:135.7666203,lat:35.0032669};
  const next=street('藤井大丸',31,shop.tags);
  const local={search:async q=>reply(q.offset?[street('次の店',33, {shop:'department_store'})]:
    [shop,next,street('大丸京都店',32,{shop:'department_store'})])};
  const lookup=desktopPlaceReader(()=>({}),local),question='京都百货店';
  const page=await lookup({kind:'catalog',question,page:0});
  assert.deepEqual(page.rows.map(r=>r.source),[next.source,'https://www.openstreetmap.org/way/32']);
  assert.equal(page.nextPage,1);
  assert.match(page.notice,/略过 1 处暂停营业/);
  assert.doesNotMatch(page.notice,/分店名称/);
  assert.equal((await lookup({kind:'catalog',question,page:1})).rows[0].name,'次の店');
  const named=await openCards({find:()=>reply([shop])},{area,name:'藤井大丸',limit:3},signal());
  assert.equal(named.rows[0].hours,'');
  assert.match(named.rows[0].play,/重建暂停营业/);
  for(const item of [next,{...shop,lat:35.009},{...shop,tags:{...shop.tags,branch:'路面店'}}]){
    const result=await openCards({search:()=>reply([item])},{area,topic:'department',limit:3},signal());
    assert.equal(result.rows.length,1);
    assert(result.rows[0].hours);
  }
});

test('a brand-only Japanese tag cannot erase the specific department store or revive the former Rakusai site',async()=>{
  const name='高島屋洛西店';
  const shop={type:'node',id:1969966006,lat:34.9620238,lon:135.6762952,
    source:'https://www.openstreetmap.org/node/1969966006',
    tags:{name,'name:ja':'高島屋','name:zh':'高岛屋',shop:'department_store',opening_hours:'Mo-Su 10:00-20:00'}};
  const other=street('高島屋京都店',47,{...shop.tags,name:'高島屋京都店'});
  const next=street('小路百貨店',48,{shop:'department_store'});
  const local={search:async q=>reply(q.offset?[next]:[shop,other,street('別の店',49,{shop:'department_store'})]),
    find:async()=>reply([shop])};
  const lookup=desktopPlaceReader(()=>({}),local),question='京都百货店';
  const page=await lookup({kind:'catalog',question,page:0});
  assert.deepEqual(page.rows.map(r=>r.name),['高島屋京都店','別の店']);
  assert.equal(page.rows[0].local,'高島屋京都店');
  assert.match(page.rows[0].hours,/10:00/);
  assert.equal(page.nextPage,1);
  assert.match(page.notice,/已闭店/);
  assert.equal((await lookup({kind:'catalog',question,page:1})).rows[0].source,next.source);
  const named=await openCards(local,{area,name,limit:3},signal());
  assert.equal(named.rows[0].name,name);
  assert.equal(named.rows[0].hours,'');
  assert.match(named.rows[0].play,/2026 年 8 月 3 日闭店/);
  for(const item of [{...shop,lon:135.677},{...shop,tags:{...shop.tags,name:'高島屋'}},
    {...shop,tags:{...shop.tags,name:'高島屋ローズショップ洛西','name:ja':'タカシマヤローズショップ洛西'}}]){
    const result=await openCards({search:()=>reply([item])},{area,topic:'department',limit:3},signal());
    assert.equal(result.rows.length,1);
    assert(result.rows[0].hours);
  }
});

test('a mismatched branch is withheld by identity without losing the next map page or changing another branch',async()=>{
  const wrong={type:'node',id:2367019743,lat:35.0018713,lon:135.7594322,
    source:'https://www.openstreetmap.org/node/2367019743',
    tags:{amenity:'cafe',branch:'京橋駅前店',name:'スターバックス',opening_hours:'Mo-Su 07:00-22:30'}};
  const corrected={...wrong,tags:{...wrong.tags,branch:'別の支店'}};
  const nearby=street('スターバックス',31,wrong.tags);
  const local={search:async q=>reply(q.offset?[street('次の店',33)]:[wrong,nearby,street('手前の店',32)])};
  const lookup=desktopPlaceReader(()=>({}),local);
  const question='京都咖啡店';
  const page=await lookup({kind:'catalog',question,page:0});
  assert.deepEqual(page.rows.map(r=>r.source),[nearby.source,'https://www.openstreetmap.org/way/32']);
  assert.equal(page.nextPage,1);
  assert.match(page.notice,/1 处分店名称与位置不符/);
  assert.equal((await lookup({kind:'catalog',question,page:1})).rows[0].name,'次の店');
  const request={area,name:'スターバックス',limit:3};
  const find=item=>openCards({find:async()=>reply([item])},request,signal());
  assert.deepEqual((await find(wrong)).rows,[]);
  assert.equal((await find(corrected)).rows.length,1);
  assert.equal((await find({...wrong,lat:35.03})).rows.length,1);
  const slow=desktopPlaceReader(()=>({}),{search:async()=>{throw new DOMException('deadline','TimeoutError')}});
  assert.equal((await slow({kind:'catalog',question})).issue,'timeout');
});

test('short machine-only place names cannot go to the cloud and one failed theme keeps the others',async()=>{
  const seen=[];
  const open={
    find:async({name})=>{seen.push(name);return reply([street(name,21)])},
    search:async({topic})=>{
      if(topic==='bar')throw Object.assign(Error(),{status:403});
      return reply([street('試験店',41,{amenity:'cafe'})]);
    }
  };
  const read=desktopPlaceReader(()=>({search:async()=>assert.fail('no cloud')}),open);
  const find=question=>read({kind:'catalog',question,area});
  const result=await find('只查本机 京都三年坂');
  assert(result.rows.length&&result.rows.every(r=>r.localPicturesOnly&&r.tips.includes('ODbL')));
  assert.deepEqual(seen,['産寧坂']);
  assert.equal((await find('京都酒吧')).issue,'denied');
  const union=await find('京都酒吧和咖啡店');
  assert.equal(union.rows.length,1);
  assert.match(union.notice,/酒吧暂时不可用/);
});

test('an exact public article can supply a missing Q ID only with a unique label and corroborated point',async()=>{
  const term='京都鉄道博物館';
  const item=()=>local({landmark:true,names:[term]});
  for(const [title,xy,accept] of [[term,point,true],[term,[136,35],false],['別館',point,false]]){
    const row=item();
    let calls=0;
    const fill=createPlacePhotos({fetcher:async url=>{
      calls++;
      const u=new URL(url);
      if(u.hostname==='www.wikidata.org'){
        assert.equal(u.searchParams.get('titles'),term);
        assert.equal(u.searchParams.get('sites'),'jawiki');
        assert(!decodeURIComponent(url).includes('沿街实景'));
        const result=await entity(xy).json();
        result.entities.Q321.sitelinks={jawiki:{title}};
        return response(result);
      }
      return pages(imagePage('Primary.jpg'));
    }});
    await fill([row],options());
    assert.equal(!!row.photo,accept);
    if(accept)assert.equal(row.photoSource,'https://www.wikidata.org/wiki/Q321');
    assert.equal(calls,accept?2:1);
  }
  let calls=0;
  await createPlacePhotos({fetcher:()=>{calls++;throw Error('unexpected')}})([
    local({names:['私人商店'],landmark:false}),local({landmark:true,names:['邸宅住宅']})
  ],options());
  assert.equal(calls,0);
});

test('shopfront supplements use a street frame even with a cover and never replace it',async()=>{
  const row={...local({storefront:true}),photo:cloud.photo};
  const fill=createPlacePhotos({token:'test_token=',fetcher:async(url,opts)=>{
    const u=new URL(url);
    assert.equal(u.hostname,'graph.mapillary.com');
    assert.equal(u.searchParams.get('radius'),'24');
    assert.equal(opts.headers.Authorization,'OAuth test_token=');
    return response({data:[{id:'92345678',geometry:{type:'Point',coordinates:[point[0],point[1]-.0001]},
      compass_angle:0,creator:{username:'example'},thumb_1024_url:'https://cdn.example.fbcdn.net/frame.jpg'}]});
  }});
  await fill([row],options());
  assert.equal(row.photo,cloud.photo);
  assert.equal(row.scene.page,'https://www.mapillary.com/app/?pKey=92345678');
});

test('bundled photos match the precise OSM object, local title, pin, Q ID, licence and bytes',async()=>{
  const {reviewedPreview,openPlacePreview}=await import('./app/travel-open-config.mjs');
  const previews=await import('../public/travel/open-images/manifest.json',{with:{type:'json'}});
  const files=Object.entries(previews.default);
  assert.equal(files.length,6);
  for(const [url,{name,entity,point,photo}] of files){
    assert.deepEqual(reviewedPreview(url,name,point,entity),photo);
    assert.equal(reviewedPreview(url,name,point,'Q1'),undefined);
    assert.equal(reviewedPreview(url,name,[point[0]+.01,point[1]],entity),undefined);
    assert.equal(reviewedPreview(url,name+' 本店',point,entity),undefined);
    assert.equal(reviewedPreview(source,name,point,entity),undefined);
    assert.match(await openPlacePreview(photo.url),/^data:image\/jpeg;base64,\/9j/);
    assert.equal(await openPlacePreview(photo.url+'?wrong'),undefined);
  }
});
