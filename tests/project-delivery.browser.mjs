import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const example={
  project:'展厅试灯',goal:'核对灯位并交一份可以签字的照明清单。',title:'开幕前的照明复核',
  file:'照明需求.html',html:'<!doctype html><html><head><style>.hide{color:red}</style></head><body><h1>展厅照明</h1><p>主灯两盏，副灯四盏。</p><script>window.__neverRun=true</script></body></html>',
  body:['## 01 核心结论','灯具已经到场，还要现场复核功率。[S1]',
    '## 02 目标与背景','开幕前完成布置。','## 03 进展与成果','六盏灯已完成清点。',
    '## 04 分析与洞察','铭牌可用于复核功率。','## 05 后续行动',
    '- [ ] **P0｜核实主灯功率**：现场查验铭牌，产出附照片的灯位表。[S1]',
    '- [ ] **检查副灯**：按分区核对灯位，产出复核清单。[S1]',
    '- [x] 已经清点','## 06 决策与支持','确认开放时间。'].join('\n\n'),
  expectedActions:2,expectedText:'主灯两盏，副灯四盏。'
};

export async function exercise(page,{out,fixture=example,replay,resize,read,verifyOriginal}){
  const {project,goal,file,html,title,body,expectedActions,expectedText}=fixture;
  const draftTitle=fixture.draftTitle??'试灯清单';
  const finalTitle=draftTitle+'（复核）';
  const versionOne=fixture.initial??'试灯清单第一版，含现场说明。';
  const versionTwo=fixture.revised??'试灯清单第二版。主灯两盏，每盏 50 W。';
  const presentation=fixture.showcase??'<!doctype html><html><body><h1>展览汇报</h1><p>复核完成</p></body></html>';
  await mkdir(out,{recursive:true});
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:typeof name==='string'});
  const hit=(name,scope)=>button(name,scope).click();
  const main=page.locator('main.qdesk:visible');
  const form=page.locator('main.qp-quick:visible');
  const space=page.locator('main.qspace:visible');
  const summary=space.locator('.qdesk-overview');
  const panel=summary.locator('.qdl-panel');
  const drawer=page.locator('dialog.qps-task-drawer:visible');
  const nav=space.getByRole('navigation',{name:'项目空间页面'});
  const dialog=page.locator('dialog:visible').last();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message.slice(0,225)));
  const settle=async()=>{
    await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-project-motion'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  async function shot(name){
    await settle();await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:join(out,name+'.png'),animations:'disabled',scale:'css'});
  }
  const noSpill=async region=>assert.deepEqual(await region.evaluate(el=>[el,...el.querySelectorAll(
    '.qdl-panel,.qdl-bar,.qdl-copy,.qdl-stats,.qdl-history,.qor-files,.qpm-form-body,.qd-output-editor,.qdesk-heading,.qdesk-overview,.qspace-inner,.qbr-columns'
  )].filter(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.clientWidth,e.scrollWidth])),[]);
  const state=read??(()=>page.evaluate(async project=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    return (await new LocalWorkdeckDataSource().listProjects()).find(s=>s.project.name===project);
  },project));
  const open=async()=>{
    await hit('帮你管');
    if(!await summary.isVisible())await hit('打开项目：'+project,main);
    await summary.waitFor();
    await settle();
  };
  const overview=async()=>{await hit('概览',nav);await summary.waitFor();await settle();};
  const checkCounts=async(versions,pending)=>{
    const counts=panel.locator('.qdl-stat b');
    await panel.locator('.qdl-stat').nth(0).locator('b').filter({hasText:new RegExp('^'+versions+'$')}).waitFor();
    await panel.locator('.qdl-stat').nth(1).locator('b').filter({hasText:new RegExp('^'+pending+'$')}).waitFor();
    assert.deepEqual((await counts.allTextContents()).slice(0,2),[String(versions),String(pending)]);
  };
  try{
    await button('帮你管').waitFor({timeout:30000});
    await hit('帮你管');await hit('新建项目',main);
    await form.getByLabel('项目名称').fill(project);
    await form.locator('.qp-quick-options summary').click();
    await form.getByLabel('项目目标',{exact:true}).fill(goal);
    await hit('业务汇报',form);
    await form.getByLabel('附件 / 参考文件').setInputFiles({name:file,mimeType:'text/html',buffer:Buffer.from(html)});
    await form.getByText(file,{exact:false}).first().waitFor();
    await hit('创建项目',form);await summary.waitFor();
    await shot('01-created');
    const before=await state();
    assert.equal(before.project.attachments.length,1);
    assert.equal(before.project.outcomeNoteTemplate,'briefing');
    await hit('资料收藏',summary);
    const status=space.locator('.qor-file-status').first();
    await status.waitFor();
    assert.match(await status.innerText(),/项目原件.*尚未用于整理/u);
    await shot('02-source');await noSpill(space);
    if(verifyOriginal)await verifyOriginal(before);
    await space.locator('summary[aria-label="添加资料"]').click();
    await hit('上传文件',space);
    await dialog.locator('input[type="file"]').setInputFiles({name:file,mimeType:'text/html',buffer:Buffer.from(html)});
    await hit('保存资料',dialog);
    await space.getByText('已复用 1 份原件',{exact:true}).waitFor();
    assert.equal(await space.locator('.qor-file-status').count(),1);
    if(replay){
      await hit('整理成果笔记',space);
      const preview=page.getByRole('dialog',{name:'核对整理资料'});
      await preview.waitFor();
      assert.equal(await preview.locator('details').count(),1);
      await preview.locator('summary').press('Enter');
      const excerpt=await preview.getByRole('region').innerText();
      assert(excerpt.includes(expectedText));
      assert.doesNotMatch(excerpt,/__neverRun|<style|;base64,|<script/iu);
      await shot('03-read');await noSpill(preview);
      await hit('取消',preview);await preview.waitFor({state:'hidden'});
      await replay('cancelled',excerpt);
      await hit('整理成果笔记',space);await hit('交给 Agent 整理',preview);
      await space.getByText(title,{exact:true}).first().waitFor();
      await replay('saved',excerpt);
    }else{
      await page.evaluate(async({project,title,body})=>{
        const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
        const {saveProjectOutcome}=await import('/ui/workbench/projectGuideEdits.ts');
        const {readOutcomeGuide,outcomeGuideSources}=await import('/src/data/outcomeGuide.ts');
        const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
        const projectData=(await new LocalWorkdeckDataSource().listProjects()).find(s=>s.project.name===project);
        const input=outcomeGuideSources(projectData,await readKnowledge());
        if(input.attachments.length!==1||!input.confirmFiles)throw Error('Missing confirmed original');
        const note=readOutcomeGuide({title,body,template:'briefing',sourceIds:['S1']},'fixture',input);
        await saveProjectOutcome(projectData,undefined,note);
      },{project,title,body});
      await overview();await hit('继续阅读：'+title,summary);
    }
    const actions=space.locator('button.qoa-convert');
    await actions.first().waitFor();
    assert.equal(await actions.count(),expectedActions);
    await space.locator('input[aria-label="导入 HTML"]').setInputFiles({name:'演示稿.html',mimeType:'text/html',buffer:Buffer.from(presentation)});
    const slides=space.getByRole('combobox',{name:'演示内容'});
    await slides.waitFor();
    assert.equal(await slides.inputValue(),'upload');
    await slides.selectOption('slides');
    await overview();
    await button('打开最新成果 · 演示稿.html',panel).click();
    await page.waitForFunction(()=>document.querySelector('select[aria-label="演示内容"]')?.value==='upload');
    await space.locator('.qbr-stage iframe').first().waitFor();
    await shot('03-presentation');
    const citation=button(/^查看来源 S1/,space).first();
    await citation.click();
    await space.locator('.qsc-reader').waitFor();
    const savedStatus=space.locator('.qsc-document .qor-file-status');
    await savedStatus.waitFor();
    if(replay)assert.match(await savedStatus.innerText(),/已读取正文.*\d+ 字/u);
    await shot('03-original');
    await hit('返回上一页',space);
    await actions.first().scrollIntoViewIfNeeded();
    const actionName=(await actions.first().getAttribute('aria-label')).split(' · ').slice(1).join(' · ');
    await shot('04-actions');
    await actions.first().press('Enter');
    await dialog.waitFor();
    await shot('05-create-task');
    const values=await dialog.locator('input,textarea').evaluateAll(list=>list.map(e=>e.value).filter(Boolean));
    assert(values.includes(actionName));
    assert(values.join('\n').includes(title));
    assert(values.length>=4);
    assert.equal(await button('创建并执行',dialog).count(),0);
    if(await button('下一步',dialog).isVisible())await hit('下一步',dialog);
    await hit('创建任务',dialog);
    await drawer.waitFor();
    await shot('06-task');
    const snapshot=await state();
    assert.equal(Object.keys(snapshot.tasks).length,1);
    const task=Object.values(snapshot.tasks)[0];
    assert.equal(task.title,actionName);
    assert.equal(task.brief.outcomeAction.report,title);
    assert(task.brief.criteria.length>0&&task.brief.deliverable&&task.brief.background);
    assert.equal(Object.keys(snapshot.sessions).length,0);
    await drawer.locator('.qoa-source summary').click();
    await hit('定位到成果笔记',drawer);
    const linked=button('查看任务 · '+actionName,space);
    await linked.waitFor();
    await page.waitForFunction(()=>document.activeElement?.matches('button.qoa-convert'));
    await linked.click();await drawer.waitFor();
    await hit('提交成果',drawer);await page.locator('dialog.qd-output-dialog').waitFor();
    await hit('关闭成果编辑',dialog);await page.keyboard.press('Escape');
    await drawer.waitFor({state:'hidden'});
    await overview();await checkCounts(0,0);
    await hit('提交成果',panel);
    const editor=page.locator('dialog.qd-output-dialog:visible');
    const reuse=editor.getByLabel('从项目选取');
    await reuse.selectOption('guide');
    const text=editor.getByLabel('结果内容');
    assert((await text.inputValue()).includes('后续行动'));
    const fromProject = await reuse.locator('optgroup option').filter({hasText:file}).first().getAttribute('value');
    assert.equal(JSON.parse(fromProject)[1],before.project.attachments[0].id);
    await reuse.selectOption(fromProject);
    await editor.locator('.qd-output-files li').waitFor();
    await shot('07-editor');await noSpill(editor);
    await hit('存草稿',editor);await editor.waitFor({state:'hidden'});
    await checkCounts(0,0);
    const draft=Object.values((await state()).outputs).find(row=>row.status==='draft');
    assert(draft?.attachments.length===1);
    assert.notEqual(draft.attachments[0].id,before.project.attachments[0].id);
    await hit('提交成果',panel);await hit('移除',editor);
    await hit('删除',dialog);
    await editor.waitFor({state:'hidden'});
    assert.equal(Object.values((await state()).outputs).length,0);
    if(verifyOriginal)await verifyOriginal(await state());
    await hit('提交成果',panel);await reuse.selectOption(fromProject);
    await editor.locator('.qd-output-files li').waitFor();
    await text.fill(versionOne);
    await editor.getByLabel('成果标题').fill(draftTitle);
    await hit('提交待验收',editor);
    await editor.waitFor({state:'hidden'});await checkCounts(1,1);
    await shot('08-pending');
    await button(/^待验收/,panel).click();
    await panel.locator('.qdl-history button').first().click();
    await dialog.waitFor();
    await dialog.locator('.qmr-requirements summary').click();
    assert.deepEqual(await dialog.locator('.qmr-requirements li').allTextContents(),task.brief.criteria);
    assert.equal(await dialog.locator('.qmr-version').innerText(),'v1');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.qmr-requirements'),'::details-content').opacity==='1');
    await shot('09-review');
    await hit('附件预览',dialog);
    await dialog.locator('.qmr-document iframe').first().waitFor();
    await shot('09-file');
    await hit('正文内容',dialog);
    await dialog.getByLabel('回复成果').fill(fixture.change??'补上主灯的额定功率，再提交本次复核的结果。');
    await hit('发送修改意见',dialog);
    await dialog.getByText('已退回修改',{exact:true}).first().waitFor();
    await page.keyboard.press('Escape');
    await checkCounts(1,0);
    await hit('提交成果',panel);
    assert.equal(await text.inputValue(),versionOne);
    assert.equal(await editor.getByLabel('成果标题').inputValue(),draftTitle);
    await editor.getByText(/v1 已退回/).waitFor();
    await hit('移除 '+file,editor);
    await editor.getByLabel('成果标题').fill(finalTitle);
    await text.fill(versionTwo);
    await reuse.selectOption('presentation');
    await editor.locator('.qd-output-files li').getByText('演示稿.html',{exact:false}).first().waitFor();
    await hit('提交待验收',editor);await editor.waitFor({state:'hidden'});
    await checkCounts(2,1);
    await hit('打开项目文件夹',summary);
    const folder=summary.locator('.qpf-library');
    await button(/v2.*待验收/u,folder).waitFor();
    await shot('10-folder');
    await button(/^交付版本/,folder).press('Enter');
    assert.equal(await folder.locator('.qpf-editions button').count(),2);
    await button(/v1.*已退回修改/u,folder).waitFor();
    await shot('10-folder-versions');
    await button(/^待验收/,folder).press('Enter');
    assert.equal(await folder.locator('.qpf-editions button').count(),1);
    await button(/v2.*待验收/u,folder).press('Enter');
    await dialog.getByText(versionTwo).first().waitFor();
    assert.equal(await dialog.locator('.qmr-version').innerText(),'v2');
    await hit('附件预览',dialog);
    await dialog.locator('.qmr-document iframe').first().waitFor();
    await shot('10-v2');
    await hit('验收通过',dialog);
    await dialog.getByText('已验收',{exact:true}).first().waitFor();
    await page.keyboard.press('Escape');
    await checkCounts(2,0);
    await button(/^交付版本/,panel).click();
    const versions=panel.locator('.qdl-history button');
    assert.equal(await versions.count(),2);
    assert.match(await versions.nth(0).innerText(),/v2.*已验收/);
    assert.match(await versions.nth(1).innerText(),/v1.*已退回修改/);
    await shot('11-versions');
    await versions.nth(1).click();
    await dialog.getByText(versionOne).first().waitFor();
    assert.equal(await button('验收通过',dialog).count(),0);
    await page.keyboard.press('Escape');
    for(const [width,height] of [[1080,790],[768,980],[390,844],[320,800]]){
      await resize(width,height);await settle();
      await shot('11-'+width);await noSpill(space);
    }
    await resize(1440,910);
    await hit('返回上一页',space);await main.waitFor();await settle();
    await hit('文件夹视图',main);
    await button('打开v2 · 已验收 · '+finalTitle,main).waitFor();
    await shot('12-hub');
    await hit('列表视图',main);
    await main.getByRole('searchbox').fill(file);
    await button(/打开v1.*已退回修改/u,main).click();
    await dialog.getByText(versionOne).first().waitFor();
    await page.keyboard.press('Escape');
    await page.reload();await open();
    await checkCounts(2,0);
    await hit('成果笔记',summary);
    await linked.waitFor();await linked.click();await drawer.waitFor();
    assert.equal(Object.keys((await state()).tasks).length,1);
    await page.keyboard.press('Escape');
    const final=await state();
    assert.deepEqual(final.collaboration.reviews.map(row=>row.verdict),['needs_changes','accepted']);
    assert.equal(final.collaboration.artifacts.length,2);
    assert.equal(final.collaboration.artifacts[1].attachments[0].name,'演示稿.html');
    assert.equal(final.collaboration.artifacts[1].attachments[0].size,Buffer.byteLength(presentation));
    assert.equal(final.collaboration.artifacts[1].body,versionTwo);
    assert.equal(final.collaboration.artifacts[0].body,versionOne);
    assert.equal(Object.keys(final.sessions).length,0);
    await overview();
    const manual='会议复盘',memo='确认灯位后补充交接清单';
    await hit('新建任务',summary);
    const create=page.getByRole('dialog',{name:'新建任务'});
    await create.getByLabel('任务名称').fill(manual);
    await hit('创建任务',create);
    await drawer.waitFor();await hit('关闭任务面板',drawer);
    await hit('提交成果',panel);
    await text.fill(memo);
    await hit('存草稿',editor);
    await editor.waitFor({state:'hidden'});
    await hit('完成任务 · '+manual,summary);
    await hit('确认完成');
    await page.locator('.qd-task-disposition').waitFor({state:'hidden'});
    await checkCounts(2,0);
    await button(/^其他稿件/,panel).click();
    await button(new RegExp(manual),panel.locator('.qdl-history')).click();
    assert.equal(await text.inputValue(),memo);
    await button('重新打开 · '+manual,editor).waitFor();
    assert(await button('提交待验收',editor).isDisabled());
    await shot('13-draft');
    await hit('重新打开 · '+manual,editor);
    await hit('重新打开',page.locator('.qd-task-disposition'));
    await editor.locator('button:enabled').filter({hasText:'提交待验收'}).waitFor();
    assert.equal(await text.inputValue(),memo);
    await hit('关闭成果编辑',editor);
    await checkCounts(2,0);
    assert.equal(Object.keys((await state()).sessions).length,0);
    console.log('PASS project intake, replay, task conversion, draft isolation, review, versions, search, reopen and recover manual draft');
    assert.deepEqual(errors,[]);
  }catch(error){
    await page.screenshot({path:join(out,'failure.png'),animations:'disabled',scale:'css'}).catch(()=>{});
    console.error(errors,await page.locator('[role="alert"]:visible').allTextContents().catch(()=>[]));
    throw error;
  }
}

if(import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
  const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:910},locale:'zh-CN'});
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    page.setDefaultTimeout(7000);
    await page.goto(origin,{timeout:60000});
    await exercise(page,{out:process.env.QUANDECK_UI_OUTPUT||'output/project-delivery',resize:(width,height)=>page.setViewportSize({width,height})});
  }finally{await browser.close();}
}
