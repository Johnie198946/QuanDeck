import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=new URL(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173').origin;
const key='quandeck.personal-knowledge.v1';
const project='山港地图验收';
const text='请输出海湾两天旅行路线图';
const days=[
  {n:1,name:'海港',events:[['09:00','09:45','train','抵达','松岛站','河口站','时间待核','松岛','河口'],['10:00','11:00','visit','参观','','河口展馆','看展','','河口']]},
  {n:2,name:'回港',events:[['10:00','12:00','boat','回程','河口码头','松岛港','船期待核','河口','松岛']]},
];
const answer='沿海两日游。\n\x60\x60\x60quandeck-itinerary\n'+JSON.stringify({days})+'\n\x60\x60\x60';
await withIsolatedPage({viewport:{width:1440,height:910},locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.setDefaultTimeout(30000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const shot=async name=>{if(process.env.QD_CHECK_DIR)await page.screenshot({path:process.env.QD_CHECK_DIR+'/project-route-'+name+'.png',animations:'disabled'})};
  const state=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.projectAnalysisChat?.length),key);
  const btn=(name,root=page)=>root.getByRole('button',{name,exact:true});
  try{
    await page.goto(origin,{timeout:60000});
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor({timeout:60000});
    await page.evaluate(async name=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      if(window.quandeckDesktop||(await api.listProjects()).length)throw Error('Expected clean profile');
      await api.createProject({name,outcomeNoteTemplate:'travel'});
    },project);
    const enter=async()=>{
      await page.reload({timeout:60000});
      await btn('帮你管',nav).click();
      await btn('打开项目：'+project).click();
      await btn('项目对话',page.locator('main.qspace:visible')).click();
      await page.getByRole('textbox',{name:'项目消息'}).waitFor();
    };
    await enter();
    await page.evaluate(({key,answer})=>{
      const memory=new Map();
      window.received=[];
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(before!==localStorage.getItem(key))return false;
          localStorage.setItem(key,after);return true;
        },
        readExperiencePart:async part=>memory.get(part)??{version:0,raw:null},
        compareExperiencePart:async(part,version,raw)=>{
          if((memory.get(part)?.version??0)!==version)return false;
          memory.set(part,{version:version+1,raw});return true;
        },
        onProjectChatProgress:()=>()=>{},
        answerProjectChat:async input=>{
          const n=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.projectAnalysisChat?.length);
          const t=n.projectAnalysisChat.at(-1);
          window.received.push([t.question,t.status,t.attempt===input.requestId,t.itineraryRequest?.owner===n.id]);
          return {...input,sourceSessionId:'synthetic',answer};
        },
      };
    },{key,answer});
    const chat=page.getByRole('region',{name:'项目对话消息'});
    const input=chat.getByRole('textbox',{name:'项目消息'});
    await input.fill(text);await input.press('Enter');
    const map=chat.getByRole('region',{name:'当前行程路线图'});
    await map.waitFor();
    const read=await state();
    assert.deepEqual(await page.evaluate(()=>window.received),[[text,'working',true,true]]);
    assert.equal(read.projectAnalysisChat.at(-1).itineraryResult.state,'filled');
    assert.equal(await chat.getByText(/quandeck-itinerary/).count(),0);
    assert.deepEqual(read.projectTripPlan.days.map(d=>d.items.length),[2,1]);
    await map.scrollIntoViewIfNeeded();
    const dates=map.getByRole('group',{name:'每日路线图'});
    assert.equal(await dates.getByRole('button').count(),2);
    await dates.getByRole('button',{name:/^D2 路线图/}).click();
    await map.locator('[data-itinerary=day]').waitFor();
    assert.deepEqual(await map.getByLabel('地图地点').locator('option').allTextContents(),['1. 河口码头','2. 松岛港']);
    await btn('返回全程',map).press('Enter');
    await map.locator('[data-itinerary=overview]').waitFor();
    assert.equal(await page.getByText(/经验未能保存/).count(),0);
    await shot('reply');
    await enter();
    await map.waitFor();
    assert.deepEqual((await state()).projectTripPlan,read.projectTripPlan);
    await btn('撤销这次填入',chat).click();
    await chat.getByText('已撤销这次填入。',{exact:true}).waitFor();
    assert.equal((await state()).projectTripPlan,undefined);
    assert.deepEqual(errors,[]);
    console.log('PASS project chat submit, stored owner, daily map, keyboard overview, reopen and undo');
  }catch(e){
    console.error(errors,(await page.locator('body').innerText()).slice(-720));
    await shot('failure');throw e;
  }
});
