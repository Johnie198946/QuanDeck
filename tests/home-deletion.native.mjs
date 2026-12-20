import assert from 'node:assert/strict';
import { mkdtemp, realpath, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
const { _electron } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const profile = await mkdtemp(join(await realpath(tmpdir()), 'qd-home-deletion-'));
const output = process.env.QUANDECK_UI_OUTPUT;
const errors = [];
const executablePath = process.env.QUANDECK_TEST_APP;
assert(executablePath);
let ids;
for (const restart of [false,true]) {
  const app = await _electron.launch({executablePath, env:{...process.env,QUANDECK_TEST_DATA:profile}, timeout:30000});
  let page;
  try {
    assert.equal(await app.evaluate(({app}) => app.getPath('userData')), profile);
    // Keep synthetic reminders inside this isolated test process.
    await app.evaluate(({Notification}) => {
      Notification.isSupported = () => true;
      Notification.prototype.show = () => {};
    });
    page = await app.firstWindow({timeout:20000});
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.waitForURL('quandeck://app/**');
    await page.locator('.qh-project-notes').waitFor();
    // Keep these isolated profiles off the user's desktop and prevent a real
    // pointer from interrupting a synthetic long press on a visible window.
    await app.evaluate(({BrowserWindow}) => {
      for (const target of BrowserWindow.getAllWindows()) {
        target.webContents.setBackgroundThrottling(false);
        target.setIgnoreMouseEvents(true);
        target.hide();
      }
    });
    const name = label => page.getByRole('button',{name:label,exact:true});
    const action = page.locator('[data-slot="delete-button"]');
    const command = (key,...args) => page.evaluate(([key,args])=>window.quandeckDesktop.command(key,args),[key,args]);
    const knowledge = () => page.evaluate(async()=>JSON.parse(await window.quandeckDesktop.readKnowledge()));
    const begin = async (card,verb) => {
      await card.hover({trial:true});
      await card.scrollIntoViewIfNeeded();
      const {x,y,width,height} = await card.boundingBox();
      await page.mouse.move(x+width/2,y+height/2);
      await page.mouse.down();
      try { await name(verb).waitFor({timeout:3000}); }
      finally { await page.mouse.up(); }
      await name(verb).click();
      await name('确认删除').waitFor();
    };
    const confirm = async () => {
      await name('确认删除').click();
      await page.locator('[data-slot="delete-button"][data-status="deleted"]').waitFor();
      await action.waitFor({state:'detached'});
    };
    const checkSearch = async (kept,missing) => {
      await page.mouse.click(68,490);
      await page.keyboard.press('Control+k');
      const field = page.locator('input[aria-label="搜索项目、笔记、任务或成果"]');
      for (const text of [...kept,...missing]) {
        await field.fill(text);
        await field.press('Enter');
        if (kept.includes(text)) await page.locator('.qd-knowledge-hit').filter({hasText:text}).first().waitFor();
        else await page.locator('.qd-knowledge-hits .qd-knowledge-empty').waitFor();
      }
      await page.locator('[data-activity-control="nav.home"]').click();
      await page.locator('.qh-project-notes').waitFor();
    };
    const project = name('打开成果笔记：春季画展');
    const keep = name('打开成果笔记：保留项目');
    if (!restart) {
      assert.equal((await command('listProjects')).length,0);
      const a = (await command('createProject',{name:'春季画展'})).projectId;
      const b = (await command('createProject',{name:'保留项目'})).projectId;
      assert(a && b && a!==b);
      const at = new Date().toISOString();
      const data = ['校对预算','保留日程','预约展柜','临时日程'];
      const day = (await command('load')).date;
      const dayNote = 'schedule-note-'+day+'-native';
      const appointments = ['荔枝木样本验收','玻璃展区预约'];
      await page.evaluate(async ids => {
        const key='quandeck.preferences.v1';
        const value=JSON.stringify({pinnedOutcomes:ids});
        await window.quandeckDesktop.savePreference(key,value);
        localStorage.setItem(key,value);
        window.dispatchEvent(new Event('quandeck:preferences'));
      },[a,b]);
      await page.evaluate(async({at,data,day,dayNote,appointments})=>{
        const host=window.quandeckDesktop,raw=await host.readKnowledge(),library=raw?JSON.parse(raw):{schema:1,notes:[],decisions:[]};
        library.notes.push({id:'source',title:'会前记录',body:data.join('\n'),revision:1,history:[],createdAt:at,updatedAt:at,attachments:[],expansions:[],
          todos:data.map((text,lineIndex)=>({id:'todo'+lineIndex, text,lineIndex,dueAt:at,createdAt:at}))});
        library.notes.push({id:dayNote,title:'日程待办 · '+day,body:appointments.join('\n\n'),revision:1,history:[],createdAt:at,updatedAt:at,attachments:[],expansions:[],
          todos:appointments.map((text,i)=>({id:'appointment'+i,text,scheduleLine:text,lineIndex:i*2,dueAt:at,createdAt:at}))});
        if (!await host.compareKnowledge(raw,JSON.stringify(library))) throw Error('Concurrent change');
      },{at,data,day,dayNote,appointments});
      const linked=await command('createTaskWithAttachments',appointments[1],[],a,{
        key:'note-'+createHash('sha256').update(JSON.stringify([dayNote,2,appointments[1]])).digest('hex'),
        title:'日程待办 · '+day,sourceDueAt:at,noteSource:{noteId:dayNote,todoId:'appointment1',lineIndex:2}});
      assert(linked.ok,linked.message);
      for (const lineIndex of [0,2]) {
        const key='note-'+createHash('sha256').update(JSON.stringify(['source',lineIndex,data[lineIndex]])).digest('hex');
        const result = await command('createTaskWithAttachments',data[lineIndex],[],a,{key,title:'会前记录',sourceDueAt:at,
          noteSource:{noteId:'source',todoId:'todo'+lineIndex,lineIndex}});
        assert(result.ok,result.message);
      }
      const saved = await command('createTaskWithAttachments','保留任务',[],b);
      assert(saved.ok,saved.message);
      ids={a,b,dayNote,appointments};
      await checkSearch(['春季画展',...appointments],[]);
      await begin(name('查看日程 '+appointments[0]),'删除日程 '+appointments[0]);
      await confirm();
      const daily = (await knowledge()).notes.find(n=>n.id===dayNote);
      assert.equal(daily.body,appointments[1]);
      assert.equal(daily.todos[0].lineIndex,0);
      await checkSearch([appointments[1]],[appointments[0]]);
      await begin(name('查看日程 临时日程'),'删除日程 临时日程');
      await confirm();
      await name('查看日程 临时日程').waitFor({state:'hidden'});
      await name('查看日程 校对预算').waitFor();
      await begin(name('查看任务 校对预算'),'删除任务 校对预算');
      await confirm();
      await name('查看日程 校对预算').waitFor({state:'hidden'});
      assert.deepEqual((await knowledge()).notes.find(n=>n.id==='source').todos.map(t=>t.id),['todo1','todo2']);
      await begin(project,'删除项目 春季画展');
      await page.locator('.qh-delete-tip').filter({hasText:'无法撤销'}).waitFor();
      await page.waitForTimeout(620);
      if (output) {
        await mkdir(output,{recursive:true});
        await page.screenshot({path:join(output,'native-project.png')});
      }
      await name('取消删除').click();
      await action.waitFor({state:'detached'});
      assert.equal((await command('listProjects')).length,2);
      assert((await command('switchProject',a)).ok,'erase the current project and open the retained one');
      await begin(project,'删除项目 春季画展');
      await page.locator('.qh-delete-tip').filter({hasText:'无法撤销'}).waitFor();
      // Another operation invalidates the preview. Never show a success tick for rejection.
      await page.evaluate(id=>window.quandeckDesktop.previewProjectDeletion(id),b);
      await name('确认删除').click();
      await page.locator('.qh-delete-tip[role=alert]').filter({hasText:'失效'}).waitFor();
      assert.equal((await command('listProjects')).length,2);
      assert.equal(await action.getAttribute('data-status'),'idle');
      await name('删除项目 春季画展').click();
      await confirm();
    }
    await keep.waitFor();
    await name('查看任务 保留任务').waitFor();
    await name('查看日程 保留日程').waitFor();
    assert.equal(await project.count(),0);
    assert.equal(await name('查看任务 预约展柜').count(),0);
    assert.equal(await name('查看日程 预约展柜').count(),0);
    assert.deepEqual((await command('listProjects')).map(s=>s.project.id), [ids.b]);
    assert.deepEqual(await command('listArchivedProjects'), []);
    const library = await knowledge();
    assert(!library.notes.some(n=>n.id===ids.dayNote));
    assert(library.deletedNoteIds.includes(ids.dayNote));
    assert.equal((await command('load')).project.id,ids.b);
    const source=library.notes.find(n=>n.id==='source');
    assert.deepEqual(source.todos.map(t=>t.id),['todo1']);
    assert.equal(source.body,'校对预算\n保留日程\n预约展柜\n临时日程');
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.preferences.v1')).pinnedOutcomes),[ids.b]);
    const db = new DatabaseSync(join(profile,'workspace','workspace.sqlite'),{readOnly:true});
    try {
      const row=db.prepare('SELECT value FROM documents WHERE key=?').get('quandeck.agenda-reminders.v1');
      assert.deepEqual(Object.keys(JSON.parse(row.value)),['note:source:todo1'],'only the retained reminder may fire');
    } finally {db.close();}
    await checkSearch(['保留项目','保留任务'],['春季画展',...ids.appointments]);
    await name('日程日历').click();
    const calendar = page.locator('dialog.qtimeboard');
    await calendar.getByText('保留日程',{exact:true}).first().waitFor();
    assert.doesNotMatch(await calendar.innerText(),/春季画展|预约展柜|玻璃展区预约|荔枝木样本验收|临时日程|校对预算/);
    await name('关闭日历').click();
    await name('展开任务管理').click();
    await name('查看任务 保留任务').waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(),/春季画展|预约展柜|玻璃展区预约|荔枝木样本验收|临时日程|校对预算/);
    await name('收起任务管理').click();
    await name('全部项目').click();
    await name('打开项目：保留项目').waitFor();
    assert.equal(await name('打开项目：春季画展').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Native home deletion',await app.evaluate(({app})=>app.getVersion()),restart?'restart passed':'scope, cancellation, invalid confirmation, retry and permanent deletion passed');
  } catch (e) {
    if (output && page && !page.isClosed()) await page.screenshot({path:join(output,'native-failure.png')}).catch(()=>{});
    console.log(errors,await page?.locator('body').innerText().then(t=>t.slice(-500)).catch(()=>null));
    throw e;
  } finally { await app.close(); }
}
