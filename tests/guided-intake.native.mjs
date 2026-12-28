// Exercise the real editor and the desktop source guards against a local peer.
// Set QUANDECK_TEST_APP to the packaged executable. No real account or user data.
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createLocalStore} from '../desktop/app/local-store.mjs';

const {_electron}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.QUANDECK_TEST_APP,output=process.env.QUANDECK_UI_OUTPUT;
assert.ok(executablePath);
const root=await mkdtemp(join(await realpath(tmpdir()),'qd-native-intake-'));
const [profile,home,binary]=['profile','home','fixture.mjs'].map(name=>join(root,name));
const observed=async()=>(await readFile(join(root,'observations.jsonl'),'utf8')).trim().split('\n').map(line=>JSON.parse(line));
const errors=[],passed=[];
let page,stage='startup';
let app;
try{
  await mkdir(profile);
  await mkdir(join(home,'Downloads'),{recursive:true});
  await copyFile(new URL('fixtures/project-folder-agent.mjs',import.meta.url),binary);
  const store=createLocalStore(join(profile,'workspace'));
  const agent={agentId:'codex',name:'Codex',tool:'codex',connectionId:'mock-questions',scope:'application',
    projectPath:home,nodePath:process.execPath,binary};
  try{
    for(const key of ['runtime.connections','quandeck.configured-agents.v1'])store.write(key,[agent]);
  }finally{store.close()}
  stage='launch';
  // A disposable test profile and a local protocol peer. No user credentials.
  app=await _electron.launch({executablePath,timeout:30000,args:['--use-mock-keychain','--password-store=basic','--user-data-dir='+profile],
    env:{...process.env,HOME:home,TMPDIR:root,CODEX_HOME:home,QUANDECK_TEST_DATA:profile}});
  stage='check profile';
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
  const version=await app.evaluate(({app})=>app.getVersion());
  stage='first window';
  page=await app.firstWindow({timeout:20000});
  page.on('pageerror',e=>errors.push(e.message));
  stage='workspace';
  await page.waitForURL('quandeck://app/**',{timeout:15000});
  page.setDefaultTimeout(15000);
  const start=page.locator('.qds-start.compact'),field=start.getByLabel('写下想法',{exact:true});
  await field.waitFor();
  await app.evaluate(({BrowserWindow})=>{
    for(const win of BrowserWindow.getAllWindows()){win.webContents.setBackgroundThrottling(false);win.setIgnoreMouseEvents(true);win.setOpacity(0);win.showInactive()}
  });
  const button=(name,area=page)=>area.getByRole('button',{name,exact:true}).first();
  const nav=name=>button(name,page.getByRole('navigation',{name:'主导航'})).click();
  const notes=async()=>JSON.parse(await page.evaluate(()=>window.quandeckDesktop.readKnowledge())||'{"notes":[]}').notes;
  const projects=()=>page.evaluate(()=>window.quandeckDesktop.command('listProjects',[]));
  const project=async id=>(await projects()).find(p=>p.project.id===id);
  const dialog=name=>page.getByRole('dialog',{name,exact:true});
  const choice=page.getByRole('group',{name:'确认项目归属'});
  const goHome=async()=>{await nav('首页');await field.waitFor()};
  // Change pages before the normal success notice times out. A receipt must
  // not make the next conversation look like it wrote a project or a task.
  const notice=message=>page.locator('.qd-toast').filter({hasText:message}).first();
  const leftNote=message=>notice(message).waitFor({state:'hidden',timeout:1200});
  const writingNotice='已写入正文，可直接修改',taskNotice='已关联 3 项任务',tripNotice='已创建并关联项目';
  const show=async(name)=>{
    if(!output)return;
    await mkdir(output,{recursive:true});
    await page.screenshot({path:join(output,name+'.png'),animations:'disabled',scale:'css'});
  };
  const done=async()=>{
    assert.deepEqual(errors,[]);
    await show(stage);
    passed.push(stage);
    console.log('PASS',version,stage);
  };
  const submit=async(text,expected='一起梳理',origin='home')=>{
    const where=origin==='home'?start:page.locator('.qds-start').filter({visible:true});
    await where.getByLabel('写下想法',{exact:true}).fill(text);
    await button(expected,where).click();
  };
  const received=async q=>{
    const until=Date.now()+30000;
    while(Date.now()<until){
      const note=(await notes()).find(n=>n.studio?.turns.at(-1)?.question===q);
      const turn=note?.studio.turns.at(-1);
      assert.ok(!turn?.error,turn?.error);
      if(turn?.result)return {note,turn};
      await wait(60);
    }
    assert.fail('No complete reply for '+q);
  };
  const adopt=async(snapshot,kind,expected)=>{
    assert.ok(!snapshot.note.studio.work.edition);
    await button('采用整篇初稿').click();
    const until=Date.now()+12000;
    while(Date.now()<until){
      const saved=(await notes()).find(n=>n.id===snapshot.note.id);
      if(saved?.studio?.work?.edition){
        assert.equal(saved.studio.work.edition.kind,kind);
        assert.ok(saved.studio.work.adopted[snapshot.turn.id]?.length>0);
        assert.ok(saved.body.includes(expected));
        assert.deepEqual(saved.studio.work.owner,snapshot.note.studio.work.owner);
        snapshot.note=saved;
        await page.getByText(expected,{exact:true}).filter({visible:true}).first().waitFor();
        return;
      }
      await wait(60);
    }
    assert.fail('Could not adopt '+kind);
  };
  const create=name=>page.evaluate(name=>window.quandeckDesktop.command('createProject',
    [{name,...name==='南岸'&&{description:'帆布测试资料'}}]),name);
  stage='create projects';
  assert.deepEqual(await notes(),[]);
  assert.deepEqual(await projects(),[]);
  const north=(await create('北岸')).projectId,south=(await create('南岸')).projectId;
  assert.ok(north&&south);
  await page.reload({waitUntil:'domcontentloaded'});await field.waitFor();

  stage='travel';
  const travel='我想去海湾玩四天';
  await submit(travel,'探索地点');
  // Hidden desktop windows queue data invalidations. They must display the
  // latest saved turn immediately on return, including its project choices.
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.hide()));
  const initial=await received(travel);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.showInactive()));
  assert.equal(initial.turn.dialogue,true);
  assert.equal(initial.turn.projectProposal?.name,'海湾旅行计划');
  assert.equal(initial.note.studio.work,undefined);
  assert.equal((await projects()).length,2);
  await button('新建项目',choice).click();
  assert.equal(await choice.getByLabel('新项目名称').inputValue(),'海湾旅行计划');
  await button('创建并关联',choice).click();
  await choice.waitFor({state:'hidden'});
  const trip=(await notes()).find(n=>n.id===initial.note.id);
  assert.equal((await project(trip.studio.work.owner.project)).project.outcomeNoteTemplate,'travel');
  assert.equal((await observed()).length,1);
  await notice(tripNotice).waitFor();
  await goHome();await leftNote(tripNotice);await submit('继续之前的海湾旅行计划');
  await page.locator('.qds-work').waitFor();
  assert.equal((await notes()).length,1);
  assert.equal((await observed()).length,1);
  await done();

  stage='briefing';await goHome();
  const briefing='帮我把北岸项目本周进展做成工作汇报';
  const form=dialog('整理成');
  await submit(briefing);
  await button('关联项目 · 北岸',form).click();
  await form.getByLabel('主要给谁看？').fill('业务团队');
  assert.equal((await notes()).length,1);
  await button('起草工作汇报',form).click();
  const report=await received(briefing);
  assert.equal(report.note.studio.work.owner.project,north);
  assert.equal(report.note.studio.format,'工作汇报');
  assert.equal(report.turn.work.action,'briefing');
  await page.getByText(/先介绍交付情况/).filter({visible:true}).first().waitFor();
  await show('briefing-preview');
  await adopt(report,'briefing','下一步需要确认材料。');
  await done();
  await notice(writingNotice).waitFor();

  stage='research';await nav('帮你记');await leftNote(writingNotice);
  const research='帮我做一份日本旅游市场研究报告';
  await submit(research,'一起梳理','notes');
  await button('新建项目',form).click();
  await form.getByLabel('新项目名称').fill('旅游市场研究');
  await form.getByLabel('主要给谁看？').fill('运营团队');
  await form.getByLabel('最终格式').selectOption('md');
  await form.getByLabel('希望研究回答什么问题？').fill('哪些市场数据可以比较？');
  assert.equal((await projects()).length,3);
  const priorCalls=(await observed()).length;
  await button('生成研究提纲',form).click();
  const firstOutline=await received(research);
  assert.equal(firstOutline.turn.work.research.phase,'outline');
  assert.equal(firstOutline.turn.work.offer,undefined);
  assert.ok(!firstOutline.note.studio.work.pending);
  await button('批注第 2 节').click();
  await page.getByLabel('第 2 节批注').fill('按季节分组');
  await button('按批注修改提纲').click();
  const revision=await received('请按批注修订第 1 版研究提纲，先给我看修改后的提纲。');
  assert.equal(revision.note.body,firstOutline.note.body);
  assert.equal(revision.turn.result.work.outline.sections[1].title,'按季节分组');
  assert.equal(revision.turn.work.offer,undefined);
  await button('确认提纲并生成正文').click();
  const study=await received('确认第 2 版研究提纲，按这版提纲生成研究报告正文。');
  assert.equal(study.note.body,firstOutline.note.body);
  const steps=(await observed()).slice(priorCalls);
  assert.equal(steps.length,3);
  assert.ok(steps[0].outline&&!steps[0].article&&steps[1].outline&&steps[1].revised&&!steps[1].article);
  assert.ok(steps[2].article&&steps[2].approved&&!steps[2].outline);
  assert.equal(study.note.studio.format,'研究报告');
  assert.equal(study.turn.work.action,'study');
  const researchProject=await project(study.note.studio.work.owner.project);
  assert.equal(researchProject.project.name,'旅游市场研究');
  assert.equal(researchProject.project.outcomeNoteTemplate,'research');
  await page.getByText(/先核对样本口径/).filter({visible:true}).first().waitFor();
  await show('research-preview');
  await adopt(study,'study','区分住宿人次和入境人数。');
  await done();

  await notice(writingNotice).waitFor();
  stage='management';await goHome();await leftNote(writingNotice);
  const before=(await observed()).length;
  const manage='把北岸的发布任务拆成三项',review=dialog('安排工作');
  await submit(manage,'安排工作');
  await review.waitFor();
  assert.equal(await review.locator('.qd-arrange-row').count(),3);
  assert.match(await button('所属项目',review).innerText(),/北岸/);
  await show('management-review');
  await page.keyboard.press('Escape');await review.waitFor({state:'hidden'});
  assert.equal(Object.keys((await project(north)).tasks).length,0);
  await submit(manage,'安排工作');
  await button('确认保存',review).click();await review.waitFor({state:'hidden'});
  await page.locator('.qdw-root').filter({visible:true}).waitFor();
  const tasks=Object.values((await project(north)).tasks);
  assert.equal(tasks.length,3);
  assert.ok(tasks.every(t=>t.personalChecklist&&!t.plannedAgentId));
  assert.equal((await observed()).length,before);
  await notice(taskNotice).waitFor();
  await nav('帮你管');await leftNote(taskNotice);
  await button('打开项目：北岸').click();
  const space=page.getByRole('main',{name:'项目空间'});
  await button('资料与成果',space).click();
  const document=button('打开项目文档 '+report.note.title,space);
  await document.waitFor();
  await done();
  await document.click();
  await page.locator('.qdw-root').filter({visible:true}).waitFor();
  assert.equal((await notes()).find(n=>n.id===report.note.id).studio.turns.length,1);
  await page.getByText('下一步需要确认材料。',{exact:true}).filter({visible:true}).first().waitFor();

  stage='question';await goHome();
  const question='请用一句话解释沉没成本';
  await submit(question);
  const result=await received(question);
  assert.equal(result.turn.direct,true);
  assert.equal(result.note.studio.work,undefined);
  assert.equal(await page.locator('.qd-toast').filter({hasText:/已关联|已创建并关联|已写入正文/}).count(),0);
  assert.equal(await choice.count(),0);
  assert.equal((await observed()).length,before+1);
  await page.getByText('沉没成本是已经付出且无法收回的成本。',{exact:true}).first().waitFor();
  await done();await goHome();
  const local='仅本机，今天有哪些任务？';
  await submit(local,'仅在本机查询');
  assert.equal((await received(local)).turn.workspace.localOnly,true);
  assert.equal((await observed()).length,before+1);

  stage='clarification';await goHome();
  const first='下周又要讲北岸了，有点乱',follow='面向业务团队，先聊思路';
  await submit(first);
  const unbound=await received(first);
  assert.equal(unbound.note.studio.work,undefined);
  assert.equal(unbound.turn.result.clarification,true);
  assert.equal(unbound.turn.projectProposal?.total,1);
  assert.equal(unbound.turn.projectProposal?.matches[0].path,'北岸');
  await choice.waitFor();
  await page.getByText('这次给谁讲？',{exact:true}).first().waitFor();
  await show('lookup');
  await button('关联项目',choice).click();
  const chat=page.getByLabel('向 Agent 提问',{exact:true});
  await chat.fill(follow);await chat.press('Enter');
  const linked=await received(follow);
  assert.equal(linked.note.id,unbound.note.id);
  assert.equal(linked.note.studio.work.owner.project,north);
  assert.equal(linked.note.studio.turns.length,2);
  assert.equal(linked.turn.channel,'briefing');
  await page.getByText('先面向听众讲清楚交付范围。',{exact:true}).first().waitFor();
  const observations=await observed();
  assert.equal(observations.length,before+4);
  assert.ok(observations.at(-2).route&&observations.at(-2).prior&&observations.at(-2).first&&observations.at(-2).reply);
  assert.ok(!observations.some(o=>o.private||o.local));
  await done();

  stage='reopen';
  await page.reload({waitUntil:'domcontentloaded'});await field.waitFor();await nav('帮你记');
  await button(study.note.title).click();
  await page.locator('.qdw-root').filter({visible:true}).waitFor();
  await page.getByText('区分住宿人次和入境人数。',{exact:true}).filter({visible:true}).first().waitFor();
  await page.getByRole('tab',{name:'成品',exact:true}).click();
  const reader=page.frameLocator('iframe[title="研究报告阅读版"]');
  await reader.locator('svg[data-chart="line"]').waitFor();
  await reader.locator('svg[aria-label="行旅示意"]').waitFor();
  assert.equal(await reader.getByText('请核对统计口径。').count(),0);
  const saved=await notes();
  for(const item of [study,report]){
    assert.equal(saved.find(n=>n.id===item.note.id).body,item.note.body);
    assert.equal(saved.find(n=>n.id===item.note.id).studio.turns.length,item===study?3:1);
  }
  assert.equal(Object.keys((await project(south)).tasks).length,0);
  assert.deepEqual(Object.keys((await project(north)).tasks).sort(),tasks.map(t=>t.id).sort());
  assert.equal((await projects()).length,4);
  assert.equal((await notes()).length,7);
  assert.equal((await observed()).length,before+4);
  await done();
  if(output)await writeFile(join(output,'intake.json'),JSON.stringify({version,synthetic:true,passed,observations,errors},null,2));
}catch(error){
  console.error(stage,error.message,errors,await observed().catch(()=>[]));
  if(page&&!page.isClosed())console.error((await page.locator('body').innerText({timeout:2000}).catch(()=>'')).slice(-720));
  if(output&&page&&!page.isClosed())await page.screenshot({path:join(output,'failed.png'),scale:'css',timeout:2500}).catch(()=>{});
  throw error;
}finally{
  if(app){
    const child=app.process();
    const stop=setTimeout(()=>{if(child.exitCode===null)child.kill('SIGKILL')},10000);
    try{await app.close()}finally{clearTimeout(stop)}
  }
  await rm(root,{recursive:true,force:true});
}
