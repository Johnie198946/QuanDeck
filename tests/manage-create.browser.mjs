/** Desktop creation and drafts use the same form from the rail and the project directory. */
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/product/manage-create';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1280,height:900},locale:'zh-CN'},async page=>{
  page.setDefaultTimeout(25000);
  page.setDefaultNavigationTimeout(60000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const setup=page.getByRole('main',{name:'新建项目'});
  const name=setup.getByRole('textbox',{name:'项目名称',exact:true});
  const open=async()=>{await button('新建项目').click();await name.waitFor();};
  const close=async()=>{await page.keyboard.press('Escape');await setup.waitFor({state:'hidden'});};
  const read=()=>page.evaluate(async()=>{
    const {localDataSource} = await import('/src/data/repository.ts');
    const {readProjectDraft} = await import('/src/data/projectIntake.ts');
    const draft=await readProjectDraft('guided-project');
    return {count:(await localDataSource.listProjects()).length,name:draft?.name,files:draft?.files.map(f=>f.name)};
  });
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(origin).origin?route.continue():route.abort());
  await page.goto(origin);
  await button('新建').click();
  const drawer=page.getByRole('dialog',{name:'新建',exact:true});
  await button('新建项目',drawer).click();
  await name.waitFor();
  assert.equal(await setup.locator('details[open]').count(),0);
  assert.ok(await button('创建项目',setup).isDisabled());
  assert.equal((await read()).count,0);
  await name.fill('夏季展览');
  const title=setup.getByRole('textbox',{name:/第一项任务/});
  await title.fill('预约展厅');
  await setup.locator('summary').click();
  const file='给场馆的清单和图纸'.repeat(5)+'.txt';
  await setup.getByLabel('附件 / 参考文件').setInputFiles({name:file,mimeType:'text/plain',buffer:Buffer.from('合成内容')});
  await button('移除 '+file,setup).waitFor();
  await page.setViewportSize({width:360,height:720});
  assert.ok(await setup.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'long file names wrap');
  // Reading through the same IndexedDB queue waits for the file write.
  // Reload while the form is still open, without an in-app back action.
  assert.deepEqual(await read(),{count:0,name:'夏季展览',files:[file]});
  await page.reload();
  await button('帮你管').click();
  await open();
  assert.equal(await name.inputValue(),'夏季展览');
  assert.equal(await title.inputValue(),'预约展厅');
  await button('移除 '+file,setup).waitFor();
  await close();
  assert.deepEqual(await read(),{count:0,name:'夏季展览',files:[file]});
  await page.reload();
  await button('帮你管').click();
  await open();
  assert.equal(await name.inputValue(),'夏季展览');
  assert.equal(await title.inputValue(),'预约展厅');
  await button('移除 '+file,setup).click();
  await close();
  assert.deepEqual((await read()).files,[]);

  // A draft saved by the former multi-step intake must never create unseen tasks.
  await page.evaluate(async()=>{
    const {emptyProjectDraft,storeProjectDraft}=await import('/src/data/projectIntake.ts');
    await storeProjectDraft('guided-project',{...emptyProjectDraft(),name:'冬季展览',step:3,owner:'展览组',
      supplement:'保留旧稿补充',tasks:[{key:'prep',title:'旧稿任务',expected:'核对清单',include:true,
        deps:[],owner:'me',lineIds:[],phase:'准备'}]});
  });
  await open();
  assert.equal(await setup.getByLabel('已保存的补充').inputValue(),'保留旧稿补充');
  assert.equal(await setup.getByLabel('负责人').inputValue(),'展览组');
  await setup.getByText('旧稿任务',{exact:true}).waitFor();
  await button('创建项目',setup).click();
  await setup.getByRole('alert').filter({hasText:'项目目标'}).waitFor();
  assert.equal((await read()).count,0);
  const keep=setup.getByRole('checkbox',{name:'沿用草稿中的任务'});
  await keep.uncheck();
  await title.fill('核对新清单');
  await close();
  await open();
  assert.ok(!await keep.isChecked());
  assert.equal(await title.inputValue(),'核对新清单');
  await page.setViewportSize({width:1280,height:900});
  await setup.locator('summary').click();
  await setup.getByLabel('已保存的补充').waitFor({state:'hidden'});
  await page.screenshot({path:path.join(output,'recovered.png'),animations:'disabled'});
  await button('创建项目',setup).click();
  await setup.waitFor({state:'hidden'});
  // Check what an independent launch reads, including persisted task choices.
  await page.reload();
  await button('帮你管').waitFor();
  const projects=await page.evaluate(async()=>{
    const {localDataSource} = await import('/src/data/repository.ts');
    return (await localDataSource.listProjects()).map(s=>({name:s.project.name,tasks:Object.values(s.tasks).map(t=>t.title)}));
  });
  assert.deepEqual(projects,[{name:'冬季展览',tasks:['核对新清单']}]);
  assert.equal((await read()).name,undefined);
  assert.deepEqual(errors,[]);
  console.log('PASS 新建抽屉和项目列表共用草稿，长文件名、附件移除、旧任务选择和首次创建通过。');
});
