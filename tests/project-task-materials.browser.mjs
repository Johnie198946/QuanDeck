// The local repository and dispatch code are real. The fixture replaces
// connection transport and file storage, and refuses external requests.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {withBrowser} from './fixtures/isolated-chromium.mjs';

export const project='播映复盘',goal='根据我写的笔记整理一份现场总结';
export const title='放映记录',chosen='首场开放了八十个座位。',other='个人备忘不对外分享';
const follow='第二场记录',extra='另有三排备用座。',todo='提醒我去取钥匙',masked='fixture-only';
const memo='按场次分别列出，再汇总。';
export function materialsLibrary(){
  const at='2026-12-01T03:00:00Z';
  const common={createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]};
  return {schema:1,decisions:[],notes:[
    {...common,id:'file-note',title,body:['# 首场',chosen,'',todo,'','# 私人',other,'','[预算](attachment:budget)'].join('\n'),
      todos:[{id:'key',text:todo,lineIndex:3,dueAt:at,createdAt:at}],
      attachments:[{id:'budget',name:'budget.csv',size:4,type:'text/csv'},{id:'appendix',name:'appendix.pdf',size:8,type:'application/pdf'}]},
    {...common,id:'second-show',title:follow,body:extra},
    {...common,id:'vault',title:'汇报摘录',body:'试音核对\npassword='+masked},
    {...common,id:'retired',title:'已归档笔记',archivedAt:at,body:'不选择已归档的材料'},
  ]};
}

export function controls(page,out){
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const hit=(name,root)=>button(name,root).click();
  const drawer=page.locator('dialog.qps-task-drawer:visible');
  const create=page.getByRole('dialog',{name:'新建任务',exact:true});
  const picker=page.getByRole('dialog',{name:'选择任务素材',exact:true});
  const main=page.locator('main.qdesk:visible'),summary=page.locator('.qdesk-overview:visible');
  const form=page.locator('main.qp-quick:visible');
  async function shot(name){
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:join(out,name+'.png'),animations:'disabled',scale:'css'});
  }
  async function fit(scope){
    const bad=await scope.evaluate(root=>[root,...root.querySelectorAll('.qtm-row,.qprep-columns,.qtm-list,.qtm-current,.modalBody,footer,.qprep-stack,.qtm-files')]
      .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(bad,[]);
  }
  async function chapter(){
    await picker.getByLabel('搜索笔记',{exact:true}).fill('八十');
    await hit('从笔记取材 · '+title,picker);
    const select=picker.getByLabel('按章节取材');
    await select.selectOption({index:1});
    await hit(/^加入本节/,picker);
    assert.equal(await picker.locator('.qprep-cut').count(),2);
    assert.equal(await picker.locator('.qprep-cut').filter({hasText:todo}).count(),0);
  }
  return {button,hit,drawer,create,picker,main,summary,form,shot,fit,chapter};
}

export async function firstTask(page,{out,read,restart=false,withOriginal=false}){
  const {button,hit,drawer,picker,main,summary,form,shot,fit,chapter}=controls(page,out);
  await button('帮你管').waitFor({timeout:35000});
  await hit('帮你管');
  if(restart){
    if(!await summary.isVisible())await hit('打开项目：'+project,main);
  }else{
    await hit('新建项目',main);
    await form.getByLabel('项目名称').fill(project);
    await form.getByLabel('第一项任务').fill(goal);
    await shot('create-first');
    await button('选择笔记',form).press('Enter');
    await picker.waitFor();
    await fit(picker);await chapter();
    if(withOriginal){
      await picker.locator('.qtm-originals summary').click();
      await hit(/budget\.csv/,picker);
    }
    await hit('确认素材',picker);
    await picker.waitFor({state:'hidden'});
    await form.locator('.qtm-pinned>button:focus').waitFor();
    await page.keyboard.press('Escape');
    await hit('新建项目',main);
    await form.locator('.qtm-pinned').waitFor();
    await hit('创建项目',form);
  }
  await hit('打开任务：'+goal,summary);
  await drawer.locator('.qtm-pinned summary').click();
  const saved=await drawer.locator('.qtm-pinned pre').innerText();
  assert(saved.includes(chosen)&&!saved.includes(other)&&!saved.includes(todo));
  assert.equal(saved.includes(extra),restart);
  await fit(drawer);await shot(restart?'after-restart':'first-saved');
  if(!restart){
    await hit('编辑素材',drawer);
    await hit('加入正文 · '+follow,picker);
    await hit('保存素材',picker);
    await picker.waitFor({state:'hidden'});
    await drawer.locator('.qtm-pinned').filter({hasText:extra}).waitFor();
    await shot('updated');
  }
  const snapshot=await read();
  assert.equal(Object.keys(snapshot.tasks).length,1);
  assert.equal(Object.keys(snapshot.sessions).length,0);
  assert.equal(snapshot.project.description,'');
  const [task]=Object.values(snapshot.tasks);
  assert.equal(task.title,goal);
  const serialized=JSON.stringify(task);
  assert(serialized.includes(chosen)&&serialized.includes(extra)&&!serialized.includes(other)&&!serialized.includes(todo));
  assert.equal(task.brief.preparation.excerpts.length,3);
  assert.deepEqual((task.attachments??[]).map(f=>f.name),withOriginal?['budget.csv']:[]);
  assert.equal(snapshot.project.attachments?.length??0,0);
  await hit('关闭任务面板',drawer);
}

async function run(){
  const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
  const out=process.env.QUANDECK_UI_OUTPUT||'output/project-task-materials';
  await mkdir(out,{recursive:true});
  async function test(mode,newPage){
    const page=await newPage({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:mode==='old'?'reduce':'no-preference'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(9300);
    const {button,hit,drawer,create,picker,summary,shot,fit,chapter}=controls(page,out);
    const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
    const state=()=>page.evaluate(async()=>window.noteDispatchStore.load());
    const tasks=async()=>Object.values((await state()).tasks);
    try{
      await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
      await page.addInitScript(library=>{
        const key='quandeck.personal-knowledge.v1';
        if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(library));
      },materialsLibrary());
      const decisionPlan=mode==='parallel'?{coordinator:'A1',criteria:['核对座位数量'],backups:['A2'],
        assignments:['调研会场的交通条件','评估活动预算','核对场地容量'].map((instruction,i)=>({agent:'A'+(i+1),instruction,quote:instruction}))}:undefined;
      if(mode!=='first')await installNoteBridge(page,{projectName:project,relayTasks:true,agentCount:mode==='parallel'?4:1,parallel:mode==='parallel',decisionPlan});
      await page.goto(url,{timeout:60000});
      if(mode==='first'){
        const read=()=>page.evaluate(async()=>{
          const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
          return new LocalWorkdeckDataSource().load();
        });
        await firstTask(page,{out,read});
        await page.reload();await firstTask(page,{out,read,restart:true});
        return;
      }
      if(mode==='dock'||mode==='sub'||mode==='batch'){
        await button('打开项目：'+project).first().waitFor({timeout:35000});
        const target=await page.evaluate(async({mode,goal})=>{
          const store=window.noteDispatchStore;
          const snap=await store.load(),projectId=snap.project.id;
          if(mode==='dock'){
            const result=await store.createTaskWithAttachments(goal,[],projectId);
            if(!result.taskId)throw Error(result.message);
            return {taskId:result.taskId,projectId,agentId:'codex'};
          }
          for(const title of mode==='batch'?[goal,'根据我的笔记核对备用席位']: [goal]){
            const s=await store.load();
            const result=await store.updateProjectPlanning(projectId,{kind:'subproject',action:'add',name:'场次安排',
              expectedRevision:s.projectPlanning?.revision??0,task:title,agentId:'codex'});
            if(!result.ok)throw Error(result.message);
          }
        },{mode,goal});
        await page.reload({timeout:50000});
        await button('打开项目：'+project).first().waitFor({timeout:35000});
        if(mode==='dock'){
          await page.evaluate(target=>window.dispatchEvent(new CustomEvent('quandeck:request-task-dispatch',{detail:target})),target);
          const dialog=page.getByRole('dialog',{name:'分派任务'});
          await dialog.getByText('要参考哪篇笔记？').waitFor();
          await hit('确认分派',dialog);
          await hit('取消',picker);
          await picker.waitFor({state:'hidden'});
          await button('确认分派',dialog).waitFor();
          assert.equal((await calls()).length,0);
          assert.equal(await dialog.locator('[role=alert]').count(),0);
          await hit('确认分派',dialog);
        }else{
          await button('打开项目：'+project).first().click();
          await page.locator('.qspace [data-view="overview"]').first().click();
          const group=page.getByRole('region',{name:'子项目',exact:true});
          await hit(/^场次安排，/,group);
          await hit(mode==='batch'?/全部开始/:/交给 .*Codex/,group);
        }
        await picker.waitFor();await shot('ask-'+mode);
        assert.equal((await calls()).length,0);
        await chapter();
        if(mode==='batch'){
          await hit('保存并继续',picker);
          await button('加入正文 · '+follow,picker).waitFor();
          assert.equal((await calls()).length,0);
          await hit('加入正文 · '+follow,picker);
          await hit('保存并继续',picker);
          await page.waitForFunction(()=>window.noteDispatchCalls.length>=2);
        }else{
          await hit('保存并开始',picker);
          await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        }
        const results=await calls();
        assert.equal(results.length,mode==='batch'?2:1);
        assert.equal(results.filter(s=>s.prompt.includes(chosen)).length,1);
        assert.equal(results.filter(s=>s.prompt.includes(extra)).length,mode==='batch'?1:0);
        assert(results.every(s=>!s.prompt.includes(other)&&!s.prompt.includes(todo)));
        if(mode==='batch')assert(results.every(s=>s.prompt.includes(chosen)!==s.prompt.includes(extra)));
        return;
      }
      if(mode==='home'){
        await hit('新建任务',page.getByRole('region',{name:'任务管理'}));
        await create.locator('select').first().selectOption({label:project});
        await hit('下一步',create);
        await create.getByLabel('任务名称').fill(goal);
        await hit('选择笔记',create);
        await hit('加入正文 · '+follow,picker);
        await hit('移除正文 · '+follow,picker);
        assert.equal(await picker.locator('.qprep-cut').count(),0);
        await chapter();await hit('确认素材',picker);
        await hit('更换项目 · '+project,create);
        await create.locator('select').first().selectOption('new');
        await create.getByLabel('项目名称').fill('另一文件夹');
        await hit('下一步',create);
        assert.equal(await create.locator('.qtm-pinned').count(),0);
        await hit('更换项目 · 另一文件夹',create);
        await create.locator('select').first().selectOption({label:project});
        await hit('下一步',create);
        await create.locator('.qtm-pinned').filter({hasText:chosen}).waitFor();
        await shot('home-reselected');await hit('创建并执行',create);
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        const [sent]=await calls();
        assert.equal(sent.prompt.split(chosen).length-1,1);
        assert(!sent.prompt.includes(other)&&!sent.prompt.includes(extra)&&!sent.prompt.includes(todo));
        return;
      }
      await button('打开项目：'+project).first().click({timeout:35000});
      if(mode==='project'){
        await page.evaluate(async({chosen})=>{
          const d=window.quandeckDesktop,prev=await d.readKnowledge(),lib=JSON.parse(prev);
          const scope=await window.noteDispatchStore.load(),at='2026-12-01T00:00:00Z';
          const n=lib.notes.find(note=>note.id==='file-note');
          n.projectQuotes=[{id:'part',lineIndex:1,at,text:chosen,markdown:chosen+'\n[预算](attachment:budget)',projectId:scope.project.id}];
          if(!await d.compareKnowledge(prev,JSON.stringify(lib)))throw Error('fixture failed to save');
          window.dispatchEvent(new CustomEvent('quandeck:personal-knowledge'));
        },{chosen});
      }
      await hit('添加第一项任务',summary);
      const task=mode==='plain'?'列一个开场提纲':mode==='parallel'?'参考我的笔记，调研会场的交通条件，评估活动预算，核对场地容量，汇总成一份建议':goal;
      const field=create.getByLabel('任务名称');
      await field.fill(task);
      if(mode==='project'){
        await hit('项目资料',create);
        const source=picker.locator('[aria-label="可选项目资料"] button').filter({hasText:title});
        await source.click();
        await picker.getByLabel('添加任务文件').setInputFiles({name:'list.txt',mimeType:'text/plain',buffer:Buffer.from('list')});
        await hit('确认素材',picker);await hit('仅创建',create);
        await drawer.waitFor();
        const [saved]=await tasks();
        assert.equal(saved.brief.preparation.excerpts[0].projectFiles.length,1);
        assert.deepEqual(saved.attachments.map(f=>f.name).sort(),['budget.csv','list.txt']);
        assert.equal((await calls()).length,0);
        await hit('关闭任务面板',drawer);
        await hit('打开任务：'+goal,summary);await hit('编辑素材',drawer);
        await hit('项目资料',picker);await shot('project-original');
        assert.equal(await source.getAttribute('aria-pressed'),'true');
        await source.click();
        assert.equal(await picker.locator('.qtm-files').filter({hasText:'budget.csv'}).count(),0);
        await hit('保存素材',picker);await picker.waitFor({state:'hidden'});
        const [edited]=await tasks();
        assert.equal(edited.id,saved.id);assert.equal(edited.brief.preparation,undefined);
        assert.deepEqual(edited.attachments.map(f=>f.name),['list.txt']);
        await hit('启动任务',drawer);
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        const [{prompt}]=await calls();
        assert(prompt.includes('list.txt')&&!prompt.includes('budget.csv')&&!prompt.includes(chosen));
        return;
      }
      if(mode==='plain'){
        await hit('创建并执行',create);
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        assert(!(await calls())[0].prompt.includes(chosen));return;
      }
      if(mode==='old'||mode==='stale'){
        await hit('仅创建',create);await drawer.waitFor();
        const original=(await tasks())[0].id;
        await shot(mode+'-pending');
        assert.equal((await calls()).length,0);
        if(mode==='old'){
          await button('启动任务',drawer).press('Enter');
          await picker.getByText('要参考哪篇笔记？',{exact:true}).waitFor();
          assert.equal((await calls()).length,0);
          await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
          assert.equal(await button('启动任务',drawer).evaluate(el=>el===document.activeElement),true);
          await hit('启动任务',drawer);await chapter();
          await hit('保存并开始',picker);
          await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
          assert.equal((await calls())[0].taskId,original);
        }else{
          await hit('选择笔记',drawer);
          await chapter();
          await hit('确认素材',picker);
          await picker.waitFor({state:'hidden'});
          await page.evaluate(()=>{
            const key='quandeck.personal-knowledge.v1',library=JSON.parse(localStorage.getItem(key));
            const n=library.notes.find(n=>n.id==='file-note');
            n.body='变更版本，等待重新选择。';n.todos=[];n.revision++;
            localStorage.setItem(key,JSON.stringify(library));
            window.dispatchEvent(new CustomEvent('quandeck:personal-knowledge'));
          });
          await hit('启动任务',drawer);
          await button('移除失效摘录',picker).waitFor();
          assert.equal((await calls()).length,0);
          await hit('移除失效摘录',picker);
          await hit('加入正文 · '+follow,picker);
          await hit('保存并开始',picker);
          await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
          const [sent]=await calls();
          assert.equal(sent.taskId,original);
          assert(sent.prompt.includes(extra)&&!sent.prompt.includes(chosen)&&!sent.prompt.includes('变更版本'));
          return;
        }
      }else if(mode==='skip'){
        await field.press('Control+Enter');
        await picker.waitFor();
        assert.equal((await tasks()).length,0);
        await hit('不加素材，直接开始',picker);
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        assert(!(await calls())[0].prompt.includes(chosen));
        return;
      }else if(mode==='parallel'){
        await hit('选择笔记',create);
        await chapter();
        await hit('确认素材',picker);
        await hit('创建并执行',create);
        await page.waitForFunction(n=>window.noteDispatchCalls.length>=n,decisionPlan.assignments.length);
        const team=await calls();
        const {plan,masters}=await page.evaluate(()=>({plan:window.agentDecisionRequests,masters:window.masterRuns}));
        assert.equal(plan.length,1);
        for(const excluded of [other,todo,extra])assert(!JSON.stringify(plan).includes(excluded));
        assert.equal(masters.length,1);
        const [master]=masters;
        assert.equal(plan[0].sourceSessionId,master.sessionId);
        assert.equal(master.prompt.split(chosen).length,2,'only the selected passage goes to the coordinator, once');
        for(const excluded of [other,todo,extra])assert(!master.prompt.includes(excluded));
        // The coordinator supplied no evidence for these assignments. Each
        // worker gets its own instruction without inheriting the private note.
        assert.ok(master.parallelGroupId);
        assert.equal(team.length,decisionPlan.assignments.length);
        assert.equal(new Set(team.map(call=>call.sessionId)).size,team.length);
        for(const call of team){
          assert.equal(call.taskId,master.taskId);
          assert.equal(call.parallelGroupId,master.parallelGroupId);
          assert.notEqual(call.sessionId,master.sessionId);
          assert.equal(decisionPlan.assignments.filter(a=>call.prompt.includes(a.instruction)).length,1);
          for(const excluded of [chosen,other,todo,extra])assert(!call.prompt.includes(excluded));
        }
        for(const {instruction} of decisionPlan.assignments){
          assert.equal(team.filter(call=>call.prompt.includes(instruction)).length,1);
        }
        return;
      }else{
        await shot('direct-create');await hit('创建并执行',create);
        await picker.waitFor();
        assert.equal((await tasks()).length,0);
        assert.equal(await picker.getByText('已归档笔记').count(),0);
        await shot('choose-notes');
        await chapter();
        await picker.locator('.qtm-originals summary').click();
        await hit(/budget\.csv/,picker);
        await picker.getByLabel('添加任务文件').setInputFiles({name:'lighting.txt',mimeType:'text/plain',buffer:Buffer.from('stage')});
        await picker.evaluate(dialog=>{
          const observer=new MutationObserver(()=>{
            const input=dialog.querySelector('input[aria-label="搜索笔记"]');
            if(!input)return;
            observer.disconnect();
            input.focus();
          });
          observer.observe(dialog,{subtree:true,childList:true});
        });
        await hit('返回笔记列表',picker);
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        assert.ok(await picker.getByLabel('搜索笔记',{exact:true}).evaluate(input=>input===document.activeElement),
          'returning to the list must not interrupt typing in search');
        await picker.getByLabel('搜索笔记',{exact:true}).fill('');
        await hit('加入正文 · '+follow,picker);
        await hit('加入正文 · 汇报摘录',picker);
        assert(await button('创建并执行',picker).isDisabled());
        await hit('全部脱敏并预览',picker);
        assert(!(await picker.locator('pre').innerText()).includes(masked));
        await hit('继续编辑',picker);
        await hit('方法',picker.getByRole('group',{name:'材料分类'}));
        await picker.getByLabel('方法',{exact:true}).fill(memo);
        await hit('从笔记取材 · '+title,picker);
        for(const width of [390,740,1440]){
          await page.setViewportSize({width,height:width===390?745:880});
          await fit(picker);await shot('selected-'+width);
        }
        await hit('预览素材',picker);
        await shot('preview');
        await hit('创建并执行',picker);
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        const [{prompt}]=await calls();
        assert(prompt.includes(extra)&&prompt.includes(memo)&&prompt.includes('budget.csv')&&prompt.includes('lighting.txt'));
        assert(!prompt.includes('appendix.pdf')&&!prompt.includes(masked)&&!prompt.includes('attachment:budget'));
        assert.equal((await tasks())[0].attachments.length,2);
      }
      const [{prompt}]=await calls();
      assert.equal(prompt.split(chosen).length-1,1);
      assert(prompt.includes(title)&&!prompt.includes(other)&&!prompt.includes(todo));
      assert.equal((await tasks()).length,1);
      assert.equal((await calls()).length,1);
    }catch(e){
      await shot('failure-'+mode).catch(()=>{});
      console.error(mode,errors,await page.locator('[role=alert]:visible').allTextContents().catch(()=>[]));throw e;
    }finally{await page.close();assert.deepEqual(errors,[])}
  }
  await withBrowser(async newPage=>{
    const failures=[];
    for(const mode of (process.env.QUANDECK_MATERIAL_SCENARIOS||'old new first stale skip plain parallel home project dock sub batch').split(' ')){
      try{await test(mode,newPage);console.log('PASS',mode)}
      catch(error){console.error('FAIL',mode,error);failures.push(mode)}
    }
    assert.deepEqual(failures,[]);
  });
}
if(import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await run();
