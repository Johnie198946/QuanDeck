import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/dispatch-scope';
await mkdir(out,{recursive:true});
const projectName='春季开放日',groupName='展厅与动线',other='秋季开放日';
const text='核对展厅人数与入口动线',goal='提交入口分流方案';
const key='quandeck.personal-knowledge.v1';
const wide={width:1440,height:872};

async function exercise(agenda){
  const kind=agenda?'appointment':'membership';
  const noteId=agenda?'schedule-note-2030-06-19-example':'entry';
  const title=agenda?'日程待办 · 2030-06-19':'展厅筹备记录';
  await withIsolatedPage({viewport:wide,locale:'zh-CN',reducedMotion:agenda?'reduce':'no-preference'},async page=>{
    const errors=[];
    page.setDefaultTimeout(9000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
    const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
    const dialog=name=>page.getByRole('dialog',{name,exact:true});
    const shot=async name=>page.screenshot({path:join(out,kind+'-'+name+'.png'),animations:'disabled'});
    const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
    const note=()=>page.evaluate(({key,noteId})=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===noteId),{key,noteId});
    const fit=async(root,name)=>{
      for(const width of [1440,320,390,820]){
        await page.setViewportSize(width===1440?wide:{width,height:width===390?740:640});
        if(name==='team')await root.locator('.modalBody:visible').evaluate(node=>{node.scrollTop=0});
        await shot(name+'-'+width);
        const overflows=await root.evaluate(el=>{
          const box=el.getBoundingClientRect();
          const actions=[...el.querySelectorAll('footer')].find(n=>n.getClientRects().length).getBoundingClientRect();
          const bad=[el,...el.querySelectorAll('.modalBody,.qd-note-send-scroll,.qd-dispatch-compose,.qd-path-part,.qd-dispatch-path,.qh-task-tools')]
            .filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className);
          const plane=[...el.querySelectorAll('.qd-dispatch-flight>svg')].find(n=>n.getClientRects().length);
          if(innerWidth>=820&&(!plane||plane.getBoundingClientRect().width<90||
            plane.getBoundingClientRect().right>box.right))bad.push('flight');
          if(box.left<0||box.right>innerWidth+1||actions.bottom>innerHeight+1||actions.top<0)bad.push('actions');
          for(const select of el.querySelectorAll('.qd-path-select select')){
            const caption=select.nextElementSibling;
            if(caption?.textContent!==select.selectedOptions[0]?.textContent||
              caption.lastElementChild.getBoundingClientRect().right>select.getBoundingClientRect().right)bad.push('path caption');
          }
          return bad;
        });
        assert.deepEqual(overflows,[],name+' at '+width+'px: '+overflows.join(','));
      }
      await page.setViewportSize(wide);
    };
    const open=async()=>{
      await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click({timeout:45000});
      if(!await button('安排工作').isVisible())await button(title).first().click();
      await button('安排工作').waitFor();
    };
    const passage=async()=>{
      const editor=page.getByRole('textbox',{name:'笔记正文'});
      const line=editor.getByText(text,{exact:true}).or(page.locator('.paperArea [data-focus]').filter({hasText:text})).first();
      await line.scrollIntoViewIfNeeded();
      const box=await line.evaluate((el,text)=>{
        const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        while(w.nextNode()){
          const n=w.currentNode,i=n.data.indexOf(text);
          if(i<0)continue;
          const r=document.createRange();
          r.setStart(n,i);r.setEnd(n,i+text.length);
          const b=r.getBoundingClientRect();return [b.left+1,b.right-1,b.top+b.height/2];
        }
      },text);
      assert.ok(box);
      await page.mouse.move(box[0],box[2]);await page.mouse.down();
      await page.mouse.move(box[1],box[2],{steps:12});await page.mouse.up();
      await button('发送选段到项目').click();
      const send=dialog('发送到项目');
      await send.waitFor();
      return send;
    };
    try{
      await installNoteBridge(page,{projectName,parallel:true,relayTasks:true,agentCount:4});
      await page.addInitScript(()=>{
        window.animations=[];
        document.addEventListener('animationstart',e=>{if(e.animationName.startsWith('qd-'))window.animations.push(e.animationName)});
      });
      await page.goto(url);
      await page.waitForFunction(()=>!!window.noteDispatchStore,{},{timeout:45000});
      const ids=await page.evaluate(async({title,text,key,agenda,groupName,other,noteId})=>{
        const api=window.noteDispatchStore;
        const first=(await api.load()).project.id;
        const result=await api.updateProjectPlanning(first,{kind:'subproject',action:'add',name:groupName,expectedRevision:0});
        if(!result.ok)throw Error(result.message);
        const group=(await api.load()).projectPlanning.subprojects[0].id;
        const {projectId:second}=await api.createProject({name:other});
        await api.updateProjectPlanning(second,{kind:'subproject',action:'add',name:'新场地',expectedRevision:0});
        await api.switchProject(first);
        const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
        const {newStudio}=await import('/src/data/studioStore.ts');
        const now=new Date().toISOString();
        const note={...blankNote(),id:noteId,title,body:text+'\n\n自用备忘，不随选段发送',createdAt:now,updatedAt:now,
          revision:1,studio:{...newStudio(text,false),manual:true,fromExisting:true},
          ...(agenda&&{todos:[{id:'item',text,lineIndex:0,scheduleLine:text,dueAt:new Date(Date.now()+3600000).toISOString(),
            createdAt:now,association:{projectId:first,subprojectId:group}}]})};
        localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
        localStorage.setItem('quandeck.note-dispatch.destination.v1.'+noteId,JSON.stringify({projectId:second,agentId:'codex'}));
        return {first,group,second};
      },{title,text,key,agenda,groupName,other,noteId});
      await page.reload();
      await open();
      if(!agenda){
        await button(/^所属项目/).first().click();
        const link=page.locator('dialog[open]').last();
        await button(groupName,link).click();
        await button('确认',link).click();
        await link.waitFor({state:'hidden'});
        assert.deepEqual((await note()).studio.work.owner,{project:ids.first,sub:ids.group});
      }
      await button('安排工作').click();
      const jobs=dialog('安排工作');
      assert.match(await jobs.locator('.qprep-project').innerText(),new RegExp(groupName));
      if(agenda){
        assert.equal(await jobs.getByLabel('希望交付什么？').inputValue(),text);
        await page.keyboard.press('Escape');
        await jobs.waitFor({state:'detached'});
        assert.equal((await note()).taskPreparation,undefined);
        await button('安排工作').click();
        await jobs.waitFor();
      }
      assert.equal(await button('分项安排',jobs).count(),0);
      await jobs.locator('.qprep-project').click();
      assert.equal(await jobs.getByLabel('目标项目',{exact:true}).inputValue(),ids.first);
      assert.equal(await jobs.getByLabel('所属子项目').inputValue(),ids.group);
      await page.keyboard.press('Escape');
      await jobs.waitFor({state:'detached'});
      await page.getByRole('tab',{name:'对话',exact:true}).first().click();
      const prompt=page.locator('#work-prompt:visible,textarea[aria-label="继续梳理"]:visible').first();
      await prompt.fill('安排分工：'+text+'，明天 15:00 前完成');
      await prompt.press('Enter');
      assert.match(await button('所属项目',jobs).innerText(),new RegExp(projectName));
      assert.match(await button('子项目',jobs).innerText(),new RegExp(groupName));
      assert.equal(await jobs.getByLabel('工作主题').inputValue(),text);
      assert.match(await button('任务 1 截止日期',jobs).innerText(),/15:00/);
      await jobs.getByLabel('任务 1',{exact:true}).fill(goal);
      await fit(jobs,'arrange');
      await button('任务 1 并行分工',jobs).click();
      const team=jobs.locator('.qd-parallel-edit');
      await team.locator('.qf-agent[data-agent=codex]').click();
      await team.getByLabel('分工 1 的要求').fill('核对可用入口');
      await button('收起分工',team).click();
      await jobs.getByLabel('任务 1 执行者').selectOption('claude');
      assert.equal(await team.count(),0);
      await button('任务 1 并行分工',jobs).click();
      await team.locator('.qf-agent[data-agent=codex]').click();
      assert.equal(await team.getByLabel('分工 1 的要求').inputValue(),'核对可用入口');
      await button('收起分工',team).click();
      await fit(jobs,'team');
      await button('添加任务',jobs).click();
      const follow=jobs.getByLabel('任务 2',{exact:true});
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='任务 2');
      await follow.fill('确认志愿者签到时间');
      const row=jobs.locator('.qd-arrange-row').nth(1);
      assert.equal(await row.getByLabel('任务 2 执行者').inputValue(),'@auto');
      await button('我跟进',row).click();
      assert.equal(await button('我跟进',row).getAttribute('aria-pressed'),'true');
      await button('任务 2 截止日期',jobs).click();
      await page.keyboard.press('Escape');
      assert.equal(await follow.inputValue(),'确认志愿者签到时间');
      const animations=await page.evaluate(()=>window.animations);
      for(const animation of ['qd-trace','qd-dispatch-in','qd-fly'])assert.equal(animations.includes(animation),!agenda,JSON.stringify(animations));
      assert.equal((await calls()).length,0);
      if(!agenda){
        await button('确认并派发 1 项',jobs).click();
        await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
        const records=await calls();
        assert.equal(records[0].taskId,records[1].taskId);
        const tasks=await page.evaluate(async id=>Object.values((await window.noteDispatchStore.getProjectSnapshot(id)).tasks),ids.first);
        assert.equal(tasks.length,2);
        assert.ok(tasks.every(t=>t.subprojectId===ids.group));
        assert.ok(tasks.some(t=>t.title==='确认志愿者签到时间'&&t.owner==='me'));
        assert.deepEqual((await note()).studio.work.owner,{project:ids.first,sub:ids.group});
      }else{
        await pickWorkLink(jobs,'所属项目',other);
        assert.match(await button('子项目',jobs).innerText(),/直接放入项目/);
        assert.equal(await team.count(),0);
        assert.equal(await jobs.getByLabel('任务 1',{exact:true}).inputValue(),goal);
        await page.keyboard.press('Escape');
        await jobs.waitFor({state:'hidden'});
      }
      const send=await passage();
      const parent=send.getByLabel('目标项目',{exact:true}),sub=send.getByLabel('所属子项目');
      assert.equal(await parent.inputValue(),ids.first);
      assert.equal(await sub.inputValue(),ids.group);
      await fit(send,'send');
      await button('新建项目',send).click();
      await button('选择已有项目',send).click();
      assert.equal(await parent.inputValue(),ids.first);
      assert.equal(await sub.inputValue(),ids.group);
      await button('新建子项目',send).click();await button('不添加',send).click();
      assert.equal(await sub.inputValue(),ids.group);
      await parent.selectOption(ids.second);
      assert.equal(await sub.inputValue(),'');
      assert.equal(await sub.locator('option').filter({hasText:groupName}).count(),0);
      await parent.selectOption(ids.first);
      await sub.selectOption(ids.group);
      if(agenda){
        assert.equal(await send.getByLabel('交给谁').inputValue(),'@auto');
        await send.getByLabel('给 AI 的消息').fill('列出三个核查点');
        await button('发送任务',send).click();
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        const [call]=await calls();
        const task=await page.evaluate(async ids=>(await window.noteDispatchStore.getProjectSnapshot(ids.first)).tasks[ids.task],{...ids,task:call.taskId});
        assert.equal(task.subprojectId,ids.group);
        assert.ok(!task.inputs.some(i=>i.noteSource?.todoId));
        assert.equal((await note()).todos[0].completedAt,undefined);
        assert.doesNotMatch(call.prompt,/自用备忘/);
      }else{
        await button('取消',send).click();
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',kind,'project and group, input, team, focus, motion and dispatch');
    }catch(e){
      await shot('error');
      console.error(errors,(await page.locator('body').innerText()).slice(-530));
      throw e;
    }
  });
}
await exercise(true);
await exercise(false);
