// Real renderer + native composition. The provider stays pending until the
// test explicitly releases it, so the cards cannot be an effect of its reply.
import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {queryPlaces} from '../desktop/app/travel-search.mjs';
import {createOnlineClient} from '../desktop/app/online-client.mjs';
const live=process.env.QUANDECK_TEST_LIVE_ATLAS==='1';
const api=live?createOnlineClient({}).travelCatalog():fixtureCatalog;
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withBrowser(async newPage=>{
  for(const entry of ['home-chat','notes-explore']){
    const page=await newPage({viewport:{width:1480,height:920},locale:'zh-CN',reducedMotion:'reduce'});
    const errors=[],calls=[],jobs=new Map();
    const b=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
    const tab=name=>page.getByRole('tab',{name,exact:true});
    const data=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key))?.notes??[],key);
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>{
      const url=r.request().url();
      const photo=/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[0-9a-f]{64}\.(?:webp|jpg|png)$/.test(url);
      return new URL(url).origin===origin||live&&photo?r.continue():r.abort();
    });
    const searches=[];
    const catalog={async search(keys,signal,page){
      searches.push({keys,page});
      const response=await api.search(keys,signal,page);
      assert.ok(!response.local&&response.items.length);
      return response;
    }};
    await page.exposeFunction('searchTrip',request=>queryPlaces(catalog,request));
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
          assist:async request=>{
            calls.push(requestId);
            const answer=await done.promise;
            controller.signal.throwIfAborted();
            return {projectId:request.projectId,requestId,connectionId:'test-connection',
              tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'simulated',
              output:{answer}};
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
      if(entry==='notes-explore')await b('帮你记',nav).click();
      await page.evaluate(async key=>{
        const {admitDiscovery}=await import('/src/data/tripDiscovery.ts');
        const {tripPlaceScope}=await import('/src/data/tripPlaceScope.ts');
        const {outlineScope}=await import('/src/data/tripOutline.ts');
        window.quandeckDesktop={
          travelPlaces:window.searchTrip,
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
      const seed=page.getByLabel('写下想法',{exact:true});
      await seed.fill('我想去日本');
      const began=performance.now();
      await seed.press('Enter');
      await b('聊天中想去 · 清水寺').click({trial:true});
      const initial=performance.now()-began;
      assert.equal((await data()).length,0);
      assert.equal(calls.length,1);
      const chat=page.locator('textarea[placeholder*="继续说"]:visible').first();
      const explore=page.locator('.qds-explore');
      const input=entry==='home-chat'?chat:page.getByLabel('说说想玩什么',{exact:true});
      if(entry==='notes-explore')await tab('探索').click();
      await input.fill('小众温泉');
      const follow=performance.now();
      await input.press('Enter');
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
        await ideas.fill('小众温泉');
        const title=page.locator('.qds-trip-hits .qds-hit-info b');
        await title.nth(5).waitFor();
        assert.deepEqual(await title.allTextContents(),first);
        await ideas.fill('');
        await tab('地图').click();
        const map=page.getByRole('searchbox',{name:'搜索地图地点'});
        const names=page.locator('.qds-map-options b');
        const m=performance.now();
        await map.fill('小众温泉');
        await names.nth(5).waitFor();
        console.log('map results ms',Math.round(performance.now()-m));
        assert.deepEqual(await names.allTextContents(),first);
        await map.fill('平湯温泉');
        await names.filter({hasText:'平汤温泉'}).first().click();
        await b('查附近').click();
        await page.locator('.qds-map-options b').filter({hasText:'平汤民俗馆'}).waitFor();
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
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',entry,'temporary results, follow-up, scoped six cards, favourite, out-of-order Agent completion and stop');
    }catch(error){
      console.error(entry,errors,(await page.locator('body').innerText()).slice(-530));throw error;
    }finally{
      for(const {controller,done} of jobs.values()){controller.abort();done.resolve('已停止')}
    }
  }
});
