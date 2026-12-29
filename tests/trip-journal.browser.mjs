import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const startDay=new Date(Date.now()+5*86400000).toISOString().slice(0,10);
const names=['庭园','海滨公园','美术馆','博物馆','老街','公园'].map((s,i)=>'青湾'+(i+1)+s);
const shape=readTravelReceipt({answer:'先记下这六处，按喜欢的顺序慢慢选。',area:'日本',
  places:names.map((name,i)=>['p'+(i+1),name,'日本','景点','散步赏景','',name])});
const calls=[],errors=[];
await withIsolatedPage({viewport:{width:1728,height:930},locale:'zh-CN'},async page=>{
  page.setDefaultTimeout(11000);
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes?.[0],key);
  const layout=page.locator('#qds-article');
  const days=layout.locator('.qds-agenda-day');
  const shot=async n=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/journal-'+n+'.png',animations:'disabled'})};
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.exposeFunction('agentReply',input=>{
    const {mode,noteId,requestId,revision}=input;
    calls.push(mode);
    return {mode,noteId,revision,requestId,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],shape,stats:[],raw:''};
  });
  await page.addInitScript(({key,startDay})=>{
    let data;
    window.lookups=[];
    window.quandeckDesktop={
      bootstrap:async()=>{data=(await import('/src/data/repository.ts')).localDataSource;return {}},
      getConnection:async()=>({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:fn=>data.subscribe(fn),command:(name,args)=>data[name](...args),
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
      onNoteAnswerProgress:()=>()=>{},composeStudio:window.agentReply,travelPlaces:async()=>({rows:[]}),
      googleMapsStatus:async()=>({configured:true,automatic:true}),
      noteRouteChoices:async req=>{
        window.lookups.push(['google',req]);
        if(req.from.label!=='京都站')return {routes:[],source:'Google Maps'};
        return {source:'Google Maps',routes:[{duration:'1200s',legs:[{steps:[{travelMode:'TRANSIT',
          transitDetails:{transitLine:{vehicle:{type:'HIGH_SPEED_TRAIN'},name:'示例新干线'},
            stopDetails:{departureStop:{name:'京都駅'},arrivalStop:{name:'新大阪駅'},
              departureTime:startDay+'T01:30:00Z',arrivalTime:startDay+'T01:50:00Z'}}}]}]}]};
      },
      laterTrains:async req=>{
        window.lookups.push(['operator',req]);
        return [{operator:true,dep:'11:00',arr:'11:45',train:'示例列车',url:'https://timetables.jreast.co.jp/test'}];
      }
    };
  },{key,startDay});
  try{
    await page.goto(origin,{timeout:60000});
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.getByRole('button',{name:'帮你记',exact:true}).click();
    const start=page.getByLabel('写下想法',{exact:true});
    await start.fill('我想去日本');
    await start.press('Enter');
    await layout.locator('.qds-ideas .qds-tile').nth(2).waitFor();
    const tab=name=>page.getByRole('tab',{name,exact:true}).click();
    await tab('探索');
    for(const [i,name] of names.entries()){
      await layout.getByRole('button',{name:'想去 · '+name,exact:true}).first().click();
      await page.waitForFunction(([k,n])=>JSON.parse(localStorage.getItem(k))?.notes[0].studio.favorites.length===n,[key,i+1]);
    }
    assert.equal((await read()).projectTripPlan,undefined);
    assert.deepEqual(await page.evaluate(()=>window.lookups),[]);
    await page.evaluate(async k=>{
      const {updateBrief}=await import('/src/data/studioStore.ts');
      await updateBrief(JSON.parse(localStorage.getItem(k)).notes[0],{destination:'日本',companions:'稍后确定',when:'两天',days:2});
    },key);
    await tab('行程');
    await days.nth(1).waitFor();
    assert.equal(await layout.locator('.qds-slot').count(),0);
    assert.equal(await layout.locator('.qds-trip-outline,.qds-proposal').count(),0);
    for(const [i,name] of names.entries()){
      await layout.getByLabel('为'+name+'选择日期',{exact:true}).selectOption('0');
      await days.first().locator('.qds-slot').nth(i).waitFor();
    }
    const current=(await read()).projectTripPlan;
    assert.equal(current.days[0].items.length,6);
    assert.equal(current.days[1].items.length,0);
    const move=days.first().getByRole('button',{name:'移到第 2 天'});
    await move.waitFor();
    assert.equal(await days.first().locator('.qds-main-stop').count(),2);
    assert.equal(await days.first().locator('.qds-visit-clock time').count(),12);
    assert.equal(await days.first().locator('.qds-visit-length').count(),6);
    await shot('crowded');
    await move.click();
    await days.nth(1).locator('.qds-slot').waitFor();
    const moved=(await read()).projectTripPlan;
    assert.equal(moved.days[0].items.length,5);
    assert.equal(moved.days[1].items.length,1);
    assert.equal(moved.days[1].items[0].visitTime.minutes,current.days[0].items[5].visitTime.minutes);
    assert.equal(await page.locator('dialog[open]').count(),0);
    await page.getByRole('button',{name:'撤销调整',exact:true}).click();
    await move.waitFor();
    assert.deepEqual((await read()).projectTripPlan.days,current.days);
    assert.equal(calls.length,1);
    // Populate a test-only ride and change its clock. A timetable is advice,
    // never silent permission to replace a locked time, or write a new turn.
    await page.evaluate(async ({k,date})=>{
      const {setStudioPlan}=await import('/src/data/studioStore.ts');
      const {newTripItem}=await import('/src/data/tripPlan.ts');
      const leg=(title,start,minutes,mode,from,to)=>({...newTripItem(title),visitTime:{start,minutes},category:'transport',
        journey:{mode,from,to,end:'',turn:'t',fare:'',basis:'plan',backup:'',sources:[]}});
      await setStudioPlan(JSON.parse(localStorage.getItem(k)).notes[0],p=>{
        p.days[0].items=[leg('步行到站','09:40',20,'walk','西口','京都站'),
          leg('新干线','10:10',20,'train','京都站','新大阪站')];
      },{start:date,days:2});
    },{k:key,date:startDay});
    const service=days.first().locator('.qds-service-label').filter({hasText:'Google Maps'});
    const warning=days.first().locator('.qds-day-notice');
    await service.waitFor();await warning.waitFor();
    assert.match(await warning.innerText(),/09:40.*09:55.*不足 15 分钟/);
    assert.match(await service.innerText(),/10:30–10:50.*不同/);
    assert.equal((await read()).projectTripPlan.days[0].items[1].visitTime.start,'10:10');
    await shot('connection');
    const revise=async (time,from,to,minutes)=>page.evaluate(async ({key,time,from,to,minutes})=>{
      const {setStudioPlan}=await import('/src/data/studioStore.ts');
      await setStudioPlan(JSON.parse(localStorage.getItem(key)).notes[0],p=>{
        const t=p.days[0].items[1];t.visitTime={start:time,minutes};
        Object.assign(t.journey,{from,to});if(from!=='京都站')t.title='示例列车';
      });
    },{key,time,from,to,minutes});
    await revise('10:30','京都站','新大阪站',20);
    await warning.waitFor({state:'hidden'});
    await service.filter({hasText:'与计划相符'}).waitFor();
    await revise('11:00','东京站','上野站',45);
    await service.waitFor({state:'hidden'});
    await days.first().getByText(/常规时刻，出行日待核/).first().waitFor();
    const queries=await page.evaluate(()=>window.lookups);
    assert.deepEqual(queries.map(([kind])=>kind),['google','google','google','operator']);
    assert.equal(queries[0][1].departure,startDay+'T01:30:00Z');
    assert(queries.slice(0,3).every(([,q])=>q.googleOnly&&q.transitMode==='RAIL'&&q.mode==='transit'));
    assert.equal(queries.at(-1)[1].operatorOnly,true);
    assert.equal(calls.length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS 6 manual selections, connected times, two anchors, one-click defer/undo, 10/30 min, synthetic Maps/operator and stale service removal');
  }catch(e){await shot('failure');console.log(errors,(await layout.innerText().catch(()=>'' )).slice(0,610));throw e}
});
