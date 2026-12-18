import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1512,height:945},locale:'zh-CN'});
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',reason=>errors.push(reason.message));
  await page.addInitScript(()=>{
    window.promptRuns=[];
    Object.defineProperty(window,'LanguageModel',{configurable:true,value:{
      availability:async()=>'available',
      create:async options=>({destroy(){},promptStreaming(payload){
        const question=JSON.parse(payload).问题;
        window.promptRuns.push({question,instruction:options.initialPrompts[0].content,context:JSON.parse(JSON.parse(payload).资料)});
        const text=question.includes('把下午改掉')
          ? '## Day 2 看展\n- 下午参观展览'
          : '## Day 1 沿河\n- 清晨沿河散步\n- 傍晚逛旧码头\n\n## Day 2 老城\n- 下午逛书店';
        return new ReadableStream({start(controller){controller.enqueue(text);controller.close();}});
      }}),
    }});
  });
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4719');
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await page.evaluate(async()=>{
    const {localDataSource}=await import('/src/data/repository.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {analysisNoteId}=await import('/ui/workbench/projectAnalysisNotes.ts');
    const {projectId}=await localDataSource.createProject({name:'海岸漫步'});
    const now=new Date().toISOString();
    const id=analysisNoteId(projectId);
    await mutateKnowledge(library=>library.notes.push({id,title:'海岸漫步',body:'旅行项目',createdAt:now,updatedAt:now,revision:1,history:[],attachments:[],expansions:[]}));
    window.analysisId=id;
  });
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管'}).click();
  await page.locator('.qr-project-open').filter({hasText:'海岸漫步'}).click();
  await page.getByRole('button',{name:'项目对话'}).click();
  async function send(question) {
    await page.locator('textarea.qpc-input, .qpc-chat textarea').last().fill(question);
    await page.getByRole('button',{name:'发送消息'}).click();
    const turn=page.locator('.qpc-turn').filter({hasText:question});
    await turn.locator('.qpc-user').getByText(question,{exact:true}).waitFor();
    await turn.getByRole('button',{name:'收藏',exact:true}).click();
    await page.getByRole('button',{name:'加入旅行攻略'}).click();
  }
  const plan=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.title==='海岸漫步').projectTripPlan);
  await send('请做两天的旅行攻略');
  await page.getByRole('button',{name:'加入攻略',exact:true}).waitFor();
  assert.equal(await plan(),undefined);
  await page.getByRole('button',{name:'加入攻略',exact:true}).click();
  await page.getByText('收藏已加入旅行攻略').waitFor();
  const first=await plan();
  assert.equal(first.days.length,2);
  assert.match(first.days[0].items.map(i=>i.body).join('\n'),/清晨沿河散步/);
  await send('把下午改掉，去看展');
  const lastRun=await page.evaluate(()=>window.promptRuns.at(-1));
  assert.match(lastRun.instruction,/核心体验/);
  assert.match(lastRun.context.已保存的旅行攻略,/下午逛书店/);
  await page.getByLabel('安排到').selectOption('replace-days');
  await page.getByRole('button',{name:'加入攻略',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'替换这些日期的安排？'});
  await dialog.waitFor();
  assert.deepEqual(await plan(),first);
  await dialog.getByRole('button',{name:'替换日期',exact:true}).click();
  await page.getByText('收藏已加入旅行攻略').waitFor();
  const second=await plan();
  assert.deepEqual(second.days[0],first.days[0]);
  assert.equal(second.days.length,2);
  assert.match(JSON.stringify(second.days[1]),/下午参观展览/);
  assert.doesNotMatch(JSON.stringify(second.days[1]),/下午逛书店/);
  await page.reload();
  assert.deepEqual(await plan(),second);
  assert.deepEqual(errors,[]);
  console.log('Travel conversations: preview, saved itinerary context, explicit Day 2 replacement, Day 1 identity, and durable reload passed with a synthetic browser model.');
} finally {
  await browser.close();
}
