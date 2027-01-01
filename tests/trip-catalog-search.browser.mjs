import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {assertLegible} from './fixtures/legibility.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {queryPlaces} from '../desktop/app/travel-search.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {createOnlineClient} from '../desktop/app/online-client.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const live=process.env.QUANDECK_TEST_LIVE_ATLAS==='1';
const service=live?createOnlineClient({fetcher:fetch}).travelCatalog():fixtureCatalog;
const storage='quandeck.personal-knowledge.v1';
const initial=await queryPlaces(service,{kind:'catalog',question:'京都'});
assert.equal(initial.rows.length,6);
// Seed a separate, synthetic conversation. Never read a user's notes.
const seen=live&&process.env.QUANDECK_TEST_SEEN==='23'?23:6;
for(let page=1;initial.rows.length<seen;page++){
  const result=await queryPlaces(service,{kind:'catalog',question:'京都',page});
  assert(result.rows.length);
  initial.rows.push(...result.rows);
}
initial.rows.length=seen;
const shape=readTravelReceipt({area:'京都',answer:'这几处可以慢慢逛。',
  sources:initial.rows.map((row,i)=>['s'+i,row.name,row.source]),
  places:initial.rows.map((row,i)=>{
    const prefixed=!live&&row.name==='岚山';
    return ['p'+i,prefixed?'京都岚山':row.name,'日本·京都府·京都市',row.kind,'看看当地风景。','s'+i,prefixed?'京都岚山':row.local||row.name];
  })});
assert.equal(shape.places.length,seen);

await withIsolatedPage({viewport:{width:1440,height:872},locale:'zh-CN'},async page=>{
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(60000);
  const problems=[],reads=[],successful=[],agent=[],external=[];
  const panel=page.locator('#qds-article');
  const hits=panel.getByRole('region',{name:'地点库搜索结果'});
  const pill=panel.getByRole('search',{name:'地点库'});
  const field=pill.getByRole('searchbox');
  const cards=hits.locator(':scope > .qds-grid .qds-tile strong');
  const button=(name,root=panel)=>root.getByRole('button',{name,exact:true});
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const active=document.getAnimations().filter(a=>a.playState==='running'&&a.effect?.getComputedTiming().endTime<700);
    // Scrolling can pause offscreen artwork. Never wait for a hidden tile.
    if(active.length)await Promise.race([Promise.allSettled(active.map(a=>a.finished)),new Promise(r=>setTimeout(r,750))]);
  });
  const shot=async name=>{
    if(!process.env.QUANDECK_UI_OUTPUT)return;
    await settle();
    await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/catalog-'+name+'.png'});
  };
  const data=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],storage);
  const open=async()=>{
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click({timeout:60000});
    await button('日本冬日漫游',page).click();
    await page.getByRole('tablist',{name:'笔记视图'}).waitFor();
    await page.evaluate(k=>{
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(k),
        compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
        travelPlaces:window.catalogRead,composeStudio:window.unexpectedAgent,
        onNoteAnswerProgress:()=>()=>{},notePlaceGuide:async()=>({photos:[]}),
      };
    },storage);
  };
  let offline=false,delay;
  page.on('pageerror',e=>problems.push(e.message));
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin===origin||live&&url.origin==='https://www.t-react.com'&&url.pathname.startsWith('/quandeck/v1/travel/media/'))return r.continue();
    if(['xhr','fetch','document'].includes(r.request().resourceType()))external.push(url.origin);
    return r.abort();
  });
  await page.exposeFunction('unexpectedAgent',input=>{agent.push(input);throw Error('Unexpected agent request')});
  await page.exposeFunction('catalogRead',async request=>{
    if(request.kind!=='catalog')return {rows:[]};
    reads.push(request);
    if(offline)return {rows:[],unavailable:true};
    if(delay&&request.question===delay.question){delay.called.resolve();await delay.resume.promise}
    const result=await queryPlaces(service,request);
    if(!result.unavailable)successful.push({page:request.page,result});
    return result;
  });
  try{
    await page.goto(origin);
    await page.getByRole('navigation',{name:'主导航'}).waitFor({timeout:60000});
    await page.evaluate(async({k,shape})=>{
      if(window.quandeckDesktop||JSON.parse(localStorage.getItem(k)||'{}').notes?.length)throw Error('Use an empty test profile');
      const {newStudio,studioPlaces}=await import('/src/data/travelStudio.ts');
      const at=new Date().toISOString(),id='catalog-test',seed='我想去日本';
      const turn={at,id:'first',mode:'ideas',question:'京都还有哪些地方值得去？',dialogue:true,result:{
        at,requestId:'first',revision:1,noteId:id,mode:'ideas',sourceIds:[id+'@1'],stats:[],raw:'',shape}};
      const studio={...newStudio(seed,true),trip:{destination:'日本',days:2,when:'过年',companions:''},turns:[turn]};
      studio.favorites=studioPlaces(studio).slice(0,2).map(p=>p.key);
      const note={id,title:'日本冬日漫游',body:seed,revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,studio};
      localStorage.setItem(k,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{k:storage,shape});
    await page.reload();await open();
    await tab('想法');
    await pill.waitFor();await settle();
    const before=await data();
    const small=await pill.boundingBox();
    assert(small.width<100);
    assert.equal(await panel.locator('.qds-pref,.qds-saved-time').count(),0);
    await shot('ideas');
    await button('搜索地点库').click();await settle();
    const wide=await pill.boundingBox();
    console.log('pill widths',small.width,wide.width,'trailing delta',wide.x+wide.width-small.x-small.width);
    assert(wide.width>small.width*3&&Math.abs(wide.x+wide.width-small.x-small.width)<2);
    assert(await field.evaluate(el=>el===document.activeElement));
    await assertLegible(field,true);
    await assertLegible(page.locator('.qds-header .qds-state:visible').first());
    assert.equal(reads.length,0);
    assert.match(await field.getAttribute('placeholder'),/京都/);
    await field.dispatchEvent('compositionstart');
    await field.fill('京都');await field.press('Enter');
    assert.equal(reads.length,0);
    await field.dispatchEvent('compositionend');
    await field.fill('京都可玩地方再多一些');
    await field.press('Enter');
    await cards.first().waitFor();
    assert.deepEqual(reads.slice(0,2).map(r=>[r.page,r.area]),[[0,'京都'],[1,'京都']]);
    assert.equal(await hits.locator('details .qds-tile').count(),0);
    assert.equal(await hits.locator('details[open]').count(),0);
    const names=await cards.allTextContents();
    assert(names.length>0&&names.every(name=>!initial.rows.some(r=>r.name===name)));
    const counts=[names.length];
    const firstPages=reads.length;
    if(live)await page.waitForFunction(()=>[...document.querySelectorAll('.qds-catalog-hits > .qds-grid img')].some(el=>el.naturalWidth>80));
    await shot('results');
    await settle();
    // No eager walk through subsequent pages just because the panel is open.
    assert.equal(reads.length,firstPages);
    assert.equal(firstPages,Math.ceil((seen+6)/6));
    const more=button('查看更多地点',hits);
    const down=async()=>{
      await panel.hover({position:{x:40,y:200}});
      await page.mouse.wheel(0,4000);
    };
    const done=hits.getByText(/已显示全部 .* 处新地点/);
    assert(await more.count());
    if(!live){
      offline=true;
      await down();await button('重试',hits).waitFor();
      assert.deepEqual(await cards.allTextContents(),names);
      await down();await settle();
      assert.equal(reads.length,firstPages+1);
      offline=false;
      await button('重试',hits).click();
      await hits.locator('xpath=self::*[@aria-busy="false"]').waitFor();
      assert.equal(reads.at(-1).page,reads.at(-2).page);
      counts.push(await cards.count());
    }
    while(await more.count()){
      const before=await cards.allTextContents();
      assert(counts.length<100);
      await down();
      await page.waitForFunction(n=>{
        const hits=document.querySelector('.qds-catalog-hits');
        return hits?.getAttribute('aria-busy')==='false'&&
          (hits.querySelectorAll(':scope > .qds-grid .qds-tile').length>n||!hits.querySelector('.qds-catalog-tail button'));
      },before.length);
      await settle();
      const all=await cards.allTextContents();
      assert.equal(new Set(all).size,all.length);
      assert.deepEqual(all.slice(0,before.length),before);
      assert(all.length-before.length<=6);
      if(all.length>before.length)counts.push(all.length);
    }
    await done.waitFor();
    assert.deepEqual(successful.map(s=>s.page),successful.map((_,i)=>i));
    const expected=successful.flatMap(s=>s.result.rows.map(r=>r.name)).filter(n=>!initial.rows.some(r=>r.name===n));
    assert.deepEqual(await cards.allTextContents(),[...new Set(expected)]);
    assert.equal(successful.at(-1).result.nextPage,undefined);
    const end=reads.length;
    await down();await settle();
    assert.equal(reads.length,end);
    assert.equal(await done.innerText(),'已显示全部 '+expected.length+' 处新地点');
    assert.deepEqual((await data()).studio.favorites,before.studio.favorites);
    console.log('seen',seen,'pages',reads.map(r=>r.page).join(','),'cumulative new places',counts.join(' -> '));
    await shot('end');
    const known=hits.locator('summary');
    assert.equal(await known.innerText(),'本次旅行已有 · '+seen+' 处');
    await known.click();
    await hits.locator('details .qds-tile').nth(seen-1).waitFor();
    assert.equal(await hits.locator('details .qds-tile').count(),seen);
    await known.click();
    const fieldQuestion='樱花季京都有什么好玩的';
    const offset=reads.length;
    await field.fill(fieldQuestion);
    await field.press('Enter');
    await cards.first().waitFor();
    assert.deepEqual(await cards.allTextContents(),names);
    assert.deepEqual(reads.slice(offset,offset+2).map(r=>[r.question,r.page]),[[fieldQuestion,0],[fieldQuestion,1]]);
    assert.equal(agent.length,0);
    await shot('season');
    if(!live){
      // A rubber-band scroll must not queue another page when the list
      // grows taller than the pane while the first wheel gesture settles.
      await page.setViewportSize({width:1650,height:1480});await settle();
      assert(await panel.evaluate(el=>el.scrollHeight<=el.clientHeight+1));
      const count=reads.length;
      delay={question:fieldQuestion,called:Promise.withResolvers(),resume:Promise.withResolvers()};
      await down();await hits.getByText('正在加载更多地点').waitFor();
      await delay.called.promise;
      for(let i=0;i<5;i++)await page.mouse.wheel(0,2100);
      await settle();
      assert.deepEqual(await cards.allTextContents(),names);
      delay.resume.resolve();
      await cards.nth(names.length).waitFor();await settle();
      assert.equal(reads.length,count+1);
      assert.equal(await cards.count(),names.length+6);
      assert.equal(await panel.evaluate(el=>el.scrollTop),0);
      delay=undefined;
      await page.setViewportSize({width:1440,height:872});await settle();
    }
    await button('查看'+names[0],hits).click();
    const sheet=page.getByRole('dialog',{name:names[0]+' · 地点详情'});
    await sheet.waitFor();await page.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});
    assert.deepEqual((await data()).studio.favorites,before.studio.favorites);
    assert.equal((await data()).projectTripPlan,undefined);
    await button('想去 · '+names[0],hits).click();
    await button('取消想去 · '+names[0],hits).waitFor();
    const saved=await data();
    assert.equal(saved.studio.favorites.length,3);
    assert.equal(saved.studio.userPlaces.length,1);
    assert.equal(saved.studio.userPlaces[0].name,names[0]);
    assert.equal(saved.projectTripPlan,undefined);
    await button('关闭地点搜索').click();
    assert(await button('搜索地点库').evaluate(el=>el===document.activeElement));
    await tab('探索');
    await pill.waitFor();
    assert.equal(await panel.locator('.qds-pref,.qds-saved-time,.qds-rounds,.qds-heading .qds-actions').count(),0);
    assert.equal(await button('看地图').count(),0);
    await shot('explore');
    await button('搜索地点库').press('Enter');
    await field.fill('当地还有没有更多好玩的地方？');
    await button('查找地点').click();
    await cards.first().waitFor();
    assert.equal(reads.at(-1).area,'京都');
    assert(!(await cards.allTextContents()).includes(names[0]));
    if(await more.count()){
      const pageIndex=reads.at(-1).page+1;
      await more.evaluate(el=>el.focus({preventScroll:true}));
      await page.keyboard.press('Enter');
      await hits.locator('xpath=self::*[@aria-busy="false"]').waitFor();
      assert.equal(reads.at(-1).page,pageIndex);
    }
    await field.press('Escape');
    assert.equal(await hits.count(),0);
    assert(await button('搜索地点库').evaluate(el=>el===document.activeElement));
    if(!live){
      await button('搜索地点库').click();
      await field.fill('火星还有什么好玩的？');await field.press('Enter');
      await hits.getByText(/没认出地点/).waitFor();
      await hits.getByRole('button',{name:'修改搜索词'}).press('Enter');
      assert(await field.evaluate(e=>document.activeElement===e && e.selectionStart===0 && e.selectionEnd===e.value.length));
      await field.fill('清水寺周边有哪些博物馆');await field.press('Enter');
      await hits.getByText(/清水寺附近/).waitFor();
      assert((await hits.innerText()).includes('京都国立博物馆'));
      await field.fill('京都验证码 123456');await field.press('Enter');
      await hits.getByText(/没认出地点|私人信息/).waitFor();
      offline=true;
      await field.fill('当地还有什么好玩的？');await field.press('Enter');
      await button('重试',hits).waitFor();offline=false;
      await button('重试',hits).click();await cards.first().waitFor();
      await field.fill('京都有什么温泉？');await field.press('Enter');
      await button('查看京都全部地点',hits).waitFor();
      await button('查看京都全部地点',hits).click();await cards.first().waitFor();
      delay={question:'东京',called:Promise.withResolvers(),resume:Promise.withResolvers()};
      await field.fill('东京');await field.press('Enter');
      let timeout;
      try{
        await Promise.race([delay.called.promise,new Promise((_,reject)=>{
          timeout=setTimeout(()=>reject(Error('Expected a pending Tokyo search')),5000);
        })]);
      }finally{clearTimeout(timeout)}
      await field.fill('大阪有哪些好玩的地方？');await field.press('Enter');await cards.first().waitFor();
      delay.resume.resolve();await settle();
      assert.match(await hits.innerText(),/大阪/);assert.doesNotMatch(await hits.innerText(),/浅草寺/);
      await field.fill('京都可玩地方再多一些');await field.press('Enter');await cards.first().waitFor();
      const unsaved=await cards.first().innerText();
      await button('安排'+unsaved,hits).click();
      const editor=page.locator('.qds-plan-editor');
      await editor.locator('footer .qr-primary-action').click();
      await editor.waitFor({state:'hidden'});
      const plan=await data();
      const item=plan.projectTripPlan.days[0].items[0];
      assert.equal(item.title,unsaved);
      assert(plan.studio.userPlaces.some(p=>p.key===item.journey.placeKey&&p.name===unsaved));
      assert.equal(plan.studio.favorites.length,3);
    }
    assert.deepEqual(agent,[]);
    assert.deepEqual(external,[]);
    const final=await data();
    assert.equal(final.studio.turns.length,1);
    assert.equal(final.body,before.body);
    assert.deepEqual(final.studio.trip,before.studio.trip);
    await page.reload();await open();await tab('想法');
    await button('取消想去 · '+names[0]).first().waitFor();
    assert.deepEqual((await data()).projectTripPlan,final.projectTripPlan);
    assert.equal(await field.count(),0);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:820,height:780});
    await tab('探索');
    await button('搜索地点库').click();await field.waitFor();await field.fill('京都还有哪些寺庙？');
    await field.press('Enter');await hits.waitFor();
    await hits.locator('xpath=self::*[@aria-busy="false"]').waitFor();await settle();
    assert.equal(await pill.evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await shot('narrow');
    await field.press('Escape');
    await tab('想法');
    // Keep the title, actions and search in the panel when only a
    // fraction of the desktop window is available to the trip.
    for(const width of [1200,1080,980,820,610,390]){
      await page.setViewportSize({width,height:780});await settle();
      await button('搜索地点库').waitFor();
      const header=panel.locator('.qds-catalog-head');
      const fits=()=>header.evaluate(el=>el.scrollWidth<=el.clientWidth+1);
      assert(await fits(),'Collapsed search overflow at '+width);
      await button('搜索地点库').click();await field.waitFor();await settle();
      assert(await fits(),'Expanded search overflow at '+width);
      assert((await field.boundingBox()).width>90,'Usable search field at '+width);
      if(width===390)await shot('compact');
      await field.press('Escape');
    }
    assert.deepEqual(problems,[]);
    console.log('PASS direct catalogue, IME, pagination, transient state, selection, keyboard, reopen and reduced motion',reads.length);
  }catch(error){
    console.error(await panel.innerText({timeout:1500}).catch(()=>page.locator('body').innerText()),problems);
    await shot('failure').catch(()=>{});
    throw error;
  }finally{delay?.resume.resolve()}
});
