import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const example='合成评审会议';
const message='先对比甲乙两组样本量，乙组不得外发。';
const bridge=page=>page.evaluate(({key,shape})=>{
    if(window.quandeckDesktop)throw Error('Only isolated synthetic pages may participate');
    const fixture=window.fixture={calls:[],ended:[],writes:0};
    window.quandeckDesktop={
      readKnowledge:async()=>{
        if(fixture.failedRead)throw Error('模拟回读失败');
        return localStorage.getItem(key);
      },
      compareKnowledge:async(before,next)=>{
        if(fixture.conflict||before!==localStorage.getItem(key))return false;
        fixture.writes++;
        fixture.failedRead=fixture.interrupt;
        localStorage.setItem(key,next);return true;
      },
      composeStudio:async input=>{
        fixture.calls.push(input);
        if(fixture.pause)await new Promise(resolve=>fixture.finish=resolve);
        if(fixture.fail){fixture.fail=false;throw Error('模拟未答复')}
        const {requestId,noteId,revision,mode}=input;
        return {requestId,noteId,revision,mode,at:new Date().toISOString(),sourceIds:['untrusted-id'],
          stats:[{provider:'agent',requestId,model:'fixture'}],raw:'PRIVATE_RAW',
          shape:{...shape,answer:'第 '+fixture.calls.length+' 轮建议，先核对数据。'}};
      },
      endTemporary:async id=>{fixture.ended.push(id);return true},
      stopAssistant:async id=>({requestId:id,stopped:true}),
    };
  },{key,shape:readTravelReceipt({})});

await withIsolatedPage({viewport:{width:1360,height:840},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.setDefaultTimeout(12500);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const shot=name=>out&&page.screenshot({path:out+'/temporary-'+name+'.png',animations:'disabled'});
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog',{name:'临时问问',exact:true});
  const rail=button('临时问问',page.locator('aside.qd-product-navigation'));
  const field=dialog.getByRole('textbox',{name:'临时提问',exact:true});
  const close=async()=>{await button('结束并清空',dialog).click();await dialog.waitFor({state:'hidden'})};
  const nav=page.getByRole('navigation',{name:'主导航'});
  const calls=()=>page.evaluate(()=>window.fixture.calls);
  const notes=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key))?.notes??[],key);
  const send=async text=>{
    const index=(await calls()).length+1;
    await field.fill(text);await field.press('Enter');
    await dialog.getByText('第 '+index+' 轮建议，先核对数据。',{exact:true}).waitFor();
    return (await calls()).at(-1);
  };
  const transfer=async create=>{
    await button('转入项目',dialog).click();
    const picker=page.getByRole('dialog',{name:'转入项目'});
    await picker.waitFor();
    assert.ok(await button('确认',picker).isDisabled());
    assert.equal(await button('个人笔记',picker).count(),0);
    if(create){
      await button('新建项目或子项目',picker).click();
      await picker.getByLabel('新项目名称').fill(example);
      await button('创建并选中',picker).click();
      await button(example,picker).waitFor();
    }else await button(example,picker).click();
    await picker.getByText(/轮问答中提取/).waitFor();
    await picker.getByText(/已答 .*未答 .*不派发任务/).waitFor();
    if(create)await shot('project');
    await button('确认',picker).click();
    await dialog.waitFor({state:'hidden'});
    await picker.waitFor({state:'hidden'});
  };
  const checkFit=async()=>{
    const layout=await dialog.evaluate(d=>{
      const r=d.getBoundingClientRect(),field=d.querySelector('textarea').getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&field.bottom<=r.bottom&&
        field.top>=r.top&&d.clientWidth+1>=d.scrollWidth;
    });
    assert.equal(layout,true);
  };
  try{
    await openWorkspace(page,origin);
    await page.locator('.qds-start.compact').waitFor();
    assert.equal((await notes()).length,0);
    await bridge(page);
    const start=page.getByRole('textbox',{name:'写下想法',exact:true});
    const draft='留在首页的原草稿';
    await start.fill(draft);
    await rail.click();await field.waitFor();
    assert.equal(await field.inputValue(),'');
    assert.ok(await field.evaluate(el=>document.activeElement===el));
    assert.ok(await button('洞察研究',dialog).isVisible());
    await checkFit();await shot('home');
    await button('洞察研究',dialog).click();
    const first=await send(message);
    assert.equal(first.temporary.selected,'research');
    assert.ok(!JSON.stringify(first).includes(draft));
    await dialog.getByLabel('本轮频道').selectOption('briefing');
    const follow=await send('把上面的结论整理成工作汇报。');
    assert.equal(first.noteId,follow.noteId);
    assert.equal(follow.temporary.selected,'briefing');
    assert.equal(follow.context,undefined);
    await checkFit();await shot('follow');
    assert.equal((await notes()).length,0);
    assert.equal(await page.evaluate(s=>[localStorage,sessionStorage].some(db=>Object.values(db).some(v=>v.includes(s))),message),false);
    await close();
    assert.equal(await start.inputValue(),draft);
    assert.ok(await rail.evaluate(el=>el===document.activeElement));
    await page.setViewportSize({width:320,height:760});
    await button('快捷操作',page.locator('.qds-start.compact')).click();
    const tools=page.getByRole('group',{name:'快捷操作选项'});
    await tools.waitFor();
    await page.waitForFunction(()=>{
      const group=document.querySelector('.qds-start.compact .qd-fold[data-expanded=true] .qd-fold-track');
      if(!group)return false;
      const last=group.lastElementChild.getBoundingClientRect(),box=group.getBoundingClientRect();
      return last.right<=box.right+1&&last.right<=innerWidth&&group.scrollWidth<=group.clientWidth+1;
    });
    await shot('shortcuts');
    await button('临时问问',page.getByRole('group',{name:'快捷操作选项'})).click();
    await field.waitFor();assert.equal(await dialog.locator('article').count(),0);
    await field.fill('这一行不发送');await field.press('Shift+Enter');assert.equal((await calls()).length,2);
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.equal(await start.inputValue(),draft);
    await page.setViewportSize({width:1360,height:840});
    await button('工作汇报',page.locator('aside.qd-product-navigation')).click();
    await page.keyboard.press('Control+Shift+j');await field.waitFor();
    assert.equal(await dialog.getByLabel('本轮频道').inputValue(),'briefing');
    await page.keyboard.press('Control+Shift+j');assert.equal(await dialog.count(),1);
    const report=await send('本周汇报只写已经验收的成果。');
    assert.notEqual(first.noteId,report.noteId);
    assert.equal(report.temporary.source,undefined);
    await page.evaluate(()=>window.fixture.conflict=true);
    await button('保存为笔记',dialog).click();
    await dialog.getByRole('alert').waitFor();
    assert.equal((await notes()).length,0);assert.equal(await dialog.locator('article').count(),1);
    await page.evaluate(()=>{window.fixture.conflict=false;window.fixture.interrupt=true});
    await button('保存为笔记',dialog).click();
    await button('重试核对',dialog).waitFor();
    assert.equal(await button('转入项目',dialog).count(),0);
    assert.equal(await field.count(),0);
    await page.evaluate(()=>{window.fixture.failedRead=false;window.fixture.interrupt=false});
    await button('重试核对',dialog).click();await dialog.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.fixture.writes),1);
    const personal=(await notes())[0];
    assert.equal(personal.id,report.noteId);assert.equal(personal.studio.turns[0].channel,'briefing');
    assert.doesNotMatch(JSON.stringify(personal),/PRIVATE_RAW|untrusted-id|甲乙两组/);
    await button('帮你记',nav).click();
    await rail.click();await button('项目管理',dialog).click();
    const startProject=await send('项目目标是年底交付完整调研报告。');
    assert.equal(startProject.temporary.selected,'management');
    await send('甲组截止周三，乙组不得提前对外发布。');
    await transfer(true);
    const project=(await notes()).find(n=>n.id===startProject.noteId).studio.work.owner.project;
    await rail.click();await button('旅行规划',dialog).click();
    const trip=await send('计划调研期间的交通，周三下午返回。');
    assert.equal(trip.temporary.selected,'travel');
    await transfer(false);
    assert.equal((await notes()).length,3);
    await openWorkspace(page);
    const recall=await page.evaluate(async({key,project})=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {savedProjectDiscussion}=await import('/src/data/projectBriefAgentInput.ts');
      const memory=savedProjectDiscussion(await api.getProjectSnapshot(project),JSON.parse(localStorage.getItem(key)).notes);
      return memory.ledger.notebook.conversations;
    },{key,project});
    assert.equal(recall.length,3);
    assert.match(JSON.stringify(recall),/周三下午返回/);
    assert.doesNotMatch(JSON.stringify(recall),/只写已经验收|甲乙两组|PRIVATE_RAW/);
    await bridge(page);
    await button('帮你管',nav).click();await button('打开项目：'+example).click();
    const space=page.locator('main.qspace:visible');
    await space.waitFor();await button('项目对话',space).click();
    const chat=space.getByRole('region',{name:'项目对话消息'});
    // The normal project discussion creates its own analysis note before
    // any temporary turn. Compare the entire library, including that note.
    await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes.some(n=>n.id.startsWith('project-analysis-')),key);
    const beforeScoped=await notes();
    assert.equal(beforeScoped.filter(n=>!n.id.startsWith('project-analysis-')).length,3);
    await button('临时问问',chat).click();await field.waitFor();
    const reference=dialog.getByRole('checkbox',{name:/参考项目台账/});
    assert.equal(await reference.isChecked(),false);await reference.check();
    const scoped=await send('检查阶段风险');
    assert.equal(scoped.temporary.source.id,project);
    assert.equal(await button('转入项目',dialog).count(),0);
    assert.ok(await button('保存到原项目',dialog).isVisible());
    await button('保存到原项目',dialog).click();
    const bound=page.getByRole('dialog',{name:'转入项目'});
    await bound.getByText(/已答 1 轮/).waitFor();
    assert.equal(await button('新建项目或子项目',bound).count(),0);
    await button('取消',bound).click();
    await close();
    assert.deepEqual(await notes(),beforeScoped);
    await button('首页',nav).click();
    await page.setViewportSize({width:390,height:760});
    await rail.click();await field.waitFor();await checkFit();
    await page.evaluate(()=>window.fixture.fail=true);
    await field.fill('未收到答复的对照问题');await field.press('Enter');
    await button('重新提问',dialog).click();assert.equal(await field.inputValue(),'未收到答复的对照问题');
    await send('重新提问的对照问题');
    await checkFit();await shot('narrow');
    await page.evaluate(()=>window.fixture.pause=true);
    await field.fill('不得保留这条问题');await field.press('Enter');
    await button('停止',dialog).waitFor();await close();
    await page.evaluate(()=>window.fixture.finish());
    await rail.click();await field.waitFor();
    assert.equal(await dialog.locator('article').count(),0);
    assert.deepEqual(await notes(),beforeScoped);
    assert.doesNotMatch(JSON.stringify(await notes()),/未收到答复的对照问题|检查阶段风险|不得保留这条问题/);
    await close();assert.deepEqual(errors,[]);
    console.log('Temporary Q&A passed · navigation, draft protection, tools, reference, scope, error, promotion, reload, late reply and compact viewport');
  }catch(e){
    console.error('Browser errors',errors.slice(0,3));
    console.error((await page.locator('body').innerText()).slice(-490));
    await shot('failure');throw e;
  }
});

await withIsolatedPage({viewport:{width:1160,height:810},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await openWorkspace(page,origin);
  await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    for(const name of ['装配组','绘图组']){
      const {projectId}=await api.createProject({name});
      await api.createTaskWithAttachments(name+'的样品核对',[],projectId);
    }
  });
  await openWorkspace(page);
  await bridge(page);
  const report=page.locator('section.qr-report:visible');
  const dialog=page.getByRole('dialog',{name:'临时问问',exact:true});
  const button=(name,root)=>root.getByRole('button',{name,exact:true});
  await button('工作汇报',page.locator('aside.qd-product-navigation')).click();
  for(const period of ['day','week','month']){
    await report.locator('#qr-tab-'+period).click();
    await report.locator('#qr-tab-'+period+'[aria-selected=true]').waitFor();
    if(period==='week')await page.keyboard.press('Control+Shift+j');
    else await button('临时问问',report).click();
    await dialog.waitFor();
    assert.equal(await dialog.getByLabel('本轮频道').inputValue(),'briefing');
    const reference=dialog.getByRole('checkbox',{name:/参考本期项目记录.*2 个项目/});
    assert.equal(await reference.isChecked(),false);
    await reference.check();
    if(period==='week'&&out)await page.screenshot({path:out+'/temporary-report.png',animations:'disabled'});
    const field=dialog.getByRole('textbox',{name:'临时提问'});
    await field.fill('请按项目分别列出本期要点');
    await field.press('Enter');
    await button('保存为笔记',dialog).waitFor();
    await dialog.getByText(/轮建议，先核对数据/).waitFor();
    const request=await page.evaluate(()=>window.fixture.calls.at(-1));
    assert.equal(request.temporary.source.kind,'report');
    assert.equal(request.temporary.source.period,period);
    assert.equal(request.temporary.source.project,undefined);
    assert.doesNotMatch(JSON.stringify(request),/装配组|绘图组|样品核对/);
    assert.ok(await reference.isDisabled());
    assert.equal(await button('转入项目',dialog).count(),0);
    await button('结束并清空',dialog).click();
    await dialog.waitFor({state:'hidden'});
  }
  assert.equal(await page.evaluate(()=>window.fixture.writes),0);
  assert.deepEqual(errors,[]);
  console.log('Temporary report selection passed · explicit daily, weekly and monthly sources, no draft or cross-project transfer');
});
