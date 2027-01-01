// Real project, collaboration and revision commands with isolated desktop file pickers.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {settingsUI} from './fixtures/settings.mjs';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/settings';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1280,height:860},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(20000);
  const {button,launch,dialog,panel,click,shown,press,snapshot,open,switchTo,close,fits}=settingsUI(page,output);
  const top=page.locator('dialog[open]').last();
  const disclosure=label=>panel.locator('summary').filter({hasText:label}).first().click();
  const upload=text=>panel.getByLabel('预览修订文件').setInputFiles({name:'tasks.json',mimeType:'application/json',buffer:Buffer.from(text)});

  async function seed() {
    await seedNoteAgentSession(page);
    await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
    await launch.waitFor();
    return page.evaluate(async()=>{
      const {api,projectId}=window.inboxTest;
      const check=value=>{if(!value?.ok)throw Error(value?.message||'command failed');return value;};
      const target=check(await api.createProject({name:'收件项目'})).projectId;
      check(await api.switchProject(projectId));
      const cmd=async(type,payload,taskId)=>{
        const snap=await api.load();
        const expectedVersion=taskId?snap.collaboration.tasks[taskId].version:undefined;
        return check(await api.collaborate({type,taskId,payload,expectedVersion,projectId,idempotencyKey:crypto.randomUUID()})).resourceId;
      };
      const task=title=>cmd('create_task',{title,goal:'完成任务',criteria:['核验成果'],owner:'me'});
      const key=await task('旅行路线');
      const submissionId=await cmd('submit',{title:'路线清单',body:'周末路线建议',sourceIds:[]},key);
      await cmd('review',{submissionId,verdict:'accepted',checks:[true],note:'已核验'},key);
      const editable=await task('选择酒店');
      window.files=[];
      window.deletes=[];
      window.previewFailure=true;
      Object.assign(window.quandeckDesktop,{
        exportProject:async id=>{window.exported=id;},
        saveProjectDocument:async file=>{window.files.push(file);return '/fixture/'+file.title+'.'+file.format;},
        previewProjectDeletion:async id=>{
          if(window.previewFailure)throw Error('请重新读取删除范围');
          return {token:'reviewed-'+id,backupCount:2,projectName:'旅行计划'};
        },
        deleteProjectPermanently:async(id,token)=>{
          window.deletes.push({id,token});
          throw Error('项目已更新，请再次确认');
        },
      });
      return {target,editable,projectId};
    });
  }
  try {
    const {target,editable,projectId}=await seed();
    await open('数据管理');
    await disclosure('当前项目');
    await shown('导出交接文件');
    await shown('在项目文件夹生成可直接阅读的明文副本。');
    await click('查看记忆');
    await top.getByLabel('切换记忆项目').waitFor();
    for(const item of ['协作黑板','方向与规范','复盘经验','任务台账']) {
      await click(item,top);
      assert.equal(await button(item,top).getAttribute('aria-pressed'),'true');
    }
    await top.getByLabel('切换记忆项目').selectOption(target);
    await top.getByLabel('切换记忆项目').selectOption(projectId);
    await press('Escape');
    await dialog.waitFor();
    assert(await button('查看记忆',panel).evaluate(e=>document.activeElement===e));
    await click('导出');
    await shown('已导出当前版本，请妥善保管副本。');
    assert.equal(await page.evaluate(()=>window.exported),projectId);
    await click('导出修订文件');
    await shown('已保存到');
    const file=await page.evaluate(()=>window.files.at(-1));
    assert.equal(file.projectId,projectId);
    const revisions=JSON.parse(file.text);
    await upload(file.text);
    await shown('无需修订');
    revisions.tasks.find(t=>t.key===editable).goal='对比两家酒店的交通';
    const changed=JSON.stringify(revisions);
    for (const [content,reason] of [['{','不是有效 JSON'],['x'.repeat(2000001),'文件不能超过'],[JSON.stringify({...revisions,projectId:target}),'格式或项目不匹配']]) {
      await upload(changed);
      await shown('1 项任务修订');
      await upload(content);
      await shown(reason);
      assert.equal(await button('采用修订',panel).count(),0,'stale preview was cleared');
    }
    await upload(changed);
    await disclosure('选择酒店');
    await shown('对比两家酒店的交通');
    await click('取消');
    await upload(changed);
    await click('采用修订');
    await button('采用修订',panel).waitFor({state:'hidden'});
    const saved=await page.evaluate(async()=>JSON.parse(await window.inboxTest.api.exportTaskRevisions(window.inboxTest.projectId)));
    assert.equal(saved.tasks.find(t=>t.key===editable).goal,'对比两家酒店的交通');
    await upload(changed);
    await shown('项目已更新');
    console.log('PASS project memory, four views, switch, handoff, export, preview invalidation, adoption, stale revision rejected');

    await disclosure('成果授权');
    const picker=panel.getByLabel('允许哪个项目引用');
    await picker.selectOption(target);
    await disclosure('选择成果');
    await panel.getByLabel('筛选成果').fill('无结果');
    await shown('没有匹配的成果');
    await panel.getByLabel('筛选成果').fill('路线');
    const item=panel.getByRole('checkbox',{name:/路线清单/});
    await item.check();
    await snapshot('grant');
    await click('授权引用');
    await shown('已授权，7 天后到期');
    const grants=()=>page.evaluate(async()=>Object.values((await window.inboxTest.api.load()).collaboration.governance.grants));
    assert.equal((await grants())[0].targetProjectId,target);
    await switchTo('个人资料');
    await switchTo('数据管理');
    await disclosure('当前项目');
    await disclosure('成果授权');
    await click('撤销');
    await shown('授权已撤销');
    assert((await grants())[0].revokedAt);
    assert.equal(await button('撤销',panel).count(),0);
    await click('删除项目 旅行计划');
    await shown('请重新读取删除范围');
    await page.evaluate(()=>window.previewFailure=false);
    await click('删除项目 旅行计划');
    await shown('2 份登记备份',top);
    await click('取消',top);
    assert.deepEqual(await page.evaluate(()=>window.deletes),[]);
    await click('删除项目 旅行计划');
    await click('删除',top);
    await shown('项目已更新，请再次确认',top);
    assert.deepEqual(await page.evaluate(()=>window.deletes),[{id:projectId,token:'reviewed-'+projectId}]);
    assert(await button('删除',top).isDisabled());
    await press('Escape');
    await dialog.waitFor();
    await disclosure('选择成果');
    for(const width of [1280,768,390,320]){
      await page.setViewportSize({width,height:630});
      await fits('project controls '+width);
    }
    await close();
    assert.deepEqual(errors,[]);
    console.log('PASS grants filtered, saved, re-opened and revoked, deletion retry, cancel and stale token, compact layout');
  } catch(error) {
    console.error(errors,(await page.locator('dialog[open]').allInnerTexts()).map(t=>t.slice(-720)));
    await page.screenshot({path:output+'/settings-project-failure.png'});
    throw error;
  }
});
