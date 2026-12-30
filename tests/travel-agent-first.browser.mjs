// Real travel chat, store and native orchestration. The only providers are
// local fixtures, with deliberately opposite first-response orders.
import assert from 'node:assert/strict';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {batches} from './fixtures/atlas/publications.mjs';
import {createRecommendationCatalog} from '../desktop/app/travel-recommendations.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {travelTopics} from '../desktop/app/travel-topics.mjs';
import {withBrowser} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1',question='岐阜县有什么好玩的';
const fence=String.fromCharCode(96).repeat(3);
const picks=[['白川乡','看合掌屋','日本·岐阜','村落','白川郷','适合慢慢走','D1'],
  ['高山阵屋','参观老建筑','日本·岐阜','展馆','高山陣屋','顺路看老街','D2']];
const proposal='先去白川乡，再到高山阵屋。';
const text='第一站选白川乡，喜欢老建筑还可以加上高山阵屋。';
const intro='最想看哪一带？';
const reply=(req,answer)=>({projectId:req.projectId,requestId:req.requestId,connectionId:'test',tool:'codex',
  contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'fixture',output:{answer}});
await fixtureCatalog.search(travelTopics('岐阜旅行攻略').map(t=>t.key));
await withBrowser(async newPage=>{
  for(const scenario of ['kyoto','fusion','agent-first','cloud-first','route','advice','offline','timeout']){
    const page=await newPage({viewport:{width:1440,height:930},locale:'zh-CN',reducedMotion:'reduce'});
    const errors=[],events=[],writes=[];
    const fusion=scenario==='fusion',kyoto=scenario==='kyoto'||fusion,route=scenario==='route',quick=scenario==='cloud-first'||kyoto;
    const release=Promise.withResolvers();
    let epoch,calls=0,reads=0;
    const record=name=>events.push([name,Math.round(performance.now()-epoch)]);
    page.setDefaultTimeout(10000);
    const advice=scenario==='advice';
    const q=kyoto?'我想去京都，帮我推荐吃喝玩乐':route?'推荐岐阜县的游览地点，再告诉我路线怎么走':
      advice?'帮我看看岐阜县的游览路线怎么走':question;
    const corrected='高山 → 下吕 → 岐阜 → 郡上八幡 → 高山';
    const lead=kyoto?'先在清水寺看舞台，再吃豆腐料理。':route?proposal:text;
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    page.on('pageerror',e=>errors.push(e.message));
    try{
      await page.exposeFunction('composeFixture',async input=>{
        const seed=input.question==='我过年想去日本';
        const reports=[];
        const catalog={search:async(...args)=>{
          reads++;
          if(!events.some(([k])=>k==='decision'))errors.push('early lookup');
          record('cloud start');
          if(scenario==='timeout')return new Promise(()=>{});
          if(scenario==='offline')throw Error('offline');
          if(kyoto){
            if(args[0].length===4){record('restaurants');return {items:batches.flat()}}
            await release.promise;
          }
          await delay(quick?40:850);
          record('cloud end');
          return fixtureCatalog.search(...args);
        },publish:()=>writes.push(1)};
        const result=await composeStudio(input,{trip:true,connection:{tool:'codex',connectionId:'test'},
          signal:new AbortController().signal,current:()=>true,
          discovery:{question:input.question,area:'日本',catalog},
          recommendationCatalog:createRecommendationCatalog(()=>catalog),
          ...fusion&&{placeProviders:{open:{async search({area,topic}){
            record('open '+topic);assert.equal(area,'京都');
            await release.promise;
            return {city:'京都市',credit:'© OpenStreetMap contributors · ODbL 1.0',
              license:'https://www.openstreetmap.org/copyright',status:'ok',timestamp:'2025-01-01T00:00:00Z',
              items:[{type:'node',id:42,source:'https://www.openstreetmap.org/node/42',
                lat:35.01,lon:135.72,tags:{name:'合成茶铺',shop:'tea',opening_hours:'10:00-16:00'}}]};
          }},googleEnabled:()=>true,async google(query){
            record('google '+query);
            return {rows:[{label:'清水寺',lat:34.995,lon:135.785,placeId:'sampleT',attributions:[]},
              {label:'实时独立样例',address:'不会写入的合成地址',category:'咖啡馆',rating:4.7,count:83,openNow:true,
               hours:Array.from({length:7},(_,i)=>'合成营业时间'+i),lat:35.014,lon:135.716,placeId:'sampleX',
               attributions:[{provider:'出处样例',providerUri:'https://www.example.org/source'}]}]};
          }}},
          progress:event=>{
            if(!seed&&event.preview)record('preview');
            reports.push(page.evaluate(({event,input})=>window.notify({stage:'responding',requestId:input.requestId,
              noteId:input.noteId,studio:event}),{event,input}));
          },
          assist:async(req,p)=>{
            if(seed)return reply(req,'[[qd:answer]]\n'+intro);
            calls++;record('agent start');
            if(advice){
              const answer=calls===1?'高山 → 下吕 → 岐阜 → 下吕 → 高山':corrected;
              p({text:answer});
              return reply(req,answer);
            }
            await delay(45);
            p({text:'[[qd:'});
            await delay(30);
            const header=kyoto?'[[qd:places.v2|京都|all+food+dining]]\n':route?'[[qd:route]]\n':'[[qd:places|岐阜县]]\n';
            record('decision');p({text:header});
            if(kyoto)await release.promise;
            await delay(quick?760:70);
            p({text:header+lead});
            record('agent text');
            await delay(190);
            record('bound reply');
            return reply(req,header+lead+'\n'+fence+'quandeck-travel\n'+JSON.stringify(kyoto?{area:'日本·京都',picks:[['清水寺','看舞台','日本·京都','寺庙','清水寺','清晨游人少']]}:{area:'日本·岐阜',picks})+'\n'+fence);
          }});
        await Promise.all(reports);
        return result;
      });
      await page.addInitScript(key=>{
        let data;
        window.quandeckDesktop={
          bootstrap:async()=>{data=(await import('/src/data/repository.ts')).localDataSource;return {}},
          getConnection:async()=>({baseUrl:'http://127.0.0.1:1',token:''}),
          onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:fn=>data.subscribe(fn),command:(name,args)=>data[name](...args),
          readKnowledge:async()=>localStorage.getItem(key),
          compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
          onNoteAnswerProgress:fn=>{window.notify=fn;return ()=>{if(window.notify===fn)window.notify=undefined}},
          travelPicture:async()=>'',composeStudio:input=>window.composeFixture(input)
        };
      },key);
      await openWorkspace(page,origin);
      await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
      await page.getByLabel('写下想法',{exact:true}).fill('我过年想去日本');
      await page.getByRole('button',{name:'一起梳理',exact:true}).click();
      await page.getByText(intro,{exact:true}).first().waitFor();
      assert.equal(reads,0);
      const next=page.getByLabel('继续梳理',{exact:true});
      await next.fill(q);
      epoch=performance.now();
      await next.press('Enter');
      if(advice){
        // Asking only for directions must check the full loop without
        // authorizing place recommendations or a saved itinerary.
        await page.getByText(corrected,{exact:false}).first().waitFor();
        await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[1]?.result,key);
        const note=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
        const result=note.studio.turns[1].result;
        assert.equal(result.shape.answer,corrected);
        assert.deepEqual(result.shape.places,[]);
        assert.equal(note.projectTripPlan,undefined);
        assert.equal(await page.locator('.qds-thread .qds-suggestion,#qds-article .qds-ideas .qds-tile').count(),0);
        assert.equal(calls,2);assert.equal(reads,0);
        assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
        console.log('PASS',scenario,JSON.stringify(events));
        continue;
      }
      if(kyoto){
        const star=page.getByRole('button',{name:'想去 · 奥丹清水',exact:true}).first();
        await star.waitFor();record('first actionable');
        if(fusion){
          const chat=page.locator('.qds-chat .qds-suggestion .qds-fave');
          await chat.first().waitFor();
          const hit=await chat.evaluateAll(hearts=>hearts.map(b=>{
            const r=b.getBoundingClientRect();
            return getComputedStyle(b).opacity==='1'&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          }));
          assert.deepEqual(hit,[true,true,true],'all three favorites are live without hovering');
          await chat.first().click({trial:true});
        }
        assert.equal(reads,3);
        assert(!events.some(([k])=>k==='cloud end'||k==='agent text'));
        await star.press('Enter');
        await page.getByRole('button',{name:'取消想去 · 奥丹清水',exact:true}).first().waitFor();
        release.resolve();
      }
      await Promise.all([
        page.getByText(lead,{exact:false}).first().waitFor().then(()=>record('visible text')),
        page.locator('.qds-thread .qds-suggestion').first().waitFor().then(()=>record('visible cards')),
        page.locator('#qds-article .qds-ideas .qds-tile').first().waitFor().then(()=>record('right cards'))
      ]);
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[1]?.result,key);
      record('saved');
      const current=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[1],key);
      const at=name=>events.find(([n])=>n===name)?.[1];
      assert.equal(current.result.shape.answer,lead);
      assert(!current.result.raw.includes('[[qd:'));
      const {travelIntentMs,placeStartMs,placeEndMs,firstTextMs,firstPreviewMs}=current.timing;
      assert(travelIntentMs<=placeStartMs&&placeStartMs<=placeEndMs);
      assert(firstPreviewMs>=travelIntentMs);
      if(route)assert(firstTextMs<=placeStartMs);
      if(quick)assert(firstPreviewMs<=firstTextMs);
      assert.equal(current.result.catalog.lookup,scenario==='timeout'?'timeout':scenario==='offline'?'unavailable':'hit');
      if(kyoto){
        assert.equal(current.result.shape.places[0][1],'奥丹清水');
        assert.equal(current.result.shape.places.filter(p=>p[1]==='清水寺').length,1);
        assert.equal(current.result.shape.places.length,fusion?11:10);
        await page.getByRole('button',{name:'取消想去 · 奥丹清水',exact:true}).first().waitFor();
        await page.getByRole('tab',{name:'探索',exact:true}).click();
        await page.locator('.qds-explore .qds-tile').filter({hasText:'奥丹清水'}).first().waitFor();
        if(fusion){
          const explore=page.locator('.qds-explore');
          const live=explore.getByRole('region',{name:'Google Maps'});
          await live.waitFor();
          assert.equal(await live.getByText('实时独立样例',{exact:true}).count(),1);
          assert.equal(await live.getByText('出处样例').count(),1);
          assert.equal(await live.getByText(/咖啡馆.*4\.7.*83.*查询时营业中/).count(),1);
          assert.equal(await live.locator('details').count(),2);
          await live.getByText('每周营业时间').click();
          await live.getByText('合成营业时间6').waitFor();
          assert.equal(await live.getByText('清水寺',{exact:true}).isVisible(),false);
          assert.equal(await explore.locator('.qds-map-credit').count(),1);
          assert.match(await page.locator('.qds-chat').innerText(),/共享地点库与本机地图合并后共 11 张卡片/);
          assert.doesNotMatch(JSON.stringify(current),/实时独立样例|不会写入的合成地址|出处样例|合成营业时间|sampleX/);
          assert.equal(events.filter(([k])=>k.startsWith('google ')).length,2);
          assert.equal(events.filter(([k])=>k.startsWith('open ')).length,3);
        }
      }else{
        assert.equal(current.result.shape.places[0][1],'白川乡');
        assert.equal(current.result.shape.places.filter(p=>p[1]==='白川乡').length,1);
      }
      const paper=page.locator('#qds-article');
      assert.equal(await paper.locator('.qds-trip-outline,.qds-proposal,.qds-agenda-day').count(),0);
      if(route){
        await next.fill('刚才选的地点');
        await page.getByRole('button',{name:'收起侧栏'}).first().click();
        await page.getByRole('tab',{name:'行程',exact:true}).click();
        await paper.locator('.qds-agenda').waitFor();
        assert.equal(await paper.locator('.qds-trip-outline,.qds-proposal,.qds-slot').count(),0);
        await page.getByRole('button',{name:'打开对话',exact:true}).click();
        await next.waitFor();
        assert.equal(await next.inputValue(),'刚才选的地点');
        assert.equal(await page.getByRole('tab',{name:'行程',exact:true}).getAttribute('aria-selected'),'true');
        assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].projectTripPlan,key),undefined);
      }
      assert.equal(calls,1);assert.equal(reads,kyoto?3:1);
      assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
      assert(at('decision')<=at('cloud start'));
      if(quick)assert(at('visible cards')<at('agent text'));
      if(route)assert(at('visible text')<at('cloud start'));
      if(scenario==='agent-first')assert(at('visible text')<at('cloud end'));
      assert.doesNotMatch(await page.locator('.qds-thread').innerText(),/\[\[qd:|quandeck-travel|我会用 Ego Lite/);
      console.log('PASS',scenario,JSON.stringify(events));
    }catch(error){
      console.log(scenario,events,errors,await page.evaluate(()=>document.body.innerText.slice(-650)));
      throw error;
    }finally{release.resolve();await page.context().close()}
  }
});
