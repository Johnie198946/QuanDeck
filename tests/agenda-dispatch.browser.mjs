// A local bridge records calls without contacting an Agent or an external service.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {calendarFixture,seedAgenda} from './fixtures/agenda-dispatch.mjs';

const base=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/agenda-dispatch';
const title='整理开放日内部启动会发言提纲';
const reply='已整理开场提纲，保留展位检查和现场演示两个环节。';
await mkdir(out,{recursive:true});

await withIsolatedPage({viewport:{width:1440,height:874},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(9500);
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const {change,calls}=await calendarFixture(page);
  const agenda=page.locator('dialog.qh-agenda-dialog:modal');
  const button=name=>agenda.getByRole('button',{name,exact:true});
  const first=page.locator('[data-agenda-key$=":first"]:visible').first().getByRole('button',{name:/查看日程/});
  const select=agenda.getByLabel('选择执行 Agent',{exact:true});
  const dispatch=button('派任务'),send=button('确认派发');
  const shot=async key=>agenda.screenshot({path:out+'/'+key+'.png',scale:'css',animations:'disabled'});
  async function captureState(key){
    await shot(key);
    await size(390,780);
    await shot(key+'-390');
    await size(1440,874);
  }
  async function size(width,height){
    await page.setViewportSize({width,height});
    const box=await agenda.boundingBox();
    assert.ok(box.x>=8&&box.x+box.width<=width-8&&box.y>=8&&box.y+box.height<=height-8);
    assert.ok(await agenda.locator('.q-progress-body').evaluate(body=>body.scrollWidth<=body.clientWidth+1));
    assert.ok(await agenda.locator('.qa-heading').evaluate(bar=>bar.scrollWidth<=bar.clientWidth+1));
  }
  try{
    const ref=await seedAgenda(page,base,title);
    await first.dblclick();
    await dispatch.waitFor();
    // A repeated click on the opening row must not dismiss the compact detail.
    await page.mouse.click(8,8);
    await agenda.waitFor({state:'hidden'});
    await first.click();
    await dispatch.waitFor();
    assert.equal((await agenda.innerText()).split('15:00').length,2);
    assert.equal((await agenda.innerText()).split(title).length,2);
    assert.doesNotMatch(await agenda.innerText(),/并行分工|确认派发|废止|项目记忆|日程原文/);
    await captureState('ready');
    await dispatch.press('Enter');
    await select.waitFor();
    assert.ok(await select.evaluate(el=>el===document.activeElement));
    assert.deepEqual(await select.locator('option').allTextContents(),['auto','Codex','Antigravity']);
    assert.equal(await button('写进展').count(),0);
    await shot('choose');
    await page.keyboard.press('Escape');
    await dispatch.and(page.locator(':focus')).waitFor();
    await dispatch.click();
    await button('并行分工').click();
    const team=page.getByRole('dialog',{name:'并行分工',exact:true});
    await team.getByRole('button',{name:'并行派发 2 份'}).waitFor();
    await team.getByRole('button',{name:'取消分工'}).click();
    await select.selectOption('antigravity');
    await change(1);
    await agenda.getByRole('alert').filter({hasText:'连接已变化'}).waitFor();
    assert.ok(await send.isDisabled());
    await button('取消').click();
    await dispatch.click();
    assert.deepEqual(await select.locator('option').allTextContents(),['auto','Codex']);
    assert.equal(await select.inputValue(),'@auto');
    await shot('one-agent');
    await button('取消').click();
    await change(0);
    await dispatch.waitFor({state:'hidden'});
    await button('写进展').waitFor();
    await change(2);
    await dispatch.click();
    await button('切换日程').press('ArrowDown');
    const search=agenda.getByRole('combobox',{name:'搜索当天日程'});
    await search.fill('18:00');
    const matches=agenda.getByRole('listbox',{name:'切换日程'}).getByRole('option');
    assert.equal(await matches.count(),1);
    await search.press('Enter');
    await agenda.getByRole('checkbox',{name:'完成「'+title+'」'}).waitFor();
    assert.doesNotMatch(await agenda.innerText(),/派任务|执行人|确认派发|打开任务|并行分工/);
    await button('写进展').hover();
    const contrast=await button('写进展').evaluate(el=>{
      const style=getComputedStyle(el);
      return [style.color,style.backgroundColor].map(color=>color.match(/\d+/g).slice(0,3).reduce((sum,c,i)=>{
        const n=Number(c)/255;
        return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
      },0));
    });
    assert.ok((Math.max(...contrast)+.05)/(Math.min(...contrast)+.05)>=4.5);
    await page.mouse.move(1,1);
    await captureState('personal');
    await button('切换日程').click();
    await agenda.getByRole('option').filter({hasText:'15:00'}).click();
    await dispatch.waitFor();
    assert.equal(await send.count(),0);
    assert.deepEqual(await calls(),[]);
    console.log('PASS cancel, Escape, parallel opt-in, 2/1/0 connections, no retarget, same-title switch without sending');

    await dispatch.click();
    await select.selectOption('antigravity');
    for(const [width,height] of [[1024,600],[760,520],[390,780],[320,480],[640,320]]){
      await size(width,height);
      if(width===390||width===320)await shot('choose-'+width);
    }
    await size(1440,874);
    await page.mouse.move(1,1);
    await shot('selected');
    await send.evaluate(button=>{button.click();button.click();});
    await page.waitForFunction(()=>window.noteDispatchCalls.length>0);
    const sent=await calls();
    assert.equal(sent.length,1);
    assert.equal(sent[0].taskId,ref.id);
    assert.equal(sent[0].agentId,'antigravity');
    await button('打开任务').waitFor();
    assert.equal(await dispatch.count(),0);
    await page.mouse.move(1,1);
    await captureState('running');
    await page.evaluate(text=>window.completePart(0,text),reply);
    await agenda.getByText(reply,{exact:true}).first().waitFor();
    const acknowledge=agenda.getByRole('button',{name:/^(确认回复|确认并完成)$/});
    await acknowledge.waitFor();
    assert.doesNotMatch(await agenda.innerText(),/废止|派任务/);
    await shot('reply');
    await size(390,780);
    await shot('reply-390');
    const completes=await acknowledge.innerText()==='确认并完成';
    await acknowledge.click();
    await acknowledge.waitFor({state:'hidden'});
    assert.equal((await calls()).length,1);
    await size(1440,874);
    await button('关闭详情').click();
    await first.and(page.locator(':focus')).waitFor();
    await page.reload({timeout:45000});
    await first.click();
    await agenda.getByText(reply,{exact:true}).first().waitFor();
    assert.equal(await acknowledge.count(),0);
    assert.equal(await dispatch.count(),0);
    assert.deepEqual(await calls(),[]);
    const note=await page.evaluate(id=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id===id),ref.noteId);
    assert.equal(note.todos.length,2);
    assert.equal(!!note.todos[0].completedAt,completes);
    assert.ok(!note.todos[1].completedAt&&!note.body.includes(reply));
    await captureState('acknowledged');
    assert.deepEqual(errors,[]);
    console.log('PASS 320–1440 px, explicit single recipient, double click sent once, acknowledgement, focus and reload');
  }catch(error){
    console.log(errors,await agenda.count()?await agenda.innerText():'dialog closed');
    await page.screenshot({path:out+'/error.png'});
    throw error;
  }
});

await withIsolatedPage({viewport:{width:1060,height:710},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(9500);
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const {calls}=await calendarFixture(page);
  const ref=await seedAgenda(page,base,title);
  const agenda=page.locator('dialog.qh-agenda-dialog:modal');
  const button=name=>agenda.getByRole('button',{name,exact:true});
  await page.locator('[data-agenda-key$=":first"]:visible').first().getByRole('button',{name:/查看日程/}).click();
  await button('派任务').click();
  await button('确认派发').waitFor();
  const eligible=await page.evaluate(async id=>{
    const {agendaStartBranch}=await import('/src/data/projections/taskExecutionActions.ts');
    const snapshot=(await window.noteDispatchStore.listProjects()).find(p=>p.tasks[id]);
    const task=snapshot.tasks[id];
    return [
      !!agendaStartBranch(snapshot,task,task.title),
      !!agendaStartBranch(snapshot,task,'仅限本机：场地核价'),
      !!agendaStartBranch(snapshot,{...task,originalTitle:'/本机 核对名单'},task.title),
      !!agendaStartBranch({...snapshot,project:{...snapshot.project,name:'仅限本机：内部筹备'}},task,task.title),
    ];
  },ref.id);
  assert.deepEqual(eligible,[true,false,false,false]);
  const changed=await page.evaluate(async id=>{
    const api=window.noteDispatchStore;
    const {project}=(await api.listProjects()).find(p=>p.tasks[id]);
    return api.addTaskInput(project.id,id,'新增要求，只核对场地，不联系外部嘉宾。','change-scope');
  },ref.id);
  assert.ok(changed.ok);
  // The notification may arrive before or during the command's fresh read.
  await button('确认派发').evaluate(button=>button.click());
  await agenda.getByRole('alert').filter({hasText:/变化|已更新/}).waitFor();
  assert.deepEqual(await calls(),[]);
  await button('取消').click();
  await button('派任务').waitFor();
  await page.keyboard.press('Escape');
  await agenda.waitFor({state:'hidden'});
  assert.deepEqual(await calls(),[]);
  console.log('PASS new task input invalidates an open dispatch without sending or silently accepting the change');
});
