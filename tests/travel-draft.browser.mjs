import assert from 'node:assert/strict';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const names=['山顶公园','海边博物馆','湖畔美术馆'];
const reply=(req,data)=>({projectId:req.projectId,requestId:req.requestId,connectionId:req.connectionId,
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'fixture',
  output:{answer:JSON.stringify(data)}});
const day=n=>({n,events:[['09:00','10:30','visit',names[n-1],'',names[n-1],'跟着小径漫步','p'+n]],name:n+' 号游览区',base:'海湾'});
const gate=()=>Promise.withResolvers();
const errors=[],jobs=[];
try{
  const page=await browser.newPage({viewport:{width:1440,height:962},locale:'zh-CN'});
  page.setDefaultTimeout(11000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const button=name=>page.getByRole('button',{name,exact:true});
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const waitNote=async fn=>{
    const until=Date.now()+10000;
    do{const n=await read();if(fn(n))return n;await page.waitForTimeout(50)}while(Date.now()<until);
    throw Error('Timed out reading the staged note');
  };
  await page.exposeFunction('stopFixture',id=>{
    const job=jobs.find(j=>j.id===id);
    job.controller.abort();
    for(const value of [job.first,job.next,job.checks])value.resolve();
  });
  await page.exposeFunction('composeFixture',async input=>{
    const {mode,noteId,requestId,revision}=input;
    if(mode==='ideas')return {mode,noteId,requestId,revision,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],
      shape:readTravelReceipt({answer:'选择想去的地方',area:'海湾',places:names.map((n,i)=>['k'+i,n,'海湾','景点','海风'])}),stats:[],raw:'资料'};
    const job={id:requestId,controller:new AbortController(),first:gate(),next:gate(),checks:gate(),input,calls:[]};
    jobs.push(job);
    let count=0,sent=Promise.resolve();
    const result=await composeStudio(input,{connection:{tool:'codex',connectionId:'test'},current:()=>true,
      signal:job.controller.signal,shuttles:async()=>[],evidence:async()=>{
        await job.checks.promise;
        return {media:[],windows:[],rail:[],holidays:[]};
      },progress:p=>{
        const value=structuredClone({noteId,requestId,stage:'responding',studio:p});
        sent=sent.then(()=>page.evaluate(e=>window.sendTravelProgress(e),value));
      },
      assist:async (req,emit)=>{
        const channel=req.noteThread.channel;
        job.calls.push(channel);
        if(channel==='itinerary-draft'){
          if(++count===1){
            emit({text:JSON.stringify({days:[day(1)]}).split(',"name"')[0]});
            await job.first.promise;
            return reply(req,{days:[day(1)],answer:'先去山顶。'});
          }
          emit({text:JSON.stringify({days:[day(2),day(3)]}).split(',"name":"3')[0]});
          await job.next.promise;
          return reply(req,{days:[day(2),day(3)],answer:'接着去两座场馆。'});
        }
        await job.checks.promise;
        if(channel==='idea-sources')return reply(req,{profiles:[]});
        return reply(req,{prices:[['d1_1',10,20,'CNY','person','公园门票','https://example.org/park']]});
      }});
    await sent;
    return result;
  });
  await page.goto(origin);
  const prompt=page.getByLabel('写下想法',{exact:true});
  await prompt.waitFor();
  await page.evaluate(k=>{
    if(window.quandeckDesktop||JSON.parse(localStorage.getItem(k))?.notes?.length)throw Error('Clean browser required');
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(k)!==before)return false;
        localStorage.setItem(k,after);return true;
      },
      onNoteAnswerProgress:fn=>{window.sendTravelProgress=fn;return ()=>{}},
      stopAssistant:id=>window.stopFixture(id),
      composeStudio:input=>window.composeFixture(input),
    };
  },key);
  await prompt.fill('我想去海湾玩三天');
  await prompt.press('Enter');
  const setup=page.getByRole('dialog',{name:'旅行条件'});
  await setup.getByRole('button',{name:/出行日期/}).click();
  await setup.getByRole('button',{name:'日期灵活',exact:true}).click();
  await setup.getByLabel('共几天').fill('3');
  await setup.getByRole('button',{name:/同行人/}).click();
  await setup.getByRole('button',{name:'两个人',exact:true}).click();
  await setup.getByText('开始梳理').click();
  for(const name of names)await button('想去 · '+name).first().click();
  const initial=await waitNote(n=>n.studio.favorites.length===3);
  const invoke=button('让 Agent 建议');
  await invoke.click();
  const first=page.locator('.qds-ideas .qds-plan-draft');
  await first.locator('time').first().waitFor();
  assert.match(await first.innerText(),/山顶公园/);
  assert.deepEqual(jobs[0].input.planBrief.places.map(p=>p[1]),names);
  assert.equal((await read()).studio.turns.at(-1).candidates,undefined);
  jobs[0].first.resolve();
  await page.locator('.qds-ideas .qds-proposed-day').nth(2).waitFor();
  await waitNote(n=>n.studio.turns.at(-1).candidates?.shape.days.length===1);
  await button('停止生成').click();
  await page.locator('.qds-interrupted').waitFor();
  const halted=await read();
  assert.equal(halted.studio.turns.at(-1).candidates.shape.days.length,1);
  assert.ok(!halted.projectTripPlan);
  assert.equal(await page.locator('.qds-ideas .qds-proposal').count(),0);
  await button('重试').last().click();
  await first.locator('time').first().waitFor();
  jobs[1].first.resolve();
  const suggestion=page.locator('.qds-ideas .qds-proposal');
  await suggestion.waitFor();
  await suggestion.focus();
  await page.keyboard.press('Enter');
  const draft=page.getByRole('dialog',{name:'预览新稿'});
  await draft.waitFor();
  assert.equal(await draft.locator('.qds-proposed-day').count(),1);
  assert.equal(await button('采用到行程').count(),0);
  assert.equal(await draft.locator('time').count(),1);
  jobs[1].next.resolve();
  await draft.locator('.qds-proposed-day').nth(2).waitFor();
  assert.equal(await draft.locator('.qds-proposed-day').count(),3);
  await button('采用到行程').waitFor();
  assert.ok(!jobs[1].controller.signal.aborted);
  assert.equal(jobs[1].calls.filter(c=>c==='itinerary-draft').length,2);
  assert.ok(jobs[1].calls.includes('idea-sources')&&jobs[1].calls.includes('itinerary-check'));
  assert.ok(!(await read()).projectTripPlan);
  await page.keyboard.press('Escape');
  await draft.waitFor({state:'hidden'});
  assert.equal(await suggestion.evaluate(el=>el===document.activeElement),true);
  await page.getByRole('tab',{name:'行程',exact:true}).click();
  const schedule=page.locator('.qds-schedule-proposal');
  await schedule.locator('.qds-draft-days').waitFor();
  await schedule.locator('summary').nth(1).click();
  await schedule.getByText(names[1],{exact:true}).first().waitFor();
  await schedule.locator('.qds-proposal').click();
  await button('采用到行程').click();
  const accepted=await waitNote(n=>n.studio.turns.at(-1)?.applied);
  assert.deepEqual(accepted.projectTripPlan.days.map(d=>d.items[0].title),names);
  assert.equal(accepted.projectTripPlan.schedule.startDate,undefined);
  jobs[1].checks.resolve();
  const checked=await waitNote(n=>n.studio.turns.at(-1).result?.planning);
  assert.deepEqual(checked.projectTripPlan,accepted.projectTripPlan);
  assert.deepEqual(checked.studio.favorites,initial.studio.favorites);
  assert.equal(checked.studio.turns.at(-1).result.budget.prices[0].low,10);
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  const reopened=await read();
  assert.deepEqual(reopened.projectTripPlan,accepted.projectTripPlan);
  assert.deepEqual(reopened.studio.favorites,initial.studio.favorites);
  assert.deepEqual(errors,[]);
  console.log('Travel draft: live row, partial save, stop, retry, keyboard preview, day list, adoption before checks, cost match and reload passed');
}finally{await browser.close()}
