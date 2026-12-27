/** Use the same delivery records as the home board and the project review panel. */
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
await withIsolatedPage({viewport:{width:1440,height:950}},async page=>{
  const errors=[];
  page.setDefaultTimeout(7600);
  page.on('pageerror',error=>errors.push(error.message));
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:typeof name==='string'});
  await page.route('**/*', route => new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  await page.goto(origin,{timeout:60000});
  await button('帮你管').waitFor({timeout:45000});
  await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const check=value=>{if(!value.ok)throw Error(value.message);return value;};
    const create=async name=>check(await api.createProject({name,outcomeNoteTemplate:'management'})).projectId;
    const task=async(projectId,title,accepted=false)=>{
      const taskId=check(await api.createTaskWithAttachments(title,[],projectId)).taskId;
      const body=title+'的验收记录。';
      const {outputId}=check(await api.saveTaskOutput({taskId,projectId,title,body,status:'published'}));
      if(accepted){
        const s=await api.getProjectSnapshot(projectId),row=s.collaboration.tasks[taskId];
        const spec=s.collaboration.specs.find(item=>item.key===row.key&&item.revision===row.specRevision);
        check(await api.collaborate({projectId,taskId,type:'review',idempotencyKey:crypto.randomUUID(),expectedVersion:row.version,
          payload:{submissionId:row.latestSubmissionId,verdict:'accepted',checks:spec.criteria.map(()=>true),note:'已核对'}}));
      }
      return [projectId,outputId];
    };
    const hall=await create('展厅准备');
    const receipts=[await task(hall,'入口动线'),await task(hall,'照明检查',true),
      await task(await create('印刷'),'宣传单定稿'),await task(await create('布展复盘'),'复盘文档',true)];
    const key='quandeck.projects.v1',library=JSON.parse(localStorage.getItem(key));
    for(const [p,id] of receipts)library.projects[p].outputs[id].origin='agent';
    localStorage.setItem(key,JSON.stringify(library));
  });
  await page.reload({timeout:60000});
  await button('帮你管').click({timeout:45000});
  await button('等我处理 2').click();
  await button('打开项目：展厅准备').waitFor();
  await button('打开项目：印刷').waitFor();
  assert.equal(await button('打开项目：布展复盘').count(),0);
  const queue=page.getByRole('region',{name:'等我处理'});
  const next=button('下一项待处理',queue),prev=button('上一项待处理',queue);
  const checkPreview=async()=>{
    const title=await queue.getByRole('heading',{level:3}).innerText();
    assert.match(await queue.innerText(),new RegExp(title+'的验收记录。'));
    return title;
  };
  const first=await checkPreview();
  assert.ok((await queue.boundingBox()).height<112);
  await next.click();
  assert.notEqual(await checkPreview(),first);
  assert.equal(await next.getAttribute('aria-disabled'),'true');
  await next.press('ArrowLeft');
  assert.equal(await checkPreview(),first);
  assert.equal(await next.evaluate(n=>n.matches(':focus')),true);
  await next.press('End');await prev.click();
  assert.equal(await checkPreview(),first);
  assert.match(await page.locator('.qdesk-row').filter({hasText:'展厅准备'}).innerText(),/待验收/);
  await button('打开项目：展厅准备').press('Enter');
  const review=page.getByRole('dialog',{name:'验收成果'});
  const panel=page.locator('.qpm-side');
  await button('成果笔记').click();
  await button('去验收',panel).click();
  await review.getByText('入口动线的验收记录。',{exact:true}).first().waitFor();
  assert.doesNotMatch(await review.innerText(),/照明检查|宣传单定稿/);
  await page.keyboard.press('Escape');
  await review.waitFor({state:'hidden'});
  await button('概览').click();
  // Pending versions appear once in the project delivery panel.
  const results=page.getByRole('region',{name:'项目成果',exact:true});
  await button(/待验收\s*1/,results).click();
  const attention=results.getByRole('list',{name:'待验收事项'});
  const pending=button(/入口动线/,attention);
  await pending.waitFor();
  assert.doesNotMatch(await attention.innerText(),/照明检查|宣传单定稿/);
  await page.setViewportSize({width:390,height:814});
  await pending.click();
  await review.getByText('入口动线的验收记录。',{exact:true}).first().waitFor();
  assert.equal(await page.getByRole('main',{name:'帮你盯'}).count(),0);
  async function accept(){
    await button('验收通过',review).click();
    const checked=page.getByRole('dialog',{name:'查看成果'});
    await checked.getByRole('region',{name:'版本记录'}).getByText('v1 · 已验收').waitFor();
    await button('关闭弹窗',checked).click();
    await checked.waitFor({state:'hidden'});
  }
  await accept();
  await attention.waitFor({state:'hidden'});
  assert(await button(/待验收\s*0/,results).isDisabled());
  await page.setViewportSize({width:1440,height:950});
  await button('成果笔记').click();
  await panel.getByText('已验收 2').waitFor();
  assert.equal(await button('去验收',panel).count(),0);
  await page.reload({timeout:60000});
  await button('帮你管').click({timeout:45000});
  await button('等我处理 1').click();
  assert.equal(await button('打开项目：展厅准备').count(),0);
  await button('去验收',queue).click();
  await review.getByText('宣传单定稿的验收记录。',{exact:true}).first().waitFor();
  await accept();
  await queue.waitFor({state:'hidden'});
  await button('全部项目 3').click();
  await button('打开项目：印刷').click();
  await button('成果笔记').click();
  await panel.getByText('已验收 1').waitFor();
  await page.reload({timeout:60000});
  await button('帮你管').click({timeout:45000});
  await button('等我处理').click();
  await page.getByRole('status').filter({hasText:'暂时没有需要你处理的事项'}).waitFor();
  await button('查看全部项目').click();
  await button('打开项目：展厅准备').waitFor();
  console.log('PASS project-scoped reminders, direct version review, narrow screen, keyboard, acceptance and persistent counts across three projects.');
  assert.deepEqual(errors,[]);
});
