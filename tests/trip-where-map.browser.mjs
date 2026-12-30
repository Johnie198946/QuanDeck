import {installTravelRenderer} from './fixtures/travel-renderer.mjs';
import {strict as assert} from 'node:assert';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installTripProvider} from './fixtures/trip-map-provider.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT;
const key='quandeck.personal-knowledge.v1';
const rows=[
  ['京都庭园','公园',35.02,135.751,'park'],['岚山温泉','温泉',35.01,135.662,'spa'],
  ['山水寿司','日料餐厅',35.0202,135.7512,'sushi_restaurant'],['东山神社','景点',35.012,135.785,'shinto_shrine'],
  ['白川旅馆','住宿',35.05,135.772,'hotel'],['南岸咖啡','咖啡店',34.974,135.742,'cafe'],
  ['京都中央站','火车站',34.991,135.755,'train_station'],['京都美术馆','美术馆',35.06,135.716,'art_gallery'],
  ['京华市场','市场',35.001,135.72,'market'],['滨水步道','徒步',34.994,135.69,'hiking_area'],
];
const points=[...rows,['大阪','城市',34.69,135.50,'locality'],['京都','城市',35.01,135.76,'locality'],
  ['北山茶屋','咖啡馆',35.021,135.752,'cafe','茶屋'],['远山茶屋','咖啡馆',35.14,135.85,'cafe','茶屋']]
  .map(([name,,latitude,longitude,primaryType,term],i)=>({id:'fixture-place-'+i,term,displayName:{text:name},primaryType,
    location:{latitude,longitude},formattedAddress:i===10?'大阪府，日本':'京都府，日本',...primaryType==='cafe'&&{priceLevel:'PRICE_LEVEL_MODERATE',rating:4.4,userRatingCount:167}}));
const shape=readTravelReceipt({answer:'试试京都的庭园和美食。',area:'日本',
  places:rows.map(([name,kind],i)=>['p'+i,name,'日本·京都',kind,'到访'+name,'',name])});
await withIsolatedPage({viewport:{width:1440,height:928},locale:'zh-CN'},async page=>{
  page.setDefaultTimeout(9500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const shot=async name=>{if(output)await page.screenshot({path:output+'/where-map-'+name+'.png',animations:'disabled'})};
  const right=page.locator('#qds-article');
  const button=(root,name)=>root.getByRole('button',{name,exact:true});
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.studio?.kind==='travel'),key);
  const dialog=page.getByRole('dialog',{name:'旅行条件',exact:true});
  async function settings(){
    await button(page,'旅行工具').first().click();
    await page.getByText('调整旅行条件',{exact:true}).last().click();
    await dialog.locator('.qds-trip-row').filter({hasText:'目的地'}).click();
  }
  try{
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    // Only numeric rectangles should be sent to the map frame, including
    // after it is reused or the parent list expands without resizing it.
    await page.addInitScript(()=>{
      if(window===window.top)return;
      window.seenBoxes=[];
      addEventListener('message',event=>{
        if(event.source===window.parent&&Array.isArray(event.data?.controlBoxes))window.seenBoxes.push(event.data.controlBoxes);
      });
    });
    const {calls,sessions}=await installTripProvider(page,origin,points);
    await installTravelRenderer(page,key,shape);
    await page.goto(origin,{timeout:60000});
    const start=page.getByLabel('写下想法',{exact:true});
    // Wait for the entrance transition before sending the initial request.
    await start.waitFor();
    await page.waitForFunction(()=>!document.getAnimations().some(a=>
      a.playState==='running'&&a.effect?.getTiming().iterations!==Infinity));
    await start.fill('我想去日本');await start.press('Enter');
    await button(right,'想去 · 京都庭园').first().click();
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.favorites?.length===1,key);
    await settings();
    const box=dialog.getByRole('combobox',{name:'目的地',exact:true});
    await shot('01-legacy');
    await dialog.locator('.qds-where-name').first().click();
    await box.fill('');await box.pressSequentially('大阪');
    assert.equal(await box.inputValue(),'大阪');
    const osaka=dialog.getByRole('option').filter({hasText:'大阪府'});
    await osaka.first().waitFor();await shot('02-suggest');await box.press('Enter');
    await button(dialog,'添加地点').click();
    await box.fill('京都');await dialog.getByRole('option').filter({hasText:'京都府'}).first().click();
    const role=dialog.getByLabel('京都 的停靠方式');
    for(const value of ['depart','transit','return','stay','visit']){
      await role.selectOption(value);
      assert.equal(await dialog.getByLabel('京都 的停留天数').count(),value==='stay'?1:0);
    }
    await dialog.getByLabel('大阪 的停留天数').fill('2');
    await dialog.getByRole('switch',{name:'自驾旅行'}).click();
    await button(dialog,'调整顺序 · 京都').press('ArrowUp');
    assert.equal(await dialog.locator('.qds-where-name b').first().innerText(),'京都');
    await button(dialog,'调整顺序 · 京都').press('ArrowDown');
    await shot('03-where');
    await button(dialog,'保存条件').click();
    await dialog.waitFor({state:'hidden'});
    const where=(await read()).studio.trip.where;
    assert.deepEqual(where.stops.map(p=>[p.label,p.role,p.days,p.placeId]),[
      ['大阪','stay',2,'fixture-place-10'],['京都','visit',undefined,'fixture-place-11']]);
    assert.equal(where.roadTrip,true);
    assert.doesNotMatch(JSON.stringify(where),/thumbnail|googleusercontent/);
    await settings();
    assert.equal(await role.inputValue(),'visit');
    await button(dialog,'移除目的地 · 京都').click();
    await button(dialog,'返回').click();
    assert.deepEqual((await read()).studio.trip.where,where);
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    const atlas=right.locator('.qds-atlas');
    const frame=atlas.frameLocator('iframe[data-note-map-frame]');
    const pins=frame.locator('.pin[data-atlas]');
    await pins.first().waitFor({state:'attached'});
    await page.waitForFunction(()=>document.querySelector('.qds-atlas iframe[data-note-map-frame]')?.contentDocument.querySelectorAll('.pin[data-atlas]').length===10);
    const icons=await pins.evaluateAll(nodes=>nodes.map(n=>n.dataset.glyph));
    for(const name of ['fork-knife','bed','train','park','shrine','onsen','coffee','landmark','shopping-bag','mountain'])assert.ok(icons.includes(name),name+' '+icons);
    const cluster=pins.and(frame.locator('[data-count="2"]')).first();
    await cluster.waitFor();
    await page.getByText('已保存旅行条件，后续建议会沿用',{exact:true}).waitFor({state:'hidden'});
    async function checkControls(){
      await page.waitForFunction(()=>{
        const frame=document.querySelector('.qds-atlas iframe[data-note-map-frame]');
        if(!frame?.contentWindow?.seenBoxes?.length)return false;
        const boxes=frame.contentWindow.seenBoxes.at(-1),base=frame.getBoundingClientRect();
        const find=document.querySelector('.qds-atlas .qds-map-find').getBoundingClientRect();
        return boxes.some(([l,t,r,b])=>Math.abs(l+base.x-find.left)<2&&Math.abs(b+base.y-find.bottom)<2);
      });
      const layout=await frame.locator('body').evaluate(()=>{
        const boxes=window.seenBoxes.at(-1);
        const names=Array.from(document.querySelectorAll('.pin[data-caption=on]:not([hidden]) .name'));
        return {boxes,count:names.length,collisions:names.filter(name=>{
          const r=name.getBoundingClientRect();
          return boxes.some(([x,y,right,bottom])=>r.left<right&&r.right>x&&r.top<bottom&&r.bottom>y);
        }).map(name=>name.textContent)};
      });
      assert.ok(layout.boxes.length>=3&&layout.boxes.every(b=>b.length===4&&b.every(Number.isFinite)));
      assert.ok(layout.count>=2);
      assert.deepEqual(layout.collisions,[]);
    }
    await checkControls();
    for(const selector of ['.qds-map-find','.qds-create-place']){
      const style=await atlas.locator(selector).evaluate(el=>{
        const css=getComputedStyle(el);
        return [css.borderTopWidth,css.outlineStyle];
      });
      assert.deepEqual(style,['0px','none'],selector+' should have no resting outline');
    }
    await atlas.locator('.qds-create-place').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    assert.equal(await atlas.locator('.qds-create-place').evaluate(el=>el.matches(':focus-visible')&&
      getComputedStyle(el).outlineStyle==='solid'),true);
    await atlas.locator('.qds-create-place').blur();
    const dialogIcons=await page.locator('.qds-chat .qds-suggestions .qds-no-image[data-symbol]').evaluateAll(nodes=>nodes.map(el=>el.dataset.symbol));
    assert.deepEqual(dialogIcons.slice(0,3),['park','onsen','fork-knife']);
    await shot('04-atlas');
    await button(atlas,'地点列表').click();
    const list=atlas.getByRole('group',{name:'地图地点列表'});
    assert.equal(await list.locator('.qds-map-option').count(),10);
    await checkControls();
    await shot('list');await button(list,'收起').click();
    await checkControls();
    await cluster.click();
    await pins.and(frame.locator('[data-glyph="fork-knife"]')).click();
    await atlas.locator('.qds-map-card').getByText('山水寿司',{exact:true}).waitFor();
    await frame.locator('#map-fit').click();
    await frame.locator('#map-plus').click();await frame.locator('#map-minus').click();
    const layers=frame.locator('#map-layers');
    for(const name of ['地形','卫星','图层']){
      await layers.click();
      assert.equal(await layers.locator('span').innerText(),name);
    }
    await shot('05-pin');
    const restaurants=atlas.locator('.qds-map-filters button').filter({hasText:'餐饮'});
    await restaurants.click();
    await atlas.locator('.qds-pager').filter({hasText:'1/2'}).waitFor();
    await button(atlas,'下一站').click();await shot('06-dining');
    await restaurants.click();
    const search=atlas.getByRole('searchbox');
    if(!await search.isVisible())await button(atlas,'搜索地图地点').click();
    await search.fill('茶屋');
    const result=atlas.locator('.qds-map-option').filter({hasText:'北山茶屋'});
    await result.waitFor();
    assert.match(await result.innerText(),/4\.4 \(167\) · ¥¥/);
    await frame.locator('.pin .price').first().waitFor();
    await shot('07-search');await result.click();
    const href=await atlas.getByRole('link',{name:'用 Google 地图导航到北山茶屋'}).getAttribute('href');
    const directions=new URL(href);
    assert.equal(directions.origin+directions.pathname,'https://www.google.com/maps/dir/');
    assert.equal(directions.searchParams.get('destination_place_id'),'fixture-place-12');
    assert.equal(directions.searchParams.get('destination'),'35.021,135.752');
    await button(atlas,'查附近').click();await search.fill('茶屋');
    await page.waitForFunction(()=>document.querySelector('.qds-near-label [role=status]')?.innerText.includes('附近暂无'));
    assert.ok(calls.some(q=>q.locationBias?.circle?.radius===5000));
    await atlas.getByLabel('附近距离').selectOption('20');
    await page.waitForFunction(()=>document.querySelector('.qds-map-option')?.innerText.includes('远山茶屋'));
    assert.ok(calls.some(q=>q.locationBias?.circle?.radius===20000));
    await button(atlas,'清除地图搜索').click();
    await button(atlas,'定位并查附近').click();
    await page.getByText('未允许定位，可以选择地图上的地点查附近。',{exact:true}).waitFor();
    await button(atlas,'自驾路线').click();
    await frame.locator('.pin .stop-number').first().waitFor();
    assert.ok([...sessions.values()].some(s=>s.atlas)||await atlas.locator('iframe[data-note-map-frame]').count());
    assert.equal((await read()).projectTripPlan,undefined);
    await page.getByText('未允许定位，可以选择地图上的地点查附近。',{exact:true}).waitFor({state:'hidden'});
    await shot('08-destinations');
    await page.setViewportSize({width:920,height:750});
    await page.waitForFunction(()=>{
      const doc=document.querySelector('.qds-atlas iframe[data-note-map-frame]')?.contentDocument;
      const nodes=Array.from(doc?.querySelectorAll('.pin')??[]);
      return nodes.length===2&&nodes.every(el=>{
        const r=el.getBoundingClientRect();
        return r.x>0&&r.y>105&&r.right<doc.documentElement.clientWidth&&r.bottom<doc.documentElement.clientHeight-95;
      });
    });
    const card=await atlas.locator('.qds-map-card').boundingBox();
    const hint=await frame.locator('#pending-layers').boundingBox();
    assert.ok(card&&(!hint||hint.y+hint.height<=card.y-4),'Route warning must clear the selected place card');
    await shot('09-narrow');
    assert.deepEqual(errors,[]);
    console.log('PASS travel brief, provider suggestions, five stop roles, road trip, reorder, cancel, 10 glyphs, cluster, focus, category, nearby, narrow layout');
  }catch(error){
    await shot('error').catch(()=>{});
    console.error('UI', (await page.locator('body').innerText().catch(()=>'')).slice(-640),errors.slice(-4));
    throw error;
  }
});
