import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome', headless:true});
try {
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  page.setDefaultTimeout(9000);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321');
  const expected = await page.evaluate(async () => {
    const {localDataSource:api} = await import('/src/data/repository.ts');
    if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('需要空的测试工作区');
    const {projectId} = await api.createProject({name:'纸本展览'});
    await api.createTaskWithAttachments('核对展签',[],projectId);
    await api.createTaskWithAttachments('另一项未公开计划',[],projectId);
    const snapshot = await api.getProjectSnapshot(projectId);
    const {homeBoardCards} = await import('/src/data/projections/homeBoardData.ts');
    const {savedTaskBriefInput} = await import('/src/data/taskBrief.ts');
    const card = homeBoardCards([snapshot],[],new Map(),Date.now()).find(row=>row.title==='核对展签');
    const input = savedTaskBriefInput(card.key,snapshot,[]);
    if (JSON.stringify(input.rows).includes('另一项未公开计划')) throw Error('其他任务资料混入');
    return {projectId,key:card.key,...input};
  });
  await page.reload();
  const board=page.getByRole('region',{name:'任务管理',exact:true});
  await board.waitFor();
  assert.equal(await board.getByRole('button',{name:'项目简报',exact:true}).count(),0);
  await board.getByRole('button',{name:'查看任务 核对展签',exact:true}).click();
  const panel=page.getByRole('dialog',{name:'核对展签',exact:true});
  await panel.getByRole('heading',{name:'核对展签',exact:true}).waitFor();
  // A new task has no progress or delivery tabs until work starts.
  assert.equal(await panel.getByRole('tab',{name:'进展记录'}).count(),0);
  assert.doesNotMatch(await panel.innerText(),/另一项未公开计划/);
  if(process.env.QUANDECK_SCREENSHOT_DIR){
    await mkdir(process.env.QUANDECK_SCREENSHOT_DIR,{recursive:true});
    await panel.screenshot({path:path.join(process.env.QUANDECK_SCREENSHOT_DIR,'task-progress.png')});
  }
  await panel.getByRole('button',{name:'关闭任务面板'}).click();
  await panel.waitFor({state:'hidden'});

  assert.ok(expected.rows.some(row=>row.text.includes('核对展签')));
  await board.getByRole('button',{name:'查看任务 核对展签',exact:true}).click();
  await panel.getByRole('heading',{name:'核对展签',exact:true}).waitFor();
  assert.doesNotMatch(await panel.innerText(),/另一项未公开计划/);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  console.log('PASS 任务面板两次打开均隔离其他任务，支持按钮和键盘关闭。');
} finally { await browser.close(); }
