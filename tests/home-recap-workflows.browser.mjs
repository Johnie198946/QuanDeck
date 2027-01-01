import {installNoteBridge} from './note-dispatch-fixture.mjs';
import assert from 'node:assert/strict';
import {dailyFacts} from '../desktop/app/activity-review.mjs';
const replies={
  "idea": {
    "question": "松风行程住宿总预算 660 元，两晚每晚 290 元，还剩多少？",
    "answer": "还剩80元。"
  },
  "question": {
    "question": "松风行程有 3 人，每人接驳票 42 元，总共要准备多少？",
    "answer": "总共要准备 126 元。"
  },
  "dispatch": {
    "question": "请对星舟客户端的回归数据给出简短的排查结论，共 12 项，已通过 9 项，已知 2 项是缓存问题，其余原因待查。",
    "answer": "星舟客户端回归共 12 项，已通过 9 项，2 项为已知缓存问题，剩余 1 项原因待查。"
  }
};
import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
await withBrowser(async newPage=>{
const page=await newPage({timezoneId:'Asia/Shanghai',locale:'zh-CN',viewport:{width:1512,height:980}});
page.setDefaultTimeout(10000);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
const nav=name=>page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true});
const button=(name,inEl=page)=>inEl.getByRole('button',{name,exact:true});
const dialog=name=>page.getByRole('dialog',{name,exact:true});
const editor=page.getByRole('textbox',{name:'笔记正文'});
const at=time=>page.clock.setFixedTime(new Date('2027-03-10T'+time+':00+08:00'));
const projectName='星舟客户端开发';
// Drive the actual editor, schedule, task command bridge and persistence.
// Only Agent transport is stubbed, with responses to synthetic prompts.
async function readFacts(day='2027-03-10'){
 const {library,projects,supplement}=await page.evaluate(async date=>{
  const {dailyRecapEvidence}=await import('/src/data/projections/dailyRecapEvidence.ts');
  const {reportNoteEdits}=await import('/src/data/knowledgeNotes.ts');
  const library=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
  const projects=await window.noteDispatchStore.listProjects();
  const supplement=dailyRecapEvidence(date,'Asia/Shanghai',library,projects);
  library.notes=library.notes.map(note=>({...note,reportEdits:reportNoteEdits(note)}));
  return {library,projects,supplement};
 },day);
 return dailyFacts(day,library,projects,[],ms=>new Date(ms+8*3600000).toISOString().slice(0,10),supplement,note=>note.reportEdits);
}
const backToNotes=page.locator('.qds-header > button:first-child,.qd-writing .top > .crumb');
async function reopenNote(title){
 await backToNotes.click();
 const note=page.getByRole('button',{name:new RegExp(title)}).first();
 const library=button('笔记库',page.locator('.qr-ink-main'));
 await note.or(library).first().waitFor();
 if(!await note.isVisible())await library.click();
 await note.click();
 await editor.waitFor();
}
async function writeNote(title,body){
 if(await backToNotes.isVisible()) await backToNotes.click();
 const library=button('笔记库',page.locator('.qr-ink-main'));
 const blank=button('新建空白笔记');
 await library.or(blank).or(button('新建笔记')).first().waitFor();
 if(await library.isVisible())await library.click();
 await blank.or(button('新建笔记')).first().waitFor();
 await (await blank.isVisible()?blank:button('新建笔记')).click();
 await page.getByRole('textbox',{name:'笔记标题'}).fill(title);
 await editor.focus();
 for(const [i,line] of body.split('\n').entries()){
  if(i)await page.keyboard.press('Enter');
  await page.keyboard.insertText(line);
 }
 await reopenNote(title);
 await page.waitForFunction(t=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.some(n=>n.title===t.title&&n.body.includes(t.line)),{title,line:body.split('\n').at(-1)});

}
async function select(quote){
 await editor.evaluate((el,text)=>{
  el.focus();
  const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  for(let n=w.nextNode();n;n=w.nextNode()){
    const i=n.data.indexOf(text);if(i<0)continue;
    const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+text.length);
    getSelection().removeAllRanges();getSelection().addRange(r);return;
  }throw Error('missing '+text);
 },quote);
}
async function result(type){
 await page.waitForFunction(text=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.some(n=>n.expansions?.some(e=>e.answer===text)),replies[type].answer);
}
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await at('08:10');
 await installNoteBridge(page,{projectName});
 await page.goto(origin,{timeout:60000});
 const schedule=page.getByRole('region',{name:'日程',exact:true});
 await schedule.waitFor();
 await page.evaluate(replies=>{
  window.quandeckDesktop.expandKnowledge=async i=>{
    const pick=i.question.includes('接驳')||i.selection?.quote?.includes('接驳')?replies.question:replies.idea;
    return {answer:pick.answer,sourceIds:[]};
  };
 },replies);
 const todo='青桐馆工程消防联调', progress='已复测 8 台风机，2 台待换线。';
 await button('添加日程',schedule).click();
 const composer=dialog('新建待办');
 await composer.getByLabel('待办内容').fill(todo);
 await button('创建待办',composer).click();
 await at('08:57');
 await button('查看日程 '+todo,schedule).click();
 const record=dialog(todo);
 await button('写进展',record).click();
 await record.getByRole('textbox').fill(progress);
 await button('保存进展',record).click();
 await record.getByText(progress,{exact:true}).waitFor();
 await button('关闭详情',record).click();
 await at('09:07');
 await nav('帮你记').click();
 const nonce=Math.random().toString(36).slice(2,9);
 await writeNote('TokenOps 材料更新','新版日用量说明已改成按团队汇总，费用截图待替换。校验码 '+nonce);
 await at('10:05');
 await writeNote('松风行程',replies.idea.question+'\n'+replies.question.question);
 await at('10:14');
 await select(replies.question.question);
 await button('就这段提问').click();
 await page.getByRole('textbox',{name:'补充问题'}).fill('请核算接驳费。');
 await button('发送问题').click();
 await result('question');
 await page.getByText(replies.question.answer,{exact:true}).first().waitFor();
 await page.keyboard.press('Escape');
 await reopenNote('松风行程');
 await at('10:39');
 await select(replies.idea.question);
 await page.click('[aria-label="选段添加组件"]');
 await page.click(':popover-open .qnb-menu button:first-child');
 await page.click('[data-qd-block] [aria-label="发送问题"]');
 await result('idea');
 await page.keyboard.press('Escape');
 await at('11:01');
 await writeNote('星舟客户端开发',replies.dispatch.question);
 await select(replies.dispatch.question);
 await button('发送选段到项目').click();
 await button('发送任务',dialog('发送到项目')).click();
 await page.locator('.qd-note-send-receipt').first().waitFor();
 await at('11:07');
 await page.evaluate(async text=>{
  window.noteDispatchEmit({id:'source-final',sequence:1,sessionId:'isolated-session',runId:'isolated-run',at:new Date().toISOString(),status:'done',turnCompleted:true,reply:{id:'source-result',text}});
  await window.noteDispatchRuntime.flushRuntime();
 },replies.dispatch.answer);
 await at('13:28');
 await nav('帮你管').click();
 await button('打开项目：'+projectName).click();
 const target=page.getByRole('main',{name:'项目空间'});
 await target.getByRole('button',{name:'资料收藏',exact:true}).click();
 await page.getByLabel('添加资料',{exact:true}).click();
 await button('文本').click();
 const add=dialog('添加文本');
 await add.getByLabel('资料标题').fill('星舟问题定位手册');
 await add.getByLabel('内容',{exact:true}).fill('对比缓存开启和关闭时的首屏时延。仅使用这组虚构的两次复测数据，单位毫秒。开启时分别为 310 和 330，关闭时分别为 510 和 530。列出两种平均值和差值，不需调用工具、联网或操作文件。');
 await button('保存资料',add).click();
 await add.waitFor({state:'hidden'});
 await target.getByText('星舟问题定位手册',{exact:true}).first().waitFor();
 await at('13:34');
 await target.getByRole('button',{name:/星舟问题定位手册/}).first().click();
 const create=dialog('新建任务');
 const use=button('用此资料建任务',target);
 await use.click();
 await create.waitFor();
 await button('关闭',create).click();
 assert.equal(await page.evaluate(async()=>Object.keys((await window.noteDispatchStore.listProjects())[0].tasks).length),1);
 await use.click();
 assert.match(await create.getByLabel('任务背景').inputValue(),/星舟问题定位手册.*\n对比缓存开启/);
 await create.getByLabel('任务名称').fill('复测星舟首屏');
 await create.getByLabel('输出物').fill('首屏时延对照表');
 await button('创建任务',create).click();
 await create.waitFor({state:'hidden'});
 const opened=dialog('复测星舟首屏');
 await opened.getByRole('region',{name:'任务目标'}).getByText(/对比缓存开启/).waitFor();
 assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1);
 await button('关闭任务面板',opened).click();
 await target.getByRole('article',{name:'资料阅读'}).getByRole('heading',{name:'星舟问题定位手册'}).waitFor();
 await target.locator('.qcr-insights summary').click();
 await target.locator('.qmi-usage').getByText('复测星舟首屏').first().waitFor();
 await at('13:40');
 await target.locator('.qmi-usage').getByText('复测星舟首屏').first().click();
 const cited=dialog('复测星舟首屏');
 await cited.getByRole('region',{name:'任务目标'}).getByText(/对比缓存开启/).waitFor();
 await button('启动任务',cited).click();

 await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
 const dispatched=await page.evaluate(()=>window.noteDispatchCalls.at(-1));
 assert.match(dispatched.prompt,/310.*330.*510.*530/s);
 assert.match(dispatched.prompt,/首屏时延对照表/);
 console.log('collection task prompt includes the data and deliverable');
 await at('13:42');
 await page.evaluate(async()=>{
  const emit=(sequence,event)=>window.noteDispatchEmit({
   id:'file-'+sequence,sequence,sessionId:'isolated-session-1',runId:'isolated-run-1',at:new Date().toISOString(),...event});
  emit(1,{status:'running'});
  emit(2,{status:'done',turnCompleted:true,reply:{id:'file-result',text:'首屏时延均值开启缓存为320毫秒，关闭时为520毫秒，差值200毫秒。'}});
  await window.noteDispatchRuntime.flushRuntime();
 });
 await button('关闭任务面板',cited).click();
 await at('14:30');
 await page.evaluate(async()=>{
  const {beginChatTurn,saveReplyCollection}=await import('/ui/workbench/projectChatStore.ts');
  const projectId=(await window.noteDispatchStore.listProjects())[0].project.id;
  await beginChatTurn(projectId,{id:'case',question:'星舟如何复测？',attempt:'a',at:'2027-03-09T02:00:00.000Z',status:'answered',reply:{text:'先清理缓存再检查首屏。'}});
  await saveReplyCollection(projectId,'case',true,'星舟复测要点');
 });
 // The read path must see persisted values after leaving the editor.
 const facts=await readFacts();
 const by=prefix=>facts.filter(f=>f.ref.startsWith(prefix+':'));
 assert.equal(facts.length,17);
 assert.equal(by('note').filter(f=>f.title==='松风行程').length,2);
 assert.deepEqual(facts.filter(f=>f.module==='home').map(f=>[f.title,f.detail]),[[todo,'新建待办，内容为计划'],[todo,progress]]);
 assert.equal(facts.filter(f=>f.title===todo).length,2);
 assert.ok(by('note').some(f=>f.title==='TokenOps 材料更新'&&f.detail.includes(nonce)));
 assert.equal(by('note-answer').length,2);
 for(const [type,label] of [['idea','想法提问'],['question','选段提问']]){
  const answer=by('note-answer').find(f=>f.detail.startsWith(label));
  assert.ok(answer?.detail.includes(replies[type].answer));
  assert.ok(answer.detail.includes(replies[type].question));
 }
 assert.doesNotMatch(JSON.stringify(facts),/quandeck-idea:|isolated-session|isolated-run/);
 assert.equal(by('submission').length,2);
 assert.match(by('submission')[1].detail,/待验收.*200毫秒/);
 assert.ok(by('submission')[0].detail.includes('待验收'));
 assert.ok(by('submission')[0].detail.includes(replies.dispatch.answer));
 const text=by('note-record').find(f=>f.title==='星舟问题定位手册');
 const linked=by('task').find(f=>f.title==='复测星舟首屏');
 assert.ok(text?.detail.includes('对比缓存开启')&&linked?.detail.includes('对比缓存开启'));
 assert.ok(text.projectId&&linked.projectId===text.projectId&&linked.projectName===projectName);
 const saved=facts.filter(f=>f.ref.endsWith(':saved:case'));
 assert.equal(saved.length,1);
 assert.equal(saved[0].at,'2027-03-10T06:30:00.000Z');
 assert.equal(by('project-chat').length,0);
 assert.equal((await readFacts('2027-03-09')).filter(f=>f.ref.startsWith('project-chat:')).length,1);
 await at('14:41');
 const save=flag=>page.evaluate(async collected=>{
  const {saveReplyCollection}=await import('/ui/workbench/projectChatStore.ts');
  const projectId=(await window.noteDispatchStore.listProjects())[0].project.id;
  await saveReplyCollection(projectId,'case',collected,'改了收藏名称');
 },flag);
 await save(true);
 assert.equal((await readFacts()).find(f=>f.ref.endsWith(':saved:case')).at,saved[0].at);
 await save(false);
 assert.equal((await readFacts()).some(f=>f.ref.endsWith(':saved:case')),false);
 await save(true);
 assert.equal((await readFacts()).find(f=>f.ref.endsWith(':saved:case')).at,'2027-03-10T06:41:00.000Z');
 assert.deepEqual(await readFacts('2027-03-11'),[]);
 assert.deepEqual(errors,[]);
 console.log('PASS homepage, writing, selected question, idea, dispatch, save, create and cite',facts.length);
});
