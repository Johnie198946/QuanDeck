import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4441';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/note-projects';
await mkdir(out,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:885}},async page=>{
await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
page.setDefaultTimeout(7000);
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const projectName='AI Lab';
const paragraph='我要完成AI Lab的升级工作';
const background='仅针对演示厅的软件展示。三个方向分别是视觉体验升级、竞品对比、演示 Demo 制作。Agent 出对比表和界面优化清单，我来评审并现场演示。验收看三份材料，月底评审。不改硬件。';
const refinement='把演示 Demo 改名为三分钟演示，新增由 Agent 做演示提纲，我负责彩排。其他方向和负责人保持原样。';
const screenshot=async name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'}).first();
const editor=page.getByRole('textbox',{name:'笔记正文'});
const dialog=page.getByRole('dialog',{name:'发送到项目'});
const current=page.getByRole('list',{name:'三分钟演示的任务'});
const group=page.getByRole('group',{name:'选择子项目'});
async function openNotes(){
  await button('帮你记').waitFor({timeout:60000});
  await button('帮你记').click();
  if(!await editor.isVisible())await button(/升级记录/).click();
  await editor.getByText(paragraph,{exact:true}).waitFor();
}
async function send(text){
  const line=editor.getByText(text,{exact:true}).first();
  await line.scrollIntoViewIfNeeded();
  const box=await line.evaluate(el=>{
    const range=new Range();range.selectNodeContents(el);
    const rect=range.getBoundingClientRect();return {left:rect.left+1,right:rect.right-1,y:rect.top+rect.height/2};
  });
  await page.mouse.move(box.left,box.y);await page.mouse.down();
  await page.mouse.move(box.right,box.y,{steps:14});await page.mouse.up();
  await button('发送选段到项目').click();
  await dialog.waitFor();
}

const fixture=process.env.QUANDECK_OUTLINE_FIXTURE;
const task=(title,owner='agent')=>({title,goal:title+'，限定为软件体验。',owner,deliverable:'带截图的体验记录',criteria:['包含测试设备和步骤','标明复核结果']});
const groups=[
  {name:'视觉体验升级',tasks:[task('编制界面优化清单'),task('评审界面优化清单','me')]},
  {name:'竞品对比',tasks:[task('准备竞品对比表'),task('复核对比表','me')]},
];
const answers=fixture?await Promise.all(['first','second','third'].map(name=>readFile(join(fixture,name+'.json'),'utf8').then(JSON.parse))):[
  {understanding:'升级目标需要具体范围。',questions:['升级对象是什么？','希望得到哪些成果？','由谁完成？'],groups:[]},
  {understanding:'升级软件展示，不改硬件。',questions:[],groups:[...groups,{name:'演示 Demo 制作',tasks:[task('制作演示 Demo'),task('评审并现场演示 Demo','me')]}]},
  {understanding:'保留三个方向，增加演示提纲和彩排。',questions:[],groups:[...groups,{name:'三分钟演示',tasks:[task('制作演示 Demo'),task('制作演示提纲'),task('彩排三分钟演示','me'),task('评审并现场演示 Demo','me')]}]},
];
const notice=page.locator('.qo-notice:visible').filter({hasText:paragraph}).first();
const project=page.getByRole('region',{name:'子项目',exact:true});
const review=page.getByRole('dialog',{name:'确认拆分方案'});
const clarify=page.getByRole('dialog',{name:'明确项目范围'});
async function snapshot(){
  return page.evaluate(async()=>{
    const s=await window.noteDispatchStore.load();
    const tasks=Object.values(s.tasks);
    const {homeBoardCards}=await import('/src/data/projections/homeBoardData.ts');
    const {scheduleEntries}=await import('/src/data/agendaSchedule.ts');
    return {tasks:tasks.length,states:tasks.map(t=>[t.title,s.collaboration.tasks[t.id]?.status]),
      drafts:s.projectPlanning?.outlines?.length??0,groups:s.projectPlanning?.subprojects?.length??0,
      sessions:Object.keys(s.sessions).length,calls:window.noteDispatchCalls.length,
      board:homeBoardCards([s],[],new Map(),Date.now()).map(x=>[x.title,x.state]),
      agenda:scheduleEntries([],[s]).map(a=>[a.title,a.done]),messages:tasks.map(t=>t.inputs?.[0]?.text)};
  });
}
async function fit(root){
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:width<=390?740:885});
    assert.equal(await root.evaluate(el=>[el,...el.querySelectorAll('.qo-body,.qo-tree,.qo-dialog footer,.qd-handoff-fields,.qsub-list+header')].some(e=>e.scrollWidth>e.clientWidth+2)),false,'width '+width);
  }
}
try{
  await installNoteBridge(page,{projectName,profileKind:'application'});
  await page.addInitScript(({paragraph,answers})=>{
    const at=new Date().toISOString(),key='quandeck.personal-knowledge.v1';
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[{
      id:'upgrade',title:'升级记录',body:[paragraph,'与升级无关的出差凭证，不能加入项目。'].join('\n\n'),
      createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[],
    }]}));
    document.addEventListener('DOMContentLoaded',()=>{
      window.quandeckDesktop.planNoteSubprojects=async request=>{
        if(window.simulateTimeout){
          window.simulateTimeout=false;
          throw Error("Error invoking remote method 'note-task:plan': Error: 源端 account/read 超时，受理结果未知");
        }
        const calls=JSON.parse(sessionStorage.getItem('planning-requests')||'[]');
        sessionStorage.setItem('planning-requests',JSON.stringify([...calls,request]));
        return answers[request.previous?request.previous.history.length+1:0];
      };
    });
  },{paragraph,answers});
  await page.goto(origin);await openNotes();await send(paragraph);
  assert.equal(await dialog.getByRole('button',{name:/^(派发任务|拆子项目)$/}).count(),0);
  assert.equal(await button('我来做',dialog).count(),0);
  await fit(dialog);
  await screenshot('dispatch');
  await button('生成拆分草案',dialog).click();
  await clarify.waitFor();
  assert.equal(await clarify.locator('.qo-thinking li').count(),3);
  await fit(clarify);await screenshot('questions');
  await clarify.getByLabel('补充背景').fill(background);
  assert.equal(await clarify.locator('.qo-send').count(),0);
  await page.evaluate(()=>{window.simulateTimeout=true;});
  await button('补充并继续',clarify).click();
  await clarify.getByRole('alert').getByText(/检查 Agent 连接/).or(clarify.locator('p[role=alert]').filter({hasText:'检查 Agent 连接'})).first().waitFor();
  assert.doesNotMatch(await clarify.innerText(),/note-task:plan|account\/read|受理结果未知/);
  await page.keyboard.press('Escape');
  await notice.click();
  assert.equal(await clarify.getByLabel('补充背景').inputValue(),background);
  await button('补充并继续',clarify).click();
  await review.waitFor();
  assert.equal(await review.getByLabel(/^任务名称 /).count(),6);
  await button('稍后继续',review).click();
  await notice.waitFor();
  await screenshot('notice-note');
  await button('首页').click();await notice.waitFor();
  await screenshot('notice-home');
  await notice.click();await button('AI Lab',review).click();
  await project.waitFor();await notice.waitFor();await notice.click();
  await review.getByLabel('追问或调整拆分').fill(refinement);
  await button('发送追问并更新方案',review).click();
  await button('确认创建 8 项任务',review).waitFor();
  assert.equal(await review.getByLabel('子项目名称 3').inputValue(),'三分钟演示');
  await fit(review);await screenshot('revised');
  await button('添加子项目',review).click();
  await review.getByLabel('子项目名称 4').fill('暂存');
  await button('移除子项目 暂存',review).click();
  await button('添加任务',review).click();
  await button('移除任务 1.3',review).click();
  await review.getByLabel('任务名称 1.1').fill('');
  await review.getByLabel('预期成果 1.1').fill('复核表与截图');
  await review.getByLabel('验收标准 1.1').fill('覆盖两个设备\n附上截图');
  await review.getByLabel('修订拆分目标').fill('聚焦首次体验');
  await page.reload();await button('首页').click();await notice.click();
  assert.equal(await review.getByLabel('任务名称 1.1').inputValue(),'');
  assert.equal(await review.getByLabel('修订拆分目标').inputValue(),'聚焦首次体验');
  await review.getByLabel('任务名称 1.1').fill('核对首屏体验');
  await button('负责人 1.1 · 我跟进',review).click();
  await review.getByLabel('完成条件 1.1').fill('留存人工复核结论');
  await button('保存草稿',review).click();
  await notice.waitFor();
  const before=await snapshot();
  assert.deepEqual([before.tasks,before.groups,before.drafts,before.calls,before.sessions],[0,0,1,0,0]);
  await page.reload();await button('首页').click();await notice.waitFor();await notice.click();
  assert.equal(await review.getByLabel('任务名称 1.1').inputValue(),'核对首屏体验');
  await button('升级记录',review).click();await editor.getByText(paragraph,{exact:true}).waitFor();
  await notice.click();
  await button('确认创建 8 项任务',review).click();
  await button('查看任务台账').waitFor();
  await button('查看子项目').click();await group.waitFor();
  const after=await snapshot();
  assert.deepEqual([after.drafts,after.groups,after.tasks,after.calls,after.sessions],[0,3,8,0,0]);
  assert.ok(after.messages.every(text=>text.includes('不改硬件')&&!text.includes('出差凭证')));
  assert.equal(after.board.length,8);
  const edited=after.messages.find(text=>text.includes('核对首屏体验'));
  assert.match(edited,/用户修订的目标\n聚焦首次体验/);
  assert.match(edited,/交付：复核表与截图\n验收标准：覆盖两个设备；附上截图/);
  assert.equal(after.agenda.length,8);
  const requests=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('planning-requests')));
  assert.equal(requests.length,3);
  assert.equal(requests[2].previous.history[0].answer,background);
  assert.equal(requests[2].answer,refinement);
  assert.equal(requests[0].source,paragraph);
  await button(/三分钟演示/,group).click();await current.waitFor();
  const board=page.getByRole('region',{name:'任务进展',exact:true});
  assert.equal(await board.count(),0,'one scope at a time');
  await button(/全部任务/,group).click();
  await board.waitFor();
  await button(/三分钟演示/,group).click();
  await current.waitFor();
  if(!fixture){
    const card=current.locator('.qsub-read').first();
    assert.equal(await card.locator('.qd-agent-logo img').count(),1);
    await card.click();
    const taskView=page.locator('dialog.qps-task-drawer:modal');
    await taskView.getByRole('tab',{name:'目标与验收',selected:true}).waitFor();
    assert.equal(await taskView.getByRole('tab',{name:'进展记录'}).count(),0);
    await taskView.getByText('带截图的体验记录',{exact:true}).waitFor();
    await taskView.getByText('包含测试设备和步骤',{exact:true}).first().waitFor();
    await screenshot('before-start');
    await button('关闭任务面板',taskView).click();
  }
  await button('管理',project).click();
  await button('添加任务',project).click();
  await project.getByLabel('任务名称',{exact:true}).fill('汇总截图');
  await project.getByLabel('任务负责人',{exact:true}).selectOption('codex');
  await button('添加',project).click();
  await button('编辑 汇总截图',project).click();
  await project.getByLabel('任务名称',{exact:true}).fill('整理截图');
  await button('任务负责人 · 我跟进',project).click();
  await button('保存',project).click();
  await button('归档 整理截图',project).click();
  await button('确认归档',project).click();
  await button('归档 整理截图',project).waitFor({state:'detached'});
  await button('完成管理',project).click();
  const archived=await snapshot();
  assert.deepEqual([archived.board.length,archived.agenda.length,archived.tasks],[8,8,9]);
  assert.ok(!archived.board.some(([title])=>title==='整理截图'));
  await button('多选',project).click();await button('全选',project).click();
  await button('开始所选 4',project).waitFor();await screenshot('batch');
  await current.getByRole('checkbox').nth(1).uncheck();
  await button('开始所选 3',project).waitFor();
  await button('退出多选',project).click();
  await button('全部开始 4',project).click();
  await project.getByText('已开始 4 项',{exact:true}).waitFor();
  const started=await snapshot();
  assert.equal(started.calls,2);
  assert.equal(started.sessions,2);
  assert.equal(started.states.filter(([,state])=>state==='running').length,4);
  await screenshot('started');
  if(!fixture){
    await button('管理',project).click();
    const discard=button('废止任务 · 彩排三分钟演示',current);
    await discard.click();
    const confirmation=page.getByRole('dialog',{name:'废止任务？'});
    await button('取消',confirmation).click();
    assert.equal((await snapshot()).board.length,8);
    await discard.click();
    await button('确认废止',confirmation).click();
    await discard.waitFor({state:'detached'});
    await button('完成管理',project).click();
    const dropped=await snapshot();
    assert.deepEqual([dropped.board.length,dropped.agenda.length,dropped.tasks],[8,8,9]);
    assert.equal(dropped.states.find(([title])=>title==='彩排三分钟演示')[1],'cancelled');
  }
  await page.evaluate(async()=>{
    window.noteDispatchEmit({id:'draft-finished',sequence:1,sessionId:'isolated-session',runId:'isolated-run',
      at:new Date().toISOString(),status:'done',turnCompleted:true,reply:{id:'draft-1',text:'三分钟演示的首稿已完成，请检查切换过程。'}});
    await window.noteDispatchRuntime.flushRuntime();
  });
  await button('回到笔记',current).click();
  await editor.getByText(paragraph,{exact:true}).waitFor();
  await button(/^本篇任务 · /).click();
  const summary=page.getByRole('region',{name:'本篇任务'});
  await summary.getByText(/三分钟演示的首稿已完成/).waitFor();
  await button('去验收',summary).waitFor();
  assert.equal(await summary.getByRole('article').count(),1);
  await screenshot('answer');
  assert.deepEqual(errors,[]);
  console.log('PASS',fixture?'recorded assistant':'synthetic planner','clarify, refine, save and reload, both deep links, edit and archive, batch 4, two transports, return to note');
}catch(e){
  console.error((await page.locator('body').innerText()).slice(-870),errors);
  await screenshot('failure');throw e;
}
});
