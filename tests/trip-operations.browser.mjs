import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
await withIsolatedPage({viewport:{width:1440,height:850},locale:'zh-CN'},async page=>{
page.setDefaultTimeout(12000);
const errors=[],requests=[],prompts=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',msg=>{if(msg.type()==='error'&&/Error:|Uncaught/.test(msg.text()))errors.push(msg.text().slice(0,920))});
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const right=page.locator('#qds-article');
const editor=page.getByRole('dialog',{name:'安排到哪天'});
const preview=page.getByRole('dialog',{name:'预览行程调整'});
const fits=async element=>assert.ok(await element.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'choice should fit the visible width');
const wide={width:1440,height:850},small={width:1000,height:720};
const shot=async name=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/ops-'+name+'.png',animations:'disabled'})};
const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
const plan=async()=> (await read()).projectTripPlan;
const send=async text=>{const input=page.getByLabel('继续梳理',{exact:true});await input.fill(text);await input.press('Enter')};
const tour=readTravelReceipt({title:'海湾两日',area:'海湾',answer:'沿途慢行',start:'2031-06-01',days:[
  {name:'古港',events:[
    ['11:00','11:50','visit','海湾塔','','海湾塔','登高'],
    ['12:05','12:35','car','去集市','海湾塔','集市','车程待核'],
    ['12:40','14:10','visit','集市','','集市','挑选手信'],
    ['16:20','17:50','visit','看日落','','码头','看夕阳']]},
  {name:'新区',events:[['09:00','10:00','visit','古桥','','古桥','慢行']]}]});
const options=[
  {title:'先吃午饭再去集市',day:1,changes:[{row:2,start:'12:05',end:'12:40',ride:['car','海湾塔','海风小馆']},
    {visit:'海风小馆',start:'13:00',end:'14:00'},{ride:['walk','海风小馆','集市'],start:'14:00',end:'14:20'},{row:3,start:'14:20',end:'15:50'}]},
  {title:'保留集市原时段',day:1,changes:[{visit:'海风小馆',start:'14:20',end:'15:20'}]}
];
const progress=Promise.withResolvers();
async function inject(){
  await page.evaluate(k=>{
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
      onNoteAnswerProgress:cb=>{window.opsProgress=cb;return ()=>{}},composeStudio:input=>window.opsFixture(input),
      travelPicture:async()=>'',askWorkspaceChat:()=>{throw Error('unexpected workspace search')}
    };
  },key);
}
try{
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.exposeFunction('opsFixture',async input=>{
    requests.push(input);
    const {mode,noteId,requestId,revision,operation,interpret}=input;
    if(!operation&&!interpret){
      const shape=mode==='plan'?tour:readTravelReceipt({answer:'先看海湾塔',area:'海湾',places:[
        ['p1','海湾塔','海湾','景点','登高','','海湾塔'],['p2','海风小馆','海湾','餐厅','看海用餐','','海风小馆']]});
      return {mode,noteId,revision,requestId,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],shape,stats:[],raw:''};
    }
    const scope={trip:true,current:()=>true,signal:new AbortController().signal,connection:{tool:'codex',connectionId:'fixture'},
      readAlternatives:rows=>rows,photos:assert.fail,evidence:assert.fail,locate:assert.fail,
      assist:async(req,emit)=>{
        prompts.push(req.prompt);
        if(operation?.kind==='review'){
          emit({commentary:'正在比对原有时间'});
          await progress.promise;
        }
        const data=interpret?{route:'consult',operation:{kind:'adjust',target:'海风小馆',day:1,start:'13:00',minutes:60,add:true}}:
          {answer:'请核对改动。',alternatives:operation?.kind==='option'?[options[operation.index]]:options};
        return {projectId:req.projectId,requestId:req.requestId,connectionId:req.connectionId,tool:'codex',
          contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',output:{answer:JSON.stringify(data)}};
      },
      progress:studio=>{if(studio.update)void page.evaluate(e=>window.opsProgress(e),{noteId,requestId,stage:'responding',studio})}};
    return composeStudio(input,scope);
  });
  await page.goto(origin,{timeout:60000});
  const start=page.getByLabel('写下想法',{exact:true});
  await start.waitFor();
  assert.ok(await page.evaluate(k=>!window.quandeckDesktop&&!JSON.parse(localStorage.getItem(k))?.notes.length,key));
  await inject();
  await start.fill('我想去海湾');await start.press('Enter');
  await button(right,'想去 · 海湾塔').first().waitFor();
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes.length??0,key),0);
  await button(right,'想去 · 海湾塔').first().click();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.favorites?.length===1,key);
  await send('帮我生成行程');
  await page.locator('.qds-thread .qds-receipt').last().click();
  assert.equal(await right.locator('.qds-proposal,.qds-trip-outline').count(),0);
  await button(page,'采用到行程').click();
  await button(page,'加一站').waitFor();
  const initial=await plan(),count=requests.length;
  const add=async()=>{
    await button(page,'加一站').click();
    await editor.getByLabel('名称',{exact:true}).fill('海风小馆');
    const now=performance.now();
    await editor.getByLabel('开始时间',{exact:true}).fill('13:00');
    await editor.getByRole('button',{name:/^选用 13:00–14:00/}).waitFor();
    return performance.now()-now;
  };
  const elapsed=await add();
  await editor.getByRole('button',{name:/^选用 14:20–15:20/}).waitFor();
  assert.equal(requests.length,count);
  assert.equal(await editor.getByText(/班次来源/).count(),0);
  await shot('editor');
  await page.setViewportSize({width:540,height:690});
  await button(editor,'核对 1 处冲突').click();
  await editor.locator('.qds-time-choices').scrollIntoViewIfNeeded();
  await fits(editor.locator('.qds-schedule-grid'));await fits(editor.locator('.qds-time-choices'));
  await shot('editor-small');
  await page.setViewportSize(wide);
  await editor.getByRole('button',{name:/^选用 13:00–14:00/}).press('Enter');
  await editor.getByText(/上一段仍到「集市」/).waitFor();
  await shot('time-review');
  assert.deepEqual(await plan(),initial);
  await editor.getByRole('button',{name:'保存并调整 1 项'}).click();
  await editor.waitFor({state:'hidden'});
  assert.deepEqual((await plan()).days[0].items.map(i=>i.visitTime.start),['11:00','12:05','13:00','14:10','16:20']);
  await right.getByText(/上一段仍到「集市」/).waitFor();
  await button(page,'撤销调整').click();
  assert.deepEqual((await plan()).days,initial.days);
  assert.equal(requests.length,count);
  await send('第一天13:00–14:00加入海风小馆');
  const single=page.getByRole('button',{name:/预填 13:00–14:00/});
  await single.waitFor();
  await shot('prefill');
  assert.equal(requests.length,count+1);assert.equal(prompts.length,1);
  await single.click();assert.equal(await editor.getByLabel('开始时间',{exact:true}).inputValue(),'13:00');
  await page.keyboard.press('Escape');await editor.waitFor({state:'hidden'});
  assert.deepEqual((await plan()).days,initial.days);
  await add();
  await button(editor,'请 Agent 比较调整方案').click();
  await page.getByText('正在比对原有时间',{exact:true}).waitFor();
  assert.equal(requests.at(-1).operation.kind,'review');
  assert.doesNotMatch(prompts.at(-1),/查找每个具体地点|班次来源|新区|古桥|实景照片/);
  progress.resolve();
  const first=page.getByRole('button',{name:/先吃午饭再去集市.*预览调整/}).first();
  await first.waitFor();
  await shot('chat');
  await first.press('Enter');
  await preview.waitFor();await shot('review');
  assert.match(await preview.innerText(),/14:20–15:50/);
  await page.setViewportSize({width:480,height:680});
  await fits(preview.locator('.qds-dialog-scroll'));await fits(preview.getByRole('table'));
  await shot('review-small');await page.setViewportSize(wide);
  await button(preview,'保留原行程').click();
  await preview.waitFor({state:'hidden'});
  assert.ok(await first.evaluate(el=>document.activeElement===el));
  assert.deepEqual((await plan()).days,initial.days);
  await first.click();await button(preview,'确认调整 4 项').click();
  await preview.waitFor({state:'hidden'});
  const after=await plan();
  assert.equal(after.days[0].items[1].journey.to,'海风小馆');
  assert.equal(after.days[0].items[3].journey.mode,'walk');
  assert.deepEqual(after.days[1],initial.days[1]);
  assert.equal(await first.count(),0);
  await page.getByRole('tab',{name:'日历',exact:true}).click();
  await right.getByText('海风小馆',{exact:true}).first().waitFor();
  await shot('calendar');
  await page.getByRole('tab',{name:'行程',exact:true}).click();
  await button(page,'撤销调整').click();
  assert.deepEqual((await plan()).days,initial.days);
  // A previously saved receipt has labeled alternatives but no row identifiers.
  await page.evaluate(async k=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(lib=>{
      const note=lib.notes[0],old=structuredClone(note.studio.turns.at(-1));
      old.id=old.result.requestId=crypto.randomUUID();
      old.question='我想把 2031-06-01 的「海风小馆」改到 13:00–14:00。12:40 集市 至 14:10，与「海风小馆」冲突。 请核对当天所有衔接，保留已订和锁定的安排，给我可选方案和能查到的班次来源。';
      delete old.operation;delete old.basedOnPlan;delete old.result.alternatives;
      old.result.shape.answer='午餐和集市重叠一小时。想按原定时间吃午饭，可以先去海风小馆，再逛集市。三套方案都保留看日落的时间。';
      old.result.shape.check=[
        '方案A｜先吃午饭，再逛集市。12:05–12:40由塔前往海风小馆。13:00–14:00午餐。14:00–14:20步行。14:20–15:50逛集市。保留午餐时段和集市时长，需调整两段交通。',
        '方案B｜保留集市原时段。市场后用餐，午餐改到14:20–15:20。',
        '方案C｜如果不想绕路。换到集市旁的分店，需先确认营业时间。',
        '三案都保留看日落的安排。'];
      old.result.shape.legs=[['12:05','12:40','car','方案A · 乘车','海湾塔','海风小馆','建议时段','','','plan','','']];
      note.studio.turns.push(old);
    },JSON.parse(localStorage.getItem(k)).notes[0].id);
  },key);
  const prior=button(page,'选这套 · 方案B');
  await prior.waitFor();
  const legacy=page.getByRole('group',{name:'选择行程方案'});
  assert.equal(await legacy.getByRole('button').count(),3);
  await legacy.scrollIntoViewIfNeeded();await shot('legacy');
  await legacy.getByText('查看 4 个时段').click();await legacy.getByText(/由塔前往/).waitFor();
  await legacy.getByText('查看 4 个时段').click();
  await page.getByText('参考地点与交通',{exact:true}).click();
  await page.getByText(/方案A · 乘车/).waitFor();
  await page.setViewportSize(small);await fits(legacy);await shot('legacy-small');await page.setViewportSize(wide);
  await prior.press('Enter');
  const saved=page.getByRole('button',{name:/保留集市原时段.*预览调整/}).last();
  await saved.click();
  assert.doesNotMatch(prompts.at(-1),/方案A|班次来源|古桥/);
  assert.match(prompts.at(-1),/方案B.*市场后用餐/);
  assert.doesNotMatch(prompts.at(-1),/方案C|集市旁的分店|调整两段交通|12:05 12:40 car/);
  await button(preview,'确认调整 1 项').click();
  await preview.waitFor({state:'hidden'});
  assert.equal((await plan()).days[0].items[3].visitTime.start,'14:20');
  assert.equal(requests.length,count+3);
  const savedNote=await read();
  await page.reload({timeout:60000});
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await inject();
  await button(page,'展开导航').click();
  await button(page.getByRole('dialog',{name:'工作台导航'}),'笔记库').press('Enter');
  await page.locator('[data-library-id="'+savedNote.id+'"]').click();
  await page.getByRole('tab',{name:'行程',exact:true}).click();
  assert.deepEqual(await plan(),savedNote.projectTripPlan);
  assert.equal(await saved.count(),0);
  await button(page,'撤销调整').click();
  assert.deepEqual((await plan()).days,initial.days);
  assert.equal(requests.length,count+3);
  assert.deepEqual(errors,[]);
  console.log('PASS local choice in '+Math.round(elapsed)+'ms including browser action, zero provider calls; typed edit one call, compare, cancel, confirm, calendar, undo, isolated legacy option, keyboard focus, compact layout and reload');
}catch(e){
  await shot('error');console.error(errors,requests.map(x=>x.operation?.kind||x.mode),await page.locator('body').innerText().then(s=>s.slice(-1300)));throw e;
}
});
