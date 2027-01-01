import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {installTripProvider} from './fixtures/trip-map-provider.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

// Use the real frame and its marker code with a deterministic projection.
// Nothing in this test needs a map key, external tiles or a signed-in user.
const base=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4461',out=process.env.QUANDECK_UI_OUTPUT;
const symbols=JSON.parse(await readFile(new URL('../desktop/app/travel-symbols.json',import.meta.url),'utf8'));
const labels={
  'fork-knife':'花园食堂',coffee:'河畔咖啡',bar:'星光酒吧',bed:'北山旅馆','shopping-bag':'中央市场',
  onsen:'泉水汤屋',landmark:'美术馆',temple:'观音寺',shrine:'稻荷神社',park:'河滨公园',
  mountain:'青山步道',coast:'白沙海岸',camera:'观景台',star:'手作体验',flag:'日本',
  airplane:'国际机场',train:'中央车站',bus:'巴士总站',ferry:'东侧码头','map-pin':'南门集合',
};
const tiers={'fork-knife':2,bed:3,park:0};
assert.deepEqual(Object.keys(labels).sort(),Object.keys(symbols).sort());
const checks=[];
for(const [width,height,columns] of [[1380,940,5],[450,1040,3]]){
  await withIsolatedPage({viewport:{width,height},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
    const errors=[];
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.abort());
    await page.route(base+'/',r=>r.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="zh"><style>body{margin:0}iframe{display:block;border:0;width:100vw;height:100vh}</style><iframe title="测试地点"></iframe>'}));
    const {sessions,calls}=await installTripProvider(page,base,[]);
    const stops=Object.entries(labels).map(([glyph,label],i)=>({
      label,glyph,lat:35.28-Math.floor(i/columns)*.053,lon:135.58+i%columns*(columns===5 ? .088 : .055),priceTier:tiers[glyph],
    }));
    await page.goto(base);
    await page.evaluate(async stops=>{
      window.events=[];
      window.addEventListener('message',e=>{
        if(e.origin===location.origin&&Number.isInteger(e.data.stop))window.events.push(e.data);
      });
      document.querySelector('iframe').src=await window.mapFrame({mode:'walking',atlas:true,showSequence:true,from:stops[0],stops,legs:[]});
    },stops);
    const frame=page.frameLocator('iframe');
    await frame.locator('.pin[data-atlas]').nth(stops.length-1).waitFor();
    const shot=async name=>{if(out)await page.screenshot({path:out+'/icons-'+width+'-'+name+'.png',animations:'disabled'})};
    const captions=()=>frame.locator('.pin[data-atlas]').evaluateAll(pins=>{
      const controls=Array.from(document.querySelectorAll('#map-controls button'),b=>b.getBoundingClientRect());
      return pins.map(pin=>{
        const name=pin.querySelector('.name'),r=name.getBoundingClientRect();
        const overlap=controls.some(q=>r.left<q.right&&r.right>q.left&&r.top<q.bottom&&r.bottom>q.top);
        return {label:name.innerText,x:r.left,y:r.top,overlap,clipped:name.scrollWidth>name.clientWidth,
          visible:r.width>0&&r.height>0&&name.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
      });
    });
    const verify=async()=>{
      const rows=await captions();
      assert.equal(rows.length,stops.length);
      for(const row of rows)assert.ok(row.visible&&!row.overlap&&!row.clipped,JSON.stringify({width,...row}));
      return rows;
    };
    await verify();
    for(const [i,{label,glyph,lat,lon,priceTier}] of stops.entries()){
      const pin=frame.locator('.pin[data-atlas][data-glyph="'+glyph+'"]');
      await pin.hover();
      const geometry=await pin.evaluate(el=>{
        const r=el.getBoundingClientRect(),p=el.querySelector('svg path');
        return {x:r.left,y:r.top,w:r.width,h:r.height,title:el.getAttribute('aria-label'),path:p.getAttribute('d'),
          length:p.getTotalLength(),price:el.querySelector('.price')?.textContent};
      });
      const {x,y,w,h}=geometry;
      assert.equal(geometry.title,label);
      assert.equal(geometry.path,symbols[glyph]);
      assert.ok(geometry.length>8&&w>=30&&h>=30&&x>=0&&y>=0&&x+w<=width&&y+h<=height,label);
      assert.equal(geometry.price,priceTier===0?'免费':priceTier?'¥'.repeat(priceTier):undefined);
      const methods=['click','Enter','Space'];
      for(const method of methods){
        const before=await page.evaluate(()=>window.events.length);
        if(method==='click')await pin.click();
        else {await pin.focus();await pin.press(method)}
        await page.waitForFunction(({i,before})=>window.events.length>before&&window.events.at(-1)?.stop===i,{i,before});
        const event=await page.evaluate(()=>window.events.at(-1));
        assert.equal(event.coordinate.lat,lat);assert.equal(event.coordinate.lon,lon);
        assert.equal(await frame.locator('.pin[aria-pressed=true]').count(),1);
        assert.equal(await pin.getAttribute('aria-pressed'),'true');
      }
      if(glyph==='temple')await shot('temple');
      const caption=(await verify()).find(row=>row.label===label);
      assert.ok(caption);
      checks.push({width,glyph,label,caption,methods,...geometry});
    }
    await shot('end');
    // A newly opened card covers the first label. Only its caption moves.
    const marker=frame.locator('[data-glyph="fork-knife"]');
    const initial=await marker.boundingBox();
    const label=marker.locator('.name');
    const before=await label.boundingBox();
    const send=controlBoxes=>page.evaluate(boxes=>document.querySelector('iframe').contentWindow.postMessage({controlBoxes:boxes},location.origin),controlBoxes);
    await send([[before.x,before.y,before.x+before.width,before.y+before.height]]);
    await page.waitForFunction(box=>{
      const name=document.querySelector('iframe').contentDocument.querySelector('[data-glyph="fork-knife"] .name');
      const r=name.getBoundingClientRect();
      return r.width>0&&(r.bottom<=box.y||r.top>=box.y+box.height||r.right<=box.x||r.left>=box.x+box.width);
    },before);
    assert.ok(await label.isVisible());assert.deepEqual(await marker.boundingBox(),initial);
    await send([]);
    await page.waitForFunction(box=>{
      const name=document.querySelector('iframe').contentDocument.querySelector('[data-glyph="fork-knife"] .name');
      const r=name.getBoundingClientRect();return Math.abs(r.x-box.x)<1&&Math.abs(r.y-box.y)<1;
    },before);
    assert.equal(await page.evaluate(()=>window.events.length),stops.length*3);
    assert.equal(calls.length,0);assert.equal(sessions.size,1);assert.deepEqual(errors,[]);
    console.log('PASS',width,stops.length,'symbols, prices, no control overlaps, resized panel, click, Enter, Space and exact coordinates');
  });
}
if(out)await writeFile(out+'/icon-checks.json',JSON.stringify(checks,null,2));

// An ordered route and a one-stop note must keep their category artwork
// even when they don't use the exploration price/cluster layout.
await withIsolatedPage({viewport:{width:900,height:650},locale:'zh-CN',reducedMotion:'no-preference'},async page=>{
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.abort());
  await page.route(base+'/',r=>r.fulfill({contentType:'text/html',body:
    '<!doctype html><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe title="地图"></iframe>'}));
  const {calls}=await installTripProvider(page,base,[]);
  await page.goto(base);
  const stops=[{label:'河滨公园',glyph:'park',lat:34.91,lon:135.66},
    {label:'中央车站',glyph:'train',lat:34.96,lon:135.68},{label:'北山旅馆',glyph:'bed',lat:35,lon:135.71}];
  for(const points of [stops,[stops[1]],[{...stops[2],glyph:'constructor'}]]){
    await page.evaluate(async points=>{
      const frame=document.querySelector('iframe');
      const src=await window.mapFrame({mode:'walking',showSequence:true,from:points[0],stops:points,legs:[]});
      await new Promise(resolve=>{frame.onload=resolve;frame.src=src});
    },points);
    const pins=page.frameLocator('iframe').locator('.pin');
    await pins.nth(points.length-1).waitFor();
    assert.equal(await pins.count(),points.length);
    for(const [i,p] of points.entries()){
      const glyph=p.glyph==='constructor'?'map-pin':p.glyph;
      assert.equal(await pins.nth(i).locator('svg[data-place-icon="'+glyph+'"] path').getAttribute('d'),symbols[glyph]);
      assert.equal(await pins.nth(i).locator('.stop-number').allTextContents().then(a=>a.join('')),points.length>1?String(i+1):'');
    }
  }
  assert.equal(calls.length,0);
  assert.deepEqual(errors,[]);
  await page.evaluate(async points=>{
    const frame=document.querySelector('iframe');
    const src=await window.mapFrame({mode:'walking',showSequence:true,actualRoute:true,atlas:true,mapPage:true,from:points[0],stops:points,legs:[]});
    await new Promise(resolve=>{frame.onload=resolve;frame.src=src});
  },stops);
  const frame=page.frameLocator('iframe');
  await frame.locator('.pin').first().waitFor();
  assert.equal(await frame.locator('.pin .stop-number,.pin .name,.pin[data-count]:not([data-count=""]),#pending-layers:visible').count(),0);
  assert.equal(await frame.locator('.pin svg').count(),stops.length);
  const map=frame.locator('#map');
  const zoom=await map.evaluate(()=>window.testMap.getZoom());
  const steps=async(button,n)=>{
    await map.evaluate(()=>{window.testMap.frames=[]});
    for(let i=0;i<n;i++)await frame.locator('#map-'+button).click();
    await page.waitForTimeout(520);
    return map.evaluate(()=>window.testMap.frames);
  };
  const up=await steps('plus',2);
  assert.ok(new Set(up).size>3&&Math.abs(up.at(-1)-zoom-2)<.001,'consecutive clicks retarget the moving camera');
  const down=await steps('minus',1);
  assert.ok(new Set(down).size>3&&Math.abs(down.at(-1)-zoom-1)<.001);
  const drag=async(direction,native=false)=>map.evaluate(async (_,[direction,native])=>{
    const m=window.testMap;
    const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const shift=px=>m.setCenter({...m.center,lng:m.center.lng+direction*px*360/(256*2**m.zoom)});
    m.glides=[];
    m.fire('dragstart');
    for(let i=0;i<4;i++){await tick();shift(10);m.fire('drag')}
    m.fire('dragend');
    if(native)shift(5);
    await tick();await tick();
    return m.glides;
  },[direction,native]);
  for(const direction of [-1,1]){
    const glides=await drag(direction);
    assert.equal(glides.length,1);
    assert.ok(glides[0][0]*direction>4&&glides[0][0]*direction<=105&&glides[0][1]===0);
  }
  assert.deepEqual(await drag(1,true),[],'native momentum must not be doubled');
  await page.evaluate(()=>document.querySelector('iframe').contentWindow.postMessage({reduceMotion:true},location.origin));
  const reduced=await steps('minus',1);
  assert.equal(reduced.length,1);
  assert.ok(Math.abs(reduced[0]-zoom)<.001);
  assert.deepEqual(await drag(1),[]);
  console.log('PASS Google itinerary frame',up.length,down.length,'zoom steps, both drags, native inertia and reduced motion');
  assert.deepEqual(errors,[]);
  // On a round trip, a first click on a compressed group fits all the
  // land stops. It must neither skip straight to one station nor open a page.
  const replace=(routeToken,replaceRoute)=>page.evaluate(data=>{
    document.querySelector('iframe').contentWindow.postMessage(data,location.origin);
  },{routeToken,replaceRoute});
  const air={label:'南港机场',glyph:'airplane',lat:22.3,lon:113.9};
  const trip=[air,{label:'海岛机场',glyph:'airplane',lat:34.43,lon:135.24},stops[1],
    {label:'山间城市',glyph:'train',lat:36.56,lon:136.67},air];
  const legs=trip.slice(1).map((_,i)=>({from:i,to:i+1,mode:'transit',...((i===0||i===3)&&{crossing:'flight'})}));
  await replace('trip',{showSequence:true,atlas:true,mode:'transit',itinerary:{mapPage:true,view:'overview'},from:air,stops:trip,legs});
  const cluster=frame.locator('.pin[title*="点按放大"]:visible');
  await cluster.first().waitFor();
  assert.ok((await frame.locator('.pin[title="南港机场"]').getAttribute('aria-label')).includes('1、5'));
  const before=await map.evaluate(()=>window.testMap.zoom);
  await cluster.first().click();
  await page.waitForTimeout(570);
  assert.equal(await frame.locator('.pin:visible').count(),3);
  assert.equal(await frame.locator('.pin[title="南港机场"]:visible').count(),0);
  assert.ok(await map.evaluate(()=>window.testMap.zoom)>before+.5);
  assert.equal(await frame.locator('.pin .name,.pin .stop-number,.pin[data-count]').count(),0);
  await frame.locator('#map-fit').click();
  await page.waitForTimeout(550);
  assert.ok(Math.abs(await map.evaluate(()=>window.testMap.zoom)-before)<.01);
  await cluster.first().waitFor();
  await frame.locator('#map-plus').click();
  await replace('places',{showSequence:true,atlas:true,mode:'transit',from:stops[0],stops,legs:[]});
  await frame.locator('.pin .name').first().waitFor({state:'attached'});
  const idle=await map.evaluate(()=>window.testMap.frames.length);
  await page.waitForTimeout(450);
  assert.equal(await map.evaluate(()=>window.testMap.frames.length),idle);
  assert.notEqual(await map.evaluate(()=>window.testMap.get('isFractionalZoomEnabled')),true);
  assert.deepEqual(errors,[]);
  console.log('PASS Google ordered stops, icon-only itinerary, ground zoom, fit, camera cleanup and regular places');
});
