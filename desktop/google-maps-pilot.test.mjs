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
    children=[]; textContent=''; hidden=false; classList={add(){}};style={setProperty(k,v){this[k]=v;}};
    removeEventListener(k){delete this['on'+k];}
    remove(){this.removed=true;}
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
  const document=frameDOM(),lines=[],views=[],centers=[],zooms=[],marks=[],events={},messages=[];
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
    fetch:async url=>{assert.equal(url,'/session');return Response.json({key:exampleKey,noteMap:{from,to,mode:'walking'}});},
    parent:{postMessage:m=>messages.push(m)},addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}setCenter(p){centers.push([p.lat,p.lng]);}setZoom(z){zooms.push(z);}getZoom(){return zooms.at(-1) ?? 8;}fitBounds(b){views.push(b);}}}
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
  assert.equal(centers.length,0,'ordinary selection keeps the overview camera');
  send({focusStop:1,camera:'stop'});send({focusStop:1,camera:'stop'});
  assert.deepEqual(centers,[[to.lat,to.lon],[to.lat,to.lon]],'a repeated place click recenters');
  assert.equal(zooms.at(-1),15);
  send({focusStop:0,camera:'overview'});
  assert.equal(views.length,fitted+1,'choosing the day again fits every stop');
  marks[1].content.onclick();assert.equal(messages.at(-1).stop,1);
  assert.equal(document.getElementById('status').hidden,true);
});

test('sequence cards reuse one styled base, retire old paths and reject stale or unrelated route messages',async()=>{
  const {noteMapPage,noteMapRequest}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),lines=[],maps=[],marks=[],events={},messages=[],requests=[];
  document.createElementNS=document.createElement;
  const stops=[{...from,glyph:'train'},{...to,glyph:'bed'}];
  const noteMap=noteMapRequest({from,to,stops,legs:[{from:0,to:1,mode:'walking'}],mode:'walking',showSequence:true});
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
    fetch:async url=>{requests.push(url);return Response.json({key:exampleKey,noteMap});},
    parent:{postMessage:m=>messages.push(m)},addEventListener:(key,fn)=>{events[key]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {
      constructor(div,options){maps.push(options);}getDiv(){return {clientWidth:480,clientHeight:220};}addListener(){return {remove(){}};}fitBounds(){}getZoom(){return 8;}
    }}:{AdvancedMarkerElement:class {constructor(){throw Error('unexpected map ID marker');}}},
    LatLng:class {},OverlayView:class {
      static preventMapHitsFrom(){}
      getProjection(){
        // Intentionally project the two different stops to one pixel.
        const point=()=>({x:380,y:70});
        return {fromLatLngToContainerPixel:point,fromLatLngToDivPixel:point};
      }
      getPanes(){return {overlayMouseTarget:{append:node=>marks.push(node)}};}
      // Like the live SDK, the overlay owns the map property.
      setMap(value){this.map=value;if(value){this.onAdd();this.draw();}else this.onRemove();}
      getMap(){return this.map;}
    },LatLngBounds:class {extend(){}},Polyline:class {constructor(options){lines.push(this);this.options=options;}setMap(v){this.options.map=v;}}}}};
  world.window=world;document.head={append(){world.readyMap();}};
  await script.runInNewContext(world);
  const send=(data,origin='quandeck://app',source=world.parent)=>events.message({data,origin,source});
  assert.equal(maps.length,1);
  assert.ok(maps[0].styles.length>2);
  assert.equal(maps[0].clickableIcons,false);
  assert.equal(maps[0].mapId,undefined);
  assert.ok(messages.some(m=>m.mapReady&&m.replaceable));
  assert.ok(!messages.some(m=>m.mapFailed),document.getElementById("status").textContent);
  assert.deepEqual(marks.map(m=>m['data-glyph']),['train','bed']);
  assert.equal(marks[0].style.left,marks[1].style.left,'do not change the map coordinate');
  assert.equal(marks[0].style['--anchor-x'],'0px');
  assert.equal(marks[1].style['--anchor-x'],'42px','nearby hotel remains visible and points to its position');
  const journeys=[{routes:[{polyline:{geoJsonLinestring:{coordinates:[[20,10],[27,15],[40,30]]}}}]}];
  send({journeys});
  const live=()=>lines.filter(line=>line.options.map);
  assert.equal(live().length,2);
  assert.equal(lines[0].options.map,null,'remove the pending connector after receiving a path');
  const replaceRoute={...noteMap,stops:[{...from,glyph:'shopping-bag'},{...to,glyph:'fork-knife'}]};
  const change={replaceRoute,routeToken:'sequence-2'};
  send(change,'https://other.example');send(change,'quandeck://app',{});
  send({...change,replaceRoute:{...replaceRoute,legs:[{from:1,to:99,mode:'walking'}]}});
  send({...change,replaceRoute:{...replaceRoute,purpose:'search'}});
  assert.equal(marks.length,2);
  assert.equal(live().length,2);
  const old=lines.slice();
  send(change);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(old.every(line=>line.options.map===null));
  assert.ok(marks.slice(0,2).every(node=>node.removed));
  assert.equal(maps.length,1);
  assert.deepEqual(marks.slice(2).map(m=>m['data-glyph']),['shopping-bag','fork-knife']);
  assert.equal(marks[2].style['--anchor-x'],'0px','retired route no longer occupies space');
  send({journeys});send({journeys,routeToken:'sequence-0'});send(change);
  assert.equal(live().length,1,'only a pending connector until the new path arrives');
  send({journeys,routeToken:change.routeToken});
  assert.equal(live().length,2);
  marks[3].onclick();
  assert.equal(messages.at(-1).routeToken,change.routeToken);
  assert.equal(messages.at(-1).stop,1);
  send({replaceRoute,routeToken:'station-hotel'});
  const snapped=[[20,10.00022],[27,15],[40,30.00033]];
  send({journeys:[{routes:[{polyline:{geoJsonLinestring:{coordinates:snapped}}}]}],routeToken:'station-hotel'});
  assert.equal(live().length,4,'two stroke layers and two separate access gaps');
  assert.equal(live().filter(line=>line.options.icons?.[0].repeat==='8px').length,2);
  assert.match(document.getElementById('pending-count').textContent,/灰点线为接驳示意/);
  const snapshot=messages.filter(m=>m.drawing && m.routeToken==='station-hotel').at(-1).drawing;
  assert.equal(JSON.stringify(snapshot.journeys[0].routes[0].polyline.geoJsonLinestring.coordinates),JSON.stringify(snapped));
  const previous=live();
  send({replaceRoute,routeToken:'return'});
  assert.ok(previous.every(line=>!line.options.map));
  assert.doesNotMatch(document.getElementById('pending-count').textContent,/接驳示意/);
  // An independent list must be able to replace an itinerary in the retained
  // frame without drawing routes or falling back to long overlapping labels.
  const hotels=Array.from({length:5},(_,i)=>({label:'Stay '+i,kind:'hotel',glyph:'bed',lat:10+i*.0001,lon:20}));
  send({replaceRoute:{from:hotels[0],stops:hotels,mode:'walking',showSequence:true,legs:[]},routeToken:'hotels'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(maps.length,1);
  assert.equal(live().length,0);
  const pins=marks.filter(node=>!node.removed);
  assert.equal(pins.length,5);
  assert.equal(new Set(pins.map(pin=>pin.style['--anchor-x'])).size,5);
  assert.ok(pins.every(pin=>pin['data-glyph']==='bed'));
  pins[4].onclick();
  assert.equal(messages.at(-1).stop,4);
  assert.equal(messages.at(-1).routeToken,'hotels');
  const picks=[{label:'新港',kind:'attraction',matchNames:['New Pier'],lat:10,lon:20},
    {label:'蓝海',kind:'restaurant',glyph:'fork-knife',matchNames:[],lat:10.001,lon:20}];
  send({replaceRoute:{from:picks[0],stops:picks,mode:'transit',showSequence:true,legs:[]},routeToken:'ideas'});
  await new Promise(resolve=>setImmediate(resolve));
  const current=marks.filter(node=>!node.removed);
  assert.equal(current.length,2);
  assert.equal(live().length,0);
  assert.equal(maps.length,1);
  current[1].onclick();
  assert.equal(messages.at(-1).routeToken,'ideas');
  assert.equal(messages.at(-1).stop,1);
  send({replaceRoute,routeToken:'back-to-route'});
  assert.ok(current.every(pin=>pin.removed));
  assert.ok(pins.every(pin=>pin.removed));
  assert.equal(live().length,1);
  assert.deepEqual(requests,['/session'],'coordinates avoid unnecessary Places and thumbnail lookups');
});

test('the right-hand map includes separate receipt attractions in the camera and draws only the supplied road geometry',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),pins=[],paths=[],bounds=[],events={},queries=[];
  const attraction={label:'市立展馆',address:'合成市'};
  let firstLookup;
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},parent:{postMessage(){}},
    setTimeout,clearTimeout,AbortSignal,URLSearchParams,addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}setCenter(){}setZoom(){}fitBounds(b){bounds.push(b.points);}}}:
      {AdvancedMarkerElement:class {constructor(options){pins.push(options);}}},LatLngBounds:class {points=[];extend(p){this.points.push(p);}},
      Polyline:class {constructor(options){paths.push(options.path);}}}},
    fetch:async(url,opts)=>{
      if(url==='/session')return Response.json({key:exampleKey,noteMap:{from,stops:[from,attraction,to],mode:'driving',legs:[{from:0,to:2,mode:'driving'}]}});
      if(!String(url).includes('places:searchText'))return new Response(null,{status:404});
      firstLookup ??= {pins:pins.map(pin=>pin.title),bounds:bounds.at(-1)};
      const q=JSON.parse(opts.body).textQuery;queries.push(q);
      return Response.json({places:q==='市立展馆 合成市'?[{displayName:{text:'市立展馆'},location:{latitude:72,longitude:89}}]:[]});
    }};
  world.window=world;document.head={append(){world.readyMap();}};
  await script.runInNewContext(world);
  const road=[[20,10],[28,26],[40,30]];
  events.message({source:world.parent,origin:'quandeck://app',data:{journeys:[{routes:[{polyline:{geoJsonLinestring:{coordinates:road}}}]}]}});
  assert.deepEqual(firstLookup.pins,[from.label,to.label],'saved coordinates are visible before the first provider response');
  assert.equal(firstLookup.bounds.length,2,'the initial viewport already includes both saved places');
  assert.ok(queries.includes('市立展馆 合成市'));
  assert.deepEqual(pins.filter(p=>p.title).map(p=>p.title).sort(),[from.label,attraction.label,to.label].sort());
  assert.ok(bounds.at(-1).some(p=>p.lat===72 && p.lng===89),'the off-route attraction is visible beside the route');
  assert.ok(paths.length>0);
  for(const path of paths)assert.deepEqual(Array.from(path,p=>[p.lng,p.lat]),road);
});

test('translated attraction and route endpoint share one resolved Google marker while both stop indices stay selectable',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),pins=[],paths=[],events={},messages=[];
  const stops=[{label:'市立展馆'},{label:'馆内餐厅'},{label:'Hotel'},{label:'City Museum'}];
  const legs=[{from:2,to:3,mode:'driving'}];
  let releaseEndpoint,signalStart;
  const gate=new Promise(resolve=>{releaseEndpoint=resolve;});
  const started=new Promise(resolve=>{signalStart=resolve;});
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},parent:{postMessage:message=>messages.push(message)},
    setTimeout,clearTimeout,AbortSignal,URLSearchParams,addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}setCenter(){}setZoom(){}fitBounds(){}}}:
      {AdvancedMarkerElement:class {constructor(opts){Object.assign(this,opts);pins.push(this);}}},LatLngBounds:class {extend(){}},
      Polyline:class {constructor(opts){paths.push(opts.path);}}}},
    fetch:async(url,opts)=>{
      if(url==='/session')return Response.json({key:exampleKey,noteMap:{from:stops[0],stops,legs,mode:'driving'}});
      if(!String(url).includes('places:searchText'))return new Response(null,{status:404});
      const label=JSON.parse(opts.body).textQuery;
      const id=label==='馆内餐厅'?'restaurant':label==='Hotel'?'hotel':'museum';
      if(label==='City Museum'){signalStart();await gate;}
      return Response.json({places:[{id,displayName:{text:id==='museum'?'Regional Museum':label},location:{latitude:id==='hotel'?24:25,longitude:55}}]});
    }};
  world.window=world;document.head={append(){world.readyMap();}};
  const run=script.runInNewContext(world);
  await started;
  const send=data=>events.message({source:world.parent,origin:'quandeck://app',data});
  const coordinates=[[55,24],[55.1,24.2],[55,25]];
  send({journeys:[{routes:[{polyline:{geoJsonLinestring:{coordinates}}}]}]});
  releaseEndpoint();await run;
  const visible=pins.filter(pin=>pin.map && pin.title);
  assert.equal(visible.length,3,'the independently identified restaurant survives even at the same coordinates');
  assert.equal(document.getElementById('map')['aria-description'],'3 个地点，已绘制 1 段路线');
  const museum=visible.find(pin=>pin.title==='市立展馆');
  assert.ok(museum);
  for(const index of [0,3]){
    send({focusStop:index});assert.equal(museum.content['aria-pressed'],'true');
    museum.content.onclick();
    assert.equal(messages.at(-1).stop,index);
    assert.equal(messages.at(-1).coordinate.placeId,'museum');
  }
  for(const path of paths)assert.deepEqual(Array.from(path,p=>[p.lng,p.lat]),coordinates);
});

test('standalone place focus follows its precise Places fix unless the user moves the map',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const frame=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  for(const userMoves of [false,true]){
    const document=frameDOM(),centers=[],events={};
    let finishLookup,notifyLookup;
    const lookup=new Promise(resolve=>{notifyLookup=resolve;});
    const response=new Promise(resolve=>{finishLookup=resolve;});
    const place={label:'North Gallery',placeId:'gallery',lat:10,lon:20};
    const world={document,location:{hash:'#test',pathname:'/note'},history:{replaceState(){}},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
      addEventListener:(key,fn)=>{events[key]=fn;},parent:{postMessage(){}},
      google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class{
        addListener(){} setCenter(pos){centers.push([pos.lat,pos.lng]);} setZoom(){} getZoom(){return 15;}
      }}:{AdvancedMarkerElement:class{}}}},
      fetch:async url=>{
        if(url==='/session')return Response.json({key:exampleKey,noteMap:{from:place,mode:'walking'}});
        notifyLookup();await response;
        return Response.json({id:'gallery',displayName:{text:place.label},location:{latitude:10.002,longitude:20.001}});
      }};
    world.window=world;document.head={append(){world.readyMap();}};
    const run=frame.runInNewContext(world);
    await lookup;
    events.message({source:world.parent,origin:'quandeck://app',data:{focusStop:0,camera:'stop'}});
    assert.deepEqual(centers.at(-1),[10,20]);
    if(userMoves)document.getElementById('map').onwheel();
    finishLookup();await run;
    assert.deepEqual(centers.at(-1),userMoves?[10,20]:[10.002,20.001]);
  }
});

test('a saved pin carries the ID of a uniquely matched renamed hotel when opening its card',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const place={label:'Alder The Grove, a Private Hotel, Westport',lat:24,lon:54};
  const document=frameDOM(),pins=[],messages=[];
  const world={document,location:{hash:'#ticket',pathname:'/note'},history:{replaceState(){}},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
    addEventListener(){},parent:{postMessage:m=>messages.push(m)},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class{addListener(){}setCenter(){}setZoom(){}}}:
      {AdvancedMarkerElement:class{constructor(opts){pins.push(opts);}}}}},
    fetch:async url=>url==='/session'?Response.json({key:exampleKey,noteMap:{from:place,mode:'walking'}}):
      Response.json({places:[{id:'hotel-id',displayName:{text:'Alder The Grove Westport Hotel'},location:{latitude:24.0001,longitude:54}}]})};
  world.window=world;document.head={append(){world.readyMap();}};
  await script.runInNewContext(world);
  assert.equal(pins.length,1);
  pins[0].content.onclick();
  assert.equal(messages.at(-1).coordinate.placeId,'hotel-id');
});

test('place search publishes matches before the first photo of each place and retains places without photos', async()=>{
  const {noteMapPage,noteMapRequest}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const noteMap=noteMapRequest({from:{label:'City galleries'},mode:'walking',purpose:'search'});
  const requests=[],messages=[];
  await script.runInNewContext({
    document:frameDOM(),location:{hash:'#ticket',pathname:'/note'},history:{replaceState(){}},AbortSignal,URL,URLSearchParams,clearTimeout,
    parent:{postMessage:(reply,origin)=>{assert.equal(origin,'quandeck://app');messages.push(structuredClone(reply));}},
    async fetch(url,options){
      if(url==='/session')return Response.json({key:exampleKey,noteMap});
      requests.push(url);
      if(url.includes('/media?')){
        assert.equal(messages.length,1);
        assert.equal(new URL(url).searchParams.get('maxWidthPx'),'128');
        if(url.includes('/expired/media'))return Response.json({}, {status:404});
        return Response.json({photoUri:'https://lh3.googleusercontent.com/p/gallery'});
      }
      assert.match(options.headers['X-Goog-FieldMask'],/places\.photos/);
      const places=[['museum',['cover','second']],['park',[]],['garden',['expired']]].map(([id,photos])=>({
        id,displayName:{text:id},location:{latitude:10,longitude:20},photos:photos.map(name=>({
          name:'places/'+id+'/photos/'+name,authorAttributions:[{displayName:'Photographer'}],
        })),
      }));
      return Response.json({places});
    },
  });
  assert.equal(requests.length,3);
  assert.deepEqual(Array.from(messages[0].matches,p=>p.placeId),['museum','park','garden']);
  assert.equal(messages[0].matches[0].thumbnail,undefined);
  assert.equal(messages[1].matches[0].thumbnail.credit,'Photographer');
  const [museum,park,garden]=messages.at(-1).results;
  assert.equal(museum.thumbnail.url,'https://lh3.googleusercontent.com/p/gallery');
  assert.equal(museum.thumbnail.credit,'Photographer');
  assert.equal(park.thumbnail,undefined);
  assert.equal(garden.thumbnail,undefined);
  assert.equal(JSON.stringify(messages).includes(exampleKey),false);
});

test('place details use the restricted browser origin, reveal public photo and visit information, and do not start the map SDK', async () => {
  const {noteMapPage,noteMapRequest} = await import('./app/note-google-map.mjs');
  const script = new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const query = noteMapRequest({guide:true,from:{label:'旅馆',placeId:'hotel'},mode:'walking'});
  assert.equal(query.guide,true);
  const requests = [];
  const messages = [];
  let status = 200;
  const world = {
    document:frameDOM(), location:{hash:'#ticket',pathname:'/note'},history:{replaceState(){}},
    AbortSignal, URL, clearTimeout, parent:{postMessage:(data,origin)=>{assert.equal(origin,'quandeck://app');messages.push(data);}},
    async fetch(url,options){
      if (url === '/session') return Response.json({key:exampleKey,noteMap:query});
      assert.equal(options.credentials,'omit');
      assert.equal(options.referrerPolicy,'strict-origin');
      assert.equal(options.headers['X-Goog-Api-Key'],exampleKey);
      requests.push(new URL(url).pathname);
      if (status !== 200) return Response.json({error:{details:[{reason:'SERVICE_DISABLED'}]}},{status});
      if (url.includes('/media?')) return Response.json({photoUri:'https://lh3.googleusercontent.com/fixture'});
      assert.match(options.headers['X-Goog-FieldMask'],/formattedAddress/);
      return Response.json({
        id:'hotel',displayName:{text:'测试旅馆'},formattedAddress:'测试街 1 号',websiteUri:'https://example.org',
        editorialSummary:{text:'位于海边。'},internationalPhoneNumber:'+000000',googleMapsUri:'https://maps.google.com/',
        attributions:[{provider:'测试提供方',providerUri:'https://example.org/details'}],
        photos:[{name:'places/hotel/photos/pic',googleMapsUri:'https://maps.google.com/maps/photo',authorAttributions:[{displayName:'甲',uri:'//maps.google.com/profile/1'},
          {displayName:'乙',uri:'https://maps.google.com/profile/2'}]}],
      });
    },
  };
  await script.runInNewContext(world);
  assert.deepEqual(requests,['/v1/places/hotel','/v1/places/hotel/photos/pic/media']);
  assert.equal(messages.length,1);
  const guide = messages[0].guide;
  assert.equal(guide.title,'测试旅馆');
  assert.equal(guide.summary,'位于海边。');
  assert.equal(guide.phone,'+000000');
  assert.equal(guide.official,'https://example.org/');
  assert.equal(guide.photos[0].url,'https://lh3.googleusercontent.com/fixture');
  assert.equal(guide.photos[0].source,'https://maps.google.com/maps/photo');
  assert.equal(guide.attributions[0].url,'https://example.org/details');
  assert.deepEqual(Array.from(guide.photos[0].authors,a=>a.url),['https://maps.google.com/profile/1','https://maps.google.com/profile/2']);
  assert.ok(!JSON.stringify(guide).includes(exampleKey));
  for (const [code, message] of [[403,/未启用 Places API/], [404,/没有这个地点/], [429,/额度/]]) {
    status = code;
    await script.runInNewContext(world);
    assert.match(messages.at(-1).guideError,message);
  }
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
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}setCenter(){}setZoom(){}fitBounds(b){views.push(b);}}}:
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
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}setCenter(){}setZoom(){}fitBounds(b){views.push(b);}}}:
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

test('receipt-only venue names recover through precise geocoding and retry their route with resolved places', async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(), pins=[], paths=[], events={}, requests=[];
  const stops=['City Museum','North Pier','River Park','Unknown Site'].map(label=>({label,address:label+' Test City'}));
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},parent:{postMessage(){}},
    setTimeout,clearTimeout,AbortSignal,URLSearchParams,addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>{
      if(lib==='maps')return {Map:class{addListener(){}setCenter(){}setZoom(){}fitBounds(){}}};
      if(lib==='marker')return {AdvancedMarkerElement:class {constructor(options){pins.push(options);}}};
      if(lib==='geocoding')return {Geocoder:class{async geocode({address}){
        const i=stops.findIndex(stop=>stop.address===address);
        return {results:[{partial_match:false,place_id:'Matched'+i,types:[i===3?'locality':'point_of_interest'],
          geometry:{location:{lat:()=>10+i,lng:()=>20+i}}}]};
      }}};
    },LatLngBounds:class{extend(){}},Polyline:class{constructor(options){paths.push(options.path);}}}},
    fetch:async(url,opts)=>{
      if(url==='/session')return Response.json({key:exampleKey,noteMap:{from:stops[0],mode:'driving',stops,legs:[{from:0,to:2,mode:'driving'}]}});
      if(String(url).includes('places:searchText'))return new Response('',{status:403});
      if(String(url).includes('computeRoutes')){
        requests.push(JSON.parse(opts.body));
        return Response.json({routes:[{polyline:{geoJsonLinestring:{coordinates:[[20,10],[20.8,10.6],[22,12]]}}}]});
      }
      return new Response('',{status:404});
    }};
  document.head={append(){world.readyMap();}};world.window=world;
  await script.runInNewContext(world);
  events.message({source:world.parent,origin:'quandeck://app',data:{journeys:[{routes:[],issue:'未匹配到按名称查询的路线'}]}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(pins.map(pin=>pin.title),['City Museum','North Pier','River Park']);
  assert.deepEqual(requests.map(q=>[q.origin.placeId,q.destination.placeId,q.travelMode]),[['Matched0','Matched2','DRIVE']]);
  assert.equal(paths.length,2);
  assert.equal(JSON.stringify(paths[0]),JSON.stringify([{lat:10,lng:20},{lat:10.6,lng:20.8},{lat:12,lng:22}]));
});

test('an unresolved itinerary has a labelled sequence that real provider geometry replaces',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),lines=[],events={},messages=[];
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
    fetch:async url=>{assert.equal(url,'/session');return Response.json({key:exampleKey,noteMap:{from,to,mode:'walking',showSequence:true}});},
    parent:{postMessage:m=>messages.push(structuredClone(m))},addEventListener:(k,fn)=>{events[k]=fn;},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}fitBounds(){}getZoom(){return 8;}setZoom(){}}}
      :{AdvancedMarkerElement:class {}},LatLngBounds:class {extend(){}},
      Polyline:class {constructor(options){this.options=options;lines.push(this);}setMap(m){this.options.map=m;}}}}};
  world.window=world;document.head={append(){world.readyMap();}};
  await script.runInNewContext(world);
  const send=journeys=>events.message({data:{journeys},origin:'quandeck://app',source:world.parent});
  assert.equal(lines.length,1);
  assert.equal(lines[0].options.strokeOpacity,0);
  assert.match(document.getElementById('pending-count').textContent,/点线非导航/);
  send([{routes:[]}]);
  assert.equal(lines.length,1);
  assert.match(document.getElementById('pending-count').textContent,/仅示意/);
  const coords=[[20,10],[26,12],[34,23],[40,30]];
  const journeys=[{routes:[{polyline:{geoJsonLinestring:{coordinates:coords}}}]}];
  send(journeys);send(journeys);
  assert.equal(lines[0].options.map,null,'dotted line removed');
  assert.equal(lines.filter(line=>line.options.map).length,2,'one outlined path without double drawing');
  assert.deepEqual(structuredClone(lines.at(-1).options.path),coords.map(([lng,lat])=>({lat,lng})));
  assert.equal(document.getElementById('pending-layers').hidden,true);
});

test('scheduled map hides minor stops and never draws ground connectors, even during lookup and provider failures',async()=>{
  const {noteMapPage,noteMapRequest}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),lines=[],markers=[],events={};
  const stops=[{...from,displayLabel:'D1 · 东港',displayNumber:1},{label:'换乘站',lat:11,lon:23,hiddenStop:true},
    {...to,displayLabel:'D1 · 西湾',displayNumber:2},{label:'南机场',lat:34,lon:49,displayNumber:3}];
  const legs=[{from:0,to:1,mode:'walking'},{from:1,to:2,mode:'transit',transitMode:'BUS'},
    {from:2,to:3,mode:'transit',crossing:'flight'}];
  const noteMap=noteMapRequest({from,stops,legs,itinerary:{view:'overview',mapPage:true},atlas:true,showSequence:true,mode:'transit'});
  assert.ok(noteMap.actualRoute);
  assert.equal(noteMap.mapPage,true);
  assert.equal(noteMapRequest({...noteMap,atlas:false}).mapPage,undefined);
  assert.equal(noteMapRequest({...noteMap,actualRoute:false}).mapPage,undefined);
  const world={document,location:{hash:'#token',pathname:'/note'},history:{replaceState(){}},setTimeout,clearTimeout,AbortSignal,URLSearchParams,
    fetch:async url=>{assert.equal(url,'/session');return Response.json({key:exampleKey,noteMap})},
    parent:{postMessage(){}},addEventListener:(k,fn)=>{events[k]=fn},
    google:{maps:{importLibrary:async lib=>lib==='maps'?{Map:class {addListener(){}fitBounds(){}getZoom(){return 8}setZoom(){}}}
      :{AdvancedMarkerElement:class {constructor(m){markers.push(m)}}},LatLngBounds:class {extend(){}},
      Polyline:class {constructor(options){this.options=options;lines.push(this)}setMap(m){this.options.map=m}}}}};
  world.window=world;document.head={append(){world.readyMap()}};
  await script.runInNewContext(world);
  const send=journeys=>events.message({data:{journeys},origin:'quandeck://app',source:world.parent});
  const leg=coordinates=>({routes:[{polyline:{geoJsonLinestring:{coordinates}}}]});
  assert.equal(markers.length,3);
  assert.equal(lines.length,1);
  assert.ok(lines[0].options.geodesic);
  send([leg([[20,10],[23,11]]),{...leg([[23,11],[30,25],[40,30]]),roadReference:true},{routes:[]}]);
  assert.equal(lines.length,1);
  assert.equal(document.getElementById('pending-layers').hidden,true);
  assert.match(document.getElementById('map')['aria-description'],/缺少完整轨迹的区间有/);
  assert.doesNotMatch(document.getElementById('pending-count').textContent||'',/航班示意|段路线暂无路径/);
  assert.ok(markers.every(m=>m.content.children.length===1&&m.content.children[0].className==='photo'));
  const first=[[20,10],[20.1,10.3],[23,11]];
  send([leg(first),{routes:[]},{routes:[]}]);
  assert.equal(lines.length,3);
  assert.deepEqual(structuredClone(lines.at(-1).options.path),first.map(([lng,lat])=>({lat,lng})));
});

test('hotel maps keep precise pins under Places quota, reject a town or partial match, and show the missing selection',async()=>{
  const {noteMapPage}=await import('./app/note-google-map.mjs');
  const script=new Script(noteMapPage('test').match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
  const document=frameDOM(),pins=[],events={},requests=[],centers=[];
  const stops=[{label:'Wood Inn',lat:25,lon:65},{label:'Lake Hotel',address:'15 North St'},
    {label:'Cedar Inn',address:'20 West St'},{label:'City Inn',address:'Port'}].map(point=>({...point,kind:'hotel'}));
  const world={document,location:{hash:'#test',pathname:'/note'},history:{replaceState(){}},parent:{postMessage(){}},
    setTimeout,clearTimeout,AbortSignal,URLSearchParams,addEventListener:(key,fn)=>{events[key]=fn;},
    google:{maps:{importLibrary:async lib=>{
      if(lib==='maps')return {Map:class{addListener(){}setCenter(p){centers.push([p.lat,p.lng]);}getZoom(){return 12;}setZoom(){}fitBounds(){}}};
      if(lib==='marker')return {AdvancedMarkerElement:class{constructor(options){pins.push(options);}}};
      if(lib==='geocoding')return {Geocoder:class{async geocode({address}){
        requests.push(address);
        return {results:[{types:[/^\d/.test(address)?'street_address':'locality'],partial_match:address==='20 West St',
          geometry:{location_type:'ROOFTOP',location:{lat:()=>26,lng:()=>66}}}]};
      }}};
    },LatLngBounds:class{extend(){}}}},
    fetch:async url=>url==='/session'?Response.json({key:exampleKey,noteMap:{from:stops[0],stops,mode:'walking',showSequence:true,legs:[]}}):
      new Response(null,{status:429})};
  document.head={append(){world.readyMap();}};world.window=world;
  await script.runInNewContext(world);
  assert.deepEqual(pins.map(p=>p.title),['Wood Inn','Lake Hotel']);
  assert.equal(requests.includes('Wood Inn'),false);
  assert.equal(requests.includes('15 North St'),true);
  const select=i=>events.message({source:world.parent,origin:'quandeck://app',data:{focusStop:i,camera:'stop'}});
  select(1);
  assert.deepEqual(centers.at(-1),[26,66]);
  select(2);
  assert.match(document.getElementById('pending-count').textContent,/Cedar Inn.*待定位/);
  select(0);
  assert.deepEqual(centers.at(-1),[25,65]);
  assert.doesNotMatch(document.getElementById('pending-count').textContent,/Cedar Inn/);
});
