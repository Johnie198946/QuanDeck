import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installTravelRenderer} from './fixtures/travel-renderer.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {queryPlaces} from '../desktop/app/travel-search.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
const key='quandeck.personal-knowledge.v1';
const shape=readTravelReceipt({answer:'可以先查看交通。',area:'日本',places:[['p1','大阪城','日本·大阪','城堡','观景','','大阪城']]});
const data='data:image/jpeg;base64,'+(await readFile(new URL('../ui/workbench/map/landmarks/kiyomizu.jpg',import.meta.url))).toString('base64');

for(const kind of (process.env.QUANDECK_FIELD_CASE?[process.env.QUANDECK_FIELD_CASE]:['transit','canvas','method','collection','ride']))await withIsolatedPage({viewport:{width:1390,height:910},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(10000);
  const errors=[],queries=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.exposeFunction('searchTrip',async input=>{
    queries.push(input.question);
    return queryPlaces(fixtureCatalog,input,AbortSignal.timeout(7000));
  });
  await page.exposeFunction('pictureTrip',()=>data);
  await installTravelRenderer(page,key,shape,{publicTiles:true});
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const field=name=>page.getByLabel(name,{exact:true}).filter({visible:true}).first();
  const shot=async file=>{if(out)await page.screenshot({path:out+'/location-'+kind+'-'+file+'.png',animations:'disabled'})};
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const pick=async(label,text,scope=page)=>{
    const opener=button('选择'+label,scope);
    await opener.click();
    const dialog=page.getByRole('dialog',{name:'选择'+label,exact:true});
    const box=dialog.getByRole('combobox',{name:'查找'+label});
    await box.fill(text);
    const hit=dialog.getByRole('option').filter({hasText:text}).first();
    await hit.locator('img[data-ready]').waitFor();
    await shot('picker');
    await hit.click();
    await dialog.waitFor({state:'detached'});
    await opener.locator('img[data-ready]').waitFor();
    if(label!=='地点')assert.equal(await scope.getByLabel(label,{exact:true}).first().inputValue(),text);
  };
  const ideas=async()=>{
    await button('展开导航').click();
    await button('帮你想',page.getByRole('dialog',{name:'工作台导航'})).click();
    await page.locator('.qi-flow-directory').waitFor();
  };
  try{
    await page.goto(origin,{timeout:60000});
    if(kind==='transit'){
      const start=page.getByLabel('写下想法',{exact:true});
      await start.fill('我想去日本');await start.press('Enter');
      await page.getByText('可以先查看交通。',{exact:false}).first().waitFor();
      await button('其他旅行视图').click();
      await page.getByText('交通',{exact:true}).last().click();
      await field('出发地').fill('大阪站');
      await pick('目的地','清水寺');
      await button('驾车').click();
      const link=page.locator('.qds-route-input a[target=_blank]').first();
      const nav=async()=>new URL(await link.getAttribute('href')).searchParams;
      assert.equal((await nav()).get('origin'),'大阪站');
      const destination=(await nav()).get('destination');
      assert.match(destination,/^34\.99\d*,135\.78/);
      await pick('出发地','大阪');
      assert.equal((await nav()).get('origin'),'大阪 日本');
      assert.equal((await nav()).get('destination'),destination);
      await shot('chosen');
      await button('选择目的地').click();
      await button('取消选择地点').click();
      assert.equal((await nav()).get('destination'),destination);
      await field('目的地').fill('另外一个入口');
      assert.equal((await nav()).get('destination'),'另外一个入口');
      assert.equal((await read())?.notes?.length??0,0,'a transport query must keep temporary exploration temporary');
    }else if(kind==='method'){
      await ideas();
      await page.locator('.qi-flow-card[data-kind=builtin] .qi-flow-open').first().click();
      await button('新建方法').click();
      await field('查询工具').selectOption('google-transit');
      await field('起点').fill('大阪站');
      await pick('终点','清水寺');
      const link=page.locator('.qd-method-actions a').first();
      const nav=async()=>new URL(await link.getAttribute('href')).searchParams;
      assert.equal((await nav()).get('origin'),'大阪站');
      assert.match((await nav()).get('destination'),/^34\.99\d*,135\.78/);
      await pick('起点','大阪');
      assert.equal((await nav()).get('origin'),'大阪 日本');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas.nodes.some(n=>
        n.transitPlaces?.destination?.catalogPhoto?.credit&&n.transitPlaces.origin?.label==='大阪'),key);
      const node=(await read()).inspirationCanvas.nodes.find(n=>n.transitPlaces?.destination);
      assert.ok(!JSON.stringify(node.methodCall).includes('catalogPhoto'));
      await shot('chosen');
      await page.reload({timeout:60000});await ideas();
      await page.getByRole('button',{name:/^打开画布：日本行前规划/}).first().click();
      await page.locator('[data-drag-note]').evaluateAll((all,id)=>all.find(el=>el.dataset.dragNote===id)?.scrollIntoView(),node.noteId);
      await page.locator('[data-drag-note="'+node.noteId+'"]').click();
      await button('选择终点').locator('img[data-ready]').waitFor();
      assert.match((await nav()).get('destination'),/^34\.99\d*,135\.78/);
      assert.equal((await nav()).get('origin'),'大阪 日本');
      await shot('reopen');
      await field('终点').fill('刚修改的站口');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas.nodes.some(n=>
        n.methodCall?.destination==='刚修改的站口'&&!n.transitPlaces?.destination&&n.transitPlaces?.origin),key);
      assert.equal((await nav()).get('destination'),'刚修改的站口');
    }else if(kind==='ride'){
      const start=field('写下想法');await start.fill('我想去日本');await start.press('Enter');
      await page.getByText('可以先查看交通。',{exact:false}).first().waitFor();
      await button('其他旅行视图').click();
      await page.getByText('交通',{exact:true}).last().click();
      await pick('目的地','清水寺');
      await pick('出发地','大阪');await button('驾车').click();
      await button('加交通').click();
      const editor=page.getByRole('dialog',{name:'安排到哪天'});
      await editor.waitFor();
      const name=label=>editor.getByLabel(label,{exact:true});
      assert.equal(await name('出发地').inputValue(),'大阪');
      assert.equal(await name('目的地').inputValue(),'清水寺');
      assert.equal(await button('驾车',editor).getAttribute('aria-pressed'),'true');
      for(const caption of ['出发地','目的地'])await button('选择'+caption,editor).locator('img[data-ready]').waitFor();
      await pick('出发地','大阪城',editor);
      await shot('chosen');
      await button('加入行程',editor).click();
      await editor.waitFor({state:'hidden'});
      const note=(await read()).notes.find(n=>n.studio?.kind==='travel');
      const leg=note.projectTripPlan.days[0].items[0];
      assert.equal(leg.map.from.label,'大阪城');assert.equal(leg.map.to.label,'清水寺');
      assert.ok(leg.map.from.catalogPhoto?.credit&&leg.map.to.catalogPhoto?.credit);
      assert.equal(leg.journey.from,'大阪城');assert.equal(leg.journey.mode,'car');
      assert.ok(leg.title.includes('清水寺'));assert.equal(leg.map.mode,'driving');
      assert.deepEqual(leg.map.stops,[leg.map.from,leg.map.to]);
      await shot('saved');
      await button('按天').click();
      await button('加交通').click();
      assert.equal(await name('目的地').inputValue(),'');
      assert.equal(await name('出发地').inputValue(),'');
      await button('取消',editor).click();
      await button('调整 '+leg.title).click();
      await button('选择目的地',editor).locator('img[data-ready]').waitFor();
      await shot('reopen');
      await name('目的地').fill('车站北口');
      await button('保存调整',editor).click();
      await editor.waitFor({state:'hidden'});
      const rows=(await read()).notes.find(n=>n.studio?.kind==='travel').projectTripPlan.days[0].items;
      assert.equal(rows.length,1);
      assert.deepEqual(rows[0].map.to,{label:'车站北口'});
      assert.deepEqual(rows[0].map.from,leg.map.from);
      assert.ok(rows[0].title.includes('车站北口'));
    }else if(kind==='collection'){
      await button('帮你管').waitFor();
      await page.evaluate(async()=>{
        const {localDataSource:api}=await import('/src/data/repository.ts');
        await api.createProject({name:'地点收藏测试'});
      });
      const open=async()=>{
        await button('帮你管').click();await button('打开项目：地点收藏测试').click();
        await button('资料收藏',page.getByRole('main',{name:'项目空间'})).click();
        await page.locator('.qsc-collection').waitFor();
      };
      await page.reload({timeout:60000});await open();
      await page.locator('.qcl-menu-primary summary').click();
      await button('地点',page.locator('.qcl-menu-primary .qcl-menu-body')).click();
      const dialog=page.getByRole('dialog',{name:'添加地点'});
      await pick('地点','清水寺',dialog);
      const url=await field('地图链接').inputValue();
      assert.match(new URL(url).searchParams.get('query'),/^34\.99\d*,135\.78/);
      await shot('chosen');
      await button('保存资料',dialog).click();
      await page.locator('.qcl-place.is-sample img[data-ready]').first().waitFor();
      await shot('saved');
      await page.reload({timeout:60000});await open();
      await button('清水寺',page.locator('.qsc-collection')).first().click();
      const card=page.getByRole('link',{name:'打开地图 清水寺'});
      assert.equal(await card.getAttribute('href'),url);
      await card.locator('img[data-ready]').waitFor();
      const row=page.locator('.qsc-row').filter({hasText:'清水寺'}).first();
      await row.locator('img[data-ready]').waitFor();
      assert.doesNotMatch(await row.innerText(),/https?:/);
      await shot('reopen');
    }else{
      await ideas();
      await page.locator('.qi-flow-card[data-kind=builtin] .qi-flow-open').first().click();
      const location=field('位置');
      await location.fill('京都站中央口');
      await pick('位置','清水寺');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas.nodes.some(n=>
        n.configuration?.location==='清水寺'&&n.locationPlace?.catalogPhoto?.credit),key);
      const node=async()=>(await read()).inspirationCanvas.nodes.find(n=>n.configuration?.capability==='hotel');
      const current=await node();
      assert.equal(current.locationPlace.label,current.configuration.location);
      assert.ok(!JSON.stringify(current.configuration).includes('catalogPhoto'));
      const href=page.getByRole('link',{name:'在 Google Maps 搜索位置'});
      assert.equal(new URL(await href.getAttribute('href')).searchParams.get('query'),[current.locationPlace.lat,current.locationPlace.lon].join(','));
      await shot('chosen');
      await page.reload({timeout:60000});
      await ideas();
      await page.getByRole('button',{name:/^打开画布：日本行前规划/}).first().click();
      await page.getByRole('button',{name:/^画布灵感「.*酒店/}).first().click();
      await button('选择位置').locator('img[data-ready]').waitFor();
      assert.equal(await location.inputValue(),'清水寺');
      await location.fill('刚修改的站口');
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas.nodes.some(n=>
        n.configuration?.location==='刚修改的站口'&&!n.locationPlace),key);
      assert.equal(new URL(await href.getAttribute('href')).searchParams.get('query'),'刚修改的站口');
      assert.equal((await node()).locationPlace,undefined);
    }
    assert.ok(!queries.includes('京都站中央口')&&!queries.includes('另外一个入口')&&!queries.includes('刚修改的站口'));
    assert.deepEqual(errors,[]);
    console.log('PASS',kind,'selected catalogue thumbnails, free text and map link identity.');
  }catch(e){
    console.error(errors,(await page.locator('body').innerText()).slice(-610));await shot('error');throw e;
  }
});
