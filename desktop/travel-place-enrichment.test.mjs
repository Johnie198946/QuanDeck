import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {setImmediate as tick} from 'node:timers/promises';
import {nameIdentity,nearSpelling,mappedStops,connectionNote,placeName} from './app/travel-place-names.mjs';
import {directLookup,resolveName,providerName,localLookups} from './app/travel-name-lookup.mjs';
import {placeCommands} from './app/travel-place-command.mjs';
import {queryPlaces} from './app/travel-search.mjs';
import {readPlaceGroups,localNamedCatalog} from './app/travel-place-groups.mjs';
import {placeAccumulator,samePlace} from './app/travel-fusion.mjs';
import {alreadySeen} from './app/travel-catalog.mjs';
import {openCards,osmCredit} from './app/travel-open-places.mjs';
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
