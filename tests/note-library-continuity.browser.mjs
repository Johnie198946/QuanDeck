import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({channel:'chrome', headless:true});
const page = await browser.newPage({viewport:{width:1320,height:820},locale:'zh-CN',reducedMotion:'reduce'});
const errors = [];
page.on('pageerror', error=>errors.push(error.message));
page.setDefaultNavigationTimeout(60000);
const button = (name,scope=page) => scope.getByRole('button',{name,exact:typeof name==='string'});
const nav = page.getByRole('navigation',{name:'主导航'});
const collection = page.getByRole('region',{name:'项目资料',exact:true});
const title = '松林观察手记';
const excerpt = '避雨亭旁有两处新的巢穴。';
const raw = () => page.evaluate(async()=>{
  const {readKnowledge} = await import('/src/data/knowledgeStore.ts');
  const {notes,manualGraphLinks} = await readKnowledge();
  const note = notes.find(n=>n.id==='forest');
  return {body:note.body,links:manualGraphLinks,records:note.records.map(r=>r.body)};
});

try {
  await page.goto(origin);
  await nav.waitFor({timeout:60000});
  await page.evaluate(async({title,excerpt})=>{
    if (window.quandeckDesktop || localStorage.getItem('quandeck.personal-knowledge.v1')) throw Error('Use an isolated browser profile');
    const {localDataSource} = await import('/src/data/repository.ts');
    const {collectNoteSelection,mutateKnowledge} = await import('/src/data/knowledgeStore.ts');
    const {makeSelection} = await import('/src/data/knowledgeNotes.ts');
    const {projectId} = await localDataSource.createProject({name:'林间走访'});
    const at = new Date().toISOString();
    const initial = {createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]};
    await mutateKnowledge(library=>{
      library.notes.push({...initial,id:'forest',title,body:excerpt},{...initial,id:'pond',title:'春日池塘',body:'池边开了小花。'});
      library.manualGraphLinks = [['forest','pond']];
    });
    await collectNoteSelection({id:projectId,name:'林间走访'},'forest',makeSelection(excerpt,0,excerpt.length),'林边记录');
  },{title,excerpt});
  const expected = {body:excerpt,links:[['forest','pond']],records:[excerpt]};
  await page.reload();
  await button('项目管理',nav).click();
  await button('打开项目：林间走访').click();
  await button('资料与成果',page.getByRole('navigation',{name:'项目空间页面'})).click();
  await button('资料收藏').click();
  const search = collection.getByRole('textbox',{name:'搜索项目资料'});
  await search.fill('避雨亭');
  await button('林边记录',collection).click();
  const source = collection.getByTitle('打开来源笔记');
  await source.click();
  const editor = page.getByRole('textbox',{name:'笔记正文'});
  await editor.getByText(excerpt,{exact:true}).first().waitFor();
  await button('返回项目').click();
  await collection.getByRole('article',{name:'资料阅读'}).waitFor();
  await source.and(page.locator(':focus')).waitFor();
  assert.equal(await search.inputValue(),'避雨亭');
  assert.deepEqual(await raw(),expected);

  await page.keyboard.press('Control+k');
  const field = page.getByRole('textbox',{name:'搜索项目、笔记、任务或成果'});
  await field.fill(title);
  await field.press('Enter');
  const results = page.getByRole('list',{name:'查找结果'});
  const result = button(new RegExp(title),results).first();
  await result.click();
  await editor.waitFor();
  await page.setViewportSize({width:390,height:820});
  await button('返回搜索结果').click();
  await result.and(page.locator(':focus')).waitFor();
  assert.equal(await field.inputValue(),title);
  await page.setViewportSize({width:1320,height:820});
  await button('展开导航').click();
  await button('帮你想',page.getByRole('dialog',{name:'工作台导航'})).click();
  await page.getByRole('main',{name:'帮你想'}).waitFor();
  await button('展开导航').click();
  await button('笔记库',page.getByRole('dialog',{name:'工作台导航'})).click();
  await button('春日池塘').waitFor();
  await button(title).click();
  await editor.waitFor();
  await page.reload();
  await nav.waitFor();
  assert.deepEqual(await raw(),expected);
  assert.deepEqual(errors,[]);
  console.log('PASS source note return and focus, search state, current note library, saved text and historical manual links after reload');
} finally {
  await browser.close();
}
