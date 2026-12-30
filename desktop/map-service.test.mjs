import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {registerMapService,routeMapReader} from './app/map-service.mjs';
import {noteMapRequest,queryJourney,routeOverlay} from './app/note-google-map.mjs';
import {lookupNoteMapDirections,lookupNoteMapPlaces} from './app/note-map-directions.mjs';

test('Mac route snapshots send a bounded viewport only, coalesce duplicate frames and fail safely',async()=>{
  const view={lat:25.04,lon:102.7,width:1024,height:960,zoom:14};
  const calls=[];
  const read=routeMapReader('helper',(file,args,settings,done)=>{
    assert.equal(file,'helper');assert.deepEqual(args,[]);
    return {stdin:{on(){},end:body=>calls.push({data:JSON.parse(body),done})}};
  });
  for(const invalid of [{lat:100},{width:6000},{width:2048,height:2048},{height:10},{zoom:Infinity},{zoom:4.5},{lon:NaN}]){
    assert.equal(await read({...view,...invalid}),undefined);
  }
  assert.equal(await routeMapReader(undefined)(view),undefined);
  const a=read({...view,label:'private',url:'private'}),b=read(view),c=read({...view,zoom:13});
  assert.equal(await read({...view,zoom:12}),undefined);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0].data,view);
  calls[0].done(null,Buffer.from([255,216,255,123,255,217]));
  calls[1].done(Error('offline'));
  assert.match(await a,/^data:image\/jpeg;base64,/);
  assert.equal(await a,await b);assert.equal(await c,undefined);
  const retry=read(view);
  assert.equal(calls.length,3);
  calls[2].done(null,Buffer.from('invalid'));
  assert.equal(await retry,undefined);
});

test('Windows routes expose the shared importer and the vector reader without a native Mac helper',async t=>{
  const profileDir=await mkdtemp(path.join(tmpdir(),'quandeck-route-windows-'));
  t.after(()=>rm(profileDir,{recursive:true,force:true}));
  const handlers=new Map();
  const service=registerMapService((name,fn)=>handlers.set(name,fn),{
    profileDir,macMaps:false,safeStorage:{},findBrowser:async()=>undefined,
  });
  t.after(service.close);
  assert.equal(handlers.has('trip-map-frame'),false);
  assert.equal(typeof handlers.get('trip-map-link'),'function');
  assert.equal(typeof handlers.get('route-art-tile'),'function');
  await assert.rejects(handlers.get('route-art-tile')({z:10,x:-1,y:3,vectorOnly:true}),/无效的图幅/);
  const point='https://uri.amap.com/navigation?from=116.42,39.91,A&to=116.38,39.87,B&mode=car&coordinate=gaode';
  const result=await handlers.get('trip-map-link')(point);
  assert.equal(result.stops.length,2);
  assert.equal(result.options.length,0);
  assert.equal(result.returned,undefined);
});

test('responsive map labels avoid panels without moving or reidentifying the stop',async()=>{
  class OverlayView{
    static preventMapHitsFrom(){}
    getPanes(){return {overlayMouseTarget:{append(){}}}}
    getMap(){return this.map}
    getProjection(){return {fromLatLngToDivPixel:()=>({x:225,y:260}),fromLatLngToContainerPixel:()=>({x:225,y:260})}}
    setMap(map){this.map=map;this.onAdd();this.draw()}
  }
  const map={getDiv:()=>({clientWidth:450,clientHeight:620})};
  const Marker=routeOverlay({OverlayView,LatLng:class{}});
  function pin(atlas){
    const attributes={},style={setProperty(k,v){this[k]=v}};
    const content={style,setAttribute(k,v){attributes[k]=v},remove(){}};
    const marker=new Marker({map,position:{lat:35, lng:135},content,zIndex:1,atlas,index:0,title:'巴士总站'});
    return {attributes,style,marker};
  }
  const stop=pin(true);
  await Promise.resolve();
  const {left,top}=stop.style,caption=stop.style['--caption-x'];
  assert.equal(stop.attributes['data-caption'],'on');
  Marker.setControlBoxes([[120,237,204,280]]);
  await Promise.resolve();
  assert.notEqual(stop.style['--caption-x'],caption);
  const moved=stop.style['--caption-x'];
  for(const boxes of [null,[[NaN,0,0,0]],[['invalid',0,20,20]],[[234,0,50,22]],Array(13).fill([0,0,20,30])]){
    Marker.setControlBoxes(boxes);await Promise.resolve();
    assert.equal(stop.style['--caption-x'],moved);
  }
  Marker.setControlBoxes([]);await Promise.resolve();
  assert.equal(stop.style['--caption-x'],caption);
  assert.equal(stop.style.left,left);assert.equal(stop.style.top,top);
  assert.deepEqual(stop.marker.point,{lat:35,lng:135});
  stop.marker.onRemove();
  const route=pin(false);
  await Promise.resolve();
  assert.equal(route.attributes['data-below'],'false');
  Marker.setControlBoxes([[0,190,450,240]]);
  await Promise.resolve();
  assert.equal(route.attributes['data-below'],'true');
  assert.equal(route.style.left,left);assert.equal(route.style.top,top);
  route.marker.onRemove();
});

test('a regional viewport never becomes a street address in Google directions',async()=>{
  const area={label:'大阪',address:'日本',lat:34.69,lon:135.50,areaZoom:11};
  const exact={label:'清水寺',lat:34.995,lon:135.785};
  async function directions(from,to){
    let query;
    const note=noteMapRequest({from,to,mode:'driving'});
    await queryJourney(note,async(url,fields,body)=>{query=body;return {routes:[]}});
    return query;
  }
  const result=await directions(area,exact);
  assert.deepEqual(result.origin,{address:'大阪 日本'});
  assert.deepEqual(result.destination,{location:{latLng:{latitude:exact.lat,longitude:exact.lon}}});
  assert.equal(result.travelMode,'DRIVE');
  const back=await directions({...exact,placeId:'temple'},area);
  assert.deepEqual(back.origin,{placeId:'temple'});
  assert.deepEqual(back.destination,result.origin);
  for(const bad of [2,13,10.5,'5'])assert.equal(noteMapRequest({from:{...area,areaZoom:bad},mode:'walking'}).from.areaZoom,undefined);
});

test('directions retain a ferry advisory and reject cards without identified endpoints',async()=>{
  const card='  main "路线"\n    link [ref=10]\n      image "步行"\n      container\n        text "15 分钟"\n        text "900 米"\n        text "此路线含有轮渡。"';
  const endpoints='  textbox "出发地 西门" [ref=2]\n  textbox "目的地 东岸" [ref=3]\n';
  const input={origin:'10.2,11.4',destination:'东岸',mode:'walking',structured:true};
  const lookup=snapshot=>lookupNoteMapDirections(input,{findBrowser:()=>'/browser',run:async()=>({
    stdout:'QUANDECK_MAP_RESULT '+JSON.stringify({snapshot})
  })});
  const {summary,answer}=await lookup(endpoints+card);
  assert.equal(summary.options[0].notice,'此路线含有轮渡。');
  assert.equal(new URL(summary.sourceUrl).searchParams.get('origin'),input.origin);
  assert.match(answer,/轮渡/);
  await assert.rejects(lookup(card),/没有返回可用/);
});

test('both settings contracts rotate and clear the same key, passive Mac reads cannot unlock it', async t => {
  const profileDir = await mkdtemp(path.join(tmpdir(), 'quandeck-map-registry-'));
  t.after(() => rm(profileDir, {recursive:true, force:true}));
  let decryptions = 0;
  const safeStorage = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async value => Buffer.from(value).reverse(),
    decryptStringAsync: async bytes => {
      decryptions++;
      return {result:Buffer.from(bytes).reverse().toString()};
    },
  };
  function start() {
    const handlers = new Map();
    const service = registerMapService((name, handler) => handlers.set(name, handler), {
      profileDir, safeStorage, macMaps:true, fetchGuide:async () => { throw Error('Unexpected lookup'); },
    });
    t.after(service.close);
    return (name, ...args) => handlers.get(name)(...args);
  }
  const save = start();
  await save('note-place-configure', 'google', 'synthetic-original');
  assert.deepEqual(await readdir(profileDir), ['google-maps-browser.key']);
  assert.equal((await save('google-maps-status')).configured, true);
  const cold = start();
  await assert.rejects(cold('google-note-map-frame', {from:{label:'样例'},mode:'walking'}));
  assert.equal(decryptions, 0);
  await cold('google-maps-authorize');
  assert.equal(decryptions, 1);
  await Promise.all([cold('google-maps-save', 'synthetic-rotation'), cold('note-place-configure', 'google', '')]);
  assert.deepEqual(await cold('note-place-status'), {google:false, amap:false});
  assert.equal((await cold('google-maps-status')).configured, false);
  assert.deepEqual(await readdir(profileDir), []);
});

test('automatic Places queries require opt-in, send bounded public fields and drop revoked in-flight results',async t=>{
  const profileDir=await mkdtemp(path.join(tmpdir(),'qd-places-synthetic-'));
  t.after(()=>rm(profileDir,{recursive:true,force:true}));
  const safeStorage={
    isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>Buffer.from(value).reverse(),
    decryptStringAsync:async bytes=>({result:Buffer.from(bytes).reverse().toString()})
  };
  const prefs=new Map(),calls=[],query='日本 京都 餐厅';
  const pending=Promise.withResolvers(),started=Promise.withResolvers();
  let hold=false;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push({url,init});
    assert.equal(url,'https://places.googleapis.com/v1/places:searchText');
    assert.equal(init.method,'POST');
    assert.equal(init.cache,'no-store');
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.equal(init.referrerPolicy,'no-referrer');
    assert.equal(init.headers['X-Goog-Api-Key'],'synthetic-test');
    const base='places.id,places.displayName,places.formattedAddress,places.location,places.attributions,places.primaryTypeDisplayName,places.businessStatus,places.accessibilityOptions.wheelchairAccessibleEntrance';
    const higher=',places.rating,places.userRatingCount,places.priceLevel,places.currentOpeningHours.openNow,places.regularOpeningHours.weekdayDescriptions';
    assert.equal(init.headers['X-Goog-FieldMask'],base+(calls.length===2?higher:''));
    assert.deepEqual(JSON.parse(init.body),{textQuery:query,languageCode:'zh-CN',pageSize:5});
    if(hold){started.resolve();await pending.promise}
    return Response.json({places:[{id:'testId',displayName:{text:'合成商店'},formattedAddress:'示例地址',
      primaryTypeDisplayName:{text:'茶铺'},businessStatus:'OPERATIONAL',accessibilityOptions:{wheelchairAccessibleEntrance:true},
      rating:4.5,userRatingCount:23,priceLevel:'PRICE_LEVEL_MODERATE',currentOpeningHours:{openNow:true},
      regularOpeningHours:{weekdayDescriptions:Array(7).fill('测试时间')},
      location:{latitude:35,longitude:135},attributions:[{provider:'出处样例'}],reviews:['never requested']}]});
  });
  function start(macMaps=false){
    const handlers=new Map();
    const preferences={read:(key,fallback)=>prefs.get(key)??fallback,write:(key,value)=>prefs.set(key,value)};
    const service=registerMapService((key,fn)=>handlers.set(key,fn),{profileDir,safeStorage,preferences,macMaps});
    t.after(service.close);
    return {call:(key,...args)=>handlers.get(key)(...args),enabled:service.googleEnabled,
      query:()=>service.googlePlaces(query,new AbortController().signal)};
  }
  const fresh=start();
  assert.deepEqual(await fresh.query(),{issue:'unconfigured'});
  await assert.rejects(fresh.call('google-place-fusion',true));
  await fresh.call('google-maps-save','synthetic-test');
  assert(!fresh.enabled());
  assert.deepEqual(await fresh.query(),{issue:'disabled'});
  assert.equal(calls.length,0);
  await assert.rejects(fresh.call('google-place-fusion','ratings'));
  await assert.rejects(fresh.call('google-place-fusion','test'));
  assert.equal(await fresh.call('google-place-fusion',true),true);
  const mac=start(true);
  assert.deepEqual(await mac.query(),{issue:'denied'});
  assert.equal(calls.length,0);
  const resumed=start();
  const r=await resumed.query();
  assert.equal(r.rows[0].label,'合成商店');
  assert.deepEqual(r.rows[0].attributions,[{provider:'出处样例'}]);
  assert.equal(r.rows[0].category,'茶铺');
  assert.equal(r.rows[0].accessible,true);
  assert.doesNotMatch(JSON.stringify(r),/never requested|synthetic-test|rating|测试时间/);
  await assert.rejects(mac.call('google-place-fusion','ratings'));
  assert.equal(await resumed.call('google-place-fusion','ratings'),'ratings');
  const rich=await start().query();
  assert.equal(rich.rows[0].rating,4.5);
  assert.equal(rich.rows[0].openNow,true);
  assert.equal(rich.rows[0].hours.length,7);
  assert.doesNotMatch(JSON.stringify(rich),/never requested|synthetic-test/);
  assert.equal(await resumed.call('google-place-fusion',true),true);
  hold=true;
  const late=resumed.query();
  await started.promise;
  await resumed.call('google-place-fusion',false);
  assert(calls.at(-1).init.signal.aborted);
  pending.resolve();
  assert.deepEqual(await late,{issue:'disabled'});
  await resumed.call('google-place-fusion',true);
  await resumed.call('google-maps-save','synthetic-replacement');
  assert(!resumed.enabled());
  assert.deepEqual(await resumed.query(),{issue:'disabled'});
  await resumed.call('google-maps-clear');
  assert.deepEqual(await resumed.query(),{issue:'unconfigured'});
  assert.equal(calls.length,3);
  assert.doesNotMatch(JSON.stringify([...prefs]),/synthetic-|合成商店|示例地址|testId/);
});

test('map operations normalize once and preserve historical single-purpose frames and waypoint order', () => {
  const points = ['西站','公园','东站'].map(label => ({label}));
  const request = {from:points[0], to:points[2], stops:points, mode:'walking'};
  assert.deepEqual(noteMapRequest(request).legs, [
    {from:0,to:1,mode:'walking'}, {from:1,to:2,mode:'walking'},
  ]);
  assert.deepEqual(noteMapRequest({...request, legs:[]}).legs, []);
  for (const [purpose, flag] of Object.entries({guide:'guide',preview:'visual',locate:'matchLocation',search:'lookup',directions:'routeOnly'})) {
    assert.deepEqual(noteMapRequest({...request, purpose}), noteMapRequest({...request,[flag]:true}));
  }
  assert.throws(() => noteMapRequest({...request,purpose:'unknown'}));
  assert.throws(() => noteMapRequest({...request,purpose:'search',guide:true}));
});

test('Settings distinguish a saved map key from denied automatic access',async t=>{
  const profileDir=await mkdtemp(path.join(tmpdir(),'quandeck-map-automatic-'));
  t.after(()=>rm(profileDir,{recursive:true,force:true}));
  const handlers=new Map();
  const service=registerMapService((name,fn)=>handlers.set(name,fn),{
    profileDir,macMaps:true,nativeKeyPath:path.join(profileDir,'unavailable.node'),
    safeStorage:{isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async value=>Buffer.from(value).reverse()},
  });
  t.after(service.close);
  const status={configured:true,automatic:false};
  assert.deepEqual(await handlers.get('google-maps-save')('synthetic-only'),status);
  assert.deepEqual(await handlers.get('google-maps-status')(),status);
  assert.deepEqual(await readdir(profileDir),['google-maps-browser.key']);
  await assert.rejects(handlers.get('google-maps-authorize')());
  assert.deepEqual(await handlers.get('google-maps-status')(),status);
});

test('both generations of Ego Lite require distinct route endpoints, matching travel mode and actual card data',async()=>{
  const fields='  textbox @21 css:input[aria-label="出发地 茶园"]\n  textbox @26 css:input[aria-label="目的地 博物馆"]\n';
  const panel=[
    '  main "路线"','    pointer','      link @31','        image "驾车"',
    '          "20 分钟"','          "8.7 公里"','          h1','            "途经"','            "外环"',
    '          h6 "此路线有收费站"','    pointer','      button @32 [pointer=clipped, focusable]',
    '        image "驾车"','          "25 分钟"','          "12.2 公里"','          "途经中街"',
    '    pointer','      button @33','        image "步行"','          "2 小时"','          "7 公里"',
    '  region "地图"','    link @34','      image "驾车"','        "99 分钟"','        "123 公里"'
  ].join('\n');
  const lookup=(snapshot,mode='driving')=>lookupNoteMapDirections({origin:'茶园',destination:'博物馆',mode,structured:true},
    {findBrowser:()=>'/browser',run:async()=>({stdout:'QUANDECK_MAP_RESULT '+JSON.stringify({snapshot})})});
  const {summary}=await lookup(fields+panel);
  assert.deepEqual(summary.places,['茶园','博物馆']);
  assert.deepEqual(summary.options.map(({eta,length,via})=>[eta,length,via]),[['20 分钟','8.7 公里','外环'],['25 分钟','12.2 公里','中街']]);
  assert.match(summary.options[0].tolls,/收费站/);
  assert.equal((await lookup(fields+panel,'walking')).summary.options[0].length,'7 公里');
  await assert.rejects(lookup(fields.replace('目的地','出发地')+panel),/没有返回可用/);
  await assert.rejects(lookup(fields+panel,'bicycling'),/没有返回可用/);
  await assert.rejects(lookup(fields+'  main "路线"\n    alert\n      "抱歉，无法计算从"','bicycling'),/未提供.*骑行/);
});

test('temporary public thumbnails stay on their own result and only explicit place pins count',async()=>{
  const url='https://www.google.com/maps/place/Sample/@44,2/data=!3d35.4!4d135.8!19sPlace_1';
  const image='https://lh3.googleusercontent.com/grass-cs/Test-photo=w114-h86-k-no';
  const rows=[
    {url,image,label:'咖啡馆',address:'公园南街',kind:'Coffee shop',rating:4.7},
    {url,image,label:'duplicate'},
    {url:'https://www.google.com/maps/place/Region/@30,29',image:'https://lh3.googleusercontent.com/avatar/person',label:'城市',kind:'error<body>',rating:8},
    {url:'https://www.google.com/maps/place/Temple/data=!3d-45.2!4d12.1',image:'https://lh3.googleusercontent.com/p/abc?token=private',label:'寺院',kind:'佛教寺庙'},
    {url:'https://www.google.com.example/maps/place/Sample',label:'unsafe',image}
  ];
  const found=await lookupNoteMapPlaces('候选地点',{findBrowser:()=>'/browser',run:async()=>({
    stdout:'QUANDECK_PLACE_RESULT '+JSON.stringify({rows})})});
  assert.equal(found.length,3);
  assert.deepEqual(found[0],{url,label:'咖啡馆',address:'公园南街',kind:'coffee_shop',rating:4.7,placeId:'Place_1',lat:35.4,lon:135.8,
    thumbnail:{url:image,source:url,credit:'Google Maps'}});
  assert.deepEqual(found[1],{url:rows[2].url,label:'城市'});
  assert.equal(found[2].kind,'佛教寺庙');
  assert.equal(found[2].thumbnail,undefined);
});
