import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const names=['海湾公园','山顶花园','白塔古城','沿海步道','中央美术馆','十里街','日出码头','旧城广场'];
const batch=(indices,labels=names)=>readTravelReceipt({answer:'去海湾公园看落日。',area:'海湾',
  sources:indices.map(i=>['s'+i,labels[i]+'介绍','https://example.org/park'+i]),
  places:indices.map((i,k)=>['p'+k,labels[i],'海湾','景点','傍晚沿岸散步','s'+i,labels[i]])});
const batches=[batch([0,1,2]),batch([0,3,4]),batch([5,6,7])];
const errors=[];
async function checkChatCards(newPage,width,labels,stack){
  const page=await newPage({viewport:{width,height:900},locale:'zh-CN',reducedMotion:'reduce'});
  try{
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin);
    const field=page.getByLabel('写下想法',{exact:true});
    await field.waitFor();
    await page.evaluate(({shape,key})=>{
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(a,b)=>{
          if(localStorage.getItem(key)!==a)return false;
          localStorage.setItem(key,b);
          return true;
        },
        onNoteAnswerProgress:()=>()=>{},
        composeStudio:async({requestId,noteId,revision,mode})=>({requestId,noteId,revision,mode,shape,coverOnly:true,
          at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],raw:'reply',stats:[{provider:'codex'}]})
      };
    },{shape:batch([0,1,2],labels),key});
    await field.fill('我想去海湾玩');
    await field.press('Enter');
    const group=page.locator('.qds-chat .qds-suggestions').first();
    const rows=group.locator('.qds-suggestion');
    await rows.nth(2).waitFor();
    await rows.first().locator('button:first-child').hover();
    const shown=await rows.evaluateAll(cards=>cards.map(card=>{
      const name=card.querySelector('button:first-child>span:last-child');
      const box=name.getBoundingClientRect(),range=document.createRange();
      range.selectNodeContents(name.firstChild);
      const fits=Array.from(range.getClientRects()).every(r=>r.left>=box.left-1&&r.right<=box.right+1);
      const heart=card.querySelector('.qds-fave').getBoundingClientRect();
      return {title:name.firstChild.textContent,fits,hit:Math.round(heart.width),y:Math.round(heart.y)};
    }));
    assert.deepEqual(shown.map(r=>r.title),labels);
    assert.ok(shown.every(r=>r.fits&&r.hit>=28),JSON.stringify({width,shown}));
    assert.equal(new Set(shown.map(r=>r.y)).size,stack?1:3);
    await rows.first().locator('button:first-child').focus();
    await page.keyboard.press('Tab');
    const heart=rows.first().locator('.qds-fave');
    assert(await heart.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
    await page.getByRole('button',{name:'聊天中取消想去 · '+labels[0],exact:true}).waitFor();
    await rows.nth(1).locator('.qds-fave').click();
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.favorites.length===2,key);
  }finally{await page.context().close()}
}
await withBrowser(async newPage=>{
  await checkChatCards(newPage,1024,names.slice(0,3),false);
  await checkChatCards(newPage,1440,['海湾中央公园西门店','海湾中央公园东门店','海湾老街店'],false);
  await checkChatCards(newPage,1440,names.slice(0,3),true);
  for(const home of [true,false]){
    const page=await newPage({viewport:{width:1512,height:945},locale:'zh-CN'});
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
    page.on('console',msg=>{
      if(msg.type()==='error'&&msg.text().includes('two children with the same key'))errors.push(msg.text());
      if(msg.text().includes('Invalid keyframe value for property filter'))errors.push(msg.text());
    });
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await page.route('https://example.org/*.jpg',route=>route.fulfill({contentType:'image/svg+xml',
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="280"><rect width="400" height="280" fill="#ccded8"/></svg>'}));
    const shot=async name=>{
      if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'});
    };
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.goto(origin);
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor();
    if(!home)await nav.getByRole('button',{name:'帮你记',exact:true}).click();
    const prompt=page.getByLabel('写下想法',{exact:true});
    await prompt.waitFor();
    await page.evaluate(({key,batches})=>{
      if(window.quandeckDesktop || localStorage.getItem(key)&&JSON.parse(localStorage.getItem(key)).notes.length)
        throw Error('Use a new browser context');
      let sink;
      window.requests=[];
      window.preparations=[];
      window.guides=[];
      window.frames=[];
      window.albums=[];
      window.thumbnails=[];
      const albumJobs=[];
      window.finishAlbum=index=>albumJobs[index]();
      const tasks=[];
      window.stopped=[];
      window.progress=(stage,index=0)=>tasks[index].progress(stage);
      window.finish=(index=tasks.length-1)=>tasks[index].finish();
      window.quandeckDesktop={
        prepareTravelIdeas:async(...args)=>{window.preparations.push(args)},
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);return true;
        },
        onNoteAnswerProgress:handler=>{sink=handler;return ()=>{sink=undefined}},
        googleNoteMapFrame:async route=>{window.frames.push(route);throw Error('请先在「我的设置 → 地图服务」配置 Google 地图。')},
        notePlaceGuide:async place=>{window.guides.push(place)},
        travelPicture:async url=>{
          window.thumbnails.push(url);
          return 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#a4c8b3"/></svg>');
        },
        loadIdeaAlbum:input=>input.coverOnly?Promise.resolve({...input,photos:[]}):new Promise(resolve=>{
          const index=window.albums.push(input)-1;
          albumJobs.push(()=>resolve({...input,photos:[1,2,3,4].map(i=>({url:'https://example.org/detail-'+index+'-'+i+'.jpg',
            page:'https://example.org/park'+index,caption:'图 '+i,credit:'公园'}))}));
        }),
        composeStudio:input=>new Promise((resolve,reject)=>{
          const {noteId,requestId,revision,mode}=input;
          if(input.interpret&&window.nextDecision){
            window.selection=input;
            const route=window.nextDecision;
            delete window.nextDecision;
            resolve({noteId,requestId,revision,route,draft:false,reuse:false,sourceIds:[noteId+'@'+revision],stats:[{provider:'codex'}]});
            return;
          }
          const shape=structuredClone(batches[window.requests.length]??batches[0]);
          window.requests.push(input);
          const result={noteId,requestId,revision,mode,...input.dialogue&&{coverOnly:true},at:new Date().toISOString(),shape,
            sourceIds:[noteId+'@'+revision],raw:'reply',stats:[{provider:'codex'}]};
          const preview=structuredClone(result);
          preview.shape.sources=[];
          preview.shape.places.forEach(r=>r[5]='');
          preview.shape.profiles.forEach(p=>{p.sources='';p.ideaProof=null});
          if(requestId===window.requests[0].requestId){
            shape.places[1][4]=shape.profiles[1].play='在花园露台看白塔。';
            shape.profiles[1].ideaProof={source:shape.sources[1][0],quote:'The garden terrace overlooks the White Tower.',matched:true};
          }
          const cover={url:'https://example.org/verified.jpg',page:shape.sources[1][2],caption:'海湾',credit:'公园'};
          tasks.push({requestId,finish:()=>{
            if(requestId===window.requests[0].requestId)shape.profiles[1].photos=[cover];
            resolve(result);
          },reject,
            progress:stage=>sink?.({requestId,noteId,stage:'responding',studio:{stage,provider:'codex',
              ...typeof stage==='number'?{stage:'searching',ideas:preview.shape.places.slice(0,stage||1).map(([key,name,region,,play])=>
                [key,name,stage?region:'',stage?play:'傍晚'])}:
                stage==='searching'?{sources:[],text:shape.answer,ideas:[['p0','海湾公园','海湾','傍晚沿岸散步']]}:
                stage==='attached'?{stage:'checking',preview:{...preview,shape:{...preview.shape,profiles:preview.shape.profiles.map((p,i)=>i===1?{...p,photoLinks:[cover]}:p)}}}:
                stage==='details'?{stage:'photos',details:true,preview:result}:
                stage==='photos'?{covers:[{id:'p1',photo:cover}],coversReady:true}:
                {preview,text:shape.answer}}})});
        }),
        stopAssistant:async id=>{
          window.stopped.push(id);
          tasks.find(t=>t.requestId===id).reject(Error('cancelled'));
        },
      };
    },{key,batches});
    await prompt.fill('我想去海湾玩');
    if(home)await prompt.press('Enter');
    else {
      await button('整理成').click();
      await button('规划旅行').click();
      const setup=page.getByRole('dialog',{name:'旅行条件'});
      await setup.getByRole('button',{name:/出行日期/}).click();
      const calendar=page.getByRole('dialog',{name:'出行日期'});
      await calendar.getByRole('button',{name:'日期灵活',exact:true}).click();
      await calendar.getByLabel('共几天').fill('12');
      await calendar.getByRole('button',{name:'确定',exact:true}).click();
      await setup.getByRole('button',{name:/同行人/}).click();
      await setup.getByRole('button',{name:'两个人',exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>[window.requests,window.preparations]),[[],[]]);
      await setup.getByText('开始梳理').click();
    }
    await page.waitForFunction(()=>window.requests.length===1);
    const input=await page.evaluate(()=>window.requests[0]);
    assert.equal(input.mode,'ideas');
    assert.equal(input.dialogue,true);
    if(home){
      assert.equal(input.question,'我想去海湾玩');
      assert.equal(await page.getByRole('dialog',{name:'旅行条件'}).count(),0);
    }else assert.match(input.context,/海湾.*日期灵活.*两个人.*12 天/);
    assert.doesNotMatch(input.context,/转乘|当前日程/);
    const firstIdeas=page.locator('.qds-ideas .qd-load-state[data-size=panel]');
    await firstIdeas.waitFor();
    assert.equal(await firstIdeas.locator('canvas').count(),0);
    await shot('waiting-for-text');
    for(const count of [0,1,2,3]){
      await page.evaluate(n=>window.progress(n),count);
      for(const scope of ['.qds-ideas','.qds-progress']){
        const list=page.locator(scope+' .qds-idea-text');
        await list.getByText(count?'傍晚沿岸散步':'傍晚',{exact:true}).first().waitFor();
        await list.locator('li').nth(Math.max(0,count-1)).waitFor();
        assert.deepEqual(await list.locator('strong').allTextContents(),names.slice(0,count||1));
      }
      assert.equal(await page.locator('.qds-ideas .qds-tile').count(),0);
      assert.equal((await read()).studio.turns[0].candidates,undefined);
      assert.equal(await firstIdeas.count(),0);
      if(count===1)await shot('first-place');
    }
    assert.equal(await page.locator('[data-slot="web-search-source"]').count(),0);
    await page.evaluate(()=>window.progress('checking'));
    await page.locator('.qds-progress .qds-suggestions').waitFor();
    assert.equal(await page.locator('.qds-progress .qds-idea-play').first().innerText(),'待核实 · 傍晚沿岸散步');
    await page.locator('.qds-ideas .qds-tile').nth(2).waitFor();
    assert.deepEqual(await page.evaluate(()=>[window.albums,window.guides,window.frames,window.preparations]),[[],[],[],[]]);
    assert.equal(await page.locator('.qds-illustration:visible').count(),0);
    const waiting=page.locator('.qds-ideas .qds-tile .qds-visual[aria-busy=true] .qd-image-loading');
    await waiting.nth(2).waitFor();
    assert.equal(await page.locator('.qds-ideas .qds-tile .qds-no-image').count(),3);
    assert.equal(await page.locator('.qds-ideas .qds-tile').getByText('暂无实景').count(),0);
    assert.equal(await page.locator('.qds-ideas .qds-tile [role=status]').count(),0);
    assert.equal(await waiting.first().evaluate(e=>getComputedStyle(e).pointerEvents),'none');
    await shot('waiting-for-pictures');
    assert.equal(await page.locator('.qds-ideas .qds-tile img').count(),0);
    assert.equal((await read()).studio.turns[0].candidates.shape.sources.length,0);
    await page.locator('.qds-ideas').getByRole('button',{name:'想去 · 海湾公园'}).click();
    await button('取消想去 · 海湾公园').waitFor();
    const saved=await read();
    assert.equal(saved.studio.favorites.length,1);
    assert.ok(saved.studio.turns[0].candidates);
    assert.equal(saved.projectTripPlan,undefined);
    const more=page.locator('.qds-ideas .qds-more-ideas');
    if(home)await more.dblclick();
    else await page.locator('.qds-progress .qds-more-ideas').click();
    await page.waitForFunction(()=>window.requests.length===2);
    assert.equal(await more.isDisabled(),true);
    const batch=await page.evaluate(()=>window.requests[1]);
    assert.equal(batch.mode,'ideas');
    assert.match(batch.context,/已看过的地点.*海湾公园/);
    assert.doesNotMatch(batch.question,/来源|实景/);
    assert.ok(!(await read()).studio.turns[0].result);
    if(home){
      await page.evaluate(()=>window.progress('checking',1));
      await button('停止同步').nth(1).waitFor();
      const labels=()=>page.locator('.qds-ideas .qds-tile strong').allTextContents();
      assert.deepEqual(await labels(),names.slice(0,5));
      // Simulate reopening old, still arriving, three-place receipts.
      // Only the legacy records use automatic map and gallery lookups.
      assert.deepEqual(await page.evaluate(()=>[window.frames,window.guides,window.albums,window.preparations]),[[],[],[],[]]);
      await page.evaluate(async()=>{
        const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
        await mutateKnowledge(library=>{
          for(const t of library.notes[0].studio.turns)delete t.dialogue;
        });
      });
      // Both replies use p1. Late photos and references belong to the older batch.
      await page.evaluate(()=>{window.progress('photos',0);window.progress('details',0)});
      await page.locator('.qds-ideas .qds-tile').filter({hasText:'山顶花园'}).locator('img[data-ready]').waitFor();
      assert.equal(await page.locator('.qds-ideas .qds-tile img').count(),1);
      assert.match(await page.locator('.qds-ideas .qds-tile img').getAttribute('src'),/^data:image\//);
      assert.deepEqual(await page.evaluate(()=>window.thumbnails),['https://example.org/verified.jpg']);
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[0].candidates.shape.sources.length===3,key);
      const live=await read();
      assert.equal(live.studio.turns[0].candidates.shape.places[1][4],'在花园露台看白塔。');
      assert.equal(live.studio.turns[1].candidates.shape.profiles[1].ideaProof,null);
      assert.equal(live.studio.turns[1].candidates.shape.sources.length,0);
      assert.equal(live.studio.turns[0].candidates.shape.profiles[1].photos.length,0);
      await shot('overlapping');
      await page.waitForFunction(()=>window.frames.length>0);
      assert.equal(await page.evaluate(()=>window.frames.every(r=>r.coverOnly===true&&r.purpose==='guide')),true);
      assert.deepEqual(await page.evaluate(()=>[window.albums,window.guides]),[[],[]]);
      const gardenButton=button('查看山顶花园');
      await gardenButton.press('Enter');
      await page.locator('.qds-place-sheet .qds-shot img[data-ready]').waitFor();
      const sheet=page.locator('.qds-place-sheet');
      await sheet.getByText('在花园露台看白塔。',{exact:true}).waitFor();
      await sheet.getByText('玩法依据 · 已对照原文').press('Enter');
      await sheet.getByText('The garden terrace overlooks the White Tower.').waitFor();
      assert.equal(await sheet.locator('.qds-sources a').first().getAttribute('href'),'https://example.org/park1');
      await shot('source-verification');
      await sheet.getByRole('status').getByText('正在加载更多照片',{exact:true}).waitFor();
      const albumStatus=sheet.getByRole('status').filter({hasText:/^正在加载更多照片$/});
      assert.equal(await albumStatus.getAttribute('data-size'),'inline');
      assert.equal(await albumStatus.locator('.qd-loading-dots[aria-hidden="true"]').count(),1);
      const [opened]=await page.evaluate(()=>window.albums);
      assert.deepEqual([opened.noteId,opened.turnId,opened.placeId],[input.noteId,input.requestId,'p1']);
      assert.deepEqual(Object.keys(opened).sort(),['noteId','placeId','requestId','turnId']);
      await page.keyboard.press('Escape');
      await gardenButton.click();
      await button('关闭详情').click();
      assert.equal(await page.evaluate(()=>window.albums.length),1);
      // The next batch reuses p1. Even a late completion while that sheet
      // is open updates only the first batch and never the visible place.
      await button('查看沿海步道').click();
      await page.waitForFunction(()=>window.albums.length===2);
      assert.equal(await page.evaluate(()=>window.albums[1].turnId),batch.requestId);
      await page.evaluate(()=>window.finishAlbum(0));
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[0].candidates.shape.profiles[1].albumLoaded,key);
      assert.equal(await page.locator('.qds-place-sheet img[src*="detail-0"]').count(),0);
      await page.evaluate(()=>window.finishAlbum(1));
      await page.locator('.qds-place-sheet .qds-shot img[src*="detail-1"]').waitFor();
      await button('关闭详情').click();
      await page.evaluate(()=>window.progress('details',0));
      await more.press('Enter');
      await page.waitForFunction(()=>window.requests.length===3);
      assert.match(await page.evaluate(()=>window.requests[2].context),/已看过的地点.*中央美术馆/);
      await page.evaluate(()=>window.finish(1));
      await page.locator('.qds-answer').first().waitFor();
      assert.equal(await more.isDisabled(),true);
      assert.equal((await read()).studio.turns[0].result,undefined);
      await page.evaluate(()=>window.finish(2));
      await page.locator('.qds-answer').nth(1).waitFor();
      await page.evaluate(()=>window.finish(0));
      await page.locator('.qds-answer').nth(2).waitFor();
      assert.equal((await read()).studio.turns[0].candidates,undefined);
      const persisted=(await read()).studio.turns[0].result.shape.profiles[1];
      assert.equal(persisted.photos.length,5);
      assert.equal(persisted.photos[0].url,'https://example.org/verified.jpg');
      assert.equal(persisted.albumLoaded,true);
      assert.equal(persisted.play,'在花园露台看白塔。');
      assert.equal(persisted.ideaProof.quote,'The garden terrace overlooks the White Tower.');
      assert.doesNotMatch(JSON.stringify(persisted),/data:image|googleusercontent|"cached"/);
      await gardenButton.click();
      await page.locator('.qds-place-sheet .qds-facet').nth(3).waitFor();
      await shot('opened-album');
      await button('关闭详情').click();
      assert.equal(await page.evaluate(()=>window.albums.length),2);
      assert.deepEqual(await labels(),names);
      // A conversation created before the dedicated first step used consult.
      await page.evaluate(async()=>{
        const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
        await mutateKnowledge(library=>{
          const turns=library.notes[0].studio.turns;
          for(const turn of turns){delete turn.dialogue;delete turn.result.coverOnly;turn.mode=turn.result.mode='consult'}
          turns[1].question='再看一下旧城广场的开放时间';
          turns[2].question='再看一下旧城广场';
        });
      });
      await page.locator('.qds-answer').nth(2).locator('.qds-idea-play').first().waitFor();
      assert.equal(await page.locator('.qds-answer').nth(1).locator('.qds-idea-play').count(),0);
      assert.equal(await page.locator('.qds-answer').nth(2).locator('.qds-more-ideas').count(),1);
      assert.equal(await page.evaluate(()=>window.requests.length),3);
      await button('重新生成').first().click();
      await page.waitForFunction(()=>window.requests.length===4);
      assert.equal(await page.evaluate(()=>window.requests[3].mode),'ideas');
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-answer').nth(3).waitFor();
      await button('重新生成').nth(1).click();
      await page.waitForFunction(()=>window.requests.length===5);
      assert.equal(await page.evaluate(()=>window.requests[4].mode),'consult');
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-answer').nth(4).waitFor();
      await button('重新生成').nth(2).click();
      await page.waitForFunction(()=>window.requests.length===6);
      assert.equal(await page.evaluate(()=>window.requests[5].mode),'ideas');
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-answer').nth(5).waitFor();
      await button('让 Agent 排行程').click();
      await page.waitForFunction(()=>window.requests.length===7);
      const next=await page.evaluate(()=>window.requests[6]);
      assert.equal(next.mode,'plan');
      assert.match(next.context,/用户想去.*海湾公园/);
    }else{
      const tile=page.locator('.qds-ideas .qds-tile').filter({hasText:'山顶花园'});
      const box=()=>tile.locator('.qds-visual').boundingBox();
      // The preceding save moves the first tile into the wishlist after
      // its heart animation. Measure the later photo update independently.
      await page.locator('.qds-favorite-motion').waitFor({state:'detached'});
      await tile.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
      const beforePhoto=await box();
      await page.evaluate(()=>window.progress('attached',0));
      await page.locator('.qds-ideas .qds-tile img[data-ready]').waitFor();
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[0].candidates.shape.profiles[1].photos.length===1,key);
      assert.equal(await tile.locator('.qd-image-loading,[aria-busy=true]').count(),0);
      const afterPhoto=await box();
      assert.ok(['width','height','y','x'].every(k=>Math.abs(beforePhoto[k]-afterPhoto[k])<1),'photo preserves card geometry');
      await button('停止同步').click();
      await page.locator('.qds-interrupted').waitFor();
      assert.equal(await page.locator('.qds-interrupted .qds-idea-play').count(),3);
      assert.deepEqual(await page.evaluate(()=>window.stopped),[input.requestId]);
      assert.equal(await more.isDisabled(),true);
      await page.evaluate(()=>window.progress('details',0));
    }
    await button('停止生成').click();
    await page.locator('.qds-interrupted').nth(home?0:1).waitFor();
    assert.deepEqual((await read()).studio.favorites,saved.studio.favorites);
    assert.equal((await read()).projectTripPlan,undefined);
    if(home){
      // A trip saved without a connected provider can be started manually.
      await page.evaluate(async()=>{
        const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
        await mutateKnowledge(library=>{
          const studio=library.notes[0].studio;
          studio.turns=[];
          studio.favorites=[];
        });
      });
      await page.getByRole('tab',{name:'想法',exact:true}).click();
      const intro=page.locator('.qds-thread .noteChatIntro');
      await intro.locator('canvas[aria-hidden=true]').waitFor();
      assert.equal(await intro.getByRole('status').count(),0);
      await shot('travel-chat');
      await button('找好玩的地方').click();
      await intro.waitFor({state:'detached'});
      await page.waitForFunction(()=>window.requests.length===8);
      const manual=await page.evaluate(()=>window.requests.at(-1));
      assert.equal(manual.mode,'ideas');
      assert.doesNotMatch(manual.question,/来源|实景/);
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-ideas .qds-tile').nth(2).waitFor();
    }
    if(!home){
      assert.deepEqual(await page.evaluate(()=>window.stopped),[input.requestId,batch.requestId]);
      assert.equal((await read()).studio.turns[0].candidates.shape.sources.length,0);
      assert.equal(await waiting.count(),0);
      const stoppedPlace=(await read()).studio.turns[0].candidates.shape.profiles[1];
      assert.equal(stoppedPlace.photos[0].url,'https://example.org/verified.jpg');
      assert.equal(stoppedPlace.albumLoaded,undefined);
      await button('想去 · 山顶花园').click();
      await button('去排行程 · 2').click();
      const column=page.getByRole('complementary',{name:'想去的地点'});
      const days=page.locator('.qds-run .qds-agenda-day');
      const park=column.locator('.qds-saved-place').filter({hasText:'海湾公园'});
      await park.waitFor();
      assert.equal(await days.count(),12);
      assert.equal((await read()).projectTripPlan,undefined);
      const slot=i=>days.nth(i).locator('.qds-slot');
      await shot('before-drop');
      await park.dragTo(days.nth(1));
      await slot(1).waitFor();
      assert.equal((await read()).projectTripPlan.days[1].items[0].title,'海湾公园');
      await park.dragTo(days.nth(1));
      await park.dragTo(page.getByRole('group',{name:'选择行程日期'}).getByRole('button',{name:'第 3 天',exact:true}));
      await slot(2).waitFor();
      assert.equal(await slot(1).count(),0);
      await button('撤销调整').click();
      await slot(1).waitFor();
      assert.equal(await slot(2).count(),0);
      const garden=column.getByLabel('为山顶花园选择日期');
      await garden.selectOption('1');
      await slot(1).nth(1).waitFor();
      assert.deepEqual((await read()).projectTripPlan.days[1].items.map(i=>i.visitTime.start),['09:00','10:10']);
      await shot('after-drop');
      // Type in the itinerary sidebar after a detailed question. No tab change,
      // schedule update, or wait for the first batch's photos before More.
      const beforeFollowup=await read();
      const field=page.getByRole('textbox',{name:'继续梳理'});
      const pending=page.locator('.qds-turn').last().locator('.qds-progress');
      await page.evaluate(()=>window.nextDecision='flights');
      await field.fill('再看一下去海湾的机票');
      await button('发送').click();
      await pending.locator('time').waitFor();
      assert.equal(await pending.locator('[data-slot="web-search-skeleton"]').count(),0);
      await page.waitForFunction(()=>window.requests.length===3);
      assert.equal(await page.evaluate(()=>window.selection.interpret.scope),'trip');
      assert.equal(await page.evaluate(()=>window.selection.requestId===window.requests[2].requestId),true);
      assert.equal(await page.evaluate(()=>window.requests[2].mode),'flights');
      assert.deepEqual(await page.evaluate(()=>window.requests[2].flight.from),[]);
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-turn').last().locator('.qds-answer').waitFor();
      await field.fill('再看一下海湾公园');
      await field.press('Enter');
      await pending.getByText('这篇笔记里已有的地点').waitFor();
      assert.equal(await pending.locator('.qds-suggestions button').count(),1);
      assert.equal(await pending.locator('[data-slot="web-search"]').count(),0);
      const followup=await page.evaluate(()=>window.requests[3]);
      assert.equal(followup.mode,'ideas');
      assert.equal(followup.question,'再看一下海湾公园');
      assert.doesNotMatch(followup.context,/机票|当前日程|换乘/);
      await shot('saved-place-followup');
      await page.evaluate(()=>window.progress('searching',3));
      await pending.locator('.qds-idea-text').waitFor();
      assert.equal(await pending.getByText('这篇笔记里已有的地点').count(),0);
      const thread=page.locator('.qds-thread');
      const jump=button('回到最新');
      await thread.evaluate(box=>{box.scrollTop=0});
      await jump.waitFor();
      await page.evaluate(()=>window.progress(2,3));
      await pending.locator('.qds-idea-text li').nth(1).waitFor();
      assert.equal(await thread.evaluate(box=>box.scrollTop),0);
      await jump.press('Enter');
      await page.evaluate(()=>window.progress(3,3));
      await pending.locator('.qds-idea-text li').nth(2).waitFor();
      await page.evaluate(()=>window.progress('photos',3));
      await pending.locator('.qds-idea-text li').nth(2).waitFor();
      await page.evaluate(()=>window.progress('checking',3));
      await page.waitForFunction(()=>{
        const box=document.querySelector('.qds-thread');
        const more=box?.querySelector('.qds-turn:last-child .qds-more-ideas:enabled');
        return more&&more.getBoundingClientRect().bottom<=box.getBoundingClientRect().bottom+1;
      });
      await pending.locator('.qds-more-ideas').click();
      await page.waitForFunction(()=>window.requests.length===5);
      const nextBatch=await page.evaluate(()=>window.requests[4]);
      assert.equal(nextBatch.mode,'ideas');
      assert.match(nextBatch.context,/再看一下海湾公园/);
      assert.ok(!(await read()).studio.turns[3].result);
      await page.evaluate(()=>{window.finish(4);window.finish(3)});
      await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns.slice(3).every(t=>t.result),key);
      assert.deepEqual((await read()).projectTripPlan,beforeFollowup.projectTripPlan);
      assert.deepEqual((await read()).studio.favorites,beforeFollowup.studio.favorites);
      assert.equal(await page.getByRole('tab',{name:'行程',exact:true}).getAttribute('aria-selected'),'true');
      for(const width of [1920,1440,1024,768,320]){
        await page.setViewportSize({width,height:900});
        await column.waitFor();
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        const layout=await page.locator('.qds-run').evaluate(el=>{
          const [left,right]=Array.from(el.children,e=>e.getBoundingClientRect());
          return {fits:el.scrollWidth<=el.clientWidth+1,split:left.right<=right.left,stacked:left.bottom<=right.top+1};
        });
        assert.equal(layout.fits,true,'width '+width);
        if(width>=1024)assert.equal(layout.split,true,'split at '+width);
        if(width===320)assert.equal(layout.stacked,true);
      }
      await page.setViewportSize({width:1280,height:900});
      await page.getByRole('tab',{name:'日历',exact:true}).click();
      await page.locator('.qds-column').nth(1).locator('.qds-block').nth(1).waitFor();
      await page.getByRole('tab',{name:'行程',exact:true}).click();
      await page.setViewportSize({width:740,height:844});
      await park.waitFor();
      await garden.selectOption('11');
      await slot(11).waitFor();
      await page.setViewportSize({width:480,height:790});
      await shot('narrow');
      assert.ok(await page.locator('.qds-run').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert.equal(await page.evaluate(()=>window.requests.length),5);
      assert.equal((await read()).studio.favorites.length,2);
    }
    const final=await read();
    await page.reload();
    await nav.waitFor();
    assert.deepEqual((await read()).studio.favorites,final.studio.favorites);
    assert.deepEqual((await read()).studio.turns,final.studio.turns);
    assert.deepEqual((await read()).projectTripPlan,final.projectTripPlan);
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Travel ideas: typed follow-ups and legacy retry in the itinerary, earlier cards, text before sources, both More buttons, overlapping batches, one cover per tile, on-demand albums across overlapping requests, independent cancellation, drag, move, undo, calendar and reload passed');
});
