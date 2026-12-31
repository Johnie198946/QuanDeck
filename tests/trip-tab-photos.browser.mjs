import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {queryPlaces} from '../desktop/app/travel-search.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import refs from '../src/data/atlasPhotoRefs.json' with {type:'json'};

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const storage='quandeck.personal-knowledge.v1';
const museum='https://www.openstreetmap.org/way/290375264';
const entries=[
  ['三宁坂','日本·京都府京都市','街道','産寧坂'],
  ['三年二坂','日本·京都','街区','三年二坂'],
  ['二年坂','日本·京都','街道','二寧坂'],
  ['大牧温泉','日本·富山','温泉旅馆','大牧温泉観光旅館'],
  ['庄川峡游览小牧港','日本·富山','乘船处','小牧港'],
  ['京都铁道博物馆','日本·京都','博物馆','京都鉄道博物館']
];
const summaries=['沿石阶逛京都东山老街','三年坂与二年坂可步行串游','沿坡道看町屋和小店','在大牧港下船后前往温泉旅馆','前往大牧温泉的上船处','看看馆内展出的历代列车'];
const shape=readTravelReceipt({area:'日本',answer:'旅途中的几处停留。',
  sources:[['ref','京都铁道博物馆',museum]],
  places:entries.map(([name,region,kind,local],i)=>['p'+i,name,region,kind,summaries[i],i===5?'ref':'',local])});
assert.equal(shape.places.length,entries.length);
const title='旧地点卡片回读';
await withIsolatedPage({viewport:{width:1440,height:960},locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(9000);
  const errors=[],requests=[],reads=[];
  await page.exposeFunction('readTestPage',async request=>{
    if(request.kind!=='catalog')return {rows:[]};
    reads.push(request.question);
    const answer=await queryPlaces(fixtureCatalog,request);
    // Simulate a historical map hit with no attached album.
    return {...answer,rows:answer.rows.map(row=>({...row,photo:undefined}))};
  });
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    if(new URL(r.request().url()).origin===origin)return r.continue();
    requests.push(new URL(r.request().url()).hostname);
    return r.abort();
  });
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const tab=async name=>{
    if(name==='想去'){
      await button('其他旅行视图').click();
      await button('想去',page.locator('.qds-options')).click();
      await page.getByRole('heading',{name:'想去清单',exact:true}).waitFor();
    }else await page.getByRole('tab',{name,exact:true}).click();
  };
  const open=async()=>{
    await page.reload({waitUntil:'domcontentloaded'});
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click({timeout:60000});
    await button(title).click();
    await page.getByRole('tablist',{name:'笔记视图'}).waitFor();
  };
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio,storage);
  const explore=page.locator('.qds-explore');
  const tile=name=>explore.locator('.qds-tile').filter({has:page.locator('.qds-tile-open strong').filter({hasText:name})}).first();
  const dimensions=async(name)=>{
    const card=tile(name);
    await card.scrollIntoViewIfNeeded();
    const photo=card.locator('.qds-visual img[data-ready]').first();
    await photo.waitFor();
    return photo.evaluate(async i=>{
      await i.decode();
      const rect=i.getBoundingClientRect();
      return {url:i.currentSrc,w:i.naturalWidth,h:i.naturalHeight,visible:rect.width>100&&rect.height>60&&getComputedStyle(i).opacity!=='0'};
    });
  };
  const photoSet=async(view)=>{
    await tab(view);
    const list=[];
    for(const [name] of entries){
      const {w,h,url,visible}=await dimensions(name);
      assert(w>=300&&h>=160&&visible&&url.startsWith(origin+'/'),name+' '+w+'x'+h);
      list.push(url);
    }
    assert.notEqual(list[0],list[2]);
    assert.notEqual(list[3],list[4]);
    const pair=tile('三年二坂').locator('.qds-photo-pair img[data-ready]');
    await pair.nth(1).waitFor();
    assert.deepEqual(await pair.evaluateAll(items=>items.map(i=>[i.alt,i.currentSrc])),[['三年坂',list[0]],['二年坂',list[2]]]);
    console.log(view,list.length,'decoded');
    return list;
  };
  try{
    await page.goto(origin,{timeout:90000});
    await page.getByRole('navigation',{name:'主导航'}).waitFor({timeout:60000});
    await page.evaluate(async({k,shape,title,museum})=>{
      if(window.quandeckDesktop||JSON.parse(localStorage.getItem(k)||'{}').notes?.length)throw Error('Use an empty test profile');
      const {newStudio,studioPlaces}=await import('/src/data/travelStudio.ts');
      const at=new Date().toISOString(),id='card-test',seed='日本旅行卡片';
      const turn={at,id:'first',mode:'ideas',question:'推荐日本的几个地点',dialogue:true,result:{
        at,requestId:'first',revision:1,noteId:id,mode:'ideas',sourceIds:[id+'@1'],stats:[],raw:'',shape}};
      const studio={...newStudio(seed,true),trip:{destination:'日本',days:2,when:'春天',companions:''},turns:[turn]};
      const original=studioPlaces(studio),last=original.find(p=>p.name==='京都铁道博物馆');
      last.added={lookup:false};
      last.point={...last.point,lon:135.7425,lat:34.9872222};
      last.sources=[['ref','京都铁道博物馆',museum]];
      last.profile.localPicturesOnly=true;
      last.profile.catalogAt=at;
      studio.userPlaces=[last];
      studio.favorites=original.map(p=>p.key);
      const note={id,title,body:seed,revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,studio};
      localStorage.setItem(k,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{k:storage,shape,title,museum});
    await open();
    const before=await read();
    assert.equal(before.favorites.length,6);
    const first=await photoSet('探索');
    if(process.env.QUANDECK_UI_OUTPUT)await explore.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/explore.png'});
    assert.deepEqual(await photoSet('想去'),first);
    if(process.env.QUANDECK_UI_OUTPUT)await explore.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/saved.png'});
    await tile('三年二坂').locator('.qds-tile-open').click();
    const details=page.locator('dialog.qds-place-sheet[open]');
    await details.locator('.qds-gallery img[data-ready]').first().waitFor();
    assert.match(await details.innerText(),/Aporon999/);
    await button('关闭详情',details).click();
    await tile('庄川峡游览小牧港').locator('.qds-tile-open').click();
    await details.locator('.qds-gallery img[data-ready]').first().waitFor();
    assert.match(await details.innerText(),/Hirorinmasa/);
    await button('关闭详情',details).click();
    await open();
    assert.deepEqual(await photoSet('想去'),first);
    assert.deepEqual(await photoSet('探索'),first);
    const after=await read();
    assert.deepEqual(after.favorites,before.favorites);
    assert.deepEqual(after.userPlaces,before.userPlaces);
    assert.deepEqual(after.turns[0].result.shape,before.turns[0].result.shape);
    assert.deepEqual(reads,[]);
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS old public aliases, separate ferry and onsen, guide pin, reload with no network or note changes');
    await page.evaluate(k=>{
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(k),
        compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
        travelPlaces:window.readTestPage,notePlaceGuide:async()=>({photos:[]}),
        onNoteAnswerProgress:()=>()=>{}
      };
    },storage);
    await button('搜索地点库',explore).click();
    const field=explore.getByRole('searchbox',{name:'在地点库搜索'});
    await field.fill('清水寺');
    await field.press('Enter');
    const found=await dimensions('清水寺');
    assert(found.visible&&found.w>=300);
    await button('想去 · 清水寺',explore).click();
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.favorites.length===7,storage);
    for(const reload of [false,true]){
      if(reload)await open();
      await tab('想去');
      if(!await tile('清水寺').count())await explore.locator('.qds-more').click();
      assert.deepEqual(await dimensions('清水寺'),found);
      await tab('探索');
      if(!await tile('清水寺').count())await explore.locator('.qds-more').click();
      assert.deepEqual(await dimensions('清水寺'),found);
    }
    assert.deepEqual(reads,['清水寺']);
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
    console.log('PASS direct search, favourite, saved and explore tabs, reopen, no external request');

    // Old receipts may still have the Commons URL when the native image
    // cache is missing. A failed cache read must not suppress the packaged
    // image of the same verified subject or cause an external request.
    const photo=refs.images.find(r=>r.name==='清水寺').photo;
    await page.evaluate(({k,photo})=>{
      const data=JSON.parse(localStorage.getItem(k));
      const place=data.notes[0].studio.userPlaces.find(p=>p.name==='清水寺');
      place.profile.localPicturesOnly=true;
      place.profile.photos=[{...photo,localOnly:true}];
      localStorage.setItem(k,JSON.stringify(data));
    },{k:storage,photo});
    await open();
    const stale=await read();
    assert(stale.userPlaces.find(p=>p.name==='清水寺').profile.photos[0]?.localOnly);
    for(const view of ['想去','探索']){
      await tab(view);
      if(!await tile('清水寺').count())await explore.locator('.qds-more').click();
      assert.deepEqual(await dimensions('清水寺'),found);
    }
    await tile('清水寺').locator('.qds-tile-open').click();
    await details.locator('.qds-gallery img[data-ready]').first().waitFor();
    assert((await details.innerText()).includes(photo.credit));
    assert.deepEqual((await read()).userPlaces,stale.userPlaces);
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
    console.log('PASS missing native preview, equal URL, licensed fallback on both tabs and in detail');

    // Populate the two tabs via the real catalog converter. Alternate
    // between the current form and older receipts that only kept sources.
    const {covers}=refs;
    assert.equal(covers.length,24);
    for(let i=0;i<covers.length;i+=6){
      const group=covers.slice(i,i+6);
      await page.evaluate(async({k,group})=>{
        const {atlasPlace}=await import('/src/data/tripCatalog.ts');
        const data=JSON.parse(localStorage.getItem(k));
        const studio=data.notes[0].studio;
        studio.turns=[];
        studio.userPlaces=group.map(({ref,label,local,area,point,kind},index)=>{
          const place=atlasPlace({name:label,region:area,kind,local,point,source:'https://www.openstreetmap.org/'+ref,
            reason:'地图地点示例',play:'阅读公开地点介绍',localPicturesOnly:true,recorded:Math.floor(Date.now()/1000)-60},[]);
          if(index%2)delete place.point.openSource;
          return place;
        });
        studio.favorites=studio.userPlaces.map(p=>p.key);
        localStorage.setItem(k,JSON.stringify(data));
      },{k:storage,group});
      await open();
      const original=await read();
      for(const view of ['探索','想去']){
        await tab(view);
        for(const entry of group){
          const result=await dimensions(entry.label);
          const filename=entry.jpeg?'open-images/'+entry.jpeg+'.jpg':entry.photo.preview+'.webp';
          assert(result.w>279&&result.h>144&&result.visible&&result.url===origin+'/travel/'+filename,entry.label+' '+result.url);
        }
        if(i===18&&process.env.QUANDECK_UI_OUTPUT)
          await explore.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/checked-'+(view==='探索'?'explore':'saved')+'.png'});
      }
      await open();
      await tab('想去');
      for(const entry of group)assert((await dimensions(entry.label)).visible);
      const after=await read();
      assert.deepEqual(after.userPlaces,original.userPlaces);
      assert.deepEqual(after.favorites,original.favorites);
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
    console.log('PASS 24 reviewed map covers in both tabs and after reopening with no network');
  }catch(error){
    console.error('Tab photo check',errors,requests,(await page.locator('body').innerText()).slice(-340));
    throw error;
  }
});
