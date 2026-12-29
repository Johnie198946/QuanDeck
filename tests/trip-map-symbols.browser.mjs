import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {installTripProvider} from './fixtures/trip-map-provider.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

// Use the real frame and its marker code with a deterministic projection.
// Nothing in this test needs a map key, external tiles or a signed-in user.
const base='http://127.0.0.1:4461',out=process.env.QUANDECK_UI_OUTPUT;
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
await withIsolatedPage({viewport:{width:900,height:650},locale:'zh-CN'},async page=>{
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
  console.log('PASS Google ordered stops, number badges, single place and safe fallback.');
});
