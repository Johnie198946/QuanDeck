import assert from 'node:assert/strict';
import {confirmTravelProject} from './fixtures/confirm-travel-project.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const names=['山顶公园','海边博物馆','湖畔美术馆','海湾灯塔'];
const reply=(req,data)=>({projectId:req.projectId,requestId:req.requestId,connectionId:req.connectionId,
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'fixture',
  output:{answer:JSON.stringify(data)}});
const day=n=>({n,events:[['09:00','10:30','visit',names[n-1],'',names[n-1],'跟着小径漫步','p'+n],
  ...n===1?[
    ['10:45','11:05','walk','步行至市集',names[0],'海湾市集','沿坡道下山',''],
    ['11:20','12:30','visit','海湾市集午餐','','海湾市集','在市集吃午餐',''],
    ['14:00','14:20','walk','前往码头','海湾市集','渔港码头','沿海滨小道步行',''],
    ['14:40','16:00','visit','渔港散步','','渔港码头','看渔船归港',''],
  ]:[]],name:n===1?'山顶与渔港':n+' 号游览区',nightCity:'海湾',base:n===4?'':n===1?'南岸码头':'北岸码头'});
const gate=()=>Promise.withResolvers();
async function checkTrip(newPage,start,partial=false){
  const errors=[],jobs=[];
  const page=await newPage({viewport:{width:1440,height:962},locale:'zh-CN'});
  page.setDefaultTimeout(24000);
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
    const job=jobs.findLast(j=>j.id===id);
    job.controller.abort();
    for(const value of [job.first,job.next,job.checks])value.resolve();
  });
  await page.exposeFunction('composeFixture',async input=>{
    const {mode,noteId,requestId,revision}=input;
    if(mode==='ideas')return {mode,noteId,requestId,revision,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],
      shape:readTravelReceipt({answer:'选择想去的地方',area:partial?'日本':'海湾',
        places:names.map((n,i)=>['k'+i,n,partial?(i<3?'京都':'大阪'):'海湾','景点','海风'])}),stats:[],raw:'资料'};
    const job={id:requestId,controller:new AbortController(),first:gate(),next:gate(),checks:gate(),input,calls:[]};
    jobs.push(job);
    if(partial)job.checks.resolve();
    let count=0,sent=Promise.resolve();
    const result=await composeStudio(input,{connection:{tool:'codex',connectionId:'test'},current:()=>true,
      signal:job.controller.signal,reader:async()=>undefined,shuttles:async()=>[],evidence:async()=>{
        await job.checks.promise;
        return {media:[],windows:[],rail:[],holidays:[]};
      },progress:p=>{
        const value=structuredClone({noteId,requestId,stage:'responding',studio:p});
        sent=sent.then(()=>page.evaluate(e=>window.sendTravelProgress(e),value));
      },
      assist:async (req,emit)=>{
        const channel=req.noteThread.channel;
        job.calls.push(channel);
        emit({stage:'accepted',sentPrompt:'本轮合成资料'});
        if(channel==='itinerary-draft'){
          if(partial){
            const local=input.planBrief.section;
            const days=++count===1?[day(1)]:local?[day(2)]:[day(2),day(3),day(4)];
            if(count===1)await job.first.promise;
            return reply(req,{days,answer:'按街区慢慢走。',...local&&count>1&&{requiredDays:3}});
          }
          if(++count===1&&!input.planBrief.resumeDays){
            emit({text:JSON.stringify({days:[day(1)]}).split(',"name"')[0]});
            await job.first.promise;
            return reply(req,{days:[day(1)],answer:'先去山顶。'});
          }
          emit({text:JSON.stringify({days:[day(2)]}).split(',"name"')[0]});
          job.advance=()=>emit({text:JSON.stringify({days:[day(2),day(3),day(4)]})});
          await job.next.promise;
          return reply(req,{days:[day(2),day(3),day(4)],answer:'接着去两座场馆和灯塔。'});
        }
        await job.checks.promise;
        if(channel==='idea-sources'){
          const places=JSON.parse(req.prompt.split('\n').at(-1));
          return reply(req,{profiles:places.map(p=>({...p,title:p.name+' 介绍',url:'https://example.org/place/'+p.id}))});
        }
        return reply(req,{prices:[['d1_1',10,20,'CNY','person','公园门票','https://example.org/park']]});
      }});
    await sent;
    return result;
  });
  await page.goto(origin,{waitUntil:'commit',timeout:45000});
  const prompt=page.getByLabel('写下想法',{exact:true});
  await prompt.waitFor({timeout:45000}).catch(async error=>{
    console.error('Startup',errors,await page.locator('body').innerText().then(text=>text.slice(0,300)));
    throw error;
  });
  const mount=(clean=true)=>page.evaluate(({k,clean})=>{
    if(window.quandeckDesktop||clean&&JSON.parse(localStorage.getItem(k))?.notes?.length)throw Error('Clean browser required');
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
  },{k:key,clean});
  await mount();
  await prompt.fill((partial?'我想去日本玩四天':'我想去海湾玩四天')+(start?'，2031年1月1日至4日':'')+'，推荐几个景点');
  await prompt.press('Enter');
  assert.equal(await page.getByRole('dialog',{name:'旅行条件'}).count(),0);
  await confirmTravelProject(page,key);
  for(const name of names)await button('想去 · '+name).first().click();
  const initial=await waitNote(n=>n.studio.favorites.length===names.length);
  const tab=name=>page.getByRole('tab',{name,exact:true});
  const first=page.locator('.qds-chat .qds-progress .qds-plan-draft');
  const schedule=page.locator('.qds-schedule-proposal');
  const shot=async name=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({
    path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'})};
  const counts=n=>n.projectTripPlan.days.map(d=>d.items.length);
  const snapshot=()=>page.evaluate(async k=>{
    const {readTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const {tripRows}=await import('/src/data/studioTable.ts');
    const library=JSON.parse(localStorage.getItem(k)),n=library.notes[0];
    const p=readTripPlan(library,n.studio.work.owner.project,'海湾');
    return {ids:p.days.flatMap(d=>d.items.map(t=>t.id)),table:tripRows(n).rows.map(r=>r.item.id)};
  },key);
  // Start from the empty calendar. Only bound receipts may change the plan.
  await tab('行程').click();
  if(partial){
    const ask=async question=>{
      const field=page.getByLabel('继续梳理',{exact:true});
      await field.fill(question);
      await field.press('Enter');
      await waitNote(n=>n.studio.turns.at(-1).question===question&&jobs.at(-1)?.id===n.studio.turns.at(-1).id);
      return jobs.at(-1);
    };
    const segment=await ask('这次先安排第2到3天的京都行程');
    assert.deepEqual(segment.input.planBrief.places.map(p=>p[1]),names.slice(0,3));
    assert.equal(segment.input.planBrief.section.first,2);
    assert.equal(segment.input.planBrief.trip.days,4);
    await page.locator('.qds-chat .qds-plan-checks').filter({hasText:'仅排第 2–3 天，全程 4 天'}).waitFor();
    segment.first.resolve();
    const proposed=await waitNote(n=>n.studio.turns.at(-1)?.result?.planning);
    assert.equal(proposed.projectTripPlan,undefined);
    assert.equal(proposed.studio.turns.at(-1).result.shape.start,'2031-01-02');
    const chat=page.locator('.qds-chat');
    await chat.locator('.qds-plan-limits').filter({hasText:names[2]}).first().waitFor();
    await chat.locator('.qds-receipt').filter({hasText:'查看并选择'}).last().click();
    const draft=page.getByRole('dialog',{name:'预览新稿'});
    await draft.waitFor();
    assert.equal(await draft.locator('.qds-proposed-day').count(),2);
    assert.match(await draft.innerText(),/超出 1 天/);
    assert.match(await draft.innerText(),/没排入这段行程.*湖畔美术馆/);
    assert.doesNotMatch(await draft.innerText(),/海湾灯塔/);
    await shot('city-days');
    await button('更新第 2–3 天').click();
    const applied=await waitNote(n=>n.studio.turns.at(-1)?.applied);
    assert.deepEqual(counts(applied),[0,5,1,0]);
    assert.equal(applied.projectTripPlan.schedule.startDate,start);
    const maps=chat.getByRole('group',{name:'每日路线图',exact:true});
    await maps.getByRole('button',{name:/^D2 路线图/}).waitFor();
    await maps.getByRole('button',{name:/^D3 路线图/}).waitFor();
    assert.equal(await maps.getByRole('button').count(),2);
    await page.reload();
    await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
    await button(applied.title).click();
    await mount(false);
    await tab('行程').click();
    assert.equal(await button('确认并串联全程').count(),0);
    await button('补齐其余日期').click();
    await waitNote(n=>jobs.length===2&&n.studio.turns.at(-1)?.id===jobs[1].id);
    const whole=jobs[1];
    assert.deepEqual(whole.input.planBrief.kept,[2,3]);
    assert.equal(whole.input.planBrief.section,undefined);
    assert.equal(whole.input.planBrief.connect,undefined);
    assert.equal(whole.input.planBrief.trip.days,4);
    assert.deepEqual(whole.input.planBrief.scheduled.map(v=>v[0]),[2,2,2,2,2,3]);
    whole.first.resolve();
    const review=await waitNote(n=>n.studio.turns.at(-1)?.result?.planning);
    assert.equal(review.studio.turns.at(-1).result.planning.phase,'daily');
    assert.deepEqual(review.projectTripPlan,applied.projectTripPlan);
    await chat.locator('.qds-receipt').filter({hasText:'查看并选择'}).last().click();
    await draft.waitFor();
    assert.equal(await draft.locator('.qds-proposed-day').filter({hasText:'保持原样'}).count(),2);
    await button('更新其余 2 天').click();
    await button('确认更新其余 2 天').click();
    const filled=await waitNote(n=>n.studio.turns.at(-1)?.applied);
    assert.deepEqual(filled.projectTripPlan.days.slice(1,3),applied.projectTripPlan.days.slice(1,3));
    assert.ok(filled.projectTripPlan.days.every(d=>d.items.length));
    await button('确认并串联全程').waitFor();
    await shot('daily-ready');
    await button('确认并串联全程').click();
    await waitNote(n=>jobs.length===3&&n.studio.turns.at(-1)?.id===jobs[2].id);
    assert.equal(jobs[2].input.planBrief.connect,true);
    assert.equal(jobs[2].input.planBrief.kept,undefined);
    jobs[2].first.resolve();
    const final=await waitNote(n=>n.studio.turns.at(-1)?.result?.planning?.phase==='connect');
    assert.deepEqual(final.projectTripPlan,filled.projectTripPlan);
    assert.deepEqual(errors,[]);
    await page.context().close();
    console.log('City scope, date offsets, warning visibility, explicit adoption, reload and whole-trip continuation passed');
    return;
  }
  await button('让 Agent 排行程').click();
  await first.locator('time').first().waitFor();
  assert.match(await first.innerText(),/山顶公园/);
  assert.deepEqual(jobs[0].input.planBrief.places.map(p=>p[1]),names);
  assert.equal((await read()).studio.turns.at(-1).candidates,undefined);
  assert.equal((await read()).projectTripPlan,undefined);
  assert.equal(await page.locator('.qds-plan-draft').count(),1);
  jobs[0].first.resolve();
  const one=await waitNote(n=>n.studio.turns.at(-1).filledDays===1);
  const ids=one.projectTripPlan.days.map(d=>d.id);
  const item=one.projectTripPlan.days[0].items[0];
  assert.deepEqual(counts(one),[5,0,0,0]);
  assert.equal(one.projectTripPlan.schedule.dayCount,4);
  assert.equal(one.projectTripPlan.schedule.startDate,start);
  assert.equal(one.studio.activePlanId,jobs[0].id);
  assert.equal(item.title,names[0]);
  assert.equal(one.body,initial.body);
  const visits=one.projectTripPlan.days[0].items.map(t=>t.id);
  assert.deepEqual(await snapshot(),{ids:visits,table:visits});
  await page.getByText('4 天 · 已安排 5 项',{exact:true}).waitFor();
  await first.getByText('正在排第 2 天',{exact:true}).waitFor();
  await first.getByText(/可查看 2 \/ 4 天/).waitFor();
  assert.equal(one.projectTripPlan.days[0].advice.base,'海湾·南岸码头');
  await first.getByRole('button',{name:'查看第 1 天'}).click();
  assert.match(await first.innerText(),/山顶公园/);
  await first.getByRole('button',{name:'展开全部 5 项'}).click();
  assert.equal(await first.locator('time').count(),5);
  await page.locator('.qds-agenda .qds-night-area').first().waitFor();
  assert.equal(await button('生成文档').count(),0);
  assert.equal(await page.getByText(/行程已调整为/).count(),0);
  assert.equal(await button('按新日期复核').count(),0);
  assert.equal(await schedule.locator('button,.qds-plan-draft').count(),0);
  assert.equal(await page.locator('#qds-article .qds-plan-draft').count(),0);
  assert.equal(await page.locator('.qds-agenda [data-stop]').count(),5);
  await shot('day-one');
  await tab('日历').click();
  await page.locator('.qds-block').filter({hasText:names[0]}).first().waitFor();
  assert.equal(await page.locator('.qds-block').count(),5);
  await tab('地图').click();
  await tab('行程').click();
  jobs[0].next.resolve();
  const full=await waitNote(n=>n.projectTripPlan?.days[3]?.items.length===1);
  assert.deepEqual(counts(full),[5,1,1,1]);
  assert.equal(full.projectTripPlan.days[1].advice.base,'海湾·南岸码头');
  assert.deepEqual(full.projectTripPlan.days.map(d=>d.id),ids);
  assert.deepEqual(full.projectTripPlan.days[0],one.projectTripPlan.days[0]);
  assert.equal(full.projectTripPlan.revision,one.projectTripPlan.revision+1);
  assert.equal(full.studio.turns.at(-1).filledDays,undefined);
  assert.equal(full.studio.turns.at(-1).priorPlan,undefined);
  assert.equal(jobs[0].calls.filter(c=>c==='itinerary-draft').length,2);
  await button('停止核对').waitFor();
  await button('生成文档').waitFor();
  await shot('all-days');
  jobs[0].checks.resolve();
  const reviewed=await waitNote(n=>n.studio.turns.at(-1).result?.planning);
  const {acceptedMs,firstPreviewMs,firstDayMs,allDaysMs,sourceReviewMs,costReviewMs,receivedMs}=reviewed.studio.turns.at(-1).timing;
  assert.ok(acceptedMs<=firstPreviewMs&&firstPreviewMs<=firstDayMs&&firstDayMs<=allDaysMs&&allDaysMs<=receivedMs);
  assert.match(await page.locator('.qds-process').filter({hasText:'后收到全程草稿'}).first().textContent(),/首日草稿/);
  assert.ok(allDaysMs<=sourceReviewMs&&sourceReviewMs<=receivedMs);
  assert.ok(allDaysMs<=costReviewMs&&costReviewMs<=receivedMs);
  const timings=await page.locator('.qds-process').filter({hasText:'后收到全程草稿'}).first().textContent();
  assert.match(timings,/来源核验结果/);
  assert.match(timings,/费用核对结果/);
  const result=reviewed.studio.turns.at(-1).result;
  assert.equal(result.planning.sourced,result.shape.places.length);
  assert.ok(result.shape.places.every(p=>result.shape.sources.some(s=>s[0]===p[5]&&s[2].endsWith('/'+p[0]))));
  assert.deepEqual(reviewed.projectTripPlan,full.projectTripPlan);
  assert.equal(reviewed.studio.turns.at(-1).result.budget.prices[0].low,10);
  await button('撤销填入').click();
  await waitNote(n=>!n.projectTripPlan);
  assert.deepEqual(await snapshot(),{ids:[],table:[]});
  // A stopped, unchanged automatic plan continues on the next day with
  // the original turn and undo point, without sending day one again.
  const field=page.getByLabel('继续梳理',{exact:true});
  await field.fill('按收藏生成行程');
  await field.press('Enter');
  await first.locator('time').first().waitFor();
  jobs.at(-1).first.resolve();
  const started=await waitNote(n=>n.studio.turns.at(-1).filledDays===1);
  await button('停止生成').click();
  const resume=button('从第 2 天继续排');
  await resume.waitFor();
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await button(started.title).click();
  await mount(false);
  if(!await resume.isVisible()&&await button('对话').first().isVisible())await button('对话').first().click();
  assert.deepEqual((await read()).projectTripPlan,started.projectTripPlan);
  await resume.focus();
  await page.keyboard.press('Enter');
  await first.getByText(names[1],{exact:true}).waitFor();
  const continued=jobs.at(-1);
  assert.equal(continued.id,started.studio.activePlanId);
  assert.equal(continued.input.planBrief.resumeDays.length,1);
  continued.next.resolve();
  await button('停止核对').waitFor();
  continued.checks.resolve();
  const resumed=await waitNote(n=>n.studio.turns.at(-1).result?.planning);
  assert.equal(resumed.studio.turns.at(-1).timing,undefined);
  assert.equal(continued.calls.filter(c=>c==='itinerary-draft').length,1);
  const requests=resumed.studio.turns.at(-1).result.stats.map(s=>s.requestId);
  assert.ok(requests.includes(continued.id));
  assert.equal(requests.length,new Set(requests).size);
  assert.equal(resumed.studio.turns.length,started.studio.turns.length);
  assert.deepEqual(resumed.projectTripPlan.days[0],started.projectTripPlan.days[0]);
  assert.deepEqual(counts(resumed),[5,1,1,1]);
  await button('撤销填入').click();
  await waitNote(n=>!n.projectTripPlan);
  // Review-only requests keep preview, stop, keyboard and retry semantics.
  await button('旅行工具').click();
  await button('建议日程').click();
  await first.locator('time').first().waitFor();
  jobs.at(-1).first.resolve();
  await waitNote(n=>n.studio.turns.at(-1).candidates?.shape.days.length===1);
  await button('停止生成').click();
  await page.locator('.qds-interrupted').waitFor();
  const halted=await read();
  assert.equal(halted.studio.turns.at(-1).candidates.shape.days.length,1);
  assert.ok(!halted.projectTripPlan);
  assert.equal(await page.locator('.qds-ideas .qds-proposal').count(),0);
  await button('重试').last().click();
  await first.locator('time').first().waitFor();
  const retry=jobs.at(-1);
  retry.first.resolve();
  const suggestion=page.locator('.qds-chat .qds-progress .qds-proposal');
  await first.getByRole('button',{name:'查看第 2 天'}).waitFor();
  await first.getByRole('button',{name:'查看第 1 天'}).click();
  retry.advance();
  await first.getByRole('button',{name:'查看第 4 天'}).waitFor();
  await suggestion.filter({hasText:'查看 4 天行程'}).waitFor();
  assert.match(await first.innerText(),/山顶公园/);
  await page.keyboard.press('End');
  assert.match(await first.innerText(),/海湾灯塔/);
  await page.keyboard.press('ArrowLeft');
  assert.match(await first.innerText(),/湖畔美术馆/);
  assert.equal((await read()).studio.turns.at(-1).candidates.shape.days.length,1);
  assert.ok(!(await read()).projectTripPlan);
  await shot('live-days');
  await suggestion.focus();
  await page.keyboard.press('Enter');
  const draft=page.getByRole('dialog',{name:'预览新稿'});
  await draft.waitFor();
  assert.equal(await draft.locator('.qds-proposed-day').count(),4);
  assert.equal(await button('采用到行程').count(),0);
  assert.equal(await draft.locator('.qds-proposed-day').first().locator('time').count(),5);
  await draft.locator('.qds-proposed-day>summary').nth(2).click();
  await draft.getByText(names[2],{exact:true}).first().waitFor();
  await shot('live-modal');
  retry.next.resolve();
  await draft.locator('.qds-proposed-day').nth(3).waitFor();
  assert.equal(await draft.locator('.qds-proposed-day').count(),4);
  await button('采用到行程').waitFor();
  assert.ok(!retry.controller.signal.aborted);
  assert.equal(retry.calls.filter(c=>c==='itinerary-draft').length,2);
  assert.ok(retry.calls.includes('idea-sources')&&retry.calls.includes('itinerary-check'));
  assert.ok(!(await read()).projectTripPlan);
  await page.keyboard.press('Escape');
  await draft.waitFor({state:'hidden'});
  assert.equal(await suggestion.evaluate(el=>el===document.activeElement),true);
  await page.getByRole('tab',{name:'行程',exact:true}).click();
  assert.equal(await schedule.locator('.qds-draft-days').count(),0);
  assert.equal(await schedule.count(),0);
  await page.locator('#qds-article .qds-agenda').waitFor();
  await suggestion.click();
  await draft.locator('.qds-proposed-day>summary').nth(1).click();
  await draft.getByText(names[1],{exact:true}).first().waitFor();
  await button('采用到行程').click();
  const accepted=await waitNote(n=>n.studio.turns.at(-1)?.applied);
  assert.deepEqual(accepted.projectTripPlan.days.map(d=>d.items[0].title),names);
  assert.equal(accepted.projectTripPlan.schedule.startDate,start);
  retry.checks.resolve();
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
  await page.context().close();
  console.log('Travel draft',start||'flexible','chat-only progress, incremental plan, project/calendar/table sync, stable IDs, undo, stop, retry, preview, adoption, costs and reload passed');
}
await withBrowser(async newPage=>{
  await checkTrip(newPage,'2031-01-01',true);
  await checkTrip(newPage);
  await checkTrip(newPage,'2031-01-01');
});
