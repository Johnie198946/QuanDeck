import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

await withIsolatedPage({viewport:{width:1440,height:960},reducedMotion:'reduce'},async page=>{
  const out=process.env.QUANDECK_UI_OUTPUT||'output/answer-directions';
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const quote='如何选择交通工具？停靠站和酒店步行几分钟？';
  const answer='选 **机场大巴**，下车后走 **6 分钟** 就到。\n\n## 下车后步行\n\n从栈桥巴士站南出口沿海岸步道到港湾饭店。';
  const travelCards=[{kind:'route',title:'机场大巴到港湾饭店',provider:'google',checkedAt:'2026-12-15T11:00:00Z',
    sourceUrl:'https://www.google.com/maps/dir/?api=1&origin=airport&destination=hotel',
    stops:[{id:'a',label:'晨湾机场一层',lat:34.1,lon:135.1},{id:'b',label:'栈桥巴士站',lat:34.2,lon:135.22},{id:'c',label:'港湾饭店',lat:34.198,lon:135.223}],
    legs:[{from:'a',to:'b',mode:'bus',label:'机场大巴',minutes:35,detail:'在 2 号站台乘车，往港湾方向。',coordinates:[[135.1,34.1],[135.13,34.16],[135.2,34.16],[135.22,34.2]]},
      {from:'b',to:'c',mode:'walking',label:'步行',minutes:6,distanceMeters:400,detail:'南出口右转，沿海岸步道直行。',coordinates:[[135.22,34.2],[135.221,34.198],[135.223,34.198]]}]}];
  page.setDefaultTimeout(18000);
  const network=[];
  await page.route('https://**/*',r=>{network.push(r.request().url());return r.abort();});
  await mkdir(out,{recursive:true});
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(({quote,answer,travelCards})=>{
    const at=new Date().toISOString();
    const note={id:'arrival',title:'海滨小城周末行',body:quote,revision:1,updatedAt:at,createdAt:at,attachments:[],history:[],expansions:[
      {id:'transit',at,selection:{quote,offset:0},question:quote,answer,travelCards,sourceIds:[]},
    ]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{quote,answer,travelCards});
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'海滨小城周末行',exact:true}).click();
  const comment=page.getByRole('region',{name:'想法与回答'});
  const open=comment.getByRole('button',{name:'查看回答 · '+quote,exact:true});
  assert.equal(await comment.locator('.qr-directions').count(),0);
  await open.click();
  await page.locator('.q-map-static').first().waitFor();
  await page.getByRole('button',{name:'回答详情',exact:true}).click();
  const panel=page.getByRole('dialog',{name:'选段回答'});
  await panel.getByRole('heading',{name:'下车后步行'}).waitFor();
  const card=panel.locator('.qr-directions');
  await card.getByText('步行 6 分钟 · 400 米',{exact:true}).waitFor();
  assert.equal(await card.locator('.qd-route-outline polyline').count(),2);
  assert.equal(await card.getByRole('link',{name:'Google Maps'}).count(),1);
  assert.equal(await card.getByRole('listitem').count(),3);
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:960});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    // Compact layouts keep the answer in the annotations pane when the modal closes.
    const surface=await panel.isVisible()?panel:page.getByRole('complementary',{name:'批注与对话'});
    await surface.screenshot({path:path.join(out,'route-'+width+'.png')});
    const shown=surface.locator('.qr-directions');
    assert.ok(await shown.evaluate(c=>c.scrollWidth<=c.clientWidth+1));
    assert.equal(await shown.locator('.qd-outline-time').count(),2);
  }
  await page.setViewportSize({width:1440,height:960});
  await page.keyboard.press('Escape');
  // Reopen cards with a source but no path, then with no coordinates. Neither may start a route lookup.
  await page.evaluate(()=>{
    const key='quandeck.personal-knowledge.v1';
    const library=JSON.parse(localStorage.getItem(key));
    const expansion=library.notes[0].expansions[0];
    const map=expansion.travelCards[0];
    map.provider='amap';
    map.sourceUrl='https://uri.amap.com/navigation?from=a&to=b';
    map.legs.forEach(leg=>delete leg.coordinates);
    expansion.travelCards.push({...map,title:'另一条步行路线',stops:map.stops.slice(1).map(({id,label})=>({id,label})),legs:map.legs.slice(1)});
    localStorage.setItem(key,JSON.stringify(library));
  });
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'海滨小城周末行',exact:true}).click();
  await open.click();
  await page.getByRole('button',{name:'回答详情',exact:true}).click();
  await card.first().getByText('缺少轨迹的区间仅标站点').waitFor();
  assert.equal(await card.first().locator('.qd-route-outline polyline').count(),0);
  assert.equal(await card.first().getByRole('link',{name:'高德地图'}).count(),1);
  assert.equal(await card.last().getByRole('listitem').count(),2);
  assert.equal(await card.last().locator('.qd-route-outline polyline').count(),0);
  assert.equal(await card.last().locator('.q-map-static[data-located=false]').count(),1);
  assert.equal(await card.getByRole('button',{name:'打开交互地图'}).count(),0);
  assert.deepEqual(network.filter(url=>/googleapis|google\.com\/maps|amap\.com/.test(url)),[]);
  assert.deepEqual(errors,[]);
  console.log('Saved directions in notes and detail dialog, including narrow widths and offline rendering, passed.');
});
