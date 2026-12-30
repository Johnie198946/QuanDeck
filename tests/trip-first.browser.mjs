// One synthetic conversation. No catalogue, airline or account is contacted.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {confirmTravelProject} from './fixtures/confirm-travel-project.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const intro='我计划过年去日本，请两天年假凑够至少11天，香港大阪往返，京都留两晚，想看雪和泡温泉';
const request='先不用推荐。帮我大致定一下行程，节前下班就去香港机场，从京都经金泽到高山，温泉区连住，再回大阪。大阪至少留一整天购物。然后看一下机票';
const receipt=(req,data)=>({projectId:req.projectId,requestId:req.requestId,connectionId:'test',tool:'codex',
  contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',
  output:{answer:typeof data==='string'?data:JSON.stringify(data)}});
const visit=(start,end,name,where)=>[start,end,'visit',name,'',where,'',''];
const day=(n,name,nightCity,base,...events)=>({n,events,name,nightCountry:'日本',nightCity,base});
const days=[
  day(1,'抵达京都 · 东山慢行','京都','东山',
    ['00:30','05:30','flight','飞往大阪','香港机场','关西机场','按当地时间预留',''],
    visit('05:30','07:00','入境取行李','关西机场'),
    ['08:00','09:30','train','前往京都','关西机场','京都站','',''],
    visit('10:00','10:20','入住酒店','东山'),visit('13:00','15:00','东山慢行','东山')),
  day(2,'祇园一带','京都','京都站',visit('10:00','12:00','祇园散步','祇园')),
  day(3,'金泽古城','金泽','近江町',visit('14:00','16:30','金泽古城','金泽')),
  day(4,'茶屋街','金泽','东茶屋街',visit('10:00','12:00','茶屋街','东茶屋街')),
  day(5,'高山 · 古街赏雪','高山','高山站',
    ['09:00','11:30','bus','巴士前往高山','金泽站','高山站','预留乘车时间',''],
    visit('12:00','13:00','午餐','站前'),visit('13:30','16:30','古街赏雪','三町')),
  day(6,'高山朝市','高山','朝市',visit('09:00','11:00','高山朝市','朝市')),
  day(7,'温泉街','山城','泉桥',visit('15:00','17:00','沿溪漫步','泉桥')),
  day(8,'露天温泉','山城','北桥',visit('14:00','16:00','露天温泉','北桥')),
  day(9,'大阪 · 难波','大阪','难波',
    visit('14:00','14:20','换乘大阪地铁','大阪站'),
    ['14:20','14:40','train','前往难波住宿区','大阪站','难波','',''],
    visit('15:30','16:00','入住酒店','难波')),
  day(10,'大阪购物','大阪','心斋桥',visit('10:00','12:00','商圈购物','心斋桥'),
    visit('12:00','13:00','午餐','心斋桥'),visit('13:00','17:30','难波购物','难波')),
  day(11,'返回香港','','',['09:00','10:00','train','前往机场','难波','关西机场','',''],
    visit('10:10','11:10','值机安检','关西机场'),
    ['13:00','16:30','flight','回香港','关西机场','香港机场','',''],
    visit('16:30','17:30','过关取行李','香港机场'),['17:50','18:50','car','回家','香港机场','家','',''])
];
await withIsolatedPage({viewport:{width:1440,height:962},locale:'zh-CN',serviceWorkers:'block'},async page=>{
  const errors=[],calls=[],reads=[],drafts=[],hold=Promise.withResolvers();
  const shot=async name=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({
    path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'})};
  const chat=page.locator('.qds-chat');
  const progress=chat.locator('.qds-progress .qds-plan-draft');
  const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes?.[0],key);
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(18000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.exposeFunction('composeFixture',async input=>{
    const {mode,noteId,requestId}=input;
    calls.push(input);
    let sent=Promise.resolve();
    const result=await composeStudio(input,{connection:{tool:'codex',connectionId:'test'},trip:true,current:()=>true,
      signal:new AbortController().signal,discovery:{question:input.question,area:'日本',
        catalog:{search:keys=>{reads.push(keys);return {items:[]}}}},
      readAgentFlightReply:answer=>({reply:answer,flights:[]}),
      lookup:()=>{throw Error('No live flights')},reader:async()=>undefined,shuttles:async()=>[],
      progress:studio=>{
        const update=structuredClone({studio,noteId,requestId,stage:'responding'});
        sent=sent.then(()=>page.evaluate(e=>window.sendTravelProgress?.(e),update));
      },assist:async(req,emit)=>{
        emit({stage:'accepted',sentPrompt:'合成资料'});
        if(mode==='flights'){
          assert.match(req.prompt,/不追问/);
          return receipt(req,'去程预留下班到机场的时间，返程按傍晚到家留出接驳。');
        }
        if(mode==='ideas'||mode==='consult'){
          const message='[[qd:places|京都]]\n'+JSON.stringify({answer:'推荐去古塔',picks:[['古塔','登高','日本','景点']]});
          emit({text:message});
          return receipt(req,message);
        }
        assert.equal(req.noteThread.channel,'itinerary-draft');
        const step=drafts.length;
        drafts.push(req.prompt);
        if(step===1){
          emit({text:JSON.stringify({days:days.slice(1,5)})});
          await hold.promise;
        }
        if(step>2)throw Error('Unexpected extra draft');
        const batch=step===0?days.slice(0,1):step===1?days.slice(1,6):days.slice(6);
        return receipt(req,{days:batch,answer:['从京都开始。','经金泽去高山。','大阪购物后回家。'][step]});
      }});
    await sent;
    return result;
  });
  try{
    await page.goto(origin,{waitUntil:'commit',timeout:45000});
    const prompt=page.getByLabel('写下想法',{exact:true});
    await prompt.waitFor({timeout:45000});
    await page.evaluate(k=>{
      if(window.quandeckDesktop||JSON.parse(localStorage.getItem(k))?.notes?.length)throw Error('Need clean context');
      window.quandeckDesktop={readKnowledge:async()=>localStorage.getItem(k),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(k)!==before)return false;
          localStorage.setItem(k,after);return true;
        },
        onNoteAnswerProgress:fn=>{window.sendTravelProgress=fn;return ()=>{}},
        composeStudio:input=>window.composeFixture(input)};
    },key);
    await prompt.fill(intro);
    await prompt.press('Enter');
    await confirmTravelProject(page,key);
    assert.deepEqual(reads,[]);
    assert.doesNotMatch(await chat.innerText(),/推荐去古塔|qd:places/);
    const field=chat.getByLabel('继续梳理',{exact:true});
    await field.fill(request);
    await field.press('Enter');
    await progress.getByRole('button',{name:'查看第 5 天'}).waitFor();
    assert.equal(calls[1].mode,'plan');
    assert.equal(calls[1].planBrief.trip.days,11);
    assert.equal(calls.length,2);
    assert.match(await progress.innerText(),/古街赏雪/);
    assert.match(await progress.innerText(),/高山站/);
    await shot('eleven-day-five');
    await progress.getByRole('button',{name:'查看第 2 天'}).click();
    assert.match(await progress.innerText(),/东山/);
    const before=await note();
    assert.equal(before.studio.turns.at(-1).candidates.shape.days.length,1);
    assert.ok(!before.projectTripPlan?.days[1]?.items.length);
    await chat.locator('.qds-progress .qds-proposal').filter({hasText:'查看 5 天行程'}).click();
    const dialog=page.getByRole('dialog');
    await dialog.locator('.qds-proposed-day').nth(4).waitFor();
    assert.equal(await dialog.locator('.qds-proposed-day').count(),5);
    assert.doesNotMatch(await dialog.innerText(),/请先请|待核对|请查实/);
    await shot('eleven-day-preview');
    await page.keyboard.press('Escape');
    hold.resolve();
    await chat.getByText(/返程按傍晚到家/).last().waitFor();
    assert.deepEqual(calls.map(c=>c.mode),['ideas','plan','flights']);
    const last=calls.at(-1);
    assert.equal(last.flight.afterPlan,calls[1].requestId);
    assert.equal(last.flight.afterWork,true);
    assert.deepEqual(last.flight.from,['HKG']);
    assert.ok(last.flight.to.includes('KIX'));
    assert.equal(drafts.length,3);
    const saved=await note();
    const plan=saved.projectTripPlan;
    assert.equal(plan.days.length,11);
    assert.ok(plan.days.every(d=>d.items.length));
    assert.match(plan.days[0].items[3].title,/寄存/);
    assert.deepEqual(plan.days.slice(0,10).map(d=>d.advice.base),
      ['京都·东山','金泽·近江町','高山站','山城·泉桥','大阪·难波'].flatMap(x=>[x,x]));
    assert.equal(plan.days[8].items[1].visitTime.start,'14:30');
    assert.equal(plan.days[9].items.at(-1).visitTime.start,'13:15');
    assert.equal(plan.days[9].items.at(-1).journey.end,'17:45');
    assert.equal(plan.days[10].items.at(-1).visitTime.start,'18:10');
    assert.match(saved.studio.turns[1].result.shape.answer,/京都·东山 2 晚 → 金泽·近江町 2 晚/);
    assert.equal(await page.locator('.qds-pace-jump').count(),0);
    assert.doesNotMatch(await page.locator('.qds-transit-summary').innerText(),/处待核|处提醒/);
    assert.doesNotMatch(await page.locator('.qds-agenda').innerText(),/中途安排和换乘，还差/);
    assert.doesNotMatch(await chat.innerText(),/请先请|请查实|推荐去古塔|qd:places/);
    assert.deepEqual(errors,[]);
    await shot('eleven-day-complete');
    console.log('11-day request, live fifth day, 5 overnight bases, transfer fix and subsequent flight search passed');
  }catch(error){
    const saved=await note().catch(()=>undefined);
    console.error({errors,modes:calls.map(c=>c.mode),days:calls[1]?.planBrief?.trip?.days,
      drafts:drafts.length,turns:saved?.studio?.turns?.map(t=>[t.mode,t.error,t.result?.review?.left?.map(x=>x.kind)])});
    console.error((await page.locator('body').innerText()).slice(-1050));
    await shot('eleven-failure');
    throw error;
  }finally{hold.resolve()}
});
