import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const folder=process.env.QUANDECK_UI_OUTPUT;
const day='2026-12-28', end='原文最后一行 R71';
const original=['合成调研记录 <一> & 开始',...Array.from({length:21},(_,i)=>(i+1)+' 号展厅 · 逐项确认指示标识、无障碍通道和课桌布置。'),end].join('\n');
if (folder) await mkdir(folder,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:920},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(30000);
  await page.clock.setFixedTime(new Date('2026-12-29T12:00:00+08:00'));
  await seedNoteAgentSession(page,{received:true,activityReview:{days:{},reports:{},usage:{},retryReason:''}});
  await page.addInitScript(({day,original})=>{
    const key='quandeck.personal-knowledge.v1', data=JSON.parse(localStorage.getItem(key));
    const at=t=>day+'T'+t+':00+08:00';
    const note=(id,title,body,when)=>({id,title,body,revision:1,createdAt:when,updatedAt:when,attachments:[],history:[],expansions:[]});
    const schedule=(id,title,progress,extra={})=>{
      const createdAt=at('08:30');
      return {...note('schedule-note-'+day+'-'+id,title,title,createdAt),todos:[{id,lineIndex:0,text:title,scheduleLine:title,
        dueAt:at('16:00'),createdAt,progress,...extra}]};
    };
    const big='分段记录 B55\n'+'检查材料。'.repeat(450)+'笔记末行 B56';
    data.notes.push({...note('big','多次保存的长笔记',big,at('13:13')),revision:3,updatedAt:at('14:00'),changes:[
        {field:'正文',at:at('13:20'),before:'',after:big.slice(0,60),offset:0},
        {field:'正文',at:at('14:00'),before:'',after:big.slice(60),offset:60}]},
      note('only','首版笔记','这是帮你记的第一版 N54',at('20:06')),
      note('quiet','独立笔记','没有任务的日期 N81','2026-12-27T09:12:00+08:00'),
      schedule('review','设计评审',[{id:'first',at:at('10:43'),text:'已逐条核对配色与试印结果 P01'}],{completedAt:at('17:05')}),
      schedule('visit','线下调研',[{id:'early',at:at('16:35'),text:'先确认参访路线 P02'},
        {id:'late',at:at('17:02'),text:original,scheduledFor:'2026-12-29T11:34:00+08:00',nextStep:'安排下一次校验 P03'}],
        {dueAt:'2026-12-29T11:34:00+08:00'}),
      schedule('layout','页面布局调整',[{id:'short',at:at('17:03'),text:'已更新间距 P04'}],{dueAt:'2027-01-15T16:00:00+08:00'}));
    localStorage.setItem(key,JSON.stringify(data));
    let text='';
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{text=s;},readText:async()=>text}});
    window.quandeckDesktop.generateReportBrief=async()=>({items:[]});
  },{day,original});
  const report=page.locator('.qr-report'), records=report.locator('.qr-records'), source=report.locator('.qr-report-source');
  const category=name=>records.locator('.qr-record-types button').filter({hasText:name});
  const row=text=>records.locator('.qr-record-row').filter({hasText:text});
  const search=records.getByRole('searchbox');
  const tab=name=>page.getByRole('tab',{name,exact:true});
  async function screenshot(name) {
    if (folder) await page.screenshot({path:join(folder,'report-records-'+name+'.png'),animations:'disabled'});
  }
  async function exportFile(weekly,sources) {
    await report.getByRole('button',{name:'导出 HTML',exact:true}).click();
    if (weekly) await report.locator('input[name=names]').check();
    if (sources) await report.locator('input[name=sources]').check();
    const download=page.waitForEvent('download');
    await report.getByRole('button',{name:'下载报告'}).click();
    const html=await readFile(await (await download).path(),'utf8');
    assert(!html.includes('私记 M17'));
    assert.equal(html.includes(end),sources);
    assert.equal(html.includes('第一版 N54'),sources);
    if (sources) assert(html.includes('&lt;一&gt; &amp;'));
    return html;
  }
  try {
    await page.goto(url,{timeout:90000});
    await page.waitForFunction(()=>!!window.inboxTest?.taskId);
    await page.evaluate(async day=>{
      const {base,other}=window.inboxTest;
      const task=await base.createTaskWithAttachments('材料验收会',[],other);
      if (!task.ok) throw Error(task.message);
      await base.updateTaskTitle(task.taskId,'材料验收会');
      base.mutateRuntimeProject(other,s=>{
        const item=s.tasks[task.taskId];
        item.createdAt=day+'T09:42:00+08:00';
        s.collaboration.tasks[task.taskId].status='done';
        item.completion={reason:'manual',at:day+'T16:34:00+08:00'};
        item.personalRecords=[{id:'memo',at:day+'T10:00:00+08:00',text:'私记 M17'}];
      });
    },day);
    await page.locator('[data-work-report-nav]').click();
    await tab('日报').click();
    await report.getByLabel('报告日期').fill(day);
    for (const [index,period] of ['日报','周报','月报'].entries()) {
      if (index) {
        await tab(period).click();
        await records.getByLabel('筛选记录日期').selectOption(day);
      }
      await row('P01').waitFor();
      const counts=await records.locator('.qr-record-types b').allTextContents();
      assert.deepEqual(counts,['4 条','3 项','1 项','2 篇','13 条']);
      assert.equal(await records.locator('.qr-record-row').count(),4);
      assert(!(await report.innerText()).includes('私记 M17'));
      await screenshot(String(index));
      await search.fill(end);
      assert.equal(await records.locator('.qr-record-row').count(),1);
      const button=row('线下调研');
      await button.press('Enter');
      await source.locator('.qr-record-original').waitFor();
      assert.equal(await source.locator('.qr-record-original').textContent(),original);
      assert.match(await source.innerText(),/17:02/);
      assert.match(await source.innerText(),/安排下一次校验 P03/);
      assert.doesNotMatch(await source.innerText(),/P01|P04/);
      if (index===1) await screenshot('drawer');
      await source.getByText('先确认参访路线 P02',{exact:true}).click();
      assert.equal(await source.locator('.qr-record-original').textContent(),'先确认参访路线 P02');
      await page.keyboard.press('Escape');
      assert.equal(await source.locator('.qr-record-original').textContent(),original);
      await page.keyboard.press('Escape');
      await source.waitFor({state:'detached'});
      assert(await button.evaluate(el=>el===document.activeElement));
      await search.fill('');
      await category('日程待办').click();
      await row('设计评审').click();
      await source.locator('.qr-report-evidence-list button').filter({hasText:'待办完成'}).first().click();
      assert.match(await source.innerText(),/P01/);
      await source.getByRole('button',{name:'关闭证据'}).click();
      await category('项目任务').click();
      await row('材料验收会').click();
      await source.locator('.qr-report-evidence-list button').filter({hasText:'任务完成'}).first().click({timeout:7000});
      assert.match(await source.innerText(),/任务已标记完成/);
      assert.doesNotMatch(await source.innerText(),/P01|P02|P04/);
      await source.getByRole('button',{name:'关闭证据'}).click();
      await category('帮你记').click();
      await row('首版笔记').click();
      assert.match(await source.innerText(),/第一版 N54/);
      await source.getByRole('button',{name:'关闭证据'}).click();
      await row('多次保存的长笔记').click();
      await source.locator('.qr-record-note summary').click();
      assert.match(await source.locator('.qr-record-note').innerText(),/笔记末行 B56/);
      assert.equal(await source.getByRole('button',{name:'打开笔记'}).count(),1);
      await source.getByRole('button',{name:'关闭证据'}).click();
      await search.fill('笔记末行 B56');
      await row('多次保存的长笔记').waitFor();
      await search.fill('');
      await category('全部记录').click();
      await records.getByRole('button',{name:/查看更多/}).click();
      assert.equal(await records.locator('.qr-record-row').count(),parseInt(counts[4]));
      await category('手写进展').click();
      await exportFile(index===1,false);
      await exportFile(index===1,true);
      console.log('PASS',period,counts);
    }
    for (const width of [1024,390,320]) {
      await page.setViewportSize({width,height:840});
      await records.scrollIntoViewIfNeeded();
      await screenshot(String(width));
      assert(await records.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'records overflow at '+width);
    }
    await page.setViewportSize({width:1440,height:920});
    await tab('日报').click();
    await report.getByLabel('报告日期').fill('2026-12-27');
    await row('独立笔记').waitFor();
    await report.getByRole('button',{name:'导出 HTML',exact:true}).click();
    const download=report.getByRole('button',{name:'下载报告'});
    assert(await download.isDisabled());
    await report.locator('input[name=sources]').check();
    const pending=page.waitForEvent('download');
    await download.click();
    assert.match(await readFile(await (await pending).path(),'utf8'),/没有任务的日期 N81/);
    await report.getByLabel('报告日期').fill(day);
    await row('P01').click();
    await source.getByRole('button',{name:'打开来源'}).click();
    await report.waitFor({state:'detached'});
    await page.getByText('设计评审',{exact:false}).first().waitFor();
    await screenshot('source');
    assert.deepEqual(errors,[]);
    console.log('PASS responsive list, context-only date, return focus and source navigation');
  } catch (error) {
    await screenshot('failure');
    console.error(errors, (await page.locator('body').innerText()).slice(0,1000));
    throw error;
  }
});
