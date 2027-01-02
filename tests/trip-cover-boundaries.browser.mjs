// Saved public cards, local viewing and keyboard-only recovery. Never contact a real provider.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {checkLatePreview} from './fixtures/commons-preview.mjs';
import {verifyManualBook} from './fixtures/manual-place-book.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {queryPlaces} from '../desktop/app/travel-search.mjs';
import {placeSources} from '../desktop/app/travel-sources.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1',title='京都 · 卡片回归';
const {rows}=await queryPlaces(fixtureCatalog,{kind:'catalog',question:'京都',area:'京都',page:0});
const first=rows.find(row=>row.name==='清水寺');
assert(first?.photo?.url);
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const card=(root,name)=>root.locator('.qds-tile').filter({hasText:name}).first();
const commons='https://upload.wikimedia.org/wikipedia/commons/a/ab/Fixture-Mall.jpg';
const publisher='https://example.org/lunch.jpg';
const waitPaint=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));

async function scenario(mode,check){
  await withIsolatedPage({viewport:{width:1280,height:860},reducedMotion:'reduce'},async page=>{
    const outside=[],errors=[],calls=[];
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(url.origin===origin)return r.continue();
      if(mode==='publisher'&&url.href===publisher)return r.fulfill({status:503,body:''});
      outside.push(url.hostname);
      return r.abort();
    });
    await page.goto(origin,{timeout:60000});
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor({timeout:60000});
    await page.evaluate(async({key,title,first,mode})=>{
      if(window.quandeckDesktop||localStorage.getItem(key)&&JSON.parse(localStorage.getItem(key)).notes?.length)throw Error('Empty renderer required');
      const {atlasPlace}=await import('/src/data/tripCatalog.ts');
      const {newStudio}=await import('/src/data/travelStudio.ts');
      const at=new Date().toISOString();
      const body=mode==='trip'?'京都，自由行，禁止联网':'整理京都想去的地方';
      const studio={...newStudio(body,true),trip:{destination:'京都',days:2,when:'春天',companions:''}};
      if(mode==='portraits'){
        // One credited guide photo, one static landmark and one individually
        // reviewed map view. No photograph is supplied on the original card.
        const rows=[
          ['隅田公園','隅田公園','东京','公园','relation/14235095',[139.8041684,35.715531]],
          ['东京晴空塔','東京スカイツリー','东京','地标','way/288269147',[139.8107222,35.7100556]],
          ['札幌芸術の森','札幌芸術の森','札幌','公园','way/163951424',[141.3400057,42.9385088]],
          ['大阪城公园','大阪城公園','大阪','公园','way/35457792',[135.5272524,34.68657615]],
        ];
        studio.userPlaces=rows.map(([name,local,city,kind,ref,point])=>atlasPlace({...first,
          name,local,kind,point,play:name,region:'日本·'+city,source:'https://www.openstreetmap.org/'+ref,
          photo:null,address:'',hours:'',localPicturesOnly:true,reason:city+' · '+kind},[]));
        studio.favorites=studio.userPlaces.map(p=>p.key);
      }else if(mode==='scenes'){
        studio.userPlaces=['酒吧','百货商店','餐厅','主题乐园'].map((kind,i)=>{
          const name='坡道边的'+kind;
          return atlasPlace({...first,name,local:name,kind,address:'',play:name,photo:null,
            source:'https://www.openstreetmap.org/node/'+(93+i),localPicturesOnly:true,
            point:[135.75+i*.002,34.99],region:'日本·京都',recorded:Date.parse('2026-12-29T00:00Z')/1000},[]);
        });
        studio.favorites=studio.userPlaces.map(p=>p.key);
      }else if(mode==='publisher'){
        // Two branches once supplied the same URL. Successfully opening a
        // photo in one sheet must not retry every similarly named card.
        const name='坡道餐厅';
        studio.userPlaces=[135.73,135.74].map((lon,i)=>atlasPlace({...first,
          name,local:name,kind:'餐厅',address:'',region:'日本·京都',reason:'沿河散步',play:'在桥边用午餐',
          point:[lon,34.99],source:'https://www.openstreetmap.org/node/'+(84+i),
          photo:{url:'https://example.org/lunch.jpg',page:'https://example.org/lunch',caption:name,credit:'餐厅'}
        },[]));
        studio.favorites=studio.userPlaces.map(p=>p.key);
      }else if(mode==='branches'){
        const name='小路咖啡';
        studio.userPlaces=[135.754,135.764].map((lon,i)=>atlasPlace({...first,
          kind:'咖啡',name,local:name,region:'日本·京都',address:'',point:[lon,34.986],photo:null,
          source:'https://www.openstreetmap.org/node/'+(83+i),recorded:Date.parse('2026-12-29T00:00Z')/1000,
          play:name,reason:'京都 · 咖啡',localPicturesOnly:true,hours:'地图记录 Mo-Su 11:00-17:30，出发前请复核',
          tips:'© OpenStreetMap contributors · ODbL 1.0 · 2026-12-29 快照。'},[]));
        studio.favorites=studio.userPlaces.map(p=>p.key);
      }else if(!['retry','empty','commons'].includes(mode)){
        const place=atlasPlace(first,[]);
        if(mode==='card')place.profile.localPicturesOnly=true;
        studio.userPlaces=[place];
        studio.favorites=[place.key];
      }
      const note={id:'guide-local',title,body,studio,revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{key,title,first,mode});
    await page.exposeFunction('readTestPlaces',request=>{
      calls.push(request);
      if(mode==='empty'&&request.kind==='catalog'){
        if(request.question.includes('借阅'))return {rows:[],unavailable:true,issue:'denied'};
        if(request.question.includes('超市'))return {rows:[],unrecognized:true,notice:'暂时无法按这些条件精确查找。'};
        if(request.question.includes('美食'))return {rows:[],city:'京都',labels:['美食']};
        return {rows:[],unrecognized:true};
      }
      if(mode==='commons'&&request.kind==='catalog'){
        const name='河畔商场';
        return {rows:[{...first,name,local:name,kind:'购物中心',address:'',play:name,
          point:[135.74,34.99],source:'https://www.openstreetmap.org/node/367',
          photo:{url:commons,page:'https://commons.wikimedia.org/wiki/File:Fixture-Mall.jpg',
            caption:name,credit:'照片示例',lic:'CC BY 4.0',license:'https://creativecommons.org/licenses/by/4.0/'}}],city:'京都'};
      }
      if(mode==='retry'&&request.kind==='catalog'){
        if(calls.length===1)return {rows:[],unavailable:true,issue:'timeout'};
        return {rows:[{...first,photo:null}],city:'京都'};
      }
      return {rows:[]};
    });
    const root=page.locator('#qds-article');
    const open=async()=>{
      await page.reload({waitUntil:'domcontentloaded'});
      await button(nav,'帮你记').click({timeout:60000});
      await button(page,title).click();
      await page.getByRole('tablist',{name:'笔记视图'}).waitFor();
      await page.evaluate(({k,allowed})=>{
        window.forbidden=[];
        window.books=[];
        window.quandeckDesktop={
          readKnowledge:async()=>localStorage.getItem(k),
          compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
          travelPlaces:window.readTestPlaces,
          saveProjectDocument:async file=>{window.books.push(file.text);return '测试手册.html'},
          travelPicture:async(url,size)=>{if(size!=='local'&&url!==allowed)window.forbidden.push('图片');return ''},
          notePlaceGuide:async()=>{window.forbidden.push('地图');return {photos:[]}},
          loadIdeaAlbum:async()=>{window.forbidden.push('相册');return {photos:[]}},
          onNoteAnswerProgress:()=>()=>{}
        };
      },{k:key,allowed:mode==='publisher'?publisher:null});
      await page.getByRole('tab',{name:'探索',exact:true}).click();
    };
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio,key);
    await open();
    await check({page,root,open,read,calls});
    await waitPaint(page);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outside,[],mode+' issued a remote image request');
    assert.deepEqual(await page.evaluate(()=>window.forbidden),[],mode+' consulted an online service');
    console.log('PASS',mode);
  });
}

await scenario('commons',async({page,root,read})=>{
  const before=await read();
  // The renderer must not wait for Commons if the exact reviewed preview
  // is installed. Only a test image produced in this isolated page is used.
  await page.evaluate(url=>{
    const canvas=document.createElement('canvas');
    canvas.width=800;canvas.height=600;
    const data=canvas.toDataURL('image/jpeg');
    window.reads=[];
    window.quandeckDesktop.travelPicture=async(ref,size)=>{
      if(url!==ref||size===true){window.forbidden.push('图片');return ''}
      window.reads.push(size||'cover');
      return data;
    };
  },commons);
  await button(root,'搜索地点库').press('Enter');
  const box=root.getByRole('searchbox',{name:'在地点库搜索'});
  await box.fill('京都购物中心');
  await box.press('Enter');
  const tile=card(root,'河畔商场');
  const ready='img[data-ready][src^="data:image/jpeg"]';
  await tile.locator(ready).first().waitFor();
  const sheet=page.locator('.qds-place-sheet[open]');
  await tile.locator('.qds-tile-open').press('Enter');
  await sheet.locator('[data-layer=current] '+ready).waitFor({timeout:4000});
  await sheet.locator('button.qds-shot').click();
  await sheet.locator('.qds-gallery[data-large] [data-layer=current] '+ready).waitFor();
  assert.match(await sheet.locator('figcaption').innerText(),/照片示例/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await sheet.waitFor({state:'hidden'});
  assert((await page.evaluate(()=>window.reads)).includes('local'));
  assert.deepEqual((await read()).userPlaces,before.userPlaces);
});

for(const delivery of ['pending','failure','fast']){
  await scenario('commons',context=>checkLatePreview(context,{commons,card,button,waitPaint,delivery}));
}

await scenario('publisher',async({page,root,read})=>{
  const before=await read();
  await button(root,'打开想去清单，已收藏 2 处').click();
  const cards=root.locator('.qds-tile').filter({hasText:'坡道餐厅'});
  const sheet=page.locator('.qds-place-sheet[open]');
  const ready='img[data-ready][src="'+publisher+'"]';
  for(const tile of [cards.first(),cards.last()]){
    await tile.locator('[data-place-cover]:not([aria-busy]) .qds-illustration').waitFor();
  }
  assert.equal(await cards.count(),2);
  const failed=sheet.locator('.qds-empty-gallery').filter({hasText:'照片加载失败'});
  const success=route=>route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="760" height="400"><rect width="760" height="400" fill="#627d5c"/></svg>'});
  await cards.first().locator('.qds-tile-open').click();
  await failed.waitFor();
  let release;
  const stalled=new Promise(resolve=>{release=resolve});
  const hold=async route=>{await stalled;await route.fulfill({status:503,body:''})};
  await page.route(publisher,hold);
  try{
    await button(failed,'重试').click();
    await sheet.locator('.qds-shot[aria-busy=true] .qds-illustration').waitFor();
    await failed.waitFor({timeout:19000});
  }finally{
    release();
    await page.unroute(publisher,hold);
  }
  await page.route(publisher,success);
  await button(failed,'重试').click();
  await sheet.locator('[data-layer=current] '+ready).waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({state:'hidden'});
  await cards.first().locator(ready).waitFor();
  assert.equal(await cards.last().locator('img').count(),0);
  assert.deepEqual((await read()).userPlaces,before.userPlaces);
  assert.deepEqual((await read()).favorites,before.favorites);
});

await scenario('portraits',async({page,root,read,calls})=>{
  const before=await read();
  const names=before.userPlaces.map(p=>p.name);
  await button(root,'打开想去清单，已收藏 4 处').click();
  for(const name of names){
    const tile=card(root,name);
    await tile.scrollIntoViewIfNeeded();
    await tile.locator('img[data-ready]').first().waitFor();
  }
  await page.getByRole('tab',{name:'旅行手记',exact:true}).click();
  const reader=page.frameLocator('iframe[title="旅行手记阅读版"]');
  const images=reader.locator('article[id^=site] figure img[src^="data:image/"]');
  await images.nth(3).waitFor({state:'attached'});
  assert.equal(await images.count(),4);
  for(const image of await images.all()){
    await image.scrollIntoViewIfNeeded();
    assert(await image.evaluate(async img=>{await img.decode();return img.naturalWidth>80&&img.naturalHeight>40}));
  }
  // A source at the end of a long guide must not be stranded on its own sheet.
  await page.emulateMedia({media:'print'});
  try{
    const sources=reader.locator('article[id^=site] > .links:has(a)');
    assert.equal(await sources.count(),4);
    for(const source of await sources.all()){
      assert(await source.isVisible());
      assert.deepEqual(await source.evaluate(el=>{
        const style=getComputedStyle(el);
        return [style.breakBefore,style.breakInside];
      }),['avoid','avoid']);
    }
  }finally{await page.emulateMedia({media:'screen'})}
  for(const action of [/^带配图的手册/,/^网页手册/]){
    await button(page,'更多').first().click();
    await button(page.locator('.qds-options'),'导出笔记').click();
    const dialog=page.getByRole('dialog',{name:'导出笔记'});
    assert.equal(await dialog.getByRole('checkbox').count(),0);
    await dialog.getByRole('button',{name:action}).click();
    await dialog.waitFor({state:'hidden'});
  }
  const copies=await page.evaluate(()=>window.books.map(text=>{
    const doc=new DOMParser().parseFromString(text,'text/html');
    return Array.from(doc.querySelectorAll('article[id^=site]')).map(article=>({
      anchors:doc.querySelectorAll('nav a[href="#'+article.id+'"]').length,
      name:article.querySelector('h2').textContent,credit:article.querySelector('figure small')?.textContent,
      picture:article.querySelector('figure img')?.getAttribute('src')?.slice(0,18),
      links:Array.from(article.querySelectorAll('figure a'),a=>a.getAttribute('href'))
    }));
  }));
  assert.equal(copies.length,2);
  for(const copy of copies){
    assert.deepEqual(copy.map(c=>c.name).sort(),names.slice().sort());
    for(const site of copy){
      assert.equal(site.anchors,1);
      assert.match(site.picture,/^data:image\/(webp|jpeg)/);
      assert(site.links.some(h=>h.startsWith('https://commons.wikimedia.org/')));
      assert(site.links.some(h=>h.startsWith('https://creativecommons.org/')));
      assert.ok(site.credit);
    }
    assert.match(copy.find(site=>site.name==='隅田公園').credit,/Souka Kinmei/);
    assert.match(copy.find(site=>site.name==='大阪城公园').credit,/PekePON/);
  }
  const matches=await page.evaluate(async park=>{
    const {readSubjectPortrait}=await import('/ui/workbench/studio/VisitGuide.tsx');
    const moved={...park.point,lat:34.68197222,lon:135.53105556};
    return Promise.all([{}, {point:moved}, {point:{...park.point,openSource:park.point.openSource+'1'}},
      {local:'大阪城公園店'}, {kind:'咖啡'}, {region:'日本·京都'}, {point:{...park.point,personalPin:true}}]
      .map(async fields=>!!await readSubjectPortrait({...park,...fields})));
  },before.userPlaces.find(p=>p.name==='大阪城公园'));
  assert.deepEqual(matches,[true,false,false,false,false,false,false]);
  assert.deepEqual((await read()).userPlaces,before.userPlaces);
  assert.deepEqual(calls,[]);
});

for(const mode of ['card','trip'])await scenario(mode,async({page,root,read,calls})=>{
  const before=await read();
  const jump=button(root,'打开想去清单，已收藏 1 处');
  await jump.press('Enter');
  await root.getByRole('heading',{name:'想去清单'}).waitFor();
  const saved=page.getByRole('tab',{name:'想去 1',exact:true});
  assert(await saved.evaluate(b=>b===document.activeElement&&b.matches(':focus-visible')),'keyboard handoff to 想去');
  await page.keyboard.press('Tab');
  assert(await button(page,'其他旅行视图').evaluate(b=>b===document.activeElement));
  const tile=card(root,'清水寺');
  await tile.locator('img[data-ready]').first().waitFor();
  await tile.locator('.qds-tile-open').press('Enter');
  const sheet=page.locator('dialog.qds-place-sheet[open]');
  await sheet.locator('.qds-gallery img[data-ready]').first().waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({state:'hidden'});
  assert.equal(await read().then(s=>s.favorites.length),1);
  assert.deepEqual((await read()).userPlaces,before.userPlaces);
  assert.deepEqual(calls,[],mode+' must not look up a supplement');
  if(mode==='trip'){
    await page.getByRole('tab',{name:'探索',exact:true}).click();
    await button(root,'搜索地点库').press('Enter');
    const box=root.getByRole('searchbox',{name:'在地点库搜索'});
    await box.fill('京都');
    await box.press('Enter');
    await page.waitForFunction(()=>!document.querySelector('.qds-catalog-search [aria-busy="true"]'));
    await root.getByRole('region',{name:'地点库搜索结果'}).waitFor();
    assert.equal(calls.length,1);
    const scope=placeSources(calls[0].question);
    assert(scope.localOnly&&scope.open&&!scope.cloud&&!scope.web&&!scope.google);
    assert(!calls[0].question.includes('自由行'));
    assert.equal(await box.inputValue(),'京都');
  }
});

await scenario('branches',async({page,root,open,read,calls})=>{
  const jump=button(root,'打开想去清单，已收藏 2 处');
  const check=async()=>{
    const tiles=root.locator('.qds-explore .qds-tile');
    await tiles.nth(1).locator('[data-sketch=cafe]').waitFor();
    const cards=await tiles.evaluateAll(elements=>elements.map(el=>{
      const actions=[...el.querySelectorAll('.qds-tile-open,.qds-fave,.qds-add')];
      return {id:el.dataset.ideaKey,body:el.querySelector('.qds-summary').textContent,
        artwork:el.querySelector('[data-sketch=cafe]').innerHTML,
        date:el.querySelector('time.qds-snapshot')?.dateTime,
        described:actions.map(action=>document.getElementById(action.getAttribute('aria-describedby'))?.textContent)};
    }));
    assert.equal(cards.length,2);
    assert.notEqual(cards[0].artwork,cards[1].artwork);
    assert.notEqual(cards[0].id,cards[1].id);
    for(const card of cards){
      assert.match(card.body,/京都站[东西]侧，直线约 .*每天 11:00–17:30/);
      assert.equal(card.date,'2026-12-29');
      assert.deepEqual(card.described,Array(3).fill(card.body));
    }
    assert.notEqual(cards[0].body,cards[1].body);
    return cards;
  };
  const before=await read();
  await jump.press('Enter');
  const initial=await check();
  assert(await page.getByRole('tab',{name:'想去 2',exact:true}).evaluate(b=>b===document.activeElement));
  await button(root,'列表视图').press('Enter');
  await page.setViewportSize({width:360,height:810});
  await waitPaint(page);
  assert.deepEqual(await check(),initial);
  await page.setViewportSize({width:1280,height:860});
  await open();
  await jump.press('Enter');
  assert.deepEqual(await check(),initial);
  assert.deepEqual((await read()).favorites,before.favorites);
  assert.deepEqual(calls,[]);
});

await scenario('scenes',async({page,root,read,calls})=>{
  const saved=await read();
  await button(root,'打开想去清单，已收藏 4 处').click();
  const tiles=root.locator('.qds-explore .qds-tile');
  for(const kind of ['bar','market','dining','ticket']){
    const art=tiles.locator('[data-sketch='+kind+']');
    await art.waitFor();
    const tile=tiles.filter({has:page.locator('[data-sketch='+kind+']')});
    assert.equal(await tile.getByText('示意图',{exact:true}).count(),1);
    assert.equal(await tile.locator('img').count(),0);
  }
  const bar=tiles.filter({has:page.locator('[data-sketch=bar]')});
  const action=bar.locator('.qds-tile-open');
  const glint=bar.locator('.qds-sketch-glint').first();
  await action.hover();
  await waitPaint(page);
  assert.equal(await glint.evaluate(el=>getComputedStyle(el).transform),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-sketch=bar] .qds-sketch-glint')).transform!=='none');
  await page.emulateMedia({reducedMotion:'reduce'});
  await waitPaint(page);
  assert.equal(await glint.evaluate(el=>getComputedStyle(el).transform),'none');
  assert.deepEqual((await read()).userPlaces,saved.userPlaces);
  // A vanishing heart must not put the next destructive action under
  // Space. The detail dialog must also return to the surviving card.
  const opens=tiles.locator('.qds-tile-open');
  const names=await opens.evaluateAll(nodes=>nodes.map(b=>b.ariaLabel));
  await tiles.nth(1).locator('.qds-fave').press('Space');
  const adjacent=button(root,names[2]);
  await adjacent.and(page.locator(':focus-visible')).waitFor();
  assert.equal((await read()).favorites.length,3);
  await page.keyboard.press('Space');
  const sheet=page.locator('.qds-place-sheet[open]');
  await sheet.waitFor();
  assert.equal((await read()).favorites.length,3);
  await sheet.locator('.qds-fave').press('Enter');
  await sheet.locator('.qds-fave[aria-pressed=false]').waitFor();
  await page.keyboard.press('Escape');
  await button(root,names[3]).and(page.locator(':focus-visible')).waitFor();
  await page.setViewportSize({width:320,height:640});
  await tiles.last().locator('.qds-fave').press('Space');
  await button(root,names[0]).and(page.locator(':focus-visible')).waitFor();
  await tiles.first().locator('.qds-fave').press('Space');
  await button(root,'去探索').and(page.locator(':focus-visible')).waitFor();
  assert.equal((await read()).favorites.length,0);
  await page.keyboard.press('Enter');
  await page.getByRole('tab',{name:'探索',exact:true}).and(page.locator(':focus-visible')).waitFor();
  assert.deepEqual(calls,[]);
});

await scenario('empty',async({page,root,open,read,calls})=>{
  const before=await read();
  await button(root,'搜索地点库').press('Enter');
  const box=root.getByRole('searchbox',{name:'在地点库搜索'});
  const results=root.getByRole('region',{name:'地点库搜索结果'});
  const add=button(results,'手动添加地点');
  async function find(q){
    await box.fill(q);
    await box.press('Enter');
    await results.locator('xpath=self::*[@aria-busy="false"]').waitFor();
  }
  await find('京都借阅');
  await results.getByText(/未允许/).waitFor();
  assert.equal(await add.count(),0);
  await find('京都超市');
  await results.getByText(/无法按这些条件精确查找/).waitFor();
  await add.waitFor();
  assert.equal(await button(results,'查看京都全部地点').count(),0);
  await button(results,'修改搜索词').press('Enter');
  assert.equal(await box.inputValue(),'京都超市');
  await find('只查云库，京都超市');
  await results.getByText(/无法按这些条件精确查找/).waitFor();
  assert.equal(await add.count(),0);
  for(const limit of ['只查云库','不查云库','只查本机','不要图片']){
    await find(limit+'，京都美食');
    await results.getByText(/没有匹配/).waitFor();
    assert.equal(await button(results,'查看京都全部地点').count(),0,'do not drop source exclusions');
    assert.equal(await add.count(),0);
    await button(results,'修改搜索词').press('Enter');
    assert.equal(await box.inputValue(),limit+'，京都美食');
  }
  await find('京都美食');
  await button(results,'查看京都全部地点').waitFor();
  await add.waitFor();
  const suggestion=button(results,'查日本 · 飞驒高山');
  for(const q of ['只查本机，高山','高山，不要图片','张家','冰岛']){
    await find(q);
    assert.equal(await suggestion.count(),0);
  }
  const previous=calls.length;
  await find('高山');
  await suggestion.waitFor({timeout:3000});
  assert.equal(await box.inputValue(),'高山');
  assert.equal(calls.length,previous+1,'showing a possible name must not issue another query');
  assert.equal(calls.at(-1).question,'高山');
  await suggestion.press('Enter');
  await results.locator('xpath=self::*[@aria-busy="false"]').waitFor();
  assert.equal(await box.inputValue(),'飞驒高山');
  assert.deepEqual(calls.slice(previous+1).map(r=>[r.question,r.area]),[['飞驒高山','']]);
  assert.deepEqual(await read(),before);
  await find('海湾散步');
  await results.getByText(/没认出地点/).waitFor();
  const requests=calls.length;
  await add.press('Enter');
  const dialog=page.getByRole('dialog',{name:'手动添加地点'});
  const name=dialog.getByRole('textbox',{name:'地点名称'});
  await name.and(page.locator(':focus-visible')).waitFor();
  assert.equal(await name.inputValue(),'');
  assert.equal(await dialog.getByLabel('粘贴地点资料').count(),0);
  assert(await button(dialog,'存到想去').isDisabled());
  await name.fill('临时地点');
  await name.press('Escape');
  await add.and(page.locator(':focus-visible')).waitFor();
  assert.equal(await box.inputValue(),'海湾散步');
  assert.deepEqual(await read(),before);
  await add.press('Enter');
  await name.waitFor();
  await page.setViewportSize({width:375,height:730});
  await page.locator('.qds-work[data-compact]').waitFor();
  assert(await page.locator('.qds-paper').isVisible(),'keep the originating page when resizing a dialog');
  await name.fill('海湾公园');
  const region=dialog.getByLabel('所在地区');
  assert.equal(await region.inputValue(),'','do not assume the destination from the last trip search');
  await region.fill('函馆');
  await dialog.getByLabel('地点简介').fill('傍晚沿堤散步，拍夕阳。');
  await button(dialog,'存到想去').press('Enter');
  const sheet=page.locator('.qds-place-sheet[open]');
  await sheet.getByText('海湾公园',{exact:true}).first().waitFor();
  assert(await sheet.locator('.qds-empty-gallery .qds-illustration').isVisible(),'manual places need a labelled cover in the sheet');
  assert.equal(await sheet.locator('.qds-no-image').count(),0);
  await page.keyboard.press('Escape');
  await button(root,'搜索地点库').and(page.locator(':focus-visible')).waitFor();
  const saved=await read();
  assert.equal(saved.userPlaces.length,1);
  assert.deepEqual(saved.favorites,[saved.userPlaces[0].key]);
  assert.equal(saved.userPlaces[0].name,'海湾公园');
  assert.equal(saved.userPlaces[0].region,'函馆');
  assert(!JSON.stringify(saved).includes('海湾散步'));
  assert.equal(calls.length,requests,'no automatic lookup');
  await open();
  await button(root,'打开想去清单，已收藏 1 处').press('Enter');
  const tile=card(root,'海湾公园');
  await tile.locator('[data-place-cover] .qds-illustration').waitFor();
  assert((await tile.innerText()).includes('傍晚沿堤散步'));
  assert.deepEqual((await read()).favorites,saved.favorites);
  await verifyManualBook({page,tile,read});
  assert.equal(calls.length,requests);
});

for(const saved of [false,true])await scenario('retry',async({page,root,open,read,calls})=>{
  // An empty wish list is a first-class place to look something up.
  if(saved){
    await button(root,'打开想去清单，已收藏 0 处').press('Enter');
    await page.setViewportSize({width:320,height:760});
    await waitPaint(page);
  }
  await button(root,'搜索地点库').press('Enter');
  const box=root.getByRole('searchbox',{name:'在地点库搜索'});
  await box.fill('京都');
  assert.equal(calls.length,0);
  await box.press('Enter');
  const results=root.getByRole('region',{name:'地点库搜索结果'});
  await results.getByText('地点查询超时，请重试').waitFor();
  assert.equal(calls.length,1);
  await button(results,'重试').press('Enter');
  const tile=card(results,'清水寺');
  await tile.locator('img[data-ready]').first().waitFor();
  assert.deepEqual(calls,[calls[0],calls[0]]);
  await tile.locator('.qds-fave').press('Enter');
  if(saved){
    await button(results,'返回列表').press('Enter');
    await waitPaint(page);
    const tab=page.getByRole('tab',{name:'想去 1',exact:true});
    assert(await tab.evaluate(el=>{
      const rect=el.getBoundingClientRect(),nav=el.parentElement.getBoundingClientRect();
      return rect.left>=nav.left-1&&rect.right<=nav.right+1;
    }),'new count stays inside the narrow tab strip');
    await page.setViewportSize({width:1280,height:860});
    await waitPaint(page);
  }else await button(root,'打开想去清单，已收藏 1 处').press('Enter');
  assert.equal((await read()).favorites.length,1);
  await button(root,'搜索想去清单').press('Enter');
  const filter=root.getByRole('searchbox',{name:'在想去中找'});
  await filter.fill('清水寺　 京都');
  await card(root,'清水寺').locator('img[data-ready]').first().waitFor();
  assert.equal(calls.length,2);
  await button(root,'搜索地点库').press('Enter');
  await box.fill('清水寺');
  assert.equal(calls.length,2,'editing a catalogue query must not trigger a request');
  await box.press('Enter');
  await card(results,'清水寺').locator('img[data-ready]').first().waitFor();
  assert.equal(await results.locator('.qds-tile').count(),1);
  await button(results,'返回列表').press('Enter');
  assert.equal(await filter.inputValue(),'清水寺　 京都');
  assert(await button(root,'搜索地点库').evaluate(el=>el===document.activeElement));
  assert.equal(calls.length,3);
  await filter.fill('未收藏的地点');
  await card(root,'清水寺').waitFor({state:'hidden'});
  await button(root,'清除筛选').press('Enter');
  await button(root,'搜索想去清单').and(page.locator(':focus-visible')).waitFor();
  await page.keyboard.press('Enter');
  await filter.fill('未收藏的地点');
  await filter.press('Escape');
  await card(root,'清水寺').locator('img[data-ready]').first().waitFor();
  assert(await button(root,'搜索想去清单').evaluate(el=>el===document.activeElement));
  const before=await read();
  await open();
  await button(root,'打开想去清单，已收藏 1 处').press('Enter');
  await card(root,'清水寺').locator('img[data-ready]').first().waitFor();
  assert.deepEqual((await read()).favorites,before.favorites);
  assert.equal(calls.length,3);
});
