import assert from 'node:assert/strict';
import {confirmTravelProject} from './fixtures/confirm-travel-project.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const browser=await chromium.launch({channel:'chrome',headless:true});
const names=['水岸寺','星光夜市','林间塔','大湾公园','湖边步道','山脚广场','旧城南门','石桥街','山顶车站','渔人码头','港口广场','美术馆'];
const reply=(req,data)=>({projectId:req.projectId,requestId:req.requestId,connectionId:req.connectionId,
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'fixture',
  output:{answer:JSON.stringify(data)}});
const requests=[],errors=[];
const page=await browser.newPage({viewport:{width:1440,height:920},locale:'zh-CN'});
page.setDefaultTimeout(22000);
page.on('pageerror',error=>errors.push(error.message));
const shot=async name=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'})};
const button=name=>page.getByRole('button',{name,exact:true});
const tab=name=>page.getByRole('tab',{name,exact:true});
const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
const field=page.getByLabel('继续梳理',{exact:true});
const send=async value=>{await field.fill(value);await field.press('Enter')};
async function select(fragment){
  const element=page.locator('[data-role="answer"]').first();
  await element.getByText('先看水岸寺，傍晚逛星光夜市。',{exact:true}).first().waitFor();
  await element.evaluate((node,s)=>{
    const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
    for(let t=walker.nextNode();t;t=walker.nextNode()){
      const start=t.data.indexOf(s);if(start<0)continue;
      const range=new Range();range.setStart(t,start);range.setEnd(t,start+s.length);
      getSelection().removeAllRanges();getSelection().addRange(range);return;
    }
    throw Error('selection missing');
  },fragment);
  return page.getByRole('group',{name:'对话选段'});
}
try{
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin,{timeout:60000});
  const start=page.getByLabel('写下想法',{exact:true});
  await start.waitFor();
  const checks=Promise.withResolvers();
  let batches=0;
  await page.exposeFunction('answerFixture',async input=>{
    const {mode,noteId,requestId,revision}=input;
    requests.push(input);
    if(mode!=='plan'){
      const batch=mode==='ideas'?names.slice(3*batches,3*++batches):[];
      return {mode,noteId,requestId,revision,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),
        shape:readTravelReceipt({area:'海湾',answer:batch.length?'先看水岸寺，傍晚逛星光夜市。':'按本次旅行考虑。',
          places:batch.map((name,i)=>['v'+i,name,'海湾',name.endsWith('夜市')?'夜市':'景点','沿途慢行'])}),stats:[],raw:'资料'};
    }
    let sent=Promise.resolve();
    const result=await composeStudio(input,{connection:{tool:'codex',connectionId:'test'},signal:new AbortController().signal,
      trip:true,current:()=>true,shuttles:async()=>[],evidence:async()=>{
        await checks.promise;return {media:[],windows:[],rail:[],holidays:[]};
      },progress:studio=>{
        const update=structuredClone({noteId,requestId,stage:'responding',studio});
        sent=sent.then(()=>page.evaluate(e=>window.fixtureProgress(e),update));
      },
      assist:async req=>{
        if(req.noteThread.channel==='itinerary-draft'){
          const index=req.prompt.includes('这次只排第 1 天')?0:1;
          return reply(req,{days:[{n:index+1,name:names[index],base:'海湾',
            events:[['10:00','11:30','visit',names[index],'',names[index],'漫步','p'+(index+1)]]}],answer:'已拟定。'});
        }
        await checks.promise;
        return reply(req,{profiles:[],prices:[]});
      }});
    await sent;return result;
  });
  await page.evaluate(k=>{
    if(window.quandeckDesktop||JSON.parse(localStorage.getItem(k))?.notes?.length)throw Error('Clean browser required');
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(k)!==before)return false;
        localStorage.setItem(k,after);return true;
      },
      onNoteAnswerProgress:handler=>{window.fixtureProgress=handler;return ()=>{}},
      composeStudio:input=>window.answerFixture(input),
      askWorkspaceChat:()=>{throw Error('Unscoped workspace query')},
    };
  },key);
  await start.fill('我想去海湾');await start.press('Enter');
  await button('想去 · 水岸寺').first().waitFor();
  await confirmTravelProject(page,key);
  const original=await note();
  assert.equal(requests[0].mode,'ideas');
  assert.ok(original.studio.work?.owner?.project);
  assert.equal(await page.getByRole('dialog',{name:'旅行条件'}).count(),0);
  await (await select('水岸寺')).getByRole('button',{name:'追问'}).click();
  assert.equal(await field.evaluate(el=>el===document.activeElement),true);
  await button('移除对话引用').click();
  await (await select('星光夜市')).getByRole('button',{name:'批注'}).click();
  await page.getByLabel('批注内容').fill('周末再逛');
  await button('保存批注').click();
  await button('带到对话').click();
  await send('这个时间合适吗？');
  await page.locator('.qds-answer').nth(1).waitFor();
  assert.match(requests[1].context,/星光夜市.*周末再逛/);
  await send('我想逛寺庙和夜市，玩两天');
  await page.locator('.qds-answer').nth(2).waitFor();
  await button('想去 · 水岸寺').first().click();
  await button('想去 · 星光夜市').first().click();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.favorites.length===2,key);
  await page.locator('.qds-ideas .qds-more-ideas').click();
  await button('查看旧城南门').first().waitFor();
  assert.ok(requests.at(-1).expandIdeas.seen.some(p=>p[0]==='水岸寺'));
  assert.match(requests.at(-1).context,/寺庙和夜市/);
  assert.doesNotMatch(requests.at(-1).context,/周末再逛/);
  const centered=place=>page.waitForFunction(label=>{
    const item=document.querySelector('.qds-ideas [aria-label="查看'+label+'"]');
    const card=item?.getBoundingClientRect(),frame=item?.closest('.qds-scroll')?.getBoundingClientRect();
    return frame&&card&&Math.abs(card.top+card.height/2-frame.top-frame.height/2)<frame.height*.27;
  },place);
  await centered('旧城南门');
  await page.locator('.qds-ideas').evaluate(el=>{el.closest('.qds-scroll').scrollTop=0});
  await page.locator('.qds-suggestions .qds-more-ideas').click();
  await centered('渔人码头');
  assert.ok(requests.at(-1).expandIdeas.seen.some(p=>p[0]==='旧城南门'));
  await tab('探索').click();
  await page.getByLabel('说说想玩什么').fill('沿江');
  await tab('地图').click();await tab('探索').click();
  assert.equal(await page.getByLabel('说说想玩什么').inputValue(),'沿江');
  await shot('explore');
  await send('我收藏的这些够了吗？怎么安排合理一点');
  await page.locator('.qds-proposal').first().waitFor();
  assert.equal(requests.at(-1).mode,'plan');
  assert.deepEqual(requests.at(-1).planBrief.places.map(p=>p[1]),names.slice(0,2));
  assert.equal(requests.at(-1).planBrief.trip.days,2);
  assert.ok(!(await note()).projectTripPlan);
  const requestCount=requests.length;
  await send('然后帮我排一下');
  await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)).notes[0].projectTripPlan,key);
  assert.equal(requests.at(-1).mode,'plan');
  await button('撤销填入').waitFor();
  const saved=await note();
  assert.deepEqual(saved.projectTripPlan.days.map(d=>d.items[0].title),names.slice(0,2));
  assert.equal(saved.studio.work.owner.project,original.studio.work.owner.project);
  assert.equal(requests.length,requestCount);
  assert.equal(saved.studio.turns.at(-1).acceptedDraftId,saved.studio.activePlanId);
  assert.equal(saved.annotations[0].message.quote,'星光夜市');
  const scope=saved.studio.work.owner.project;
  const inspectPlan=()=>page.evaluate(async ({key,scope})=>{
    const {readTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const {projectPlanContext}=await import('/src/data/projections/projectPlanContext.ts');
    const library=JSON.parse(localStorage.getItem(key));
    const plan=readTripPlan(library,scope,'海湾');
    return {title:plan.title,visits:plan.days.flatMap(day=>day.items.map(item=>item.title)),
      sources:projectPlanContext(library,scope),other:projectPlanContext(library,'elsewhere')};
  },{key,scope});
  const project=await inspectPlan();
  assert.deepEqual(project.visits,names.slice(0,2));
  assert.deepEqual(project.sources.favorites.map(p=>p.title).sort(),names.slice(0,2).sort());
  assert.ok(project.sources.sourceNoteIds.includes(saved.id));
  assert.equal(project.other,undefined);
  assert.doesNotMatch(JSON.stringify(project.sources),/周末再逛/);
  await shot('schedule');
  await tab('日历').click();await tab('地图').click();await tab('行程').click();
  await button('撤销填入').click();
  checks.resolve();
  await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)).notes[0].studio.turns.at(-2).result,key);
  assert.ok(!(await note()).projectTripPlan);
  assert.equal((await note()).studio.favorites.length,2);
  assert.deepEqual((await inspectPlan()).visits,[]);
  // The project's edit uses the same physical plan. A re-read after an
  // independent save must not resurrect the undone two-day schedule.
  await page.evaluate(async ({key,scope})=>{
    const {readTripPlan,saveTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const plan=readTripPlan(JSON.parse(localStorage.getItem(key)),scope,'海湾');
    await saveTripPlan(scope,'海湾',{...plan,title:'项目端更新的标题'});
  },{key,scope});
  assert.equal((await note()).projectTripPlan.title,'项目端更新的标题');
  assert.equal((await inspectPlan()).title,'项目端更新的标题');
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal((await note()).projectTripPlan.title,'项目端更新的标题');
  assert.equal((await inspectPlan()).sources.favorites.length,2);
  assert.deepEqual(errors,[]);
  console.log('PASS home to scoped suggestions, quote, annotation, two favourites, more, map, preview, direct fill and undo during checks');
}catch(e){
  console.log('modes',requests.map(r=>r.mode),errors,await page.locator('body').innerText().then(s=>s.slice(-900)));
  await shot('trip-error');throw e;
}finally{await browser.close()}
