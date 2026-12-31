import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {confirmTravelProject} from './fixtures/confirm-travel-project.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=new URL(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173').origin;
const key='quandeck.personal-knowledge.v1';
const names=['灯塔公园','潮汐博物馆','西岸机场','东港机场'];
const xy=[[135.759,34.986],[135.785,34.994],[135.97,35.11],[135.41,35.032]];
const visit=(start,end,name)=>[start,end,'visit',name,'',name,'自由参观','','','plan','','','','东港'];
const request='请输出海湾两天旅行路线图';
const trip=readTravelReceipt({area:'海湾',title:'海湾两日',answer:'先逛东港，第二天从西岸返回。',days:[
  {name:'东港',events:[visit('09:00','09:45',names[0]),
    ['09:45','10:25','walk','前往展馆',names[0],names[1],'步行','','','plan','','','东港','东港'],
    visit('10:25','11:15',names[1]),
    ['12:00','14:15','bus','前往西岸',names[1],names[2],'时间待核','','','plan','','','东港','西岸']]},
  {name:'回程',events:[['10:00','11:30','flight','返程',names[2],names[3],'航班待核','','','plan','','','西岸','东港']]}
]});
const points=names.map((name,i)=>({name,labels:[name],matched:name,xy:xy[i],reference:'https://www.openstreetmap.org/node/'+(100+i)}));
const ideas=readTravelReceipt({area:'海湾',answer:'先看沿海的地点。',places:names.slice(0,2).map((n,i)=>['k'+i,n,'海湾','景点','参观'])});
const errors=[],prompts=[];
await withIsolatedPage({viewport:{width:1440,height:905},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'},async page=>{
  page.setDefaultTimeout(22000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.exposeFunction('scheduleAnswer',input=>{
    prompts.push(input);
    const {mode,noteId,requestId,revision}=input;
    return {mode,noteId,requestId,revision,sourceIds:[noteId+'@'+revision],stats:[],raw:'',at:new Date().toISOString(),
      shape:mode==='ideas'?ideas:trip,...mode==='plan'&&{
        planning:{total:2,selected:0,sourced:0,scheduled:0,fixed:0,area:'海湾',companions:'朋友',
          sample:false,flexible:true,route:'done',costs:'done',sources:'skipped'},ground:{points,media:[],rail:[],shuttles:[],windows:[],holidays:[]}}};
  });
  const shot=async name=>{if(process.env.QD_CHECK_DIR)await page.screenshot({path:process.env.QD_CHECK_DIR+'/itinerary-'+name+'.png',animations:'disabled'})};
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.studio?.kind==='travel'),key);
  try{
    await page.goto(origin,{waitUntil:'commit',timeout:60000});
    const prompt=page.getByLabel('写下想法',{exact:true});
    await prompt.waitFor({timeout:60000});
    await page.evaluate(k=>{
      if(window.quandeckDesktop||JSON.parse(localStorage.getItem(k))?.notes?.length)throw Error('Isolated profile required');
      window.tracks=[];
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(k),
        compareKnowledge:async(a,b)=>{
          if(a!==localStorage.getItem(k))return false;
          localStorage.setItem(k,b);return true;
        },
        onNoteAnswerProgress:()=>()=>{},composeStudio:window.scheduleAnswer,
        googleNoteMapFrame:async()=>{throw Error('尚未配置 Google 地图。')},
        atlasArtTrack:async({from,to,mode})=>{
          window.tracks.push({from,to,mode});
          if(mode==='bus'&&!window.allowBus)return [from,to];
          // Synthetic provider data. The application must render only the returned shape.
          return mode==='walking'?[from,[135.763,34.983],[135.776,34.993],to]:
            [from,[135.85,35.01],[135.87,35.078],to];
        },
      };
    },key);
    await prompt.fill('我想去海湾玩两天，推荐几个景点');
    await prompt.press('Enter');
    await confirmTravelProject(page,key);
    const send=page.getByLabel('继续梳理',{exact:true});
    await send.fill(request);await send.press('Enter');
    const receipt=page.getByRole('region',{name:'当前行程路线图'});
    await receipt.waitFor();
    await receipt.scrollIntoViewIfNeeded();
    const saved=await read();
    assert.equal(prompts.at(-1).mode,'plan');
    assert.equal(saved.studio.turns.at(-1).question,request);
    assert.deepEqual(saved.projectTripPlan.days.map(d=>d.items.length),[4,1]);
    const labels=region=>region.getByLabel('地图地点',{exact:true}).locator('option').allTextContents();
    assert.deepEqual(await labels(receipt),['1. D1 · 东港','2. D1 · 西岸','3. D2 · 西岸','4. D2 · 东港']);
    const overview=receipt.locator('[data-itinerary=overview]');
    await overview.locator('[data-drawn="2"][data-unavailable="1"]').waitFor();
    assert.equal(await overview.locator('.leaflet-overlay-pane path').count(),4);
    assert.equal(await overview.locator('.leaflet-overlay-pane path[stroke-dasharray]').count(),2);
    assert.deepEqual((await page.evaluate(()=>window.tracks.map(t=>t.mode))).sort(),['bus','walking']);
    await shot('overview');
    await overview.getByRole('button',{name:'放大地面行程'}).click();
    await overview.getByRole('button',{name:'查看全部站点'}).click();
    assert.equal(await overview.locator('.leaflet-overlay-pane path').count(),4);
    await overview.getByText('1 段暂无轨迹',{exact:true}).click();
    await page.evaluate(()=>{window.allowBus=true});
    await overview.getByRole('button',{name:'重新查询'}).click();
    await overview.locator('[data-drawn="3"][data-unavailable="0"]').waitFor();
    const button=receipt.getByRole('button',{name:/^D1 路线图/});
    await button.press('Enter');
    const atlas=page.getByRole('region',{name:'旅行地图'});
    const daily=atlas.locator('[data-itinerary=day]');
    await daily.locator('[data-drawn="2"]').waitFor();
    assert.equal(await daily.locator('.leaflet-overlay-pane path[stroke-dasharray]').count(),0);
    assert.deepEqual(await labels(daily),names.slice(0,3).map((s,i)=>(i+1)+'. '+s));
    assert.equal(await daily.getByRole('button',{name:'放大地面行程'}).count(),0);
    const markers=daily.locator('.qd-public-trip[data-scheduled="day"] .qr-map-marker');
    assert.ok(await markers.count()>1);
    assert.ok(await markers.evaluateAll(nodes=>nodes.every(n=>getComputedStyle(n,'::before').display==='none')));
    await shot('day');
    const dates=atlas.getByRole('group',{name:'选择地图日期'});
    await dates.locator('.qds-day-track[data-qd-segment-paint="fill"]').waitFor();
    assert.equal(await dates.locator('[data-qd-segment-selected]').count(),1);
    const link=atlas.locator('.qds-map-card .qds-card-link');
    const followStop=async key=>{
      // Sample on the commit so slow test machines cannot miss the short handoff.
      await link.evaluate(el=>{
        const title=()=>el.querySelector('strong').textContent;
        const from=title();
        window.stopChange=undefined;
        const observer=new MutationObserver(()=>{
          if(from===title())return;
          observer.disconnect();
          const motion=el.getAnimations({subtree:true}).filter(a=>a.id==='qd-change-step');
          window.stopChange={focused:el===document.activeElement,parts:motion.filter(a=>a.effect.target.parentElement===el).length};
        });
        observer.observe(el,{childList:true,characterData:true,subtree:true});
      });
      await link.press(key);
      return page.evaluate(()=>window.stopChange);
    };
    const first=await link.locator('strong').textContent();
    assert.deepEqual(await followStop('ArrowRight'),{focused:true,parts:0});
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.deepEqual(await followStop('ArrowLeft'),{focused:true,parts:2});
    assert.equal(await link.locator('strong').textContent(),first);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.deepEqual((await read()).projectTripPlan,saved.projectTripPlan);
    await dates.getByRole('button',{name:'全程路线',exact:true}).click();
    await atlas.locator('[data-itinerary=overview] [data-drawn="3"]').waitFor();
    await page.evaluate(async k=>{
      const {setStudioPlan}=await import('/src/data/studioStore.ts');
      const note=JSON.parse(localStorage.getItem(k)).notes.find(n=>n.studio?.kind==='travel');
      await setStudioPlan(note,plan=>{plan.days[0].items.pop()});
    },key);
    await atlas.locator('[data-itinerary=overview] [data-drawn="2"]').waitFor();
    assert.deepEqual(await labels(atlas),['1. D1 · 东港','2. D2 · 西岸','3. D2 · 东港']);
    assert.deepEqual((await read()).projectTripPlan.days.map(d=>d.items.length),[3,1]);
    assert.deepEqual(errors,[]);
    console.log('PASS route request, day fill, public geometry, no ground connector, retry, keyboard day/overview and live edit');
  }catch(e){
    await shot('failure');
    console.log('modes',prompts.map(q=>q.mode),'errors',errors,(await page.locator('body').innerText()).slice(-900));
    throw e;
  }
});
