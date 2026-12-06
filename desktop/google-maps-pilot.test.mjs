import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { createGoogleMapsPilot, queryTransitRoute } from './app/google-maps-pilot.mjs';

const from = { label: '起点', lat: 10, lon: 20 };
const to = { label: '终点', lat: 30, lon: 40 };
const exampleKey = 'synthetic-test-only';

test('loopback handoff is origin-bound and single-use, and omits unrelated route data', async t => {
  const urls = [];
  const pilot = createGoogleMapsPilot({ port: 0, openExternal: url => urls.push(new URL(url)) });
  t.after(() => pilot.close());
  const departure = '2028-02-29T09:00:03+09:00';
  await Promise.all([
    pilot.open(exampleKey),
    pilot.open(exampleKey, [{ from: { ...from, photo: 'private-photo' }, to, departure, notes: 'private-notes', railway: { name: 'private-override' } }]),
  ]);
  assert.equal(urls.length, 2);
  const [d4, project] = urls;
  assert.notEqual(d4.hash, project.hash);
  assert.equal(d4.origin, project.origin);
  assert.equal(d4.hostname, '127.0.0.1');
  const page = await fetch(d4.origin);
  const html = await page.text();
  assert.ok(!d4.href.includes(exampleKey) && !html.includes(exampleKey));
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('referrer-policy'), 'strict-origin');
  assert.ok(!html.includes('private-photo'));
  new Script(html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);

  const redeem = (url, origin = url.origin, token = url.hash.slice(1)) => fetch(url.origin + '/session', {
    method: 'POST', headers: { Origin: origin, Authorization: 'Bearer ' + token },
  });
  assert.equal((await redeem(d4, 'https://unrelated.example')).status, 403);
  assert.equal((await redeem(d4, d4.origin, '')).status, 403);
  const initial = await (await redeem(d4)).json();
  assert.equal(initial.key, exampleKey);
  assert.equal(initial.isD4, true);
  assert.deepEqual(initial.legs.map(s => [s.from.label, s.to.label, s.departure]), [
    ['JR 京都站', 'JR 敦贺站', '2027-02-07T09:15:00+09:00'],
    ['JR 敦贺站', 'JR 金泽站', '2027-02-07T10:20:00+09:00'],
  ]);
  const closeToStation = (point, station) => {
    const [lon, lat] = point;
    return Math.hypot(station.lat - lat, station.lon - lon) < 0.01;
  };
  for (const { from, to, railway } of initial.legs) {
    const path = railway.coordinates;
    assert.ok(path.length > 10, 'A rail alignment should have intermediate vertices');
    assert.ok(closeToStation(path[0], from) && closeToStation(path.at(-1), to));
  }
  assert.match(initial.legs[0].railway.name, /湖西线/);
  assert.match(initial.legs[1].railway.name, /北陆新干线/);
  await pilot.open(exampleKey, [initial.legs[0]]);
  const single = await (await redeem(urls.at(-1))).json();
  assert.equal(single.isD4, false);
  assert.deepEqual(single.legs, [initial.legs[0]], 'Project leg uses the same alignment as the D4 preset');
  assert.equal((await redeem(d4)).status, 403);
  assert.deepEqual(await (await redeem(project)).json(), {
    key: exampleKey, isD4: false, legs: [{ from, to, departure }],
  });
});

test('rejects malformed optional legs before opening a browser', async () => {
  const pilot = createGoogleMapsPilot({ openExternal: () => assert.fail('unexpected browser launch') });
  const leg = { from, to };
  for (const legs of [
    null, {}, [], [leg, leg, leg], new Array(1), [{}],
    [{ ...leg, from: { ...from, label: ' '.repeat(8) } }],
    [{ ...leg, from: { ...from, label: 'a'.repeat(101) } }],
    [{ ...leg, to: { ...to, lat: Infinity } }], [{ ...leg, to: { ...to, lon: -181 } }],
    [{ ...leg, to: { ...to, lat: 91 } }], [{ ...leg, to: { ...to, lat: '32' } }],
    [{ ...leg, departure: '2027-02-29T12:00:00+09:00' }], [{ ...leg, departure: '2027-02-28T24:00:00Z' }],
    [{ ...leg, departure: '2027-02-28T12:00:00' }], [{ ...leg, departure: null }],
  ]) await assert.rejects(pilot.open(exampleKey, legs), /公共交通|端点|出发时刻/);
  await pilot.close();
});

test('transit request draws only geometry from Google and retains timezone and agency fields', async () => {
  const route = { polyline: { geoJsonLinestring: { coordinates: [[20, 10], [25, 17], [40, 30]] } }, warnings: ['Advisory'] };
  const departure = '2027-02-07T10:20:00+09:00';
  const response = await queryTransitRoute(exampleKey, from, to, departure, async (url, options) => {
    assert.equal(url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
    assert.equal(options.method, 'POST');
    assert.equal(options.referrerPolicy, 'strict-origin');
    assert.equal(options.headers['X-Goog-Api-Key'], exampleKey);
    assert.match(options.headers['X-Goog-FieldMask'], /transitLine.agencies/);
    const request = JSON.parse(options.body);
    assert.equal(request.origin.location.latLng.latitude, 10);
    assert.equal(request.destination.location.latLng.longitude, 40);
    assert.equal(request.departureTime, departure);
    assert.equal(request.travelMode, 'TRANSIT');
    assert.equal(request.polylineEncoding, 'GEO_JSON_LINESTRING');
    return Response.json({ routes: [route] });
  });
  assert.deepEqual(response, { route, path: [{ lat: 10, lng: 20 }, { lat: 17, lng: 25 }, { lat: 30, lng: 40 }] });
  const denied = await queryTransitRoute(exampleKey, from, to, undefined, () => new Response(null, { status: 403 }));
  assert.match(denied.error, /权限/);
  const missing = await queryTransitRoute(exampleKey, from, to, undefined, () => Response.json({}));
  assert.match(missing.error, /未返回/);
  const noPath = await queryTransitRoute(exampleKey, from, to, undefined, () => Response.json({routes:[{}]}));
  assert.match(noPath.error, /缺少可绘制/);
  assert.equal(missing.path, undefined);
});

test('note drawer uses a desktop-only Google frame and exchanges validated route data once',async t=>{
  const service=createGoogleMapsPilot({port:0,openExternal:()=>assert.fail('drawer opened an external window')});
  t.after(()=>service.close());
  const link=new URL(await service.frame(exampleKey,{from:{label:'京都站',secretNote:'private'},to:{label:'京都友都八喜'},mode:'walking'}));
  assert.equal(link.pathname,'/note');
  const page=await fetch(link.origin+link.pathname);
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors quandeck:\/\/app/);
  const html=await page.text();
  assert.match(html,/maps\.googleapis\.com/);
  assert.match(html,/routes\.googleapis\.com/);
  assert.doesNotMatch(html,/openstreetmap|private|synthetic-test-only/i);
  new Script(html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const headers={Origin:link.origin,Authorization:'Bearer '+link.hash.slice(1)};
  const {noteMap}=await (await fetch(link.origin+'/session',{method:'POST',headers})).json();
  assert.deepEqual(noteMap,{from:{label:'京都站'},to:{label:'京都友都八喜'},mode:'walking'});
  assert.equal((await fetch(link.origin+'/session',{method:'POST',headers})).status,403);
  await assert.rejects(service.frame(exampleKey,{from,mode:'unspecified'}),/交通方式/);
});

function frameDOM(){
  class Element {
    children=[]; textContent=''; hidden=false; classList={add(){}};
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    setAttribute(k,v){this[k]=v;}
    addEventListener(k,fn){this['on'+k]=fn;}
    focus(){}
    querySelector(){return undefined;}
    get childElementCount(){return this.children.length;}
    get text(){return [this.textContent,...this.children.map(n=>n.text)].join(' ');}
  }
  const nodes=new Map();
  return {body:new Element(),getElementById(id){if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);},createElement:()=>new Element()};
}
test('the map fits the chosen route and retains its camera when the same route or a focused stop is received',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const html=noteMapPage('test');
  assert.doesNotMatch(html,/<webview|<iframe|id="plans"|www\.google\.com\/maps\/dir/i);
  const script=new Script(html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),lines=[],views=[],marks=[],events={},messages=[];
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
    fetch:async url=>{assert.equal(url,'/session');return Response.json({key:exampleKey,noteMap:{from,to,mode:'walking'}});},
    parent:{postMessage:m=>messages.push(m)},addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}fitBounds(b){views.push(b);}}}
      :{AdvancedMarkerElement:class {constructor(options){marks.push(options);}}},
      LatLngBounds:class {extend(){}},Polyline:class {constructor(options){lines.push(options);}}}}};
  world.window=world;document.head={append(){world.readyMap();}};
  await script.runInNewContext(world);
  const send=(data,origin='quandeck://app')=>events.message({data,origin,source:world.parent});
  const select={focusStop:1};
  const coords=[[20,10],[26,12],[34,23],[40,30]];
  const journeys=[{routes:[{polyline:{geoJsonLinestring:{coordinates:coords}}}]}];
  send({journeys},'https://other.example');assert.equal(lines.length,0);
  send({journeys});
  const fitted=views.length;
  assert.ok(fitted>=1);
  send({journeys});send(select);
  assert.equal(marks.filter(mark=>mark.content.className==='pin route-stop').length,2);
  assert.equal(marks.filter(mark=>mark.content.className==='leg-badge').length,1);
  assert.equal(lines.length,2);assert.equal(views.length,fitted);
  assert.equal(lines[1].strokeOpacity,0);
  assert.equal(lines[1].icons[0].repeat,'9px');
  assert.equal(JSON.stringify(lines[1].path),JSON.stringify(coords.map(([lng,lat])=>({lat,lng}))));
  assert.equal(marks[1].content['aria-pressed'],'true');
  marks[1].content.onclick();assert.equal(messages.at(-1).stop,1);
  assert.equal(document.getElementById('status').hidden,true);
});

test('route queries return shared Google geometry and schedules with the actual departure time',async()=>{
  const {queryJourney}=await import('./app/note-google-map.mjs');
  const departure=new Date(Date.now()+3600000).toISOString().replace(/\.\d{3}Z$/,'Z');
  const query={from:{label:'京都站',placeId:'Kyoto'},to:{label:'贵船神社'},mode:'transit',legs:[{departure}]};
  let calls=0;
  const response=await queryJourney(query,async(url,mask,body)=>{
    calls++;assert.match(url,/routes.googleapis.com/);assert.match(mask,/transitDetails/);assert.match(mask,/polyline/);
    assert.equal(body.origin.placeId,'Kyoto');assert.equal(body.destination.address,'贵船神社');
    assert.equal(body.travelMode,'TRANSIT');assert.equal(Date.parse(body.departureTime),Date.parse(departure));
    return {};
  });
  assert.equal(calls,1);assert.deepEqual(response.routes,[]);assert.match(response.issue,/暂未提供/);
});

test('when a leg is unavailable the map keeps its pins without adding a line or a route notice',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),pins=[],views=[],events={};
  const a={label:'起点'},b={label:'终点'};
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},parent:{postMessage(){}},
    setTimeout,clearTimeout,AbortSignal,URLSearchParams,addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}fitBounds(b){views.push(b);}}}:
      {AdvancedMarkerElement:class {constructor(options){pins.push(options);}}},
      LatLngBounds:class {extend(){}},Polyline:class {constructor(){assert.fail('missing geometry must not be joined');}}}},
    fetch:async(url,opts)=>{
      if(url==='/session')return Response.json({key:exampleKey,noteMap:{from:a,to:b,mode:'transit'}});
      const query=JSON.parse(opts.body).textQuery;
      return Response.json({places:[{location:{latitude:query==='起点'?34:35,longitude:135}}]});
    }};
  document.head={append(){world.readyMap();}};world.window=world;
  await script.runInNewContext(world);
  events.message({source:world.parent,origin:'quandeck://app',data:{journeys:[{routes:[],issue:'暂无公共交通路线'}]}});
  assert.equal(views.length,1);assert.deepEqual(pins.map(p=>p.title),['起点','终点']);
  assert.equal(document.getElementById('status').hidden,true);
  assert.equal(document.getElementById('map')['aria-description'],'2 个地点，已绘制 0 段路线');
});

test('a Places quota error preserves numbered route endpoints; a guide refines the position without replacing the marker',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),pins=[],views=[],events={},messages=[];
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},parent:{postMessage:m=>messages.push(m)},
    setTimeout,clearTimeout,AbortSignal,URLSearchParams,addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}fitBounds(b){views.push(b);}}}:
      {AdvancedMarkerElement:class {constructor(options){Object.assign(this,options);pins.push(this);}}},
      LatLngBounds:class {extend(){}},Polyline:class {}}},
    fetch:async url=>url==='/session'?Response.json({key:exampleKey,noteMap:{from:{label:'京都站'},to:{label:'贵船神社'},mode:'transit'}}):new Response('',{status:429})};
  document.head={append(){world.readyMap();}};world.window=world;await script.runInNewContext(world);
  const send=data=>events.message({source:world.parent,origin:'quandeck://app',data});
  assert.equal(messages.filter(m=>m.needGuide>=0).length,2);
  send({journeys:[{routes:[{polyline:{geoJsonLinestring:{coordinates:[[135,34],[135.2,34.4],[135.1,35]]}}}]}]});
  assert.deepEqual(pins.map(p=>p.title),['京都站','贵船神社']);assert.equal(views.length,1);
  send({guideStop:1,lat:35.001,lon:135.11,photo:{url:'https://upload.wikimedia.org/wikipedia/commons/0/0d/Kifune.jpg',source:'https://commons.wikimedia.org/wiki/File:Kifune.jpg',credit:'Wikimedia Commons'}});
  assert.equal(pins[1].position.lat,35.001);
  const avatar=pins[1].content.children[0];
  assert.equal(avatar.children.length,1);
  assert.equal(avatar.children[0].textContent,'2');
  assert.equal(avatar['data-photo'],undefined);
  assert.equal(pins.length,2);assert.equal(views.length,1);assert.equal(document.getElementById('status').hidden,true);
});

test('Kyoto Kifune references follow published rail alignments, keep walking separate and never invent departure times',async()=>{
  const {kyotoRailReference}=await import('./app/kyoto-rail-reference.mjs');
  const {referenceJourney}=await import('./app/note-google-map.mjs');
  const a={label:'京都站 Kyoto Station Japan'},b={label:'贵船神社 Kifune Shrine Kyoto Japan'};
  assert.equal(kyotoRailReference({...a,label:'京都站饭店'},b),undefined);
  assert.equal(kyotoRailReference(a,{...b,lat:34,lon:135}),undefined);
  for(const [from,to] of [[a,b],[b,a]]){
    const ref=kyotoRailReference(from,to);
    const result=await referenceJourney({from,to},ref,async()=>({routes:[]}),()=>{});
    const steps=result.routes[0].legs[0].steps;
    assert.equal(result.referenceId,'kyoto-kifune-rail-walk');assert.match(result.mapIssue,/步行/);
    assert.equal(steps.filter(s=>s.travelMode==='TRANSIT').length,3);
    assert.ok(steps.filter(s=>s.travelMode==='TRANSIT').every(s=>s.geometryPaths.every(path=>path.length>4)));
    assert.ok(steps.filter(s=>s.travelMode==='WALK').every(s=>!s.polyline));assert.doesNotMatch(JSON.stringify(result),/departureTime/);
  }
});

test('SDK authorization and network or session failure signal the map host even before the map is ready',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  for(const failure of ['authorization','dailyQuota','script','session']) {
    const document=frameDOM(),messages=[];
    const world={document,console:{log(){},info(){},warn(){},error(){}},location:{hash:'#sample',pathname:'/note'},history:{replaceState(){}},
      parent:{postMessage:(value,origin)=>messages.push({value,origin})},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
      fetch:async()=>failure==='session'?new Response(null,{status:403}):Response.json({key:exampleKey,noteMap:{from,to,mode:'walking'}})};
    world.window=world;
    document.head={append(script){if(failure==='dailyQuota'){world.console.error('Maps Demo Key limit reached: Your daily quota for Maps JavaScript 2D has been met.');world.gm_authFailure();}else if(failure==='authorization')world.gm_authFailure();else script.onerror();}};
    await script.runInNewContext(world);
    assert.equal(messages.filter(m=>m.value.mapFailed).length,failure==='dailyQuota'?2:1);
    assert.equal(messages[0].value.mapFailed,failure==='dailyQuota'?'quota':failure==='authorization'?'authorization':'unavailable');
    assert.equal(messages[0].origin,'quandeck://app');
  }
});
