// Synthetic local projects only. Opening Sources must not change the note or send a request.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
const key='quandeck.personal-knowledge.v1',title='开幕日安排',project='春季展览',other='秋季展览';
const browser=await chromium.launch(process.platform==='darwin'
  ?{executablePath:join(homedir(),'.codex/browser-tests/chromium')}:{headless:true});
let context;
try{
  context=await browser.newContext({viewport:{width:1512,height:876},locale:'zh-CN',reducedMotion:'reduce'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const sheet=page.locator('.paper.sources');
  const dialog=page.getByRole('dialog',{name:'项目与参考资料'});
  const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='current'),key);
  async function shot(name){
    if(out){await mkdir(out,{recursive:true});await page.screenshot({path:join(out,name+'.png'),animations:'disabled'})}
  }
  async function open(){
    await page.reload();
    await button('帮你记').waitFor({timeout:45000});
    await page.evaluate(key=>{
      const unexpected=()=>{sessionStorage.setItem('unexpected-agent','1');throw Error('Unexpected Agent request')};
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(a,b)=>{
          if(localStorage.getItem(key)!==a)return false;
          localStorage.setItem(key,b);return true;
        },
        onNoteAnswerProgress:()=>()=>{},composeStudio:unexpected,askWorkspaceChat:unexpected,answerNote:unexpected,
      };
    },key);
    await button('帮你记').click();
    await button(title).first().click();
    await page.getByRole('tab',{name:'来源',exact:true}).click();
    await sheet.waitFor();
  }
  async function choose(name){
    await page.locator('.projectName').press('Enter');
    await button(name,dialog).click();
    await button('确认',dialog).press('Enter');
    await dialog.waitFor({state:'hidden'});
  }

  await page.goto(url);
  await button('帮你记').waitFor({timeout:45000});
  const ids=await page.evaluate(async({key,title,project,other})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {newStudio}=await import('/src/data/studioStore.ts');
    const {projectId:first}=await api.createProject({name:project,description:'上午九点开馆，南门入场。'});
    const {projectId:second}=await api.createProject({name:other,description:'秋季活动地点另行通知。'});
    const {projectId:empty}=await api.createProject({name:'新建展览'});
    await api.updateProjectPlanning(first,{kind:'subproject',action:'add',name:'布展组',expectedRevision:0});
    const sub=(await api.listProjects()).find(s=>s.project.id===first).projectPlanning.subprojects[0].id;
    await api.createTaskWithAttachments('核对入场券',[],first);
    const note=(id,title,body,owner)=>({...blankNote(),id,title,body,
      studio:{...newStudio(body,false),work:{owner,refs:[]}}});
    const notes=[
      note('current',title,'待讨论的开幕词'),
      note('other','志愿者安排','八点到场布置。',{project:first}),
      note('sub','布展清单','展板靠东墙。',{project:first,sub}),
      {...note('retired','旧安排','已撤销的旧方案',{project:first}),archivedAt:new Date().toISOString()},
    ];
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes}));
    return {first,second,empty,sub};
  },{key,title,project,other});
  await open();
  await choose(project);
  const linked=await read();
  assert.equal(linked.studio.work.owner.project,ids.first);
  assert.deepEqual(linked.studio.work.refs,[]);
  await shot('owner');
  assert.match(await sheet.innerText(),/春季展览/);
  assert.match(await sheet.innerText(),/上午九点开馆/);
  assert.doesNotMatch(await sheet.innerText(),/没有额外引用|待讨论的开幕词|秋季活动|已撤销|展板靠东墙/);
  await button('展开其余 1 份摘录',sheet).press('Enter');
  assert.match(await sheet.innerText(),/核对入场券/);
  await button('收起摘录',sheet).click();
  assert.deepEqual(await read(),linked);
  await button(project,sheet).press('Enter');
  await button('取消',dialog).press('Enter');
  assert.ok(await button(project,sheet).evaluate(el=>document.activeElement===el));
  console.log('PASS linked project, excerpts, scope isolation, keyboard and focus return');

  await button('引用《志愿者安排》到正文',sheet).click();
  const preview=page.getByRole('region',{name:'原位预览'});
  await preview.waitFor();
  assert.match(await preview.innerText(),/八点到场布置/);
  assert.equal((await read()).body,linked.body);
  await button('暂不插入',preview).click();
  await page.getByRole('tab',{name:'来源',exact:true}).press('Enter');
  assert.deepEqual(await read(),linked);
  await open();
  assert.match(await sheet.innerText(),/春季展览/);
  await button('引用《志愿者安排》到正文',sheet).press('Enter');
  await button('插入正文',preview).click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='current').body.includes('八点到场布置'),key);
  assert.deepEqual((await read()).studio.work.refs,[]);
  await open();
  assert.match((await read()).body,/八点到场布置/);
  assert.match(await sheet.innerText(),/正文引用[\s\S]*春季展览 · 志愿者安排[\s\S]*公开资料/);
  console.log('PASS preview, cancel, confirm insertion and saved note reload');

  await choose(/布展组/);
  assert.deepEqual((await read()).studio.work.owner,{project:ids.first,sub:ids.sub});
  assert.equal(await button(project+' / 布展组',sheet).count(),1);
  const live=sheet.locator('.projectExcerpts');
  assert.match(await live.innerText(),/展板靠东墙/);
  assert.doesNotMatch(await live.innerText(),/上午九点开馆|八点到场布置|核对入场券/);
  await shot('subproject');
  await choose('新建展览');
  assert.equal((await read()).studio.work.owner.project,ids.empty);
  assert.match(await sheet.innerText(),/已关联此项目/);
  assert.doesNotMatch(await live.innerText(),/展板靠东墙|春季展览/);
  await shot('empty');
  await choose('个人笔记');
  assert.equal((await read()).studio.work.owner,undefined);
  assert.equal(await live.count(),0);
  await button('关联项目',sheet).click();
  await button(project,dialog).click();
  await button('确认',dialog).click();
  await dialog.waitFor({state:'hidden'});
  console.log('PASS subproject, empty project, unlink and relink from Sources');

  await button('管理参考项目',sheet).click();
  for(const name of [project,other]){
    await button(new RegExp(name),dialog).first().click();
    await dialog.locator('.snippet').filter({hasText:name===project?'上午九点开馆':'秋季活动地点'}).click();
  }
  await button('确认',dialog).click();
  await dialog.waitFor({state:'hidden'});
  const saved=await read();
  assert.deepEqual(saved.studio.work.refs.map(r=>r.project),[ids.first,ids.second]);
  assert.equal(await sheet.getByText('上午九点开馆，南门入场。',{exact:true}).count(),1);
  assert.match(await sheet.innerText(),/已选参考摘录[\s\S]*春季展览[\s\S]*秋季展览/);
  assert.doesNotMatch(await live.innerText(),/上午九点开馆|秋季活动地点/);
  await shot('selected');
  await open();
  assert.equal(await sheet.getByText('上午九点开馆，南门入场。',{exact:true}).count(),1);
  await choose(other);
  assert.deepEqual((await read()).studio.work.refs,saved.studio.work.refs);
  assert.match(await live.innerText(),/此项目的摘录已全部选入参考/);
  assert.doesNotMatch(await live.innerText(),/春季展览|八点到场布置/);
  for(const width of [320,390,800,1024,1512]){
    await page.setViewportSize({width,height:876});
    await sheet.waitFor();
    assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'source width '+width);
    if(width===390)await shot('narrow');
  }
  await button('管理参考项目',sheet).press('Enter');
  await dialog.locator('.included button').first().click();
  await dialog.locator('.included button').first().click();
  await button('确认',dialog).click();
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual((await read()).studio.work.refs,[]);
  assert.match(await live.innerText(),/秋季活动地点/);
  assert.doesNotMatch(await live.innerText(),/春季展览|上午九点开馆/);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('unexpected-agent')),null);
  assert.equal((await read()).studio.turns.length,0);
  console.log('PASS manual references, deduplication, removal, responsive widths and no Agent calls');
  // Older notes retain the exact reference, even after an edit or a missing project.
  await page.evaluate(({key,old})=>{
    const lib=JSON.parse(localStorage.getItem(key)),work=lib.notes.find(n=>n.id==='current').studio.work;
    work.refs=[{...old,text:'归档的旧地点说明'}];
    localStorage.setItem(key,JSON.stringify(lib));
  },{key,old:saved.studio.work.refs[1]});
  await open();
  assert.match(await live.innerText(),/秋季活动地点/);
  assert.doesNotMatch(await live.innerText(),/归档的旧地点说明/);
  assert.match(await sheet.innerText(),/归档的旧地点说明/);
  assert.equal((await read()).studio.work.refs[0].text,'归档的旧地点说明');
  await page.evaluate(key=>{
    const lib=JSON.parse(localStorage.getItem(key));
    lib.notes.find(n=>n.id==='current').studio.work.owner={project:'unavailable'};
    localStorage.setItem(key,JSON.stringify(lib));
  },key);
  await open();
  await button('重新选择项目',sheet).waitFor();
  assert.equal(await live.count(),0);
  assert.match(await sheet.innerText(),/归档的旧地点说明/);
  assert.doesNotMatch(await sheet.innerText(),/秋季活动地点/);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('unexpected-agent')),null);
  console.log('PASS saved reference preserved after updates and unavailable ownership');
  assert.deepEqual(errors,[]);
}finally{
  try{await context?.close()}finally{await browser.close()}
}
