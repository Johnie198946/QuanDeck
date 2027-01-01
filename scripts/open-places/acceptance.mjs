// Optional, reproducible live integration. It never calls an LLM or a paid
// provider. Only public Kyoto keys go to the cloud. Optional media checks
// additionally allow specific public images. Nothing is published.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createOpenPlaces} from '../../desktop/app/travel-open-mcp.mjs';
import {createOnlineClient} from '../../desktop/app/online-client.mjs';
import {createRecommendationCatalog} from '../../desktop/app/travel-recommendations.mjs';
import {composeStudio} from '../../desktop/app/travel-studio.mjs';
import {placeService} from '../../desktop/app/travel-mcp.mjs';

const ui=process.argv[3]==='--ui',media=ui&&process.argv[4]==='--photos';
assert.deepEqual(process.argv.slice(2),['--public-kyoto',...ui?['--ui']:[],...media?['--photos']:[]],'Use --public-kyoto to allow anonymous public Kyoto reads');
assert.equal(placeService,'https://www.t-react.com/quandeck/v1/travel/mcp');
const open=createOpenPlaces();
const primary='我想去京都，帮我推荐吃喝玩乐';
const frame='[[qd:places.v2|京都|all+food+dining]]\n';
const fence=String.fromCharCode(96).repeat(3);
const exact='清晨可以先看清水寺。\n'+fence+'quandeck-travel\n'+JSON.stringify({
  area:'日本·京都',picks:[['清水寺','看看清水舞台','日本·京都','寺庙','清水寺','喜欢木构建筑可以先去这里']]
})+'\n'+fence;
const tuples=shape=>shape.places.map(([id,name,region])=>[id,name,region]);
async function exercise(scenario,question,command,body,seen,port){
  const began=performance.now(),now=()=>Math.round(performance.now()-began);
  const area=scenario.startsWith('open-osaka')?'大阪':scenario.startsWith('open-tokyo')?'东京':'京都';
  const sample={scenario,cloud:0,local:0,requests:0},snapshots=[];
  const catalog=createOnlineClient({fetcher:async(url,init)=>{
    assert(sample.authorized!==undefined);
    assert(!scenario.startsWith('open'),'A local-only case must not leave the machine');
    assert.equal(url,placeService);
    assert.equal(init.method,'POST');
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    for(const key of ['Cookie','Authorization','X-API-Key'])assert(!new Headers(init.headers).has(key));
    const {method,params}=JSON.parse(init.body);
    assert.equal(method,'tools/call');
    assert.equal(params.name,'read_place_page');
    const args=params.arguments;
    assert(Object.keys(args).every(k=>k==='keys'||k==='page'));
    assert(args.keys.length>=1&&args.keys.length<=4&&args.keys.every(k=>/^[a-f0-9]{64}$/.test(k)));
    assert.doesNotMatch(init.body,/京都|日本|清水寺|synthetic/u);
    sample.cloud++;
    const response=await fetch(url,init);
    assert.equal(response.status,200);
    return response;
  }}).travelCatalog();
  function call(method,args,signal){
    assert(sample.authorized!==undefined);
    assert.equal(args.area,area);
    if(method==='lookup'){
      assert.equal(area,'京都');
      assert.deepEqual(args,{area,type:'node',id:5123266621});
    }else assert(Object.keys(args).every(k=>['name','topic','area','limit','offset'].includes(k)));
    if(method==='find')assert.equal(args.name,'清水寺');
    sample.local++;
    return open[method](args,signal);
  }
  const input=port?.input??{mode:'ideas',dialogue:true,question:seen?'再推荐一些没看过的地点。':question,
    requestId:randomUUID(),noteId:'synthetic-kyoto',revision:1,...seen&&{expandIdeas:{seen}}};
  if(port){
    assert.equal(port.input.question,seen?'再推荐一些没看过的地点。':question);
    assert.equal(port.discovery.question,question);
    assert.equal(!!port.discovery.more,!!seen);
  }
  const result=await composeStudio(input,{trip:true,connection:{tool:'codex',connectionId:'test'},
    discovery:{question,area,more:!!seen,...port?.discovery,catalog},current:()=>true,
    signal:AbortSignal.timeout(8000),recommendationCatalog:createRecommendationCatalog(()=>catalog),
    placeProviders:{googleEnabled:()=>false,open:{prepare:open.prepare,
      search:(...args)=>call('search',...args),find:(...args)=>call('find',...args),lookup:(...args)=>call('lookup',...args)}},
    progress:e=>{
      port?.progress(e);
      if(e.preview?.shape?.places?.length){
        sample.first??=now();
        snapshots.push(tuples(e.preview.shape));
      }
    },
    assist:async(req,emit)=>{
      assert.equal(++sample.requests,1);
      emit({text:command.slice(0,-3)});
      assert.equal(sample.cloud+sample.local,0);
      sample.authorized=now();
      emit({text:command});
      if(port)await port.action;
      else await delay(scenario==='mixed'?1150:20);
      emit({text:command+body});
      sample.answered=now();
      return {projectId:req.projectId,requestId:req.requestId,connectionId:'test',tool:'codex',
        contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',output:{answer:command+body}};
    }});
  const shape=result.shape,rows=tuples(shape),refs=new Set(shape.sources.map(r=>r[0]));
  assert.equal(result.catalog?.saved,0);
  assert.equal(result.catalog.lookup,'hit');
  assert.equal(result.catalog.partial,undefined);
  assert.equal(rows.length,new Set(rows.map(r=>r[0])).size);
  assert.equal(rows.length,shape.profiles.length);
  for(const [id,,,,,links] of shape.places){
    assert(shape.profiles.some(p=>p.id===id));
    assert(links.split(',').every(s=>refs.has(s)));
  }
  for(const snapshot of snapshots)assert.deepEqual(snapshot,rows.slice(0,snapshot.length));
  Object.assign(sample,{done:now(),cards:rows.length,batches:snapshots.length,
    photos:shape.profiles.filter(p=>p.photos.length).length,providers:result.catalog.providers});
  console.log(JSON.stringify(sample));
  if(!scenario.startsWith('open')){
    assert.deepEqual([...sample.providers].sort(),['cloud','open']);
    if(!seen)assert.equal(rows.filter(r=>r[1]==='清水寺').length,1);
  }else{
    assert.equal(sample.cloud,0);
    assert.deepEqual(sample.providers,['open']);
  }
  if(scenario==='mixed'){
    assert.equal(sample.cloud,3);
    assert.equal(sample.local,3);
    assert(sample.first<sample.answered);
    assert(sample.batches>=2);
  }
  assert.equal(sample.photos,sample.cards,'Review fresh data and missing photo metadata separately');
  if(seen){
    assert(seen.length>0);
    assert(rows.length>0&&rows.every(([,name])=>!seen.some(old=>old[0]===name)));
  }
  if(scenario==='exact'){
    assert.equal(sample.cards,1);
    assert(shape.sources.some(([,title,url])=>url.startsWith('https://www.openstreetmap.org/')&&title.includes('OpenStreetMap')));
    assert(shape.places[0][5].split(',').length>=2);
  }
  if(port)return result;
  return shape.places.map(([,name,region,,,,local])=>[name,region,local]);
}

async function checkUI(){
  const origin=process.env.QUANDECK_UI_URL;
  assert.match(origin||'',/^http:\/\/127\.0\.0\.1:\d+$/,'Use a loopback development server');
  assert.equal(process.platform,'darwin','An isolated Ego Lite test launcher is required');
  const {withBrowser}=await import('../../tests/fixtures/isolated-chromium.mjs');
  const {openWorkspace}=await import('../../tests/fixtures/workspace-ready.mjs');
  const key='quandeck.personal-knowledge.v1';
  await withBrowser(async create=>{
    for(const entry of ['首页','帮你记']){
      const page=await create({viewport:{width:1440,height:930},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
      const errors=[],gate=Promise.withResolvers();
      let hostCalls=0,completed=false;
      page.setDefaultTimeout(9000);
      try{
        // Asset delivery is checked separately. Only the public MCP is
        // reachable through the host. The renderer can only reach localhost.
        await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
        page.on('pageerror',e=>errors.push(e.message));
        const failed=Promise.withResolvers();
        // The UI can preserve partial results on an IPC failure. The
        // verification must still report the original host assertion.
        failed.promise.catch(()=>{});
        async function lookup(input,discovery){
          const seen=input.expandIdeas?.seen;
          assert.equal(++hostCalls,seen?2:1);
          let sent=Promise.resolve();
          const progress=studio=>{
            const event=structuredClone({requestId:input.requestId,noteId:input.noteId,stage:'responding',studio});
            sent=sent.then(()=>page.evaluate(e=>window.reportTrip?.(e),event));
          };
          const result=await exercise(seen?'mixed-more':'mixed',primary,frame,seen?'还有这些选择。':'可以先看清水寺。',seen,
            {input,discovery,action:gate.promise,progress});
          await sent;
          completed=true;
          return result;
        }
        await page.exposeFunction('fixtureLookup',(...args)=>lookup(...args).catch(error=>{
          failed.reject(error);
          throw error;
        }));
        const checked=action=>Promise.race([failed.promise,action]);
        await openWorkspace(page,origin);
        const button=name=>page.getByRole('button',{name,exact:true}).first();
        const tab=name=>page.getByRole('tab',{name,exact:true});
        if(entry==='帮你记')await button(entry).click();
        const attach=()=>page.evaluate(async key=>{
          const {admitDiscovery}=await import('/src/data/tripDiscovery.ts');
          const {tripPlaceScope}=await import('/src/data/tripPlaceScope.ts');
          window.quandeckDesktop={
            readKnowledge:async()=>localStorage.getItem(key),
            compareKnowledge:async(a,b)=>{
              if(localStorage.getItem(key)!==a)return false;
              localStorage.setItem(key,b);
              return true;
            },
            onNoteAnswerProgress:fn=>{window.reportTrip=fn;return ()=>{}},
            notePlaceGuide:async()=>({photos:[]}),
            composeStudio:input=>{
              const note=input.discovery?admitDiscovery(input).note:JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===input.noteId);
              return window.fixtureLookup(input,tripPlaceScope(note.studio,note.studio.turns.at(-1)));
            }
          };
        },key);
        await attach();
        const field=page.getByLabel('写下想法',{exact:true});
        await field.fill(primary);
        const t=performance.now();
        await field.press('Enter');
        const heart=page.locator('.qds-chat .qds-suggestion .qds-fave').first();
        await heart.click({trial:true});
        const actionableMs=Math.round(performance.now()-t);
        const name=(await heart.getAttribute('aria-label')).split(' · ').at(-1);
        if(entry==='首页')await heart.click();
        else await heart.press('Enter');
        await button('聊天中取消想去 · '+name).waitFor();
        assert(!completed);
        gate.resolve();
        await checked(page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns.at(-1)?.result,key));
        const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
        const turn=saved.studio.turns.at(-1);
        assert.equal(turn.result.shape.places[0][1],name);
        assert.equal(saved.studio.favorites.length,1);
        assert(!saved.projectTripPlan);
        await tab('探索').click();
        await page.locator('.qds-explore .qds-tile').filter({hasText:name}).first().waitFor();
        await openWorkspace(page);
        await button('帮你记').click();
        await button(saved.title).click();
        await tab('想法').click();
        await button('取消想去 · '+name).waitFor();
        assert.equal(hostCalls,1);
        // Reload also resets the test bridge, just like an Electron
        // navigation runs the preload again.
        await attach();
        await page.locator('.qds-ideas .qds-more-ideas').first().click();
        await checked(page.waitForFunction(k=>{
          const turns=JSON.parse(localStorage.getItem(k)).notes[0].studio.turns;
          return turns.length===2&&!!turns[1].result;
        },key));
        const after=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio,key);
        const next=after.turns[1].result.shape.places;
        assert(next.length>0);
        assert(next.every(([,v])=>!turn.result.shape.places.some(([,prior])=>prior===v)));
        await button('查看'+next[0][1]).waitFor();
        assert.deepEqual(after.favorites,saved.studio.favorites);
        assert.equal(hostCalls,2);
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({entry,actionableMs,selectedBeforeCompletion:true,reopened:true,added:next.length}));
      }finally{gate.resolve();await page.context().close()}
    }
  });
}
async function checkHost(){
  const seen=await exercise('mixed',primary,frame,'地点会按查到的顺序出现。');
  await exercise('mixed-more',primary,frame,'继续看没看过的地点。',seen);
  await exercise('exact','推荐京都的清水寺。','[[qd:picks]]\n',exact);
  const local='推荐京都的景点，只查 OpenStreetMap';
  const all='[[qd:places.v1|京都|all]]\n';
  const first=await exercise('open-first',local,all,'先看本机地图中的地点。');
  const more=await exercise('open-more',local,all,'继续看之前没看过的地点。',first);
  assert(more.length&&more.every(row=>!first.some(old=>old[0]===row[0])));
  await exercise('open-categories','推荐京都的夜生活、购物、娱乐和公园，只查 OpenStreetMap',
    '[[qd:places.v2|京都|nightlife+shopping+entertainment+park]]\n','按主题查看本机快照。');
}

try{
  if(media)await (await import('./acceptance-media.mjs')).checkMedia(exercise,primary,frame);
  else if(ui)await checkUI();
  else await checkHost();
}finally{open.close()}
