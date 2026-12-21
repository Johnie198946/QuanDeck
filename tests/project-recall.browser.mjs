/** Local projects, persisted synthetic replies, and the same scoped request used by the desktop host. */
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import * as projectMemory from '../desktop/app/note-project-research.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/project-recall';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({timezoneId:'Asia/Shanghai',locale:'zh-CN',viewport:{width:1420,height:900}});
const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
const modal=name=>page.getByRole('dialog',{name,exact:true});
const picker=modal('项目与参考资料');
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(11000);
// Reloading the uncached development module graph is separate from UI waits.
page.setDefaultNavigationTimeout(45000);
const root='展台搭建',sibling='手册印刷';
const saved=async id=>page.evaluate(async id=>{
  const {localDataSource:api}=await import('/src/data/repository.ts');
  const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
  const {previewProjectMemory,savedProjectDiscussion}=await import('/src/data/projectBriefAgentInput.ts');
  const projects=await api.listProjects(),snapshot=projects.find(p=>p.project.id===id);
  const {notes}=await readKnowledge();
  return savedProjectDiscussion(previewProjectMemory(snapshot,projects,notes),notes,undefined,
    {noteId:'fresh-conversation',query:'展台什么时候能给负责人看？'});
},id);
const open=async title=>{
  await page.reload();
  await button('帮你记').click();
  await button(title).first().click();
  await page.locator('.projectName').click();
  await picker.waitFor();
};
const confirm=async()=>{
  await button('确认',picker).click();
  await picker.waitFor({state:'hidden'});
};
try{
  await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
  await page.clock.setFixedTime(new Date('2031-04-09T09:20:00+08:00'));
  await page.goto(url);
  await button('添加日程').waitFor();
  const project=await page.evaluate(async root=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {createStudio,editStudio}=await import('/src/data/studioStore.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {createScheduleTodo,addNoteTodoProgress}=await import('/src/data/knowledgeStore.ts');
    const {projectId}=await api.createProject({name:root});
    let seq=0;
    const add=async(title,question,answer,first)=>{
      const owner=first?{project:projectId}:undefined;
      const note=await createStudio(blankNote(),title,false,true,undefined,[],undefined,{owner,refs:[]});
      const id='turn-'+(++seq),at='2031-04-08T08:0'+seq+':00.000Z';
      await editStudio(note.id,(_,s)=>s.turns.push({id,question,at,mode:'note',direct:!owner,
        memoryScope:owner?JSON.stringify([owner.project,'']):'',result:{
        mode:'note',requestId:id,noteId:note.id,revision:1,at,sourceIds:[],stats:[],raw:'私有原始回答',
        shape:{answer,title:'',area:'',document:'',assumptions:[],check:[],sources:[],places:[],profiles:[],
          start:'',days:[],legs:[],flights:[],tables:[]}}}));
    };
    await add('场地约束','通道必须留出三米','可以使用折叠展架',true);
    await add('印前准备','封面只使用两种颜色','建议先校对色样',false);
    await add('布展交流','展示区需要预留轮椅通道','可把灯箱放在北面',false);
    const appointment=await createScheduleTodo('展台交接','2031-04-09','10:00','Asia/Shanghai','one',0,{association:{projectId}});
    await addNoteTodoProgress(appointment.noteId,appointment.todoId,'initial','展架准备完毕，等负责人确认时间');
    return projectId;
  },root);
  const unbound=await saved(project);
  assert.doesNotMatch(JSON.stringify(unbound),/封面只使用|预留轮椅通道/);
  await open('印前准备');
  await button('新建项目或子项目',picker).click();
  await picker.getByLabel('新项目名称').fill(sibling);
  await button('创建并选中',picker).click();
  await picker.locator('.tree').getByRole('button',{name:sibling,exact:true,pressed:true}).waitFor();
  await picker.getByText(/从 1 轮问答中提取你的要求/).waitFor();
  await page.setViewportSize({width:360,height:800});
  assert.equal(await picker.evaluate(el=>el.scrollWidth>el.clientWidth),false);
  await picker.screenshot({path:join(out,'conversation-binding-360.png'),animations:'disabled'});
  await page.setViewportSize({width:1420,height:900});
  await confirm();
  const other=await page.evaluate(async sibling=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    return (await api.listProjects()).find(p=>p.project.name===sibling).project.id;
  },sibling);
  await open('布展交流');
  await button(root,picker).click();
  await picker.getByText(/从 1 轮问答中提取你的要求/).waitFor();
  await confirm();
  await open('布展交流');
  await button(sibling,picker).click();
  await picker.getByText(/原项目的对话不会转入/).waitFor();
  assert.doesNotMatch(await picker.innerText(),/从 1 轮问答中/);
  await button('个人笔记',picker).click();
  await picker.getByText(/不再引用本次会话摘要/).waitFor();
  await button(root,picker).click();
  await confirm();
  await page.reload();
  await button('写项目进展',page.getByRole('region',{name:'日程',exact:true})).click();
  await button('项目记忆',modal('项目进展')).click();
  const memory=modal('项目记忆');
  await button('协作黑板',memory).click();
  await memory.getByLabel('切换记忆项目').selectOption(project);
  await memory.getByText(/展架准备完毕/).waitFor();
  assert.match(JSON.stringify(unbound),/通道必须留出三米/);
  const old=await saved(project),created=await saved(other);
  for(const [id,result] of [[project,old],[other,created]]){
    const packet=projectMemory.studioMemoryPacket(result,{project:id},'fresh-conversation');
    assert.doesNotMatch(packet,/私有原始回答/);
    if(id===project){
      assert.match(packet,/通道必须留出三米/);
      assert.equal(packet.split('预留轮椅通道').length,2);
      assert.match(packet,/展架准备完毕/);
      assert.doesNotMatch(packet,/封面只使用/);
    }else{
      assert.match(packet,/封面只使用/);
      assert.doesNotMatch(packet,/通道必须留出|预留轮椅|展架准备/);
    }
  }
  await memory.getByText(/展示区需要预留轮椅通道/).first().waitFor();
  assert.doesNotMatch(await memory.innerText(),/封面只使用|私有原始回答/);
  await page.screenshot({path:join(out,'project-merged-board.png'),animations:'disabled'});
  await memory.getByLabel('切换记忆项目').selectOption(other);
  await memory.getByText(/封面只使用/).first().waitFor();
  assert.doesNotMatch(await memory.innerText(),/展架准备完毕|预留轮椅通道/);
  await page.reload();
  await button('添加日程').waitFor();
  const archive=async mode=>page.evaluate(async({project,mode})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const result=mode==='archive'?await api.archiveProject(project):await api.restoreProject(project);
    if(!result.ok)throw Error(result.message);
    return (await api.listProjects()).some(p=>p.project.id===project&&!p.project.deletedAt);
  },{project,mode});
  assert.equal(await archive('archive'),false);
  await page.reload();
  assert.doesNotMatch(JSON.stringify(await saved(other)),/展架准备完毕|预留轮椅通道/);
  assert.equal(await archive('restore'),true);
  await page.reload();
  const restored=projectMemory.studioMemoryPacket(await saved(project),{project},'restored');
  assert.equal(restored.split('预留轮椅通道').length,2);
  assert.match(restored,/展架准备完毕/);
  assert.doesNotMatch(restored,/封面只使用/);
  const home=page.locator('.qds-start.compact');
  const input=home.getByLabel('写下想法',{exact:true});
  const before=await page.evaluate(()=>localStorage.getItem('quandeck.projects.v1'));
  for(const [command,label,form] of [
    ['新建项目「展位规划」，目标是方便通行','新建项目','开始一个新项目'],
    ['在「展台搭建」新建任务「核对展位尺寸」','新建任务','新建任务'],
  ]){
    await page.reload();
    await input.fill(command);
    await button(label,home).waitFor();
    assert.equal(await home.locator('.qds-capture-switch option').count(),6);
    await input.press('Enter');
    const dialog=modal(form);
    await dialog.waitFor();
    assert.equal(await modal('安排工作').count(),0);
    if(label==='新建项目'){
      assert.equal(await dialog.locator('#qd-project-name').inputValue(),'展位规划');
      assert.equal(await dialog.locator('#qd-project-description').inputValue(),'方便通行');
    }else{
      await button('下一步',dialog).click();
      assert.equal(await dialog.getByLabel('任务名称').inputValue(),'核对展位尺寸');
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>localStorage.getItem('quandeck.projects.v1')),before);
  }
  assert.deepEqual(errors,[]);
  console.log('Project-first and late binding through create/link, idempotency, scoped ordinary recall, board switch, archive, restore and reload passed');
}finally{await browser.close()}
