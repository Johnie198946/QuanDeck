import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const output=process.env.QUANDECK_UI_OUTPUT;
if(output)await mkdir(output,{recursive:true});
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const title='整理内部会议开场白', projectName='开放日筹备';
const draft='欢迎各位家长参加科学开放日。';

for(const withInput of [false,true])await withIsolatedPage({viewport:{width:1440,height:840},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentCount:2,multiTurn:true,withBrief:true});
  await page.clock.setFixedTime(new Date('2031-04-16T15:00:00+08:00'));
  const drawer=page.locator('dialog.qps-task-drawer:visible').last();
  const shot=async name=>{if(output)await page.screenshot({path:output+'/handoff-'+name+'.png',scale:'css',animations:'disabled'});};
  const image=async root=>{
    const img=root.locator('img').first();
    await img.waitFor();
    return img.evaluate(async el=>{await el.decode();return el.currentSrc;});
  };
  try{
    await page.goto(url);
    await button(page,'添加日程').waitFor({timeout:90000});
    await button(page,'添加日程').click();
    const setup=page.getByRole('dialog',{name:'新建待办'});
    await setup.getByLabel('待办内容').fill(title);
    await pickWorkLink(setup,'待办所属项目',projectName);
    await button(setup,'创建待办').click();
    await setup.waitFor({state:'hidden'});
    await button(page,'查看日程 '+title).waitFor();
    const card=page.getByRole('button',{name:new RegExp('查看任务 .*'+title)}).first();
    if(!await card.isVisible())await page.getByRole('region',{name:'任务管理',exact:true}).getByRole('button',{name:/^待处理/}).click();
    await card.click();
    // This case follows a single named session through review and handoff.
    await drawer.getByLabel('选择执行 Agent',{exact:true}).selectOption('codex');
    await button(drawer,'启动任务').click();
    const picker=page.getByRole('dialog',{name:'选择任务素材'});
    if(await picker.isVisible())await button(picker,'不加素材，直接开始').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const live=drawer.locator('.qps-stream-agent');
    const original=await image(live);
    assert.equal(await page.locator('.qd-toast').filter({hasText:'Agent 已受理'}).count(),0);
    await page.evaluate(async text=>{
      await window.reportStep(0,{label:'任务执行'});
      await window.completePart(0,text);
      await window.reportStep(0,{label:'正在运行任务工具'});
      const {projectId}=window.noteDispatchCalls[0];
      window.noteDispatchStore.mutateRuntimeProject(projectId,s=>{
        s.project.notebookMemory={quotes:[],discussions:[],conversations:[
          {noteId:'n',turnId:'shared',at:new Date().toISOString(),request:'重点是亲子体验和志愿服务'},
          {noteId:'other',turnId:'other',sub:'other',at:new Date().toISOString(),request:'无关的设备报价'},
        ]};
      });
    },draft);
    const extra='加一句感谢志愿者的致辞。';
    if(withInput){
      await drawer.getByLabel('记录进展或补充任务要求').fill(extra);
      await live.getByRole('button',{name:/切换 Agent/}).click();
      await drawer.getByRole('menuitemradio',{name:'Antigravity'}).press('Enter');
    }else{
      await drawer.getByLabel('选择执行 Agent',{exact:true}).selectOption('antigravity');
    }
    await drawer.getByText('待接手',{exact:true}).waitFor();
    const target=await image(drawer.locator('.qd-header-controls .qd-task-agent'));
    assert.notEqual(original,target);
    assert.equal(await image(live),target);
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1);
    await button(drawer,withInput?'提交给 AI · 转交给 Antigravity 并发送':'使用新 Agent 执行').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
    const [one,two]=await page.evaluate(()=>window.noteDispatchCalls);
    assert.equal(two.taskId,one.taskId);
    assert.equal(two.connectionId,'isolated-antigravity');
    assert(two.prompt.includes(draft));
    if(withInput)assert(two.prompt.includes(extra));
    assert.match(two.prompt,/亲子体验和志愿服务/);
    assert.match(two.prompt,/默认只给最终正文/);
    assert.doesNotMatch(two.prompt,/检查预算、时间、项目规则|无关的设备报价|正在运行任务工具/);
    await page.evaluate(async()=>{
      await window.reportStep(1,{label:'正在执行'});
      await window.reportStep(1,{label:'核对开放日主题'});
    });
    await drawer.getByText('核对开放日主题',{exact:true}).first().waitFor();
    assert.equal(await image(live),target);
    assert.equal(await drawer.locator('.qps-stream-phase strong').innerText(),'Antigravity');
    assert.equal(await page.locator('.qd-toast').filter({hasText:/已转交|已交给备用|Agent 已受理/}).count(),0);
    await shot('active');
    await page.evaluate(()=>window.requestPermission(1));
    async function verifyRequest(){
      await drawer.locator('.qps-task-status').filter({hasText:'待确认'}).first().waitFor();
      const request=drawer.locator('.qd-permission-link');
      assert.equal(await image(request),target);
      await button(request,'前往权限设置').waitFor();
      const activity=drawer.locator('.qps-activity');
      const progress=activity.locator('li[data-kind="progress"]');
      await progress.filter({hasText:'核对开放日主题'}).waitFor();
      assert.equal(await progress.count(),1);
      assert.equal(await image(progress),target);
      assert.equal(await progress.locator('strong').first().innerText(),'Antigravity');
      assert.equal(await image(activity.locator('li[data-kind="reply"]').filter({hasText:draft})),original);
      if(!withInput)assert.equal(await activity.locator('li[data-kind="material"]').count(),1);
      else assert.match(await activity.innerText(),/感谢志愿者/);
      assert.equal(await drawer.locator('.qd-chat-agent:visible').count(),0);
      assert.doesNotMatch(await activity.innerText(),/任务执行|正在执行|正在运行任务工具|待回复/);
      assert.match(await activity.locator('li[data-kind="question"]').innerText(),/待授权/);
      assert.equal(await page.evaluate(()=>!!window.answeredPermission),false);
    }
    await verifyRequest();
    await button(drawer,'关闭任务面板').click();
    await card.click();
    await verifyRequest();
    await shot('permission');
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),2);
    assert.deepEqual(errors,[]);
    console.log('PASS calendar → home → keyboard selection → transfer → permission → reopen. Agent logos, reply author, filtered steps and memory verified.');
  }catch(error){
    console.error((await drawer.innerText({timeout:1000}).catch(()=>'' )).slice(-750));
    await shot('error');
    throw error;
  }
});
