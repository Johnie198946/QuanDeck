import {seedReplyThreads} from './note-reply-fixture.mjs';
import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8500);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const library=page.getByRole('button',{name:'帮你记',exact:true});
  await library.waitFor();
  const title='双城行程测试';
  const latestTask=await seedReplyThreads(page,title);
  await page.reload();
  await library.click();
  await page.getByRole('button',{name:title,exact:true}).click();
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  const work=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const rows=work.locator('.qn-work-row[data-comment-kind=task]');
  const pins=page.locator('.qn-comment-pin[data-comment-kind=task]');
  const first=rows.first().locator('.qn-work-open'),second=rows.last().locator('.qn-work-open');
  await first.waitFor();
  assert.equal(await rows.count(),2);
  assert.equal(await editor.locator('.qnr-record').count(),0);
  assert.equal(await work.locator('.qn-work-text').count(),0);
  assert.match(await first.innerText(),/第一次查询/);
  assert.match(await second.innerText(),/第二次查询/);
  // Equal titles and quotes must still navigate to two separate task identities.
  await pins.nth(1).waitFor();
  assert.equal(await pins.count(),2);
  const order=await pins.evaluateAll(list=>list.map((el,i)=>[el.getBoundingClientRect().top,i]).sort((a,b)=>a[0]-b[0]).map(pair=>pair[1]));
  const result=work.locator('.qn-work-text');
  await pins.nth(order[0]).press('Enter');
  await result.getByText(/第一次查询/).first().waitFor();
  assert.equal(await first.getAttribute('aria-expanded'),'true');
  const versions=work.getByLabel('选择历史回复');
  await versions.selectOption({index:1});
  await result.getByText('上一轮回复。',{exact:true}).waitFor();
  assert.equal(await result.count(),1);
  await work.getByRole('button',{name:'回到最新'}).press('Enter');
  await result.getByText(/第一次查询/).first().waitFor();
  await page.keyboard.press('Escape');
  await pins.nth(order[0]).and(page.locator(':focus')).waitFor();
  await pins.nth(order[1]).click();
  // A partial table with no parsed flight or price must be readable directly.
  await result.getByText(/第二次查询/).first().waitFor();
  assert.equal(await result.locator('.qnr-original-reply,.qfc-agent-empty').count(),0);
  assert.equal(await result.getAttribute('data-clip-task'),latestTask);
  assert.equal(await second.getAttribute('aria-expanded'),'true');
  assert.equal(await result.getByRole('table').count(),1);
  assert.equal(await first.getAttribute('aria-expanded'),'false');
  assert.equal(await versions.count(),0);
  assert.equal(await page.locator('.qn-comment-connections').count(),0);
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/latest-result.png'});
  // A follow-up is in progress. The last completed turn must remain readable,
  // without also presenting it as the new answer to the current request.
  await page.evaluate(async taskId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {projects}=JSON.parse(localStorage.getItem('quandeck.projects.v1'));
    const projectId=Object.keys(projects).find(id=>projects[id].tasks[taskId]);
    api.mutateRuntimeProject(projectId,project=>{
      const task=project.tasks[taskId],at=new Date().toISOString();
      task.sessionIds.push('followup');
      project.sessions.followup={id:'followup',taskId,agentId:'codex',origin:'dispatch',title:'比较机票',
        subAgents:[],tokens:null,step:null,status:'running',startedAt:at,lastActivity:at,
        dispatchPhase:'acknowledged',rounds:[],runtime:{runId:'followup',relay:true,
          purpose:'execution',projectId,taskId,connection:{tool:'codex',connectionId:'test'},acceptedAt:at,taskInputIds:[task.inputs[0].id]}};
    });
  },latestTask);
  await page.reload();
  await library.click();
  await page.getByRole('button',{name:title,exact:true}).click();
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  await work.locator('.qn-work-running').first().press('Enter');
  await work.getByRole('progressbar').waitFor();
  await work.getByText('上次回复',{exact:true}).waitFor();
  assert.equal(await work.getByText('最新回复',{exact:true}).count(),0);
  await result.getByText(/第二次查询/).first().waitFor();
  assert.equal(await result.locator('.qnr-original-reply,.qfc-agent-empty').count(),0);
  assert.match(await result.innerText(),/第二次查询/);
  assert.equal(await result.getAttribute('data-clip-task'),latestTask);
  assert.equal(await result.count(),1);
  if(process.env.QUANDECK_UI_OUTPUT)await work.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/followup-work.png'});
  assert.deepEqual(errors,[]);
  console.log('Latest reply, document order, passage navigation, duplicate requests, keyboard history and jump passed.');
} finally {
  await browser.close();
}
