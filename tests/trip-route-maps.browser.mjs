import assert from 'node:assert/strict';
import {installTripProvider} from './fixtures/trip-map-provider.mjs';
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
await withIsolatedPage({viewport:{width:1440,height:905},locale:'zh-CN',reducedMotion:'no-preference',serviceWorkers:'block'},async page=>{
  page.setDefaultTimeout(22000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const {sessions}=await installTripProvider(page,origin,[{id:'fixture-old-street',displayName:{text:'海湾老街'},
    location:{latitude:35.1,longitude:135.87},formattedAddress:'海湾'}]);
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
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes.some(n=>n.projectTripPlan?.days[0]?.items.length===4),key);
    assert.equal(await page.locator('.qds-chat .qtrip-map,.qds-route-receipt').count(),0);
    assert.equal(await page.getByRole('group',{name:'每日路线图'}).count(),0);
    await page.getByRole('tab',{name:'行程',exact:true}).click();
    await page.locator('.qds-agenda').getByRole('button',{name:'看地图',exact:true}).click();
    const atlas=page.getByRole('region',{name:'旅行地图'});
    const dates=atlas.getByRole('group',{name:'选择地图日期'});
    await atlas.locator('[data-itinerary=overview]').waitFor();
    const saved=await read();
    assert.equal(prompts.at(-1).mode,'plan');
    assert.equal(saved.studio.turns.at(-1).question,request);
    assert.deepEqual(saved.projectTripPlan.days.map(d=>d.items.length),[4,1]);
    const labels=region=>region.locator('.qr-map-marker').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('title')));
    const chrome=async()=>{
      assert.equal(await atlas.locator('.qds-unknown,.qds-unmapped,.qds-walk-shortcut,.qds-single-pin,.qtrip-map-select').count(),0);
      await atlas.locator('.qds-map-find').waitFor();
      await atlas.locator('.qds-map-card').waitFor();
      assert.ok(await dates.isVisible());
    };
    const ordered=async expected=>{
      await atlas.getByRole('button',{name:'地点列表',exact:true}).click();
      const list=atlas.getByRole('group',{name:'地图地点列表'});
      await list.waitFor();
      assert.deepEqual(await list.locator('.qds-map-option b').allTextContents(),expected);
      await list.getByRole('button',{name:'收起',exact:true}).click();
      await list.waitFor({state:'hidden'});
    };
    const uncluttered=async region=>{
      await chrome();
      assert.equal(await region.locator('.qr-map-badge,.qr-map-name,.qtrip-map-select,.qtrip-map-gaps,.qd-pending-points').count(),0);
      assert.doesNotMatch(await region.innerText(),/航班示意|轨迹待核|暂无轨迹|Google 地图/);
      assert.equal(await region.locator('.qr-map-source a[href*="openstreetmap.org"]').count(),1);
    };
    const overview=atlas.locator('[data-itinerary=overview]');
    await overview.locator('[data-drawn="2"][data-unavailable="1"]').waitFor();
    assert.equal(await overview.locator('.leaflet-overlay-pane path').count(),4);
    assert.equal(await overview.locator('.leaflet-overlay-pane path[stroke-dasharray]').count(),2);
    assert.deepEqual((await page.evaluate(()=>window.tracks.map(t=>t.mode))).sort(),['bus','walking']);
    await shot('overview');
    await checkMotion(page,overview);
    assert.equal(await overview.getByRole('button',{name:'放大地面行程'}).count(),0);
    await uncluttered(overview);
    assert.deepEqual(await labels(overview),['D1 · 东港','D1、D2 · 西岸','D2 · 东港']);
    await ordered(['D1 · 东港','D1 · 西岸','D2 · 西岸','D2 · 东港']);
    const card=atlas.locator('.qds-map-card');
    await card.getByRole('button',{name:'下一站'}).click();
    assert.equal(await card.locator('strong').innerText(),'D1 · 西岸');
    await card.getByRole('button',{name:'上一站'}).click();
    assert.equal(await card.locator('strong').innerText(),'D1 · 东港');
    await overview.getByRole('button',{name:'查看全部站点'}).click();
    assert.equal(await overview.locator('.leaflet-overlay-pane path').count(),4);
    assert.match(await overview.locator('.qd-public-trip').getAttribute('aria-label'),/潮汐博物馆 → 西岸机场/);
    // Return to the same date after a provider recovers. Missing data
    // must never be replaced by a direct connector, or permanently cached.
    await page.evaluate(()=>{window.allowBus=true});
    await dates.getByRole('button',{name:'D1',exact:true}).press('Enter');
    const daily=atlas.locator('[data-itinerary=day]');
    await daily.locator('[data-drawn="2"]').waitFor();
    assert.equal(await daily.locator('.leaflet-overlay-pane path[stroke-dasharray]').count(),0);
    assert.deepEqual(await labels(daily),names.slice(0,3));
    assert.equal(await daily.getByRole('button',{name:'放大地面行程'}).count(),0);
    const markers=daily.locator('.qd-public-trip[data-scheduled="day"] .qr-map-marker');
    assert.ok(await markers.count()>1);
    assert.ok(await markers.evaluateAll(nodes=>nodes.every(n=>getComputedStyle(n,'::before').display==='none')));
    await uncluttered(daily);
    await shot('day');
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
    assert.deepEqual(await labels(atlas),['D1 · 东港','D2 · 西岸','D2 · 东港']);
    assert.deepEqual((await read()).projectTripPlan.days.map(d=>d.items.length),[3,1]);
    await ordered(['D1 · 东港','D2 · 西岸','D2 · 东港']);
    // Use the actual travel-note map and its original controls with the local
    // frame transport. Neither a Google API key nor a second UI is needed.
    await page.evaluate(()=>{
      window.quandeckDesktop.googleNoteMapFrame=window.mapFrame;
      window.quandeckDesktop.noteRouteChoices=async()=>({routes:[]});
    });
    await page.emulateMedia({reducedMotion:'no-preference'});
    for(const [day,view] of [['D1','day'],['全程路线','overview']]){
      await dates.getByRole('button',{name:day,exact:true}).click();
      const embedded=atlas.locator('[data-itinerary='+view+']').frameLocator('iframe');
      await embedded.locator('.pin').first().waitFor();
      await chrome();
      assert.equal([...sessions.values()].at(-1).mapPage,true);
      assert.equal(await embedded.locator('.pin .name,.stop-number,.pin[data-count]:not([data-count=""]),#pending-layers:visible').count(),0);
      const map=embedded.locator('#map');
      await embedded.locator('#map-plus').click();
      await page.waitForTimeout(500);
      assert.ok(await map.evaluate(()=>new Set(window.testMap.frames).size>2));
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForTimeout(100);
      await map.evaluate(()=>{window.testMap.frames=[]});
      await embedded.locator('#map-minus').click();
      await page.waitForTimeout(370);
      assert.equal(await map.evaluate(()=>window.testMap.frames.length),1);
      await page.emulateMedia({reducedMotion:'no-preference'});
    }
    // A long trip can have a single provisional activity. Keep the date
    // rail and bottom card usable without a second coordinate warning.
    await page.setViewportSize({width:1920,height:932});
    await page.evaluate(async k=>{
      const {setStudioPlan}=await import('/src/data/studioStore.ts');
      const {newTripDay}=await import('/src/data/tripPlan.ts');
      const note=JSON.parse(localStorage.getItem(k)).notes.find(n=>n.studio?.kind==='travel');
      await setStudioPlan(note,plan=>{
        const label='海湾老街';
        const first=plan.days[0].items[0];
        first.title=label;
        first.journey={...first.journey,placeKey:undefined,to:label,mode:'visit'};
        first.map={mode:'walking',from:{label}};
        plan.days[0].items=[first];
        plan.days=[plan.days[0],...Array.from({length:10},()=>newTripDay())];
        plan.schedule={dayCount:11,automaticIds:[],heldIdeaIds:[]};
      });
    },key);
    await dates.getByRole('button',{name:'D11',exact:true}).waitFor();
    await dates.getByRole('button',{name:'D1',exact:true}).click();
    const embedded=atlas.locator('[data-itinerary=day]').frameLocator('iframe');
    await embedded.locator('.pin').waitFor();
    assert.equal(await embedded.locator('.pin .name,.stop-number,#pending-layers:visible').count(),0);
    await chrome();
    assert.equal(await card.locator('strong').innerText(),'海湾老街');
    assert.ok(await card.getByRole('button',{name:/补坐标/}).isVisible());
    assert.equal(await card.getByRole('button',{name:'调整当天安排'}).innerText(),'改排');
    assert.ok(await atlas.getByRole('button',{name:'地点列表',exact:true}).isVisible());
    assert.ok(await dates.getByRole('button',{name:'全部',exact:true}).isVisible());
    assert.ok(await embedded.locator('#map-layers').isVisible());
    assert.equal(await embedded.locator('#map-controls button').count(),4);
    await ordered(['海湾老街']);
    assert.deepEqual(errors,[]);
    console.log('PASS original day rail through D11, one provisional location, map controls and correction actions');
    console.log('PASS travel note, day fill, public geometry, no ground connector, retry, keyboard day/overview, live edit, list and embedded Maps controls');
  }catch(e){
    await shot('failure');
    console.log('modes',prompts.map(q=>q.mode),'errors',errors,(await page.locator('body').innerText()).slice(-900));
    throw e;
  }
});

async function checkMotion(page,region){
  const canvas=region.locator('.qr-map-canvas');
  const btn=name=>region.getByRole('button',{name,exact:true});
  // Track geographic marker separation and the map pane itself across
  // frames. A fade, a CSS class or a final-position check is insufficient.
  const record=()=>canvas.evaluate(el=>{
    const pane=el.querySelector('.leaflet-map-pane');
    const markers=[...el.querySelectorAll('.qr-map-marker')];
    const frames=[];
    let released=false,gap;
    const moves=[];
    const track=e=>{if(e.buttons)moves.push(Date.now())};
    document.addEventListener('mousemove',track,true);
    const sample=()=>{
      const x=markers.map(pin=>new DOMMatrixReadOnly(pin.hidden?pin.style.transform:getComputedStyle(pin).transform).m41);
      frames.push({released,gap,span:Math.round(Math.max(...x)-Math.min(...x)),x:Math.round(pane.getBoundingClientRect().x)});
    };
    let id;
    function step(){sample();id=requestAnimationFrame(step)}
    step();
    const up=()=>{
      gap=Date.now()-(moves.at(-2)??0);
      sample();released=true;sample();
    };
    document.addEventListener('mouseup',up,true);
    window.finishMotion=()=>{
      document.removeEventListener('mouseup',up,true);
      document.removeEventListener('mousemove',track,true);
      cancelAnimationFrame(id);sample();return frames;
    };
  });
  const finish=()=>page.evaluate(()=>window.finishMotion());
  const measure=(frames,field,name)=>{
    const values=frames.map(f=>f[field]);
    const count=new Set(values).size;
    console.log('map',name,values[0],values.at(-1),count);
    return {count,first:values[0],last:values.at(-1)};
  };
  const change=async (name,action,direction)=>{
    await record();
    await action();
    await page.waitForTimeout(530);
    const {count,first,last}=measure(await finish(),'span',name);
    assert.ok(count>=3&&direction*(last-first)>5,name+' needs intermediate frames');
  };
  const box=await canvas.boundingBox();
  const move=(offset=0)=>page.mouse.move(box.x+box.width*.41+offset,box.y+box.height*.5);
  await change('zoom in',()=>btn('放大地图').click(),1);
  await change('zoom out',()=>btn('缩小地图').click(),-1);
  await move();
  await change('wheel',()=>page.mouse.wheel(0,-110),1);
  await change('fit',()=>btn('查看全部站点').click(),-1);
  async function drag(direction,hold=false){
    await move();
    await record();
    await page.mouse.down();
    for(let i=1;i<=8;i++)await move(direction*12*i);
    // Release immediately. A round trip to the test runner in between
    // would turn a flick into a stationary hold on a busy machine.
    if(hold)await page.waitForTimeout(115);
    await page.mouse.up();
    await page.waitForTimeout(600);
    const frames=await finish();
    const dragged=measure(frames.filter(f=>!f.released),'x','drag');
    assert.ok(dragged.count>=3&&direction*(dragged.last-dragged.first)>60);
    const glide=measure(frames.filter(f=>f.released),'x','release');
    const gap=frames.find(frame=>frame.released).gap;
    console.log('map release interval',gap,'ms');
    if(hold){
      assert.ok(gap>50&&glide.count===1,'a stationary hold must not coast');
      return;
    }
    // Leaflet samples only the last 50 ms. If the runner paused, repeat
    // the gesture, never a failed animation from a valid flick.
    if(gap>=50)return false;
    assert.ok(glide.count>1&&direction*(glide.last-glide.first)>1);
    return true;
  }
  for(const direction of [-1,1]){
    let flick=false;
    for(let attempt=0;attempt<4&&!flick;attempt++)flick=await drag(direction);
    assert.ok(flick,'need two real mouse movements in the 50 ms before release');
  }
  await drag(1,true);
  await page.emulateMedia({reducedMotion:'reduce'});
  await record();
  await btn('放大地图').click();
  await page.waitForTimeout(360);
  const reduced=measure(await finish(),'span','reduced');
  assert.ok(reduced.last>reduced.first&&reduced.count===2);
}
