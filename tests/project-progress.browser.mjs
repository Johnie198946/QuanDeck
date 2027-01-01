import {pickWorkLink} from './fixtures/pick-work-link.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
await withIsolatedPage({viewport:{width:1440,height:890},timezoneId:'Asia/Shanghai'},async page=>{
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('console',message=>{
  if(message.type()==='error'&&message.text().includes('two children with the same key'))errors.push(message.text());
});
const output=process.env.QUANDECK_UI_OUTPUT||'output/project-progress';
await mkdir(output,{recursive:true});
const shot=name=>page.screenshot({path:join(output,'progress-'+name+'.png')});
const btn=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
const progress=page.getByRole('dialog',{name:'项目进展',exact:true});
const editor=progress.getByRole('textbox',{name:'写项目进展'});
const close=()=>btn('关闭项目进展',progress).click();
const save=async text=>{
  await editor.fill(text);
  await btn('记录进展',progress).click();
  await progress.locator('.q-work-progress-history').getByText(text,{exact:true}).waitFor();
};
page.setDefaultTimeout(7600);
const fromHome='访谈了两位售前，发现交付周期是共同顾虑。';
const fromSchedule='已整理三份内部复盘，补齐成本数据。';
const fromNote='外部产品均提供试用，下一步验证用量限制。';
const fromProject='确认主对比维度，等待产品评审。';
const name='Orchid 2.0 升级';
try{
  await page.goto(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173');
  await btn('帮你记').waitFor();
  const projectId=await page.evaluate(async name=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='progress-note',text='展厅视觉升级、竞争分析、Demo 制作';
    const at=new Date().toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title:'升级进展手记',body:text,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
    }]}));
    const {projectId}=await api.createProject({name});
    const groups=['展厅视觉升级','竞争分析','Demo 制作'].map((name,i)=>({name,
      tasks:(i===1?['内部洞察','外部洞察']:[i?'录制演示':'确认展示方案']).map((title,j)=>({title,goal:title+'的评审稿',owner:j?'agent':'me'}))}));
    const proposal=await api.updateProjectPlanning(projectId,{kind:'outline',action:'propose',expectedRevision:0,
      source:{text,attachments:[],agentId:'codex',instruction:'拆成子项目',
        origin:{key:noteTaskKey(noteId,0,text),title:'升级进展手记',noteSource:{noteId,lineIndex:0}}},
      response:{groups,understanding:'软件展示升级',questions:[]}});
    if(!proposal.ok)throw Error(proposal.message);
    const draft=(await api.getProjectSnapshot(projectId)).projectPlanning.outlines[0];
    const result=await api.updateProjectPlanning(projectId,{kind:'outline',action:'confirm',expectedRevision:1,
      id:draft.id,version:draft.version,content:draft});
    if(!result.ok)throw Error(result.message);
    const {projectId:other}=await api.createProject({name:'无关项目'});
    await api.createTaskWithAttachments('无关任务',[],other);
    return projectId;
  },name);
  await page.reload();
  const agenda=page.getByRole('region',{name:'日程',exact:true});
  await btn('写项目进展',agenda).click();
  await pickWorkLink(progress,'进展所属项目',name);
  await btn(/竞争分析/,progress).click();
  await btn(/^内部洞察/,progress).click();
  await btn('下一步',progress).click();
  await progress.getByRole('textbox',{name:'下一步'}).fill('汇总两位售前的访谈要点');
  await save(fromHome);
  await progress.locator('.q-work-progress-history').getByText('汇总两位售前的访谈要点').waitFor();
  await btn(/(?:安排|调整)日程.*内部洞察/,progress).click();
  await btn('保存安排').click();
  await btn(/调整日程.*内部洞察/,progress).waitFor();
  const state=progress.getByLabel('修改任务状态');
  assert.equal(await state.locator('select').count(),0);
  assert.deepEqual(await state.getByRole('button').allTextContents(),['待开始','进行中','受阻','已完成']);
  await btn('受阻',state).press('Enter');
  await btn('暂停任务',progress).click();
  await progress.locator('.q-progress-status[data-state=blocked]').waitFor();
  assert.equal(await btn('受阻',state).getAttribute('aria-pressed'),'true');
  await btn('受阻',state).click();
  await progress.getByLabel('阻塞原因').fill('等候报价');
  await btn('记录阻碍',progress).click();
  await progress.locator('.q-progress-status[data-state=blocked]').waitFor();
  await progress.getByText('等候报价',{exact:true}).waitFor();
  await btn('进行中',state).click();
  await progress.locator('.q-progress-status[data-state=running]').waitFor();
  await shot('from-home');
  const draft='补充两组报价，周五一起评审。';
  await editor.fill(draft);
  await btn(/^外部洞察/,progress).click();
  assert.equal(await editor.inputValue(),'');
  assert.equal(await progress.locator('.q-work-progress-history').getByText(fromHome,{exact:true}).count(),0);
  await editor.fill('仅限外部洞察的草稿');
  await btn(/^内部洞察/,progress).click();
  assert.equal(await editor.inputValue(),draft);
  await progress.locator('.q-work-progress-history').getByText(fromHome,{exact:true}).first().waitFor();
  await btn(/^外部洞察/,progress).click();
  assert.equal(await editor.inputValue(),'仅限外部洞察的草稿');
  await editor.fill('');
  await btn(/^内部洞察/,progress).click();
  assert.equal(await editor.inputValue(),draft);
  await progress.screenshot({path:join(output,'progress-writing.png')});
  await editor.fill('');
  await close();
  await btn('查看日程 内部洞察',agenda).click();
  const detail=page.locator('dialog.qh-agenda-dialog:modal');
  const activity=detail.locator('details.qh-task-activity');
  assert.equal(await activity.evaluate(node=>node.open),false);
  await activity.locator('summary').click();
  await activity.getByText(fromHome,{exact:true}).first().waitFor();
  await activity.locator('summary').click();
  await btn('写进展',detail).click();
  await detail.getByRole('textbox',{name:'进展内容'}).fill(fromSchedule);
  await btn('保存进展',detail).click();
  await detail.getByText(fromSchedule,{exact:true}).first().waitFor();
  await btn('关闭详情',detail).click();
  await btn('查看当天项目进展',agenda).click();
  const timeline=agenda.getByRole('list',{name:'进展时间线'});
  for(const detail of [fromSchedule,fromHome])await timeline.getByText(detail,{exact:true}).waitFor();
  await shot('day');
  await timeline.getByText(fromSchedule,{exact:true}).click();
  await progress.getByRole('textbox',{name:'写项目进展'}).waitFor();
  await progress.getByRole('heading',{name:'内部洞察',exact:true}).waitFor();
  assert.match(await progress.locator('textarea').getAttribute('placeholder'),/本次日程/);
  assert.match(await btn('具体日程',progress).innerText(),/\d{4}-\d\d-\d\d/);
  assert.equal(await progress.getByText(fromHome,{exact:true}).count(),0);
  await close();
  await btn('查看当天项目进展',agenda).click();
  await btn('帮你记').click();
  await btn('升级进展手记').click();
  await btn(/^本篇任务 · /).click();
  const todayTask=page.getByRole('region',{name:'本篇任务'}).getByRole('article',{name:'任务 · 内部洞察'});
  await todayTask.getByText('下一步 · 汇总两位售前的访谈要点',{exact:true}).waitFor();
  await btn('写进展 · 内部洞察',todayTask).click();
  await progress.getByRole('button',{name:'本篇关联',pressed:true}).waitFor();
  await btn('进展所属项目',progress).click();
  assert.equal(await progress.getByRole('listbox',{name:'进展所属项目'}).getByRole('option').count(),1);
  await page.keyboard.press('Escape');
  const scene=await progress.locator('.q-progress-trail').getAttribute('data-scene');
  await btn(/竞争分析/,progress).click();
  await progress.locator('.q-work-progress-history').getByText(fromHome,{exact:true}).waitFor();
  await progress.locator('.q-work-progress-history').getByText(fromSchedule,{exact:true}).waitFor();
  await btn(/^外部洞察/,progress).click();
  await editor.fill('第一版');
  await btn(/^内部洞察/,progress).click();
  assert.equal(await editor.inputValue(),'');
  await btn(/^外部洞察/,progress).click();
  assert.equal(await editor.inputValue(),'第一版');
  await save(fromNote);
  const rect=await progress.boundingBox();
  assert.ok(Math.abs(rect.x+rect.width/2-720)<3 && Math.abs(rect.y+rect.height/2-445)<3);
  assert.equal(await progress.getByLabel('修改任务状态').count(),0);
  await shot('from-note');
  await btn(/^内部洞察/,progress).click();
  await progress.locator('.q-work-progress-history').getByText(fromSchedule,{exact:true}).waitFor();
  assert.ok(await progress.locator('.q-progress-trail').isVisible());
  assert.equal(await progress.locator('.q-progress-trail').getAttribute('data-scene'),scene);
  await shot('journal');
  await progress.screenshot({path:join(output,'progress-note-detail.png')});
  await btn(/^下一步 1$/,progress).click();
  assert.equal(await progress.locator('.q-work-progress-history li').count(),1);
  await progress.locator('.q-work-progress-history').getByText('汇总两位售前的访谈要点',{exact:true}).waitFor();
  await btn(/^进展记录/,progress).click();
  await progress.locator('.q-work-progress-history').getByText(fromSchedule,{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:760});
  assert.ok(await progress.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
  await shot('mobile');
  await page.setViewportSize({width:1440,height:890});
  await close();
  await page.reload();
  await btn('帮你管').click();
  await page.locator('.qdesk-groups').filter({hasText:'竞争分析'}).locator('summary').click();
  await btn(/打开子项目 竞争分析/).click();
  const area=page.getByRole('region',{name:'子项目',exact:true});
  await area.getByText(fromNote,{exact:true}).waitFor();
  await btn('写进展 · 内部洞察',area).click();
  await save(fromProject);
  await close();
  await area.getByText(fromProject,{exact:true}).waitFor();
  await area.getByRole('checkbox',{name:'内部洞察'}).click();
  await btn(/竞争分析.*1 \/ 2/,area).waitFor();
  await shot('project');
  await btn('写进展 · 内部洞察',area).click();
  await progress.getByRole('progressbar').evaluate(el=>{if(el.getAttribute('aria-valuenow')!=='1')throw Error('incorrect completion total');});
  await shot('checked');
  assert.ok(await progress.evaluate(d=>d.querySelector('form').getBoundingClientRect().bottom<=d.querySelector('.q-work-progress-history').getBoundingClientRect().top));
  await progress.screenshot({path:join(output,'progress-preview.png')});
  await close();
  if(process.env.QUANDECK_PROGRESS_SCENES==='1'){
    const seen=new Set();
    let prior=scene;
    for(let i=0;i<32 && seen.size<4;i++){
      await btn('写进展 · 内部洞察',area).click();
      const art=progress.locator('.q-progress-trail');
      const name=await art.getAttribute('data-scene');
      await art.waitFor();
      assert.ok(['coast','alpine','city','valley'].includes(name));
      if(i>0)assert.notEqual(name,prior,'new visit should change the drawing');
      prior=name;
      if(!seen.has(name)){
        await editor.fill('补充客户访谈和内部评审的记录。');
        await progress.screenshot({path:join(output,'trail-'+name+'.png')});
        await art.screenshot({path:join(output,'trail-only-'+name+'.png')});
        await editor.fill('');
        assert.equal(name,await art.getAttribute('data-scene'));
        seen.add(name);
      }
      await close();
    }
    console.log('scenes',Array.from(seen));
  }
  await page.locator('[data-work-report-nav]').click();
  for(const [tab,period] of [['日报','day'],['周报','week'],['月报','month']]){
    await page.getByRole('tab',{name:tab,exact:true}).click();
    const report=page.locator('.qr-report[data-period='+period+']');
    const index=report.getByRole('region',{name:'按项目回顾'});
    await index.locator('summary').filter({hasText:name}).click();
    const group=index.getByRole('region',{name:'竞争分析'});
    for(const text of [fromHome,fromSchedule,fromNote,fromProject]){
      const row=group.getByText(text,{exact:true});
      await row.waitFor();assert.equal(await row.count(),1);
    }
    assert.equal(await group.getByText('内部洞察',{exact:true}).count(),1);
    assert.equal(await group.getByText('外部洞察',{exact:true}).count(),1);
    await group.getByText(/下一步 · 汇总两位售前的访谈要点/).waitFor();
    await shot(period+'-report');
    await group.getByText(fromNote,{exact:true}).click();
    await report.locator('.qr-report-source').getByText(fromNote,{exact:false}).first().waitFor();
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS Orchid project, 3 subprojects, note, home, schedule and project progress, human and Agent tasks, persistence, day/week/month and original evidence');
}catch(error){
  await shot('error');
  console.error(errors, (await page.locator('body').innerText()).slice(-650));
  throw error;
}
});
