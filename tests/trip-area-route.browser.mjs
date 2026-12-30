// The optional live path uses only the desktop's public catalogue search and
// content-addressed image reader. No sign-in, contribution or map API key.
import {strict as assert} from 'node:assert';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installTripProvider} from './fixtures/trip-map-provider.mjs';
import {installTravelRenderer} from './fixtures/travel-renderer.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {queryPlaces} from '../desktop/app/travel-search.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {createOnlineClient} from '../desktop/app/online-client.mjs';
import {loadReferencePicture} from '../desktop/app/card-pictures.mjs';
const live=process.env.QUANDECK_TEST_LIVE_ATLAS==='1';
const publicTiles=process.env.QUANDECK_LIVE_TILES==='1';
const api=live?createOnlineClient({fetcher:async(url,init)=>{
  assert.equal(url,'https://www.t-react.com/quandeck/v1/travel/mcp');
  assert.equal(init.credentials,'omit');
  assert.ok(!init.headers.Authorization);
  assert.ok(Object.keys(JSON.parse(init.body).params.arguments).every(k=>['keys','page'].includes(k)));
  return fetch(url,init);
}}).travelCatalog():fixtureCatalog;
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT;
const key='quandeck.personal-knowledge.v1';
const shape=readTravelReceipt({answer:'可以先选城市，再安排到访时间。',area:'日本',
  places:[['p1','旅程起点','日本·关西','交通','选择起点','','旅程起点']]});
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1400,height:930},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(15000);
  const errors=[],queries=[],media=new Map();
  page.on('pageerror',error=>errors.push(error.message));
  const shot=async name=>{if(output)await page.screenshot({path:output+'/route-'+(publicTiles?'public-':live?'cloud-':'fixture-')+name+'.png',animations:'disabled'})};
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.studio?.kind==='travel'),key);
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog',{name:'旅行条件',exact:true});
  const where=dialog.locator('.qds-where');
  const box=where.getByRole('combobox',{name:'目的地',exact:true});
  const pictures=locator=>locator.locator('[data-photo-provider="atlas"] img[data-ready]');
  const atlas=page.locator('#qds-article .qds-atlas');
  const ready=async (root,count)=>{
    await pictures(root).nth(count-1).waitFor();
    const widths=await pictures(root).evaluateAll(imgs=>imgs.map(i=>i.naturalWidth));
    assert.ok(widths.length>=count&&widths.every(n=>n>=150));
  };
  try{
    await page.route('**/*',r=>{
      const host=new URL(r.request().url()).origin;
      return host===origin||publicTiles&&host==='https://tile.openstreetmap.org'?r.continue():r.abort();
    });
    if(!publicTiles)await installTripProvider(page,origin,[]);
    await page.exposeFunction('searchTrip',async input=>{
      const answer=await queryPlaces(api,input,AbortSignal.timeout(9000));
      queries.push([input.question,answer.rows.length]);
      return answer;
    });
    await page.exposeFunction('pictureTrip',async url=>{
      if(!/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[a-f0-9]{64}\.(?:jpg|png|webp)$/.test(url))return '';
      if(!live)return 'data:image/jpeg;base64,'+(await readFile(new URL('../ui/workbench/map/landmarks/kiyomizu.jpg',import.meta.url))).toString('base64');
      const data=await loadReferencePicture(url,AbortSignal.timeout(10000));
      const bytes=Buffer.from(data.split(',')[1],'base64');
      assert.equal(createHash('sha256').update(bytes).digest('hex'),url.split('/').pop().split('.')[0]);
      media.set(url,bytes.length);
      return data;
    });
    await installTravelRenderer(page,key,shape,{publicTiles});
    await openWorkspace(page,origin);
    const start=page.getByLabel('写下想法',{exact:true});
    await start.fill('我想去日本');await start.press('Enter');
    await page.getByText('可以先选城市，再安排到访时间。',{exact:false}).first().waitFor();
    await button(page.locator('#qds-article'),'想去 · 旅程起点').first().click();
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.favorites?.length===1,key);
    await button(page,'旅行工具').first().click();
    await page.getByText('调整旅行条件',{exact:true}).last().click();
    await dialog.locator('.qds-trip-row').filter({hasText:'目的地'}).click();
    await ready(where,1);
    await shot('01-japan');
    async function checkZoom(scope,expected){
      if(publicTiles){
        const tiles=scope.locator('.leaflet-tile-loaded');
        await tiles.first().waitFor();
        await page.waitForFunction(({scope,expected})=>{
          const root=document.querySelector(scope);
          const tiles=root?.querySelectorAll('.leaflet-tile-loaded');
          return tiles?.length>0&&[...tiles].some(i=>Number(new URL(i.src).pathname.split('/')[1])===expected);
        },{scope:'.qds-destination-preview',expected});
      }else{
        const frame=scope.frameLocator('iframe[data-note-map-frame]');
        await frame.locator('#map .pin').first().waitFor();
        await page.waitForFunction(expected=>{
          const view=document.querySelector('.qds-destination-preview iframe[data-note-map-frame]')?.contentWindow;
          return view?.testMap?.zoom===expected;
        },expected);
      }
    }
    await button(where,'预览地图').click();
    await checkZoom(where,4);
    await shot('01-country');
    await button(where,'收起预览').click();
    await where.locator('.qds-where-name').first().click();
    async function choose(query,label,keyboard=false){
      const t=Date.now();
      await box.fill(query);
      const options=where.getByRole('listbox');
      const row=options.getByRole('option').filter({has:page.locator('strong').filter({hasText:new RegExp('^'+label+'$')})}).first();
      await ready(row,1);
      if(label==='京都'){await ready(options,3);await shot('02-kyoto')}
      if(keyboard)await box.press('Enter');else await row.click();
      await button(where,'添加地点').waitFor();
      console.log('selected',query,label,'decoded & selected in',Date.now()-t,'ms');
    }
    await choose('大阪','大阪',true);
    await button(where,'添加地点').click();await choose('京都市','京都');
    await button(where,'添加地点').click();await choose('清水寺','清水寺');
    await button(where,'添加地点').click();await choose('大阪','大阪');
    await where.getByLabel('大阪 的停靠方式').last().selectOption('return');
    await where.getByLabel('清水寺 的停靠方式').selectOption('visit');
    await where.getByRole('switch',{name:'自驾旅行'}).click();
    await ready(where,4);
    await button(where,'预览路线').click();
    const preview=where.locator('.qds-destination-preview');
    const stages=preview.locator('.qdr-stage');
    await stages.nth(3).waitFor();
    await stages.locator('img[data-ready]').nth(3).waitFor();
    async function verifyDiagram(){
      const clear=await stages.evaluateAll(elements=>{
        const boxes=elements.map(el=>el.getBoundingClientRect());
        const plot=elements[0].closest('.qdr-plot');
        const pad=plot.getBoundingClientRect();
        const nodes=[...plot.querySelectorAll('.qdr-route-node,.qdr-atlas-caption,.qdr-credit')].map(el=>el.getBoundingClientRect());
        if(boxes.some(a=>nodes.some(b=>a.right>b.left&&a.left<b.right&&a.bottom>b.top&&a.top<b.bottom)))return false;
        return boxes.every((a,i)=>a.top>=pad.top&&a.bottom<=pad.bottom&&a.left>=pad.left&&a.right<=pad.right&&
          boxes.every((b,k)=>i===k||a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom));
      });
      assert.ok(clear,'route labels collide or extend beyond drawing');
    }
    await verifyDiagram();
    const href=await preview.getByRole('link',{name:'全程导航'}).getAttribute('href');
    const params=new URL(href).searchParams;
    assert.equal(params.get('travelmode'),'driving');
    assert.equal(params.get('origin'),params.get('destination'));
    assert.equal(params.get('waypoints').split('|').length,2);
    assert.ok(params.get('waypoints').startsWith('京都'));
    await preview.scrollIntoViewIfNeeded();await shot('03-diagram');
    await stages.nth(2).click();
    const selector=preview.getByRole('combobox',{name:'地图地点'});
    await selector.waitFor();
    assert.equal(await selector.evaluate(el=>el.selectedIndex),2);
    await checkZoom(preview,15);
    if(publicTiles){
      const map=preview.locator('.qd-public-trip');
      await map.locator('.leaflet-tile-loaded').first().waitFor();
      assert.equal(await map.locator('.qr-map-marker').count(),3);
      assert.ok(await map.locator('.leaflet-tile-loaded').first().evaluate(i=>i.naturalWidth>0));
      assert.match(await map.innerText(),/OpenStreetMap/);
      await shot('04-focus');
      await button(preview,'全览').click();
      await page.waitForFunction(()=>[...document.querySelectorAll('.qds-destination-preview .leaflet-tile')].every(i=>i.complete));
      await shot('04-full');
      assert.ok(await map.locator('.leaflet-tile-loaded').evaluateAll(tiles=>tiles.some(t=>Number(new URL(t.src).pathname.split('/')[1])<13)));
    }else await shot('04-focus');
    assert.equal((await read()).studio.trip?.where,undefined);
    await button(where,'收起预览').click();
    await button(dialog,'保存条件').click();await dialog.waitFor({state:'hidden'});
    const note=await read(),stops=note.studio.trip.where.stops;
    assert.deepEqual(stops.map(p=>p.label),['大阪','京都','清水寺','大阪']);
    assert.equal(stops[0].lat,undefined);assert.equal(stops[1].lat,undefined);
    assert.equal(stops[3].role,'return');
    assert.ok(stops[2].openSource&&stops[2].lat&&stops[2].lon);
    assert.ok(stops.every(p=>p.catalogPhoto?.credit&&p.catalogPhoto.license));
    assert.doesNotMatch(JSON.stringify(stops),/data:image|thumbnail|googleusercontent/);
    assert.equal(note.projectTripPlan,undefined);
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    await button(atlas,'自驾路线').click();
    assert.equal(await atlas.getByRole('link',{name:'全程导航'}).getAttribute('href'),href);
    if(publicTiles){
      const map=atlas.locator('.qd-public-trip');
      await map.locator('.leaflet-tile-loaded').first().waitFor();
      assert.equal(await map.locator('.qr-map-marker').count(),3);
      await page.waitForFunction(()=>[...document.querySelectorAll('#qds-article .leaflet-tile')].every(i=>i.complete));
      async function checkLabels(){
        await page.waitForFunction(()=>{
          const area=document.querySelector('#qds-article .qds-atlas');
          const rects=selector=>Array.from(area.querySelectorAll(selector),el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
          const cards=rects('.qr-map-marker:not([hidden]) > span');
          const controls=rects('.qr-map-zoom, .qds-position, .qds-map-head, .qds-map-card, .qds-map-find');
          const icons=rects('.qr-map-marker:not([hidden]) > span svg[data-place-icon]');
          return cards.length===3&&icons.length===cards.length&&icons.every(r=>r.width>=14&&r.height>=14)&&
            controls.length>=4&&cards.every(r=>controls.every(c=>
            r.right<=c.left||r.left>=c.right||r.bottom<=c.top||r.top>=c.bottom));
        });
      }
      await checkLabels();await shot('04-main');
      await page.setViewportSize({width:930,height:752});
      await button(atlas,'查看全部站点').click();
      await checkLabels();
      const covered=await atlas.evaluate(el=>{
        const box=el.getBoundingClientRect();
        return [...document.querySelectorAll('.qd-toasts:not(.is-project-space) .qd-toast')].some(n=>n.getBoundingClientRect().right>box.left);
      });
      assert.equal(covered,false,'a saved-conditions notice must not cover the route in split view');
      await shot('04-controls');
      await page.setViewportSize({width:1400,height:930});
      await button(atlas,'查看全部站点').click();
      await checkLabels();
    }
    await button(atlas,'路线图 · 4 站').click();
    await atlas.locator('.qdr-stage').nth(2).click();
    await button(atlas,'想去 · 清水寺').first().click();
    await button(atlas,'取消想去 · 清水寺').first().waitFor();
    const initialKey=(await read()).studio.trip.where.stops[2].placeKey;
    await button(atlas,'取消想去 · 清水寺').first().click();
    await button(atlas,'想去 · 清水寺').first().waitFor();
    const kept=(await read()).studio.trip.where.stops[2];
    assert.equal(kept.placeKey,undefined);
    assert.equal(kept.catalogPhoto.url,stops[2].catalogPhoto.url);
    assert.equal(kept.role,'visit');
    await button(atlas,'想去 · 清水寺').first().click();
    await button(atlas,'取消想去 · 清水寺').first().waitFor();
    const saved=(await read()).studio.userPlaces.find(p=>p.name==='清水寺');
    assert.notEqual(saved.key,initialKey);
    assert.equal(saved.profile.photos[0].url,stops[2].catalogPhoto.url);
    assert.equal(saved.point.openSource,stops[2].openSource);
    const linked=(await read()).studio.trip.where.stops;
    assert.equal(linked[2].placeKey,saved.key);
    assert.equal(linked[2].role,'visit');
    await button(atlas,'地点列表').click();
    await atlas.locator('.qds-browse .qds-result-thumb img[data-ready]').nth(3).waitFor();
    await shot('05-list');
    await button(atlas,'收起').first().click();
    await button(atlas,'调整路线').click();
    await ready(where,4);
    await page.setViewportSize({width:540,height:740});
    await button(where,'预览路线').click();await preview.scrollIntoViewIfNeeded();
    assert.ok(await where.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await verifyDiagram();await shot('06-narrow');await button(dialog,'返回').click();
    await page.setViewportSize({width:1400,height:930});
    assert.deepEqual((await read()).studio.trip.where.stops,linked);
    assert.equal((await read()).projectTripPlan,undefined);
    // A preference cannot allocate time by itself. Only this action may
    // create an item. Use a precise hit and test that editing it later
    // refreshes its visit while leaving the other three preferences alone.
    const selected=atlas.locator('.qds-map-card');
    if(!await selected.getByText('清水寺',{exact:true}).count()){
      await button(atlas,'路线图 · 4 站').click();
      await atlas.locator('.qdr-stage').nth(2).click();
    }
    await button(selected,'安排到日程').click();
    const editor=page.getByRole('dialog',{name:'安排到哪天'});
    await editor.waitFor();
    await editor.locator('.qds-picked-stop .qds-result-thumb[data-symbol=temple] img[data-ready]').waitFor();
    await shot('07-arrange');
    await button(editor,'加入行程').click();
    await editor.waitFor({state:'hidden'});
    const scheduled=await read(),first=scheduled.projectTripPlan.days[0].items[0];
    assert.equal(first.journey.placeKey,saved.key);
    assert.equal(first.map.from.openSource,stops[2].openSource);
    assert.equal(first.images[0].url,saved.profile.photos[0].url);
    await page.getByRole('tab',{name:'日历',exact:true}).click();
    await page.locator('#qds-article').getByText('清水寺',{exact:false}).first().waitFor();
    await page.locator('.qds-block .qds-result-thumb[data-symbol=temple] img[data-ready]').waitFor();
    await shot('08-calendar');
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    await button(atlas,'自驾路线').click();
    await button(atlas,'路线图 · 4 站').click();
    await atlas.locator('.qdr-stage').nth(2).click();
    await button(selected,'调整当天安排').waitFor();
    await button(selected,'补资料').click();
    const supplement=page.getByRole('dialog',{name:'补充「清水寺」'});
    await button(supplement,'补资料').click();
    await supplement.getByText('手填地址或坐标').click();
    await supplement.getByLabel('地点坐标').fill('34.99494, 135.78505');
    await button(supplement,'保存补充').click();
    await supplement.waitFor({state:'hidden'});
    const updated=await read(),visit=updated.projectTripPlan.days[0].items[0];
    assert.ok(visit.map.from.personalPin);
    assert.equal(visit.map.from.lat,34.99494);
    assert.deepEqual(visit.visitTime,first.visitTime);
    assert.equal(visit.id,first.id);
    assert.equal(updated.studio.trip.where.stops[2].lon,135.78505);
    assert.equal(updated.studio.trip.where.stops[2].openSource,undefined);
    assert.deepEqual(updated.studio.trip.where.stops.filter((_,i)=>i!==2),linked.filter((_,i)=>i!==2));
    await shot('09-updated');
    await button(atlas,'建地点').click();
    const capture=atlas.getByRole('form',{name:'地点资料'});
    const picker=capture.getByRole('combobox',{name:'地点名称'});
    await picker.fill('大阪城');
    const castle=capture.getByRole('option').filter({hasText:'大阪城'}).first();
    await ready(castle,1);
    await castle.click();
    await capture.locator('[data-origin=catalog] img[data-ready]').waitFor();
    await shot('10-create');
    await button(capture,'存到想去').click();
    await capture.waitFor({state:'hidden'});
    const after=await read(),castlePlace=after.studio.userPlaces.find(p=>p.name==='大阪城');
    assert.ok(castlePlace?.point.openSource);
    assert.equal(castlePlace.point.personalPin,undefined);
    assert.ok(castlePlace.profile.photos[0]?.license);
    assert.equal(after.projectTripPlan.days[0].items.length,1);
    console.log('PASS timed visit, calendar, edited pin, independent stops, cloud capture.');
    assert.deepEqual(errors,[]);
    console.log('PASS legacy cover, area alias vs venue, repeat, diagram → map, full ordered directions, favourite, reopen, cancel. source',live?'online':'fixture','verified downloads',media.size);
  }catch(error){
    await shot('error').catch(()=>{});
    console.error('options',await where.locator('li[role=option]').evaluateAll(list=>list.map(el=>[el.querySelector('strong')?.textContent,el.querySelector('.qr-place-visual')?.dataset?.photoProvider,el.querySelector('img')?.naturalWidth])));
    console.error('UI',(await page.locator('body').innerText().catch(()=>'')).slice(-450),errors.slice(-4),queries.slice(-9),media.size);
    throw error;
  }
});
