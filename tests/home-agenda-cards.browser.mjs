import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome', headless:true});
const output = process.env.QUANDECK_UI_OUTPUT;
const noteTitle = '整理资料索引';
const taskTitle = '核对参观预约及开放时间';
const question = '哪一项需要预约？';
const longUpdate = '已逐项核对参观说明，开放日、费用和预约入口已标注在清单中。'.repeat(12);
try {
  const page = await browser.newPage({viewport:{width:1320,height:900},timezoneId:'Asia/Shanghai',locale:'zh-CN'});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-04T09:10:00+08:00'));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const agenda = page.getByRole('region',{name:'日程',exact:true});
  await agenda.waitFor();
  await page.evaluate(async ({noteTitle,taskTitle,question,longUpdate})=>{
    const {localDataSource:api} = await import('/src/data/repository.ts');
    const {noteTaskKey} = await import('/src/data/noteTaskSource.ts');
    const {createScheduleTodo,readKnowledge} = await import('/src/data/knowledgeStore.ts');
    const now = new Date().toISOString();
    const {projectId} = await api.createProject({name:'参观清单',timeZone:'Asia/Shanghai'});
    await createScheduleTodo(noteTitle,'2026-12-04','14:00','Asia/Shanghai');
    const library = await readKnowledge();
    const note = library.notes[0];
    note.expansions = [{id:'advance-booking',at:now,askedAt:now,selection:{quote:noteTitle,offset:0,before:'',after:''},
      question,answer:'展览厅需要预约。',sourceIds:[],discussionProjectId:projectId}];
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify(library));
    const result = await api.createTaskWithAttachments(taskTitle,[],projectId,{
      key:noteTaskKey(note.id,0,taskTitle),title:taskTitle,noteSource:{noteId:note.id,lineIndex:0},
      schedule:{date:'2026-12-04',start:'09:00'}
    });
    if (!result.ok) throw Error(result.message);
    await api.setTaskOwner(result.taskId,'agent');
    api.mutateRuntimeProject(projectId,snapshot=>{
      const task = snapshot.tasks[result.taskId];
      task.completion = {at:now};
      const record = snapshot.collaboration.tasks[task.id];
      record.status = 'done';
      record.legacyCompletion = true;
      snapshot.plans.find(plan=>plan.id===task.schedulePlanId).progress = [{id:'only-progress',at:now,text:longUpdate}];
    });
  },{noteTitle,taskTitle,question,longUpdate});
  await page.reload();
  const entry = title => agenda.getByRole('button',{name:'查看日程 '+title,exact:true});
  const task = entry(taskTitle), personal = entry(noteTitle);
  const answer = agenda.getByRole('button',{name:'查看提问 '+question,exact:true});
  const detail = page.locator('dialog:modal').last();
  const close = async () => {
    await detail.getByRole('button',{name:'关闭详情'}).click();
    await detail.waitFor({state:'hidden'});
  };
  await task.getByText('已记录完成',{exact:true}).waitFor();
  await answer.getByText('已回答',{exact:true}).waitFor();
  for (const item of [task,answer])
    assert.equal(await item.locator('..').getByRole('checkbox').count(),0,'Recorded outcomes and questions cannot be toggled');
  assert.equal(await personal.getByRole('checkbox').count(),0);
  const fills = await Promise.all([task.getByText('已记录完成',{exact:true}), answer.getByText('已回答',{exact:true})]
    .map(locator=>locator.evaluate(el=>getComputedStyle(el).backgroundColor)));
  assert(!fills.includes('rgba(0, 0, 0, 0)'));
  assert.equal(new Set(fills).size,2);
  if (output) await mkdir(output,{recursive:true});
  const widths = [2560,1320,760,390];
  for (const width of widths) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    for (const item of [task,answer,personal]) {
      assert(await item.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'row overflows at '+width);
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflows at '+width);
    const rows = agenda.getByRole('list',{name:'日程事项',exact:true}).getByRole('listitem');
    assert.equal(await rows.count(),3);
    // Measure all rows in one frame after the viewport change.
    const boxes = await rows.evaluateAll(list=>list.map(item=>{
      const {y,height}=item.getBoundingClientRect();
      return {y,height};
    }));
    assert.equal(boxes.length,3);
    assert(boxes.every((box,i)=>box.height>0 && (i===0 || box.y >= boxes[i-1].y + boxes[i-1].height-1)),
      'all items form one list at '+width+' '+JSON.stringify(boxes));
    if(output) await agenda.screenshot({path:path.join(output,'agenda-'+width+'.png')});
  }
  await task.press('Enter');
  await detail.getByText('本次进展',{exact:true}).waitFor();
  await detail.getByRole('list',{name:'进展记录'}).getByText(longUpdate,{exact:true}).waitFor();
  const history = detail.getByRole('button',{name:'全部 1 条'});
  await history.press('Enter');
  const full = detail.getByRole('list',{name:'进展记录'}).getByText(longUpdate,{exact:true});
  assert(await full.evaluate(el=>el.clientHeight>=el.scrollHeight-1));
  await history.press('Enter');
  await close();
  await personal.press('Enter');
  const checkbox = detail.getByRole('checkbox',{name:'完成「'+noteTitle+'」'});
  await checkbox.press('Space');
  const result = page.getByRole('dialog',{name:'记录结果'});
  await result.getByLabel('结果说明').fill('索引已核对。');
  await result.getByRole('button',{name:'保存并完成日程'}).click();
  await result.waitFor({state:'hidden'});
  const reopen = detail.getByRole('checkbox',{name:'重新打开「'+noteTitle+'」'});
  await reopen.waitFor();
  assert(await reopen.isChecked());
  await reopen.press('Space');
  await checkbox.waitFor();
  assert.equal(await checkbox.isChecked(),false);
  await close();
  await answer.click();
  const source = detail.locator('details').filter({has:page.locator('summary').filter({hasText:'来自'})});
  const summary = source.locator('summary');
  const target = source.getByText(noteTitle,{exact:true});
  await detail.getByText('展览厅需要预约。',{exact:true}).waitFor();
  assert.equal(await target.isVisible(),false);
  await summary.press('Enter');
  await target.waitFor();
  for(const width of [1320,390]) {
    await page.setViewportSize({width,height:900});
    assert(await detail.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'detail overflows at '+width);
    assert.equal(await page.locator('dialog:modal').count(),1,'source stays within the original dialog');
  }
  await summary.press('Enter');
  assert.equal(await target.isVisible(),false);
  await page.keyboard.press('Escape');
  await detail.waitFor({state:'hidden'});
  assert(await answer.evaluate(el=>el===document.activeElement),'closing detail restores the agenda entry');
  assert.equal(await page.getByRole('textbox',{name:'笔记正文'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS agenda status colors, progress history, completion/reopen, in-place question/source, focus restoration and single-column geometry at '+widths.join('/')+' px.');
} finally {await browser.close();}
