import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
import {collectionPage} from './fixtures/external-collection.mjs';

const out=process.env.QUANDECK_UI_OUTPUT;
if(out)await mkdir(out,{recursive:true});
const shot=(page,name)=>out&&page.screenshot({path:join(out,name+'.png'),animations:'disabled',scale:'css'});
const target='选址记录',excerpt='北门步行到车站需要八分钟。',draft='今天补录，暂未保存。';
const url='https://example.org/open-day?id=8&line=main_hall#north-wing';

async function collectForWork(newPage){
  const {page,button,capture,picker,notes,close}=await collectionPage(newPage);
  const picture='https://example.org/pictures/north.png?id=fixture';
  const requests=[];
  page.on('request',request=>{if(request.url().startsWith('https://example.org/'))requests.push(request.url());});
  const seed=await page.evaluate(async title=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {createStudio}=await import('/src/data/studioStore.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {projectId:project}=await api.createProject({name:'冬季展览'});
    const get=()=>api.getProjectSnapshot(project);
    const created=await api.updateProjectPlanning(project,{kind:'subproject',action:'add',name:'北区会场',
      expectedRevision:(await get()).projectPlanning?.revision??0});
    if(!created.ok)throw Error(created.message);
    const sub=(await get()).projectPlanning.subprojects.find(g=>g.name==='北区会场').id;
    const {projectId:other}=await api.createProject({name:'夏季展览'});
    await createStudio(blankNote('summer'),title+'\n另外的场地。',false,true,undefined,[],undefined,{owner:{project:other},refs:[]});
    const work=await createStudio(blankNote('winter'),title+'\n保留原文。\n\n只留在笔记的个人备注。',false,true,undefined,[],undefined,{owner:{project,sub},refs:[]});
    await mutateKnowledge(lib=>{
      for(const extra of [{id:'archived',archivedAt:work.createdAt},{id:'spec',specProjectId:project},
        {id:'project-analysis-'+'f'.repeat(64)}]){
        lib.notes.push({...blankNote(),...extra,title:'不可选文章',body:'勿写入'});
      }
    });
    return work;
  },target);
  await page.reload();
  await page.waitForFunction(()=>!!window.collect);
  await button('帮你记').click();
  await button(target).first().click();
  const root=page.locator('.qdw-root');
  const editable=root.locator('[data-focus].editable').filter({hasText:'保留原文'}).first();
  await editable.focus();
  await page.keyboard.press('End');
  await page.keyboard.insertText(draft);
  await page.evaluate(({excerpt,url})=>{
    window.collect({text:excerpt});window.collect({text:url});
  },{excerpt,url});
  const search=picker.getByRole('searchbox');
  await search.waitFor();
  assert.equal(await button(target,picker).count(),2);
  assert.equal(await button('不可选文章',picker).count(),0);
  await picker.getByText('还有 1 条待确认').waitFor();
  await shot(page,'same-name');
  await search.fill('冬季展览');
  assert.equal(await button(target,picker).count(),1);
  assert.match(await button(target,picker).innerText(),/冬季展览.*北区会场.*工作笔记/);
  await search.press('ArrowDown');
  assert.ok(await button(target,picker).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('ArrowUp');
  assert.ok(await search.evaluate(el=>el===document.activeElement));
  await search.press('ArrowDown');
  await page.keyboard.press('Enter');
  await picker.getByText(url,{exact:true}).waitFor();
  assert.equal(await search.inputValue(),'');
  const work=async()=>(await notes()).find(n=>n.id==='winter');
  const saved=await work();
  assert.ok(saved.body.includes(draft));
  assert.ok(saved.body.endsWith(excerpt));
  assert.equal(saved.studio.work.bodyRevision,saved.revision);
  assert.deepEqual(saved.studio.work.ids.slice(0,2),seed.studio.work.ids);
  assert.deepEqual(saved.studio.work.owner,seed.studio.work.owner);
  assert.equal((await notes()).find(n=>n.id==='summer').body,'另外的场地。');
  await search.fill('北区会场');
  await button(target,picker).click();
  await close();
  await root.getByText(excerpt,{exact:true}).filter({visible:true}).first().waitFor();
  const savedLink=root.locator('a:visible').filter({hasText:'open-day'}).first();
  await savedLink.waitFor();
  assert.equal(await savedLink.getAttribute('href'),url);
  await shot(page,'work-appended');
  await capture(picture);
  await search.fill('北区会场');
  await button(target,picker).click();
  await close();
  await page.reload();
  await button('帮你记').click();
  if(!await root.isVisible())await button(target).first().click();
  await savedLink.waitFor();
  assert.equal(await savedLink.getAttribute('href'),url);
  assert.ok((await work()).body.includes(draft));
  await savedLink.click();
  assert.deepEqual(await page.evaluate(()=>window.openedPages),[],'a plain click places the caret in the editable paper');
  const openModifier=process.platform==='darwin'?'Meta':'Control';
  await savedLink.click({modifiers:[openModifier]});
  assert.deepEqual(await page.evaluate(()=>window.openedPages),[url]);
  await savedLink.evaluate(link=>{
    link.closest('[contenteditable]').focus();
    const range=document.createRange();
    range.setStart(link.firstChild,1);range.collapse(true);
    getSelection().removeAllRanges();getSelection().addRange(range);
  });
  await page.keyboard.press(openModifier+'+Enter');
  assert.deepEqual(await page.evaluate(()=>window.openedPages),[url,url]);
  assert.ok((await work()).body.includes(draft));
  const plainPicture=root.locator('a:visible').filter({hasText:'north.png'}).first();
  await plainPicture.scrollIntoViewIfNeeded();
  assert.equal(await plainPicture.getAttribute('href'),picture);
  assert.equal(await root.locator('img[src*="north.png"]').count(),0);
  assert.deepEqual(requests,[]);
  const marker='- [ ] 网页原文，不能自动建立待办。';
  await capture(marker);
  await search.fill('冬季展览');
  await button(target,picker).click();
  await close();
  await root.getByText(marker,{exact:true}).filter({visible:true}).first().waitFor();
  assert.equal((await work()).todos?.length??0,0);
  assert.equal((await work()).studio.turns.length,0);

  // Use the new project task picker to take just the chosen excerpt.
  await button('帮你管').click();
  await button('新建项目',page.locator('main.qdesk:visible')).click();
  const form=page.locator('main.qp-quick:visible');
  await form.getByLabel('项目名称').fill('外站资料整理');
  await form.getByLabel('第一项任务').fill('核对进场时间');
  await button('选择笔记',form).click();
  const materials=page.getByRole('dialog',{name:'选择任务素材'});
  await materials.getByLabel('搜索笔记',{exact:true}).fill('北门步行');
  await button('从笔记取材 · '+target,materials).click();
  await materials.locator('.qprep-options button').filter({hasText:excerpt}).click();
  await capture('任务确认中临时收藏');
  await button('行前调研',picker).click();
  await close();
  await materials.waitFor();
  assert.equal(await materials.locator('.qprep-cut').count(),1);
  assert.ok((await notes()).find(n=>n.id==='route').body.endsWith('任务确认中临时收藏'));
  await shot(page,'task-selection');
  await button('确认素材',materials).click();
  await button('创建项目',form).click();
  await button('打开任务：核对进场时间').click();
  const drawer=page.locator('dialog.qps-task-drawer:visible');
  await drawer.locator('.qtm-pinned summary').click();
  const savedTask=await drawer.locator('.qtm-pinned pre').innerText();
  assert.ok(savedTask.includes(excerpt));
  assert.ok(!savedTask.includes('个人备注')&&!savedTask.includes(url)&&!savedTask.includes(draft));
  assert.deepEqual(await page.evaluate(()=>[window.previews,window.turns]),[[],[]]);
  await shot(page,'task-saved');
  console.log('PASS focused work draft, FIFO, same title, keyboard, stable IDs, reload, literal text, task selection, pending dialog');
}

await withBrowser(collectForWork);
