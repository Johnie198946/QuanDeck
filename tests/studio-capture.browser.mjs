import {pickWorkLink} from './fixtures/pick-work-link.mjs';
import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1512,height:874},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
const key='quandeck.personal-knowledge.v1',errors=[];
page.setDefaultTimeout(10000);
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
const shot=async(name,area=page)=>{
  const dir=process.env.QUANDECK_UI_OUTPUT;
  if(dir)await area.screenshot({path:dir+'/capture-'+name+'.png',animations:'disabled'});
};
const button=(name,area=page)=>area.getByRole('button',{name,exact:typeof name==='string'});
const dialog=name=>page.getByRole('dialog',{name,exact:true});
const notes=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes||[],key);
const home=page.locator('.qds-start.compact'),input=home.getByLabel('写下想法',{exact:true});
const primary=home.locator('.qds-capture-action button'),override=home.getByLabel('更改本次操作');
const propose=async(text,label)=>{
  await input.fill(text);
  assert.equal(await primary.count(),1);
  assert.equal((await primary.innerText()).trim(),label,text);
};
const nav=page.getByRole('navigation',{name:'主导航'});
const back=async()=>{
  await button('首页',nav).click();
  await input.waitFor();
};
const install=async()=>{
  await input.waitFor();
  await page.evaluate(key=>{
    if(window.quandeckDesktop)throw Error('This test requires an isolated browser profile');
    const caught=async()=>{sessionStorage.setItem('unexpected-agent','1');throw Error('Unexpected Agent request')};
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);return true;
      },
      onNoteAnswerProgress:()=>()=>{},composeStudio:caught,askWorkspaceChat:caught,answerNote:caught,
    };
  },key);
};
const local=async()=>{
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('unexpected-agent')),null);
  assert.ok((await notes()).every(n=>!n.studio?.turns.length));
};
const first='温室展览',second='春季联展',task='确认展览印刷样稿';
const heading='Orchid 2031年品牌campaign规划';
const firstPath=first+' / '+task,secondPath=second+' / '+task;
const observed=async()=>page.evaluate(async()=>{
  const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
  const api=new LocalWorkdeckDataSource();
  const {writingDirectory}=await import('/src/data/projections/workWriting.ts');
  const {tasks}=writingDirectory(await api.listProjects(),[]);
  return tasks.map(t=>({project:t.project,status:t.status,version:t.version,progress:t.progress}));
});
const history=async()=>Object.fromEntries((await observed()).map(t=>[t.project,t.progress.map(p=>p.text)]));
const progress=dialog('写进展');
const choose=async(area,path)=>button(path,area.getByRole('group',{name:'同步目标'})).click();
try{
  await page.clock.setFixedTime(new Date('2032-09-07T10:00:00+08:00'));
  await page.goto(url);
  await input.waitFor({timeout:60000});
  await page.evaluate(async({first,second,task})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    for(const name of [first,second]){
      const {projectId}=await api.createProject({name});
      const noteId='print-brief';
      await api.createTaskWithAttachments(task,[],projectId,name===first?{
        title:'样稿校对',key:noteTaskKey(noteId,0,task),noteSource:{noteId,lineIndex:0},organization:{personal:true,expectedRevision:0}
      }:undefined);
    }
  },{first,second,task});
  await page.clock.setFixedTime(new Date('2032-09-13T10:00:00+08:00'));
  await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {projectId}=await api.createProject({name:'本周开幕'});
    await api.createTaskWithAttachments('确认开幕时间',[],projectId);
  });
  // A draft cached before the menu was removed must retain its content,
  // but a stale mode must not override the normal action or be saved again.
  const draftKey='quandeck.pending-capture.v1.home';
  const legacy=await page.evaluate(async({key,heading,first})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {project}=(await api.listProjects()).find(p=>p.project.name===first);
    const draft={text:heading,intent:-1,tool:'photo',work:{owner:{project:project.id},refs:[]},
      clips:[{id:'old',title:'布展资料',body:'布展资料',url:''}]};
    sessionStorage.setItem(key,JSON.stringify(draft));
    return draft;
  },{key:draftKey,heading,first});
  await page.reload();
  await install();
  assert.equal(await home.locator('[aria-label^="写作工具"]').count(),0);
  await button('快捷操作',home).waitFor();
  await button('所属项目 · '+first,home).waitFor();
  await home.getByTitle('移除 布展资料',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),heading);
  assert.equal(await primary.innerText(),'记下');
  await input.fill(heading+'（草稿）');
  const restored=await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),draftKey);
  assert.equal('tool' in restored,false);
  assert.deepEqual(restored.work,legacy.work);
  assert.deepEqual(restored.clips,legacy.clips);
  await page.evaluate(key=>sessionStorage.removeItem(key),draftKey);
  await page.reload();
  await install();
  const baseline=(await observed()).map(({progress,...t})=>t);
  assert.equal(baseline.length,3);
  assert.ok(baseline.every(t=>t.status==='待开始'));
  await propose('帮我规划一份三天的东京旅行攻略','一起梳理');
  await override.selectOption('record');
  assert.equal(await primary.innerText(),'记下');
  assert.equal((await notes()).length,0);
  assert.ok(await input.evaluate(e=>document.activeElement===e));
  await override.selectOption('');
  assert.equal(await primary.innerText(),'一起梳理');
  await propose(heading,'记下');
  for(const width of [1512,1024,768,390,320]){
    await page.setViewportSize({width,height:874});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.ok(await home.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
      [...el.querySelectorAll('.qds-capture-action button,.qds-capture-action select,textarea')].every(node=>{
        const r=node.getBoundingClientRect();
        return r.width>24&&r.x>=0&&r.right<=innerWidth&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })),String(width));
    if(width===1512||width===320)await shot('home-'+width,home);
  }
  await page.setViewportSize({width:1512,height:874});
  await input.dispatchEvent('keydown',{key:'Enter',isComposing:true,keyCode:229});
  assert.equal((await notes()).length,0);
  const start=performance.now();
  await input.press('Enter');
  const para=page.getByLabel('正文段落 1',{exact:true});
  await para.waitFor();
  await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='正文段落 1');
  const elapsed=Math.round(performance.now()-start);
  const opened=(await notes())[0];
  assert.deepEqual([opened.title,opened.body,opened.studio.seed],[heading,'',heading]);
  assert.equal((await notes()).length,1);
  assert.equal(await page.locator('#pending').count(),0);
  await local();await shot('title');
  console.log('Capture to focused blank paragraph in local browser (ms)',elapsed);
  const projects=dialog('项目与参考资料');
  await page.locator('.projectName').click();
  await button('上周有记录',projects).click();
  await button(first,projects).click();
  assert.equal(await button('本周开幕',projects).count(),0);
  await button('参考项目',projects).click();
  await button(new RegExp(second),projects).click();
  const snippet=projects.locator('.snippet').filter({hasText:task}).first();
  await snippet.click();
  await button('确认',projects).click();
  await projects.waitFor({state:'hidden'});
  const linked=(await notes())[0].studio.work;
  assert.equal(linked.refs.length,1);
  assert.notEqual(linked.refs[0].project,linked.owner.project);
  assert.equal(await page.locator('.qd-impact-trigger i').count(),0);
  assert.deepEqual(await history(),{[first]:[],[second]:[],本周开幕:[]});
  const text='已核对两组印刷样稿。';
  await para.fill(text);
  await para.press('ControlOrMeta+a');
  await button('更多选段操作').click();
  await button('记进展').click();
  const quote=dialog('将选段记为进展');
  assert.equal(await quote.getByLabel('进展内容').inputValue(),text);
  assert.equal(await quote.getByLabel('进展内容').isEditable(),false);
  await button('上周有记录',quote).click();
  assert.equal(await quote.locator('.tree button').count(),2);
  await choose(quote,firstPath);
  await quote.getByLabel('搜索项目或任务').fill(second);
  await quote.getByLabel('搜索项目或任务').press('Enter');
  await choose(quote,secondPath);
  assert.ok(await button('同步到 2 项任务',quote).evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
  await shot('targets',quote);
  await button('同步到 2 项任务',quote).click();
  await quote.waitFor({state:'hidden'});
  await page.waitForFunction(k=>Object.values(JSON.parse(localStorage.getItem(k)).notes[0].studio.work.deliveries||{}).some(d=>d.done),key);
  assert.equal((await notes())[0].body,text);
  assert.deepEqual(await history(),{[first]:[text],[second]:[text],本周开幕:[]});
  const more='展台布置已确认。';
  const message=page.getByLabel('向 Agent 提问',{exact:true});
  await message.fill('写进展：'+more);
  await message.press('Enter');
  await button('同步到项目任务',progress).click();
  await choose(progress,secondPath);
  await button('移除 '+secondPath,progress).waitFor();
  await progress.getByLabel('进展内容').press('Control+Enter');
  await progress.waitFor({state:'hidden'});
  await page.waitForFunction(k=>Object.values(JSON.parse(localStorage.getItem(k)).notes[0].studio.work.deliveries||{}).filter(d=>d.done).length===2,key);
  assert.deepEqual(await history(),{[first]:[text],[second]:[text,more],本周开幕:[]});
  // Only the targets with new progress advance, without changing the task version.
  assert.deepEqual((await observed()).map(({progress,...t})=>t),baseline.map(t=>
    t.project===first||t.project===second?{...t,status:'进行中'}:t));
  await local();
  await back();
  await page.reload();await install();
  await page.locator('.qh-resume button').filter({hasText:heading}).click();
  await button('查看任务',page.locator('.paper .excerpt.progress')).first().click();
  const ledger=dialog('项目任务');
  await button('查看全部关联',ledger).click();
  const stack=ledger.locator('.taskStack').filter({hasText:second});
  await stack.getByText(text,{exact:true}).waitFor();
  assert.ok(await stack.locator('.logged small').first().evaluate(el=>el.offsetHeight<=parseFloat(getComputedStyle(el).lineHeight)+1));
  await button('补充进展',stack).click();
  await button('移除 '+secondPath,progress).waitFor();
  await button('取消',progress).click();
  if (!await ledger.isVisible()) {
    await button('查看任务',page.locator('.paper .excerpt.progress')).first().click();
    await button('查看全部关联',ledger).click();
  }
  await ledger.getByText(more,{exact:true}).waitFor();
  assert.equal(await ledger.getByText(text,{exact:true}).count(),2);
  await stack.locator('.qd-task-entry').press('Enter');
  const taskDetail=page.locator('dialog.qps-task-drawer');
  await taskDetail.waitFor();
  assert.ok((await taskDetail.innerText()).includes(second));
  await page.keyboard.press('Escape');
  await taskDetail.waitFor({state:'hidden'});
  await back();
  console.log('Last week, scoped references, exact selected passage, task links and reload passed');
  const appointment='明天下午三点开评审会，持续1小时';
  await propose(appointment,'写日程');
  await primary.click();
  const todo=dialog('新建待办');
  await button('选择待办时间，15:00',todo).waitFor();
  await button('选择待办日期，2032-09-14',todo).waitFor();
  assert.equal(await todo.getByLabel('日历预留时长').inputValue(),'60');
  assert.equal(await todo.getByLabel('待办内容').inputValue(),'开评审会');
  await page.keyboard.press('Escape');
  await todo.waitFor({state:'hidden'});
  assert.equal(await input.inputValue(),appointment);
  assert.equal((await notes()).length,1);
  await input.press('Enter');
  await shot('schedule',todo);
  await button('创建待办',todo).click();
  await todo.waitFor({state:'hidden'});
  assert.equal(await input.inputValue(),'');
  assert.equal((await notes()).filter(n=>n.body.includes('开评审会')).length,1);
  await propose('明天26:30核稿','写日程');
  await input.press('Enter');
  await page.getByText('请核对日程的日期、时间和时长。',{exact:true}).first().waitFor();
  assert.equal(await todo.count(),0);
  await propose('写进展：'+heading,'写进展');
  await primary.click();
  await progress.getByText(heading,{exact:true}).waitFor();
  assert.equal(await progress.getByLabel('进展内容').inputValue(),'');
  await button('取消',progress).click();
  const done='今天已完成场地安排';
  await propose(done,'写进展');
  await input.press('Enter');
  assert.equal(await progress.getByLabel('进展内容').inputValue(),done);
  await button('同步到项目任务',progress).click();
  await choose(progress,firstPath);
  await button('写入笔记并同步 1 项',progress).click();
  await progress.waitFor({state:'hidden'});
  await page.waitForFunction(k=>Object.values(JSON.parse(localStorage.getItem(k)).notes[0].studio?.work?.deliveries||{}).some(d=>d.done),key);
  assert.deepEqual((await history())[first],[text,done]);
  await button('查看任务').first().click();
  await ledger.getByText(done,{exact:true}).waitFor();
  await button('关闭',ledger).click();
  await local();
  await back();
  await button('打开帮你记').click();
  const library=page.locator('.qds-start:not(.compact)');
  const startField=library.getByLabel('写下想法',{exact:true});
  const channel=library.getByLabel('本轮频道');
  await channel.waitFor();
  assert.equal(await library.locator('[aria-label^="写作工具"]').count(),0);
  await startField.fill('写进展：进场时间已确认');
  await button('写进展',library.locator('.qds-capture-action')).click();
  assert.equal(await progress.getByLabel('进展内容').inputValue(),'进场时间已确认');
  await button('取消',progress).click();
  await startField.fill('春季活动方案');
  await channel.selectOption('direct');
  await button('一起梳理',library).waitFor();
  await channel.selectOption('');
  await button('记下',library).waitFor();
  await shot('library',library);
  await startField.press('Enter');
  await para.waitFor();
  const composing=page.locator('#work-prompt');
  await button('排版与插入').click();
  await button('更多排版').click();
  const layout=page.locator('.qds-format-pane .qd-writer-content');
  await layout.waitFor();
  await layout.click();
  await page.keyboard.insertText('保留排版草稿。');
  await composing.fill('记录进展：已确认展位');
  await composing.press('Enter');
  await progress.waitFor();
  assert.equal(await progress.getByLabel('进展内容').inputValue(),'已确认展位');
  await button('仅记在笔记',progress).click();
  await progress.waitFor({state:'hidden'});
  await para.waitFor();
  assert.equal(await para.innerText(),'保留排版草稿。');
  assert.equal(await page.locator('.paper .excerpt.progress').count(),1);
  assert.equal(await composing.inputValue(),'');
  assert.equal(await page.locator('#pending').count(),0);
  await local();await back();
  console.log('Library entry, selected channel, local editor, layout flush and source links passed');
  await propose('请帮我写一份研究报告','一起梳理');
  await override.selectOption('record');
  await input.press('Enter');
  await page.locator('.qd-writing .docName').waitFor();
  await back();
  assert.equal(await override.inputValue(),'');
  await local();
  console.log('Schedule parse, cancel, save, invalid time, manual override and zero Agent calls passed');

  // Replay a pending preview saved by an earlier client.
  const saved=(await notes())[0];
  await page.evaluate(async({id,shape})=>{
    const {editStudio}=await import('/src/data/studioStore.ts');
    await editStudio(id,(note,studio)=>{
      const at=new Date().toISOString(),question='展台灯光已确认',turn='old-progress';
      const work={answer:shape.answer,links:[],used:[],updates:[],blocks:[]};
      const result={noteId:id,revision:note.revision,requestId:turn,mode:'note',at,shape,work,raw:'test',
        sourceIds:[id+'@'+note.revision],stats:[{provider:'codex',requestId:turn,model:'synthetic-default'}]};
      const offer={id:turn,owner:'',data:{id:turn,type:'progress',text:question},matched:question,sync:false,alsoBody:true,
        parts:[{key:'old-part',text:question,task:'',selected:false}],to:{after:'',label:'文末'}};
      studio.turns.push({id:turn,mode:'note',question,at,result,work:{action:'progress',owner:'',refs:[],offer}});
      studio.work.pending=turn;
    });
  },{id:saved.id,shape:readTravelReceipt({answer:'请核对项目和任务。',title:'展台进展'})});
  await page.reload();await install();
  await page.locator('.qh-resume button').filter({hasText:saved.title}).click();
  const preview=page.locator('#pending'),picker=preview.getByLabel('对应任务');
  await preview.waitFor();
  assert.equal(await picker.count(),0);
  await preview.getByLabel('同步项目任务').check();
  await picker.waitFor();
  assert.equal(await button('写入并同步',preview).isDisabled(),true);
  const actions=page.locator('.workActions');
  await actions.locator('.qds-save-reply').waitFor();
  for(const width of [1512,1024]){
    await page.setViewportSize({width,height:874});
    assert.ok(await actions.evaluate(row=>{
      const controls=[...row.querySelectorAll('button')];
      const boxes=controls.map(b=>b.getBoundingClientRect());
      return controls.length>=3&&controls.every((b,i)=>b.scrollWidth<=b.clientWidth+1&&boxes.every((other,j)=>
        i===j||boxes[i].right<=other.left||other.right<=boxes[i].left||boxes[i].bottom<=other.top||other.bottom<=boxes[i].top));
    }));
    assert.ok(await picker.evaluate(e=>getComputedStyle(e).display==='flex'&&e.clientWidth>120&&e.scrollWidth<=e.clientWidth+1));
    await shot('legacy-'+width);
  }
  await pickWorkLink(preview,'对应任务',first);
  const state=preview.getByRole('group',{name:'更新状态'});
  assert.equal(await button('只记进展',state).getAttribute('aria-pressed'),'true');
  await button('进行中',state).click();
  assert.equal(await button('进行中',state).getAttribute('aria-pressed'),'true');
  await pickWorkLink(preview,'对应任务',second);
  assert.equal(await state.count(),0);
  await pickWorkLink(preview,'对应任务',first);
  assert.equal(await button('只记进展',state).getAttribute('aria-pressed'),'true');
  await shot('preview-linked',preview);
  await shot('status',preview.locator('.progressCheck'));
  assert.equal(await preview.getByLabel('同步项目任务').isChecked(),true);
  assert.equal(await button('写入并同步',preview).isDisabled(),false);
  console.log('Legacy preview, nonoverlapping reply controls and optional task picker passed');
  await back();
  await page.evaluate(async()=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    const api=new LocalWorkdeckDataSource();
    const {projectId}=await api.createProject({name:'春季展览 · 现场布置与印刷材料'});
    for(let i=0;i<12;i++)await api.createTaskWithAttachments('复核各分会场的展板、活动宣传材料与印刷样稿 '+(i+1),[],projectId);
  });
  await page.reload();await install();
  await propose('写进展：已核对场地','写进展');
  await primary.click();
  await button('同步到项目任务',progress).click();
  await progress.getByLabel('搜索项目或任务').fill('分会场');
  const group=progress.getByRole('group',{name:'同步目标'});
  assert.equal(await group.locator('button').count(),12);
  await group.locator('button').last().click();
  for(const width of [1024,390,320]){
    await page.setViewportSize({width,height:760});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.ok(await progress.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
      [...el.querySelectorAll('.modalBody,.tree,.tree button,.chosenTasks button')].every(node=>
        node.scrollWidth<=node.clientWidth+1&&(!node.matches('button')||node.scrollHeight<=node.clientHeight+1)
      )),String(width));
  }
  assert.ok(await button('写入笔记并同步 1 项',progress).evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
  await shot('long-targets',progress);
  await button('取消',progress).click();
  assert.equal(await input.inputValue(),'写进展：已核对场地');
  assert.deepEqual(errors,[]);
  console.log('Long task names, scrolling, narrow picker and cancel passed');
} catch(e){
  await shot('error');console.error((await page.locator('body').innerText()).slice(0,600));throw e;
}
});
