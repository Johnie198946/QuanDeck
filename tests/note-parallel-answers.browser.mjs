import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
const output=process.env.QUANDECK_UI_OUTPUT;
const key='quandeck.personal-knowledge.v1';
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const snap=async name=>{if(output)await page.screenshot({path:output+'/'+name+'.png'});};
page.setDefaultTimeout(12000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try {
  await page.goto(url);
  await button(page,'帮你记').first().waitFor({timeout:60000});
  const project=await page.evaluate(async key=>{
    const {localDataSource}=await import('/src/data/repository.ts');
    const {projectId}=await localDataSource.createProject({name:'日本行程'});
    const at=new Date().toISOString();
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify(['codex','claude'].map((tool,i)=>({
      id:tool,connectionId:'test-'+tool,tool,displayName:i?'Claude':'Codex',projectPath:'/example',configuredAt:at
    }))));
    const note={id:'parallel-answers',title:'大阪的第一天',body:'**从关西机场怎么去难波？**\n\n**难波的车站**',createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]};
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    return projectId;
  },key);
  await page.reload();
  await button(page,'帮你记').first().click();
  await button(page,'大阪的第一天').click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  await editor.waitFor();
  await page.evaluate(key=>{
    const listeners=new Set();
    const jobs=window.jobs=[];
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(before!==localStorage.getItem(key))return false;
        localStorage.setItem(key,after);return true;
      },
      onNoteAnswerProgress:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);},
      expandKnowledge:input=>input.notePurpose?.startsWith('story-map')?Promise.resolve({answer:'{}',sourceIds:[]}):new Promise(resolve=>jobs.push({input,
        emit:text=>listeners.forEach(fn=>fn({requestId:input.requestId,noteId:input.noteId,text,stage:'responding'})),
        finish:answer=>resolve({answer,agentConnectionId:input.agentConnectionId||'test-codex',
          discussionProjectId:input.discussionProjectId,discussionProjectName:input.discussionProjectId?'日本行程':undefined,sourceIds:[]})
      })),
    };
  },key);
  async function select(locator) {
    await locator.evaluate(node=>{
      const range=new Range();range.selectNodeContents(node);
      const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
    });
  }
  const drawer=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
  await editor.focus();
  await select(editor.locator('strong').first());
  await button(page,'就这段提问').click();
  await drawer.getByLabel('补充问题').fill('大巴在哪上车？');
  await button(drawer,'选择项目背景').click();
  await button(drawer,'日本行程').click();
  await button(drawer,'发送问题').click();
  await page.waitForFunction(()=>window.jobs.length===1);
  assert.equal(await page.evaluate(()=>window.jobs[0].input.discussionProjectId),project);
  await page.evaluate(()=>window.jobs[0].emit('先去一楼的巴士站。'));
  const stream=drawer.locator('[data-stream-snapshot]');
  await stream.waitFor();
  await select(stream.locator('p').first());
  await button(page,'收藏选段到项目').click();
  const favorite=page.getByRole('dialog',{name:'收藏到项目'});
  await favorite.waitFor();
  await page.evaluate(()=>window.jobs[0].emit('现在有新内容。'));
  if(!await button(favorite,'收藏到 1 个项目').isVisible()){
    await favorite.getByRole('combobox',{name:'搜索项目名'}).fill('日本行程');
    await favorite.getByRole('option',{name:'日本行程',exact:true}).click();
  }
  await button(favorite,'收藏到 1 个项目').click();
  await favorite.waitFor({state:'detached'});
  const saved=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0],key);
  assert.equal((await saved()).records[0].body,'先去一楼的巴士站。');
  await editor.focus();
  await select(editor.locator('strong').last());
  await button(page,'就这段提问').click();
  await drawer.getByLabel('补充问题').fill('下车后还要步行几分钟？');
  const picker=drawer.getByLabel('选择回答者',{exact:true});
  assert.equal(await picker.inputValue(),'@auto');
  await picker.click();
  assert.deepEqual(await picker.locator('option').allTextContents(),['auto','Codex','Claude']);
  assert.equal(await picker.evaluate(el=>getComputedStyle(el).fontWeight),'400');
  await snap('answer-agents');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  assert.equal(await picker.inputValue(),'claude');
  assert.equal(await page.evaluate(()=>window.jobs.length),1);
  await button(drawer,'发送问题').click();
  await page.waitForFunction(()=>window.jobs.length===2);
  assert.equal(await page.evaluate(()=>window.jobs[1].input.agentConnectionId),'test-claude');
  assert.equal(await drawer.locator('.qn-work-wait').count(),2);
  await drawer.getByText('现在有新内容。').waitFor();
  await page.evaluate(()=>window.jobs[1].finish('走路约五分钟。'));
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].expansions.length===1,key);
  assert.ok(await stream.isVisible());
  await drawer.getByRole('button',{name:/收起回答 · 下车后/}).waitFor();
  await drawer.getByText('走路约五分钟。',{exact:true}).waitFor();
  await drawer.getByRole('button',{name:/收起回答 · 下车后/}).click();
  await page.evaluate(()=>window.jobs[0].finish('从**一楼巴士站**上车，先确认目的地和站台。'));
  await drawer.getByRole('button',{name:/查看回答 · 大巴在哪/}).click();
  await drawer.getByText('一楼巴士站',{exact:true}).waitFor();
  assert.deepEqual((await saved()).expansions.map(a=>a.question),['大巴在哪上车？','下车后还要步行几分钟？']);
  await drawer.getByRole('button',{name:/查看回答 · 下车后/}).click();
  await select(drawer.locator('[data-experience-answer] p').first());
  await button(page,'就这段提问').click();
  const ask=page.getByRole('dialog',{name:'就这段提问'});
  await ask.getByLabel('补充问题').fill('如果带着大件行李呢？');
  const follow=ask.getByLabel('选择回答者',{exact:true});
  assert.equal(await follow.inputValue(),'claude');
  await follow.selectOption('@auto');
  assert.equal(await follow.inputValue(),'@auto');
  await snap('answer-selection');
  await button(ask,'发送问题').click();
  await page.waitForFunction(()=>window.jobs.length===3);
  assert.equal(await page.evaluate(()=>window.jobs[2].input.agentConnectionId),'test-codex');
  assert.equal(await page.evaluate(()=>window.jobs[2].input.parentAnswerId),(await saved()).expansions[1].id);
  await button(drawer,'停止本次回答').click();
  await page.evaluate(()=>window.jobs[2].finish('不要写回这条内容'));
  await drawer.getByRole('button',{name:/收起回答 · 下车后/}).click();
  assert.equal((await saved()).expansions.length,2);
  assert.equal((await saved()).records[0].body,'先去一楼的巴士站。');
  assert.deepEqual(errors,[]);
  console.log('parallel answers, Agent, project, stream bookmark, selected follow-up and stop passed');
} catch(error) {
  await snap('parallel-error');
  console.error(errors,await page.evaluate(()=>window.jobs?.map(j=>[j.input.question,j.input.notePurpose])));
  throw error;
}
});
