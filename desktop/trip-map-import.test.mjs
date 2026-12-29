import test from 'node:test';
import assert from 'node:assert/strict';
import {noteMapRequest} from './app/note-google-map.mjs';
import {mapLink,mapLineStyle} from './app/trip-map-link.mjs';
import {readMapResult,photoAddress,photoCandidates} from './app/trip-map-results.mjs';
import {createMapImporter,openMapLink,googleDetails} from './app/trip-map-import.mjs';
import {createMerchantReader,merchantSite} from './app/trip-map-merchant.mjs';
import {readAmap,amapRoutes} from './app/trip-amap.mjs';

const place='https://www.google.com/maps/place/Bay+Inn/@35,134,8z/data=!3d35.01!4d134.03';
const directions='https://www.google.com/maps/dir/A/B/data=!1d135.1!2d34.1!1d135.2!2d34.2!3e3';
const first='https://lh3.googleusercontent.com/p/abcdefgh012345=w345-h123-k-no';
const second='https://lh4.googleusercontent.com/grass-cs/MATCHED000=s600';
const jpg=Buffer.from([255,216,255,123,21]);
const version='https://timetable.jr-odekake.net/train-timetable/654321?date=20261229';
const card={text:'10:13 – 10:55\n42 分钟\nJR普通\nJP¥580',expanded:{heading:'10:13 – 10:55',
  detail:'12月29日周二\n成人单程票价 JP¥580',steps:[{mode:'rail',from:{name:'起点',platform:'1 站台',time:'10:13'},
    to:{name:'终点',time:'10:55'},info:['JR京都线','快速','米原'],duration:'42 分钟',count:'(2 站)',
    stops:[{name:'中间',time:'10:23'}],number:'752T',source:version}]}};

test('Ego reads only the validated Maps link and closes the right space in a separate round',async()=>{
  const calls=[];
  const result=await openMapLink(mapLink(place),async()=>'ego-browser',async(bin,args,body)=>{
    calls.push([bin,args[0],body]);
    return body.includes('QD_MAP_DATA')?'QD_MAP_DATA {"name":"Bay Inn"}\n[1 space]':'';
  });
  assert.equal(result.name,'Bay Inn');
  assert.deepEqual(calls.map(c=>c[1]),['skill','nodejs','nodejs']);
  const name=JSON.parse(calls[1][2].match(/createTaskSpace\(("[^"]*")\)/)[1]);
  assert.ok(calls[2][2].includes(JSON.stringify(name)));
  assert.match(calls[2][2],/finish\(\{keep:\[\]\}\)/);
  assert.doesNotMatch(calls[1][2],/document\.cookie|localStorage|sessionStorage|playwright|execSync/);
  assert.doesNotThrow(()=>new (Object.getPrototypeOf(async()=>{}).constructor)(calls[1][2]));
  let closed=false;
  await assert.rejects(openMapLink(mapLink(place),async()=>'ego-browser',async(_,args,script)=>{
    if(script.includes('createTaskSpace'))throw Error('offline');
    if(script.includes('task.finish'))closed=true;
  }),/offline/);
  assert.equal(closed,true);
});

test('multiple route sheets keep exact fares and numbered services without borrowing stale details',()=>{
  const mismatched={text:'11:00 – 11:45\n45 分钟\n地铁\nJP¥630',expanded:card.expanded};
  const unpriced={text:'11:02 – 11:30\n28 分钟\n公交'};
  const r=readMapResult(mapLink(directions),{cards:[card,mismatched,unpriced],heading:'探索终点周边',
    nearby:[{name:'古塔',rating:'4.4',image:first},{name:'古塔'},{name:'<script>'}]});
  assert.equal(r.options.length,3);
  assert.equal(r.options[0].fare,'JP¥580');
  assert.equal(r.options[0].fareBasis,'成人单程');
  assert.equal(r.options[0].steps[0].number,'752T');
  assert.equal(r.options[0].steps[0].source,version);
  assert.equal(r.options[0].steps[0].from.platform,'1 站台');
  assert.equal(r.options[0].steps[0].stops[0].name,'中间');
  assert.deepEqual(r.options[1].steps,[]);
  assert.equal(r.options[1].fare,'JP¥630');
  assert.equal(r.options[2].fare,undefined);
  assert.deepEqual(r.nearby,[{name:'古塔',rating:4.4,image:first,url:undefined}]);
  assert.equal(r.heading,'探索终点周边');
  const other=structuredClone(card);
  other.expanded.steps[0].source='https://example.org/incorrect';
  assert.equal(readMapResult(mapLink(directions),{cards:[other]}).options[0].steps[0].number,undefined);
  assert.throws(()=>readMapResult(mapLink(directions),{final:'https://service.example.org/a'}));
});

test('Google gallery uses opaque one-use tickets, limits parallel reads, strips remote URLs and deduplicates content',async()=>{
  let count=0,concurrent=0,maximum=0;
  const images=[{url:first,credit:'Bay Inn'},{url:first.replace('w345','w77')},{url:second,credit:'访客甲'},
    {url:'https://lh3.googleusercontent.com/p/repeated0001'}, {url:'https://lh3.googleusercontent.com/p/image_bad0001'},
    {url:'https://lh3.googleusercontent.com/p/image_bad0002'}, {url:'https://example.org/hijack'}];
  const reader=createMapImporter({browse:async()=>({name:'Bay Inn',category:'旅馆',rating:'4.6',images}),
    fetcher:async(url,o)=>{
      assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');
      count++;maximum=Math.max(maximum,++concurrent);
      await new Promise(done=>setTimeout(done,2));concurrent--;
      const buf=url.includes('MATCHED')?Buffer.concat([jpg,Buffer.from([2])]):jpg;
      return new Response(buf,{headers:{'content-type':url.includes('bad')?'text/html':'image/jpeg'}});
    },compress:v=>v});
  const [a,b]=await Promise.all([reader.read(place),reader.read(place)]);
  assert.equal(a.photoKey,b.photoKey);
  assert.equal(a.photoCount,5);
  assert.match(a.fields.intro,/旅馆.*4\.6/);
  assert.doesNotMatch(JSON.stringify(a),/googleusercontent|MATCHED/);
  const photos=await reader.gallery(a.photoKey);
  assert.equal(photos.images.length,2);
  assert.ok(photos.imageIssue&&count>=5&&maximum<=4);
  assert.match(photos.origins[0].credit,/商家/);
  assert.match(photos.origins[1].credit,/访客甲/);
  await assert.rejects(reader.gallery(a.photoKey),/相册/);
  assert.throws(()=>reader.read('http://127.0.0.1/a'));
  assert.equal(photoCandidates(Array.from({length:88},(_,i)=>({url:first.replace('01234',String(i))})),'google','A',place).length,60);
  for(const address of ['https://localhost/a','https://lh3.googleusercontent.com.evil.org/p/abcdefgh0123',
    first+'?token=hidden','https://lh3.googleusercontent.com/avatar/abcdefgh0123'])assert.equal(photoAddress(address,'google'),undefined);
});

test('no card crossover on redirects, unavailable galleries or mismatched stations',async()=>{
  const bad=readMapResult(mapLink(place),{name:'Other Inn',final:'https://www.google.com/maps/place/Other/data=!3d32!4d148',images:[{url:first}]});
  assert.equal(bad.fields.name,'Bay Inn');
  assert.equal(bad.photos.length,0);
  const offline=createMapImporter({browse:async()=>{throw Error('denied')}});
  assert.equal((await offline.read(place)).fields.coordinates,'35.01, 134.03');
  assert.equal((await offline.read(directions)).options.length,0);
  await assert.rejects(offline.read('https://maps.app.goo.gl/Example'),/短链接/);
  const short=createMapImporter({browse:async()=>({final:directions,cards:[card]})});
  assert.equal((await short.read('https://maps.app.goo.gl/Example')).kind,'route');
  await assert.rejects(short.read('https://surl.amap.com/xyz'));
});

test('configured Places supplies an attributed gallery using a field mask, never a key in the URL',async()=>{
  const calls=[];
  const guide=await googleDetails({label:'Bay Inn',placeId:'ChIJabc'},async()=>'test-only',async(url,options)=>{
    assert.ok(!url.includes('test-only'));
    assert.equal(options.headers['X-Goog-Api-Key'],'test-only');
    assert.equal(options.credentials,'omit');
    calls.push(options.headers['X-Goog-FieldMask']);
    return Response.json(url.includes('/media?')?{photoUri:first}:{id:'ChIJabc',displayName:{text:'Bay Inn'},editorialSummary:{text:'Ocean views'},
      photos:[{name:'places/ChIJabc/photos/a1',authorAttributions:[{displayName:'Reader'}]}]});
  });
  assert.match(calls[0],/photos/);
  assert.equal(guide.photos[0].credit,'Reader');
  assert.equal(guide.summary,'Ocean views');
});

test('AMap uses the original GCJ points and v5 route/nearby fields with distinct train fares',async()=>{
  const source=mapLink('https://uri.amap.com/navigation?from=116.42,39.91,A&to=116.38,39.87,B&mode=bus&coordinate=gaode');
  const ride={cost:{duration:'1620',transit_fee:'35.5'},segments:[{walking:{distance:'90',cost:{duration:'60'}}},
    {railway:{name:'城际',trip:'C301',departure_stop:{name:'甲站',time:'0812'},arrival_stop:{name:'乙站',time:'0838'}}}]};
  const route={transits:[ride,{cost:{duration:'2100'},segments:[{bus:{buslines:[{name:'地铁2号线',buslinecolor:'00AD75',polyline:'116.42,39.91;116.41,39.90;116.38,39.87',
    via_stops:[{name:'中间站'}],departure_stop:{name:'甲'},arrival_stop:{name:'乙'}}]},cost:{transit_fee:'4'}}]}]};
  const photo='https://store.is.autonavi.com/showpic/a.jpg';
  const fetcher=async(url,options)=>{
    assert.equal(url.hostname,'restapi.amap.com');assert.equal(options.credentials,'omit');
    if(url.pathname.includes('/regeo'))return Response.json({status:'1',regeocode:{addressComponent:{adcode:'110101',citycode:'010'}}});
    if(url.pathname.includes('/place/'))return Response.json({status:'1',pois:[{name:'北岸公园',type:'风景名胜;公园',location:'116.42,39.91',
      photos:[{url:photo,title:'北岸'}],business:{rating:'4.3',opentime_today:'8-18'}}]});
    assert.equal(url.pathname,'/v5/direction/transit/integrated');
    assert.equal(url.searchParams.get('origin'),'116.42,39.91');
    assert.equal(url.searchParams.get('city1'),'010');
    assert.equal(url.searchParams.get('ad1'),'110101');
    return Response.json({status:'1',route});
  };
  const result=await readAmap(source,'test-only',fetcher);
  assert.deepEqual(result.options.map(o=>o.fare),['¥35.5','¥4']);
  assert.equal(result.options[0].steps[1].number,'C301');
  assert.equal(result.options[0].departure,'08:12');
  assert.deepEqual(result.options[0].steps.map(s=>s.style.vehicle),['walking','train']);
  assert.deepEqual(result.options[1].steps[0].style,{vehicle:'subway',color:'#00ad75',sourceColor:true});
  const mixed=amapRoutes({route:{transits:[{cost:{duration:'60'},segments:[
    {bus:{buslines:[{name:'33路',line_color:'#121234'}]}},
    {bus:{buslines:[{name:'有轨电车',color:'rgb(23, 40, 68)'}]}},
    {bus:{buslines:[{name:'渡轮'}]}}
  ]}]}},'transit')[0].steps;
  assert.deepEqual(mixed.map(r=>r.style.vehicle),['bus','tram','ferry']);
  assert.deepEqual(mixed.slice(0,2).map(r=>r.style.color),['#121234','#172844']);
  assert.equal(result.options[1].steps[0].coordinates.length,3);
  assert.equal(result.nearby[0].name,'北岸公园');
  assert.doesNotMatch(JSON.stringify(result),/test-only/);
  const venue=await readAmap(mapLink('https://uri.amap.com/marker?position=116.42,39.91&name=北岸公园'),'test-only',fetcher);
  assert.equal(venue.photos[0].url,photo);
  assert.equal(venue.fields.hours,'8-18');
  assert.match(venue.fields.intro,/公园.*4\.3/);
  assert.equal(amapRoutes({route:{transits:[{cost:{duration:'60'},segments:[{cost:{transit_fee:'3'}},{cost:{transit_fee:'8'}}]}]}},'transit')[0].fare,undefined);
  assert.equal(await readAmap(source,undefined,()=>assert.fail()),undefined);
});

test('merchant photos must depict this facility and come from a public same-origin page',async()=>{
  assert.equal(merchantSite('https://127.0.0.1/'),undefined);
  assert.equal(merchantSite('https://example.org/auth/start'),undefined);
  const fetchPage=async(url,_,signal,image)=>{
    assert.equal(url.host,'spa.example.org');
    if(image)return {bytes:jpg};
    if(url.pathname==='/')return {text:'<title>山海湯</title><a href="/gallery">写真</a><a href="https://other.example.org/">写真</a>'};
    return {text:'<title>山海湯の魅力</title><img src="/pool.jpg" alt="貸切湯（家族湯）"><img src="/a.jpg" alt="本館"><img src="https://other.example.org/b.jpg" alt="貸切湯">'};
  };
  const source='https://spa.example.org/';
  const reader=createMerchantReader({resolve:async()=>[{address:'8.8.8.8',family:4}],fetchPage});
  const items=await reader.photos(source,'山海湯 別館 貸切湯',AbortSignal.timeout(3000));
  assert.equal(items.length,1);
  assert.equal(items[0].url,source+'pool.jpg');
  assert.equal(items[0].source,source+'gallery');
  assert.deepEqual(await reader.image(items[0],AbortSignal.timeout(3000)),jpg);
  assert.deepEqual(await reader.photos(source,'別の湯 貸切湯',AbortSignal.timeout(2000)),[]);
  const denied=createMerchantReader({resolve:async()=>[{address:'127.0.0.1',family:4}],fetchPage});
  await assert.rejects(denied.photos(source,'山海湯 別館 貸切湯',AbortSignal.timeout(2000)));
});

test('transit style round-trips safe source colors and icons only, with accessible mode defaults',()=>{
  const icon='https://maps.gstatic.com/mapfiles/transit/iw2/svg/jp/rail/K.svg';
  const style=mapLineStyle('rail',{vehicle:'地下鉄',color:'rgb(15, 32, 255)',icon});
  assert.deepEqual(style,{vehicle:'subway',color:'#0f20ff',sourceColor:true,icon});
  assert.deepEqual(mapLineStyle('rail',style),style);
  const walk=mapLineStyle('walking');
  assert.equal(walk.vehicle,'walking');assert.equal(walk.sourceColor,false);
  assert.deepEqual(mapLineStyle('walking',walk),walk);
  for(const url of [icon+'?secret',icon+'#1',icon.replace('com/','com@localhost/'),icon.replace('jp/','../'),icon.replace('https:','http:'),'data:image/svg+xml,bad']){
    assert.deepEqual(mapLineStyle('bus',{icon:url,color:'red;background:url(evil)',vehicle:'rail'}),mapLineStyle('bus'));
  }
  assert.equal(mapLineStyle('bus',{color:'rgb(0,256,1)'}).sourceColor,false);
});

test('the isolated Google map frame accepts per-leg styles and rejects arbitrary image URLs',()=>{
  const stops=[{label:'A'},{label:'B'},{label:'C'}];
  const icon='https://maps.gstatic.com/mapfiles/transit/iw2/svg/jp/rail/K.svg';
  const map=noteMapRequest({mode:'transit',from:stops[0],to:stops[2],stops,legs:[
    {from:0,to:1,mode:'transit',transitMode:'RAIL',style:{vehicle:'subway',color:'10ABFF',icon}},
    {from:1,to:2,mode:'walking',style:{vehicle:'train',color:'red',icon:'https://localhost/secret'}},
  ]});
  assert.deepEqual(map.legs[0].style,{vehicle:'subway',color:'#10abff',sourceColor:true,icon});
  assert.deepEqual(map.legs[1].style,mapLineStyle('walking'));
});

test('use the selected feature for both pin and shared ID, never a prior ATM or viewport',async()=>{
  const {mapVenue}=await import('./app/trip-map-venue.mjs');
  const final='https://www.google.com/maps/place/Bay+Inn/@22,113,12z/data=!1s0xabc:0x12!8m2!3d22.5!4d114.0!3m8!1s0xabd:0x13!5m2!4m1!1i2!8m2!3d22.731236!4d114.01857';
  const raw={final,name:'Bay Inn',category:'3 星级酒店'};
  const selected=readMapResult(mapLink(final),raw);
  assert.equal(selected.fields.coordinates,'22.731236, 114.01857');
  assert.equal(mapVenue(selected,raw)?.id,'cid:19');
  assert.equal(mapLink(final.split('!5m2')[0]).place.lat,undefined);
});

test('map search feeds only offer individual, pinned Maps results',()=>{
  const search=mapLink('https://www.google.com/maps/search/hotel/@35,134,8z');
  const pinned={url:place,name:'Bay Inn',sponsored:true,image:'https://example.org/no.jpg'};
  const feed=readMapResult(search,{candidates:[pinned,pinned,{...pinned,url:directions},{...pinned,url:search.url},
    {...pinned,url:'https://www.google.com/maps/place/test/@35,134,8z'},{...pinned,url:'https://example.org/'}]});
  assert.equal(feed.candidates.length,1);
  assert.equal(feed.candidates[0].url,place);
  assert.equal(feed.candidates[0].sponsored,true);
  assert.equal(feed.candidates[0].image,undefined);
  assert.equal(feed.fields.coordinates,undefined);
  assert.deepEqual(readMapResult(search).candidates,[]);
  const sheet=readMapResult(mapLink('https://www.google.com/maps/search/Bay+Inn/@35,134,8z'),
    {name:'Bay Inn',final:place,description:'near the bay'});
  assert.equal(sheet.fields.coordinates,'35.01, 134.03');
  assert.equal(sheet.fields.intro,'near the bay');
  assert.equal(sheet.candidates,undefined);
});

test('retain public service labels separately from operator train numbers',()=>{
  const sample=structuredClone(card);
  sample.expanded.steps=[{style:{vehicle:'新干线'},info:['北海道新干线','隼-HAYABUSA 17','新函馆北斗']},
    {mode:'bus',info:['J24 Naka Tsutsui']},{mode:'walking',description:'步行'}];
  const [rail,bus,walk]=readMapResult(mapLink(directions),{cards:[sample]}).options[0].steps;
  assert.deepEqual([rail.mode,rail.serviceCode,rail.number,bus.serviceCode,walk.serviceCode],['rail','隼-HAYABUSA 17',undefined,'J24',undefined]);
});

test('weekday annotations retain whole-trip timing and reject stale details from a different day',()=>{
  const row={text:'1 小时 20 分钟\n08:26 (星期三) - 09:46\nJP¥870',expanded:{
    heading:'08:26 （星期三） - 09:46',steps:[{mode:'bus',info:['J24']}]}};
  const get=()=>readMapResult(mapLink(directions),{cards:[row]}).options[0];
  const o=get();
  assert.deepEqual([o.date,o.departure,o.arrival,o.fare,o.steps[0].serviceCode],['星期三','08:26','09:46','JP¥870','J24']);
  row.expanded.heading='08:26 (星期四) - 09:46';
  assert.equal(get().steps.length,0);
});
