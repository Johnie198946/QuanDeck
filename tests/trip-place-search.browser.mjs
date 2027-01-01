// The Agent decides that the user wants recommendations, then holds its
// answer. Only the first line can start the parallel catalogue read.
import assert from 'node:assert/strict';
import {runRoute,withTestTimes} from './fixtures/trip-timing.mjs';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {queryPlaces} from '../desktop/app/travel-search.mjs';
import {createOnlineClient} from '../desktop/app/online-client.mjs';
const live=process.env.QUANDECK_TEST_LIVE_ATLAS==='1';
const api=live?createOnlineClient({fetcher:async(url,options)=>{
  const started=performance.now();
  try{
    const response=await fetch(url,options);
    console.log('HTTPS',response.status,'headers ms',Math.round(performance.now()-started));
    return response;
  }catch(error){
    console.warn('HTTPS transport',error.cause?.code||error.name,'ms',Math.round(performance.now()-started));
    throw error;
  }
}}).travelCatalog():fixtureCatalog;
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withBrowser(async newPage=>{
  for(const entry of process.env.QUANDECK_ROUTE_ONLY?['route']:['home-chat','notes-explore','route']){
    const page=await newPage({viewport:{width:1480,height:920},locale:'zh-CN',reducedMotion:entry==='route'?'no-preference':'reduce'});
    const errors=[],calls=[],jobs=new Map();
    const b=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
    const tab=name=>page.getByRole('tab',{name,exact:true});
    const data=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key))?.notes??[],key);
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>{
      const url=r.request().url();
      const photo=/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[0-9a-f]{64}\.(?:webp|jpg|png)$/.test(url);
      const basemap=entry==='route'&&process.env.QUANDECK_TEST_RASTER==='1'&&
        /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(url);
      return new URL(url).origin===origin||live&&(photo||basemap)?r.continue():r.abort();
    });
    const searches=[];
    let cleanup;
    if(entry==='route'&&live&&process.env.QUANDECK_TEST_TERRAIN==='1'){
      const {registerRouteArtService}=await import('../desktop/app/route-art-service.mjs');
      const {mkdtemp,rm}=await import('node:fs/promises');
      const {tmpdir}=await import('node:os');
      const {join}=await import('node:path');
      const profileDir=await mkdtemp(join(tmpdir(),'qd-route-test-'));
      const pending=new Set();
      let readTile;
      const close=registerRouteArtService((id,read)=>{
        if(id==='route-art-tile')readTile=async tile=>{
          assert.equal(tile.vectorOnly,true);
          const response=read(tile);pending.add(response);
          try{return await response}finally{pending.delete(response)}
        };
      },{profileDir});
      cleanup=async()=>{await Promise.allSettled([...pending]);close();await rm(profileDir,{recursive:true,force:true})};
      try{await page.exposeFunction('loadTravelTile',readTile)}catch(error){await cleanup();throw error}
    }
    const catalog={async search(keys,signal,page){
      const request={keys,page,ms:0};
      searches.push(request);
      const begin=performance.now();
      const response=await api.search(keys,signal,page);
      request.ms=Math.round(performance.now()-begin);
      if(live)console.log('read',entry,'keys',keys.length,'page',page??0,'items',response.items.length,'ms',request.ms);
      assert.ok(!response.local&&response.items.length);
      return entry==='route'&&!live?withTestTimes(response):response;
    }};
    const more=Promise.withResolvers();
    let held=false;
    let guideReads=0;
    const firstGuide=Promise.withResolvers();
    await page.exposeFunction('searchTrip',async request=>{
      if(!live&&entry==='home-chat'&&request.nearPage===1){
        held=true;await more.promise;
        return {unavailable:true,rows:[]};
      }
      if(!live&&request.kind==='guide'){
        guideReads++;
        if(guideReads>1)return {rows:[],unavailable:true};
        if(entry==='home-chat')await firstGuide.promise;
        return queryPlaces({search:([key])=>({items:[{
          name:request.question,source:request.center,region:request.area,key,atlas:1,
          recorded:Math.floor(Date.now()/1000),
          guide:{checked:Math.floor(Date.now()/1000),references:[['示例来源',request.center]],
            location:{system:'GCJ02',xy:[111.5,32.4],scope:'area',label:'测试区域',
              source:'https://m.ctrip.com/webapp/you/sight/demo/123.html'},
            gallery:['查看示例实景',request.center],
            food:'示例山菜汤与焙茶。',activity:'沿开放村道看老屋。',transit:'先核实回程巴士班次。',
            stay:'选择靠近车站的旅馆。',caution:'下雪后不要走未开放的支路。'},
        }]})},request);
      }
      return queryPlaces(catalog,request);
    });
    await page.exposeFunction('submitPlace',async(input,note,discovery,route)=>{
      const {requestId,noteId}=input;
      const done=Promise.withResolvers(),controller=new AbortController();
      const job={done,controller};
      jobs.set(requestId,job);
      let sent=Promise.resolve();
      assert(discovery);
      try{
        const answer=await composeStudio(input,{
          trip:true,current:()=>true,signal:controller.signal,connection:{tool:'codex',connectionId:'test-connection'},
          route:route&&{...route,catalog},discovery:{...discovery,catalog},
          progress:studio=>{sent=sent.then(()=>page.evaluate(e=>window.sendProgress(e),{requestId,noteId,studio}))},
          assist:async (request,progress)=>{
            calls.push(requestId);
            const intent='[[qd:places]]\n';
            progress({text:intent});
            const answer=await done.promise;
            controller.signal.throwIfAborted();
            return {projectId:request.projectId,requestId,connectionId:'test-connection',
              tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'simulated',
              output:{answer:intent+answer}};
          },
        });
        await sent;
        return answer;
      }finally{jobs.delete(requestId)}
    });
    await page.exposeFunction('stopPlace',id=>{
      const job=jobs.get(id);
      job?.controller.abort();job?.done.resolve('不应显示');
      return {requestId:id,stopped:true};
    });
    try{
      await page.goto(origin);
      const nav=page.getByRole('navigation',{name:'主导航'});
      await nav.waitFor();
      if(entry!=='home-chat')await b('帮你记',nav).click();
      await page.evaluate(async key=>{
        const {admitDiscovery}=await import('/src/data/tripDiscovery.ts');
        const {tripPlaceScope}=await import('/src/data/tripPlaceScope.ts');
        const {outlineScope}=await import('/src/data/tripOutline.ts');
        window.quandeckDesktop={
          travelPlaces:window.searchTrip,atlasArtTile:window.loadTravelTile,
          readKnowledge:async()=>localStorage.getItem(key),
          compareKnowledge:async(before,after)=>{
            if(localStorage.getItem(key)!==before)return false;
            localStorage.setItem(key,after);return true;
          },
          onNoteAnswerProgress:handler=>{window.sendProgress=handler;return ()=>{}},
          stopAssistant:window.stopPlace,
          composeStudio:async input=>{
            const note=input.discovery?admitDiscovery(input).note:
              JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===input.noteId);
            const s=note.studio,t=s.turns.at(-1);
            return window.submitPlace(input,note,tripPlaceScope(s,t),outlineScope(s,t));
          },
        };
      },key);
      if(entry==='route'){
        await runRoute({page,b,tab,data,jobs,searches,calls,nav,live});
        assert.deepEqual(errors,[]);
        continue;
      }
      const seed=page.getByLabel('写下想法',{exact:true});
      const request='我想去日本，帮我推荐几个景点';
      await seed.fill(request);
      const began=performance.now();
      await seed.press('Enter');
      await page.locator('.qds-suggestions .qds-suggestion').first().hover();
      await b('聊天中想去 · 清水寺').click({trial:true});
      const initial=performance.now()-began;
      const admitted=await data();
      assert.equal(admitted.length,1);
      assert.equal(admitted[0].studio.turns[0].question,request);
      assert.equal(admitted[0].studio.turns[0].result,undefined);
      assert.equal(calls.length,1);
      const chat=page.locator('textarea[placeholder*="继续说"]:visible').first();
      const explore=page.locator('.qds-explore');
      const input=entry==='home-chat'?chat:page.getByLabel('说说想玩什么',{exact:true});
      if(entry==='notes-explore'){
        await tab('探索').click();
        assert.equal(await input.count(),0);
        await page.getByRole('button',{name:/收起侧栏|收起一起梳理/}).first().click();
      }
      await input.fill('帮我推荐小众温泉');
      const follow=performance.now();
      await input.press('Enter');
      if(entry==='notes-explore')await b('展开一起梳理').click();
      await page.locator('.qds-suggestions .qds-suggestion').filter({hasText:'福地温泉'}).first().hover();
      await b('聊天中想去 · 福地温泉').click({trial:true});
      console.log(entry,'clickable ms',Math.round(initial),Math.round(performance.now()-follow));
      assert.equal(searches.length,2);
      assert(searches.every(e=>e.keys.length===1&&/^[0-9a-f]{64}$/.test(e.keys[0])));
      if(entry==='home-chat')await tab('探索').click();
      const tiles=explore.locator('.qds-tile strong');
      const first=await tiles.allTextContents();
      assert.equal(first.length,6);assert(first.every(n=>n.includes('温泉')));
      assert.equal(calls.length,2);
      assert.equal(jobs.size,2);
      if(!live&&entry==='home-chat'){
        const open=b('查看福地温泉',explore);
        await open.focus();
        await open.press('Enter');
        const dialog=page.getByRole('dialog',{name:'福地温泉 · 地点详情'});
        const supplement=dialog.getByRole('region',{name:'吃住与出行攻略'});
        const sources=dialog.locator('.qds-desc > details.qds-sources').last();
        await sources.locator('summary').click();
        const source=sources.locator('a').first();
        await source.focus();
        const readingPosition=()=>source.evaluate(a=>{
          const b=a.getBoundingClientRect();
          return {href:a.href,y:Math.round(b.y),focused:a===document.activeElement,
            readable:a.contains(document.elementFromPoint(b.x+5,b.y+b.height/2))};
        });
        const before=await readingPosition();
        assert(before.focused&&before.readable);
        firstGuide.resolve();
        await supplement.getByText('示例山菜汤与焙茶。',{exact:true}).waitFor();
        const after=await readingPosition();
        assert.equal(after.href,before.href);
        assert(after.focused&&after.readable&&Math.abs(before.y-after.y)<=2,
          '补充攻略不应推走正在阅读的来源 '+JSON.stringify({before,after}));
        for(const label of ['怎么去','住哪里','注意事项'])await supplement.getByText(label,{exact:true}).waitFor();
        await supplement.getByText('测试区域，仅供辨认方位，请另查入口。',{exact:true}).waitFor();
        const marker=supplement.getByRole('link',{name:/在地图查看区域参考/});
        await marker.focus();
        const map=new URL(await marker.getAttribute('href'));
        assert.equal(map.origin+map.pathname,'https://uri.amap.com/marker');
        assert.equal(map.searchParams.get('position'),'111.5,32.4');
        assert.equal(map.searchParams.get('coordinate'),'gaode');
        assert.equal(map.searchParams.get('name'),'测试区域');
        assert.equal(await supplement.getByRole('link',{name:/查看示例实景/}).getAttribute('rel'),'noreferrer');
        await supplement.locator('summary').click();
        assert.match(await supplement.getByRole('link',{name:/示例来源/}).getAttribute('href'),/^https:/);
        await supplement.getByRole('link',{name:/位置出处 · GCJ02/}).waitFor();
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        assert.equal(await open.evaluate(el=>el===document.activeElement),true);
        await open.click();
        await dialog.waitFor();
        for(let i=0;i<30&&guideReads===1;i++)await page.waitForTimeout(40);
        assert.equal(guideReads,2);
        assert.equal(await supplement.count(),0);
        await b('关闭详情',dialog).click();
        assert(!/示例山菜汤|测试区域|查看示例实景|sight\/demo/.test(JSON.stringify(await data())));
        console.log('PASS refreshed guide, sources, focus restoration, offline fallback and no persistence');
      }
      await b('想去 · 福地温泉',explore).click();
      await b('聊天中取消想去 · 福地温泉').waitFor();
      const snap=(await data())[0];
      assert.equal(snap.studio.favorites.length,1);
      assert.equal(snap.studio.turns[1].candidates.catalog.ready,true);
      assert(!snap.projectTripPlan);
      jobs.get(calls[0]).done.resolve('较早一轮的日本建议。');
      await page.getByText('较早一轮的日本建议。',{exact:true}).first().waitFor();
      assert.deepEqual(await tiles.allTextContents(),first);
      if(entry==='home-chat'){
        jobs.get(calls[1]).done.resolve('福地温泉适合多住一晚。');
        await page.getByText('福地温泉适合多住一晚。',{exact:true}).first().waitFor();
      }else{
        await b('停止建议').last().click();
        await page.getByText(/已停止补充建议/).waitFor();
      }
      assert.deepEqual(await tiles.allTextContents(),first);
      const after=(await data())[0],last=after.studio.turns.at(-1);
      assert.equal(last.result.stats.length,entry==='home-chat'?1:0);
      assert.deepEqual(last.result.shape.places.map(r=>r[1]),first);
      assert.deepEqual(after.studio.favorites,snap.studio.favorites);
      assert(!after.projectTripPlan);
      assert.equal(await page.getByText('不应显示').count(),0);
      if(entry==='home-chat'){
        await tab('想法').click();
        const ideas=page.getByRole('searchbox',{name:'搜索旅行地点'});
        assert.equal(await ideas.count(),0);
        await page.getByRole('button',{name:/收起侧栏|收起一起梳理/}).first().click();
        await ideas.fill('小众温泉');
        const title=page.locator('.qds-trip-hits .qds-hit-info b');
        await title.nth(5).waitFor();
        assert.deepEqual(await title.allTextContents(),first);
        await ideas.fill('');
        await b('展开一起梳理').click();
        await tab('地图').click();
        await b('搜索地图地点').click();
        const map=page.getByRole('searchbox',{name:'搜索地图地点'});
        const names=page.locator('.qds-map-options b');
        const m=performance.now();
        await map.fill('小众温泉');
        await names.nth(5).waitFor();
        console.log('map results ms',Math.round(performance.now()-m));
        assert.deepEqual(await names.allTextContents(),first);
        await map.fill('平湯温泉');
        await names.filter({hasText:'平汤温泉'}).first().click();
        const nearby=performance.now();
        await b('查附近').click();
        const museum=page.locator('.qds-map-options b').filter({hasText:'平汤民俗馆'});
        await museum.click({trial:true});
        console.log('nearby clickable ms',Math.round(performance.now()-nearby));
        if(!live){
          assert.equal(held,true);
          more.resolve();
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          assert.equal(await museum.isVisible(),true);
        }
        assert(!(await names.allTextContents()).includes('平汤温泉'));
        assert.equal(calls.length,2);
        await tab('探索').click();
        await b('安排福地温泉',explore).click();
        const editor=page.locator('.qds-plan-editor');
        await editor.locator('footer .qr-primary-action').click();
        await editor.waitFor({state:'hidden'});
        await tab('行程').click();
        const stopNames=async()=>((await data())[0]?.projectTripPlan?.days??[]).flatMap(day=>day.items.map(item=>item.title));
        assert.deepEqual(await stopNames(),['福地温泉']);
        await page.reload();
        await nav.waitFor();
        assert.deepEqual(await stopNames(),['福地温泉']);
        assert.equal((await data())[0].studio.favorites.length,1);
        console.log('PASS ideas, map, alias, nearby, save day 1, reload and favourite');
      }else{
        // A conversation can get its first candidates before the map code arrives.
        const gate=Promise.withResolvers();
        if(!live)await page.route('**/studio/MapPage.tsx*',async route=>{
          await gate.promise;
          await route.fallback();
        },{times:1});
        const map=page.locator('.qds-atlas');
        const names=map.locator('.qds-map-options b');
        const before=searches.length;
        try{
          await tab('地图').click();
          assert.equal(await map.getByRole('searchbox').count(),0);
          await chat.fill('平湯温泉');
          await chat.press('Enter');
          if(!live){
            await page.waitForFunction(key=>{
              const turn=JSON.parse(localStorage.getItem(key)).notes[0].studio.turns.at(-1);
              return turn.question==='平湯温泉'&&turn.candidates?.catalog?.search;
            },key);
            assert.equal(await map.count(),0);
          }
        }finally{gate.resolve()}
        await names.filter({hasText:'平汤温泉'}).first().waitFor();
        assert.equal(searches.length,before+1);
        assert.equal(calls.length,3);
        assert.equal(await map.getByRole('searchbox').count(),0);
        await b('本次推荐 · 1 处',map).click();
        assert.equal(await names.count(),0);
        await b('本次推荐 · 1 处',map).click();
        assert.equal(await names.count(),1);
        assert.equal(searches.length,before+1);
        await b('清除地图搜索',map).click();
        jobs.get(calls[2]).done.resolve('可从车站前往平汤温泉。');
        await page.getByText('可从车站前往平汤温泉。',{exact:true}).first().waitFor();
        assert.equal(await names.count(),0);
        assert.equal(searches.length,before+1);
        assert.deepEqual((await data())[0].studio.favorites,snap.studio.favorites);
        console.log('PASS project a single chat lookup on map, clear before agent finishes, no second search');
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',entry,'temporary results, follow-up, scoped six cards, favourite, out-of-order Agent completion and stop');
    }catch(error){
      if(process.env.QUANDECK_SHOT_DIR)await page.screenshot({path:process.env.QUANDECK_SHOT_DIR+'/failed-'+entry+'.png'});
      console.error(entry,errors,(await page.locator('body').innerText()).slice(-530));throw error;
    }finally{
      more.resolve();
      for(const {controller,done} of jobs.values()){controller.abort();done.resolve('已停止')}
      await page.close();
      await cleanup?.();
    }
  }
});
