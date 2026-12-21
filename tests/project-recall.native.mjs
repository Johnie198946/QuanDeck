// Exercise the real editor and the desktop source guards against a local peer.
// Set QUANDECK_TEST_APP to the packaged executable. No real account or user data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createLocalStore} from '../desktop/app/local-store.mjs';

const {_electron}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.QUANDECK_TEST_APP,output=process.env.QUANDECK_UI_OUTPUT;
assert.ok(executablePath);
const root=await mkdtemp(join(await realpath(tmpdir()),'qd-native-recall-'));
const [profile,home,binary]=['profile','home','fixture.mjs'].map(name=>join(root,name));
const observed=async()=>(await readFile(join(root,'observations.jsonl'),'utf8')).trim().split('\n').map(line=>JSON.parse(line));
const project='松杉展位演练',marker='本轮核对结束';
const first='入口要留出三米过道，怎么安排展位比较好？',second='出口需要一条无障碍通道，怎么布置比较合适？';
const follow='结合之前的要求，这次还要留意哪几件事？',fresh='结合之前的约定，开馆前还应检查什么？';
const errors=[];
let app;
try{
  await mkdir(profile);
  await mkdir(join(home,'Downloads'),{recursive:true});
  await copyFile(new URL('fixtures/project-folder-agent.mjs',import.meta.url),binary);
  const store=createLocalStore(join(profile,'workspace'));
  const agent={agentId:'codex',name:'Codex',tool:'codex',connectionId:'mock-questions',scope:'application',
    projectPath:home,nodePath:process.execPath,binary};
  try{
    for(const key of ['runtime.connections','quandeck.configured-agents.v1'])store.write(key,[agent]);
  }finally{store.close()}
  app=await _electron.launch({executablePath,env:{...process.env,HOME:home,TMPDIR:root,CODEX_HOME:home,QUANDECK_TEST_DATA:profile}});
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
  const version=await app.evaluate(({app})=>app.getVersion());
  const page=await app.firstWindow();
  page.on('pageerror',e=>errors.push(e.message));
  await page.waitForURL('quandeck://app/**');
  const start=page.locator('.qds-start.compact'),field=start.getByLabel('写下想法',{exact:true});
  await field.waitFor();
  await app.evaluate(({BrowserWindow})=>{
    for(const win of BrowserWindow.getAllWindows()){win.webContents.setBackgroundThrottling(false);win.setIgnoreMouseEvents(true);win.hide()}
  });
  const button=(name,area=page)=>area.getByRole('button',{name,exact:true}).first();
  const picker=page.getByRole('dialog',{name:'项目与参考资料',exact:true});
  const homeButton=button('首页',page.getByRole('navigation',{name:'主导航'}));
  const records=async()=>JSON.parse(await page.evaluate(()=>window.quandeckDesktop.readKnowledge())||'{"notes":[]}').notes;
  const projects=()=>page.evaluate(()=>window.quandeckDesktop.command('listProjects',[]));
  const send=async(input,text)=>{
    await input.fill(text);
    await input.press('Enter');
    // A question is persisted before its reply. Inspect one complete snapshot.
    const deadline=Date.now()+30000;
    while(Date.now()<deadline){
      const turn=(await records()).flatMap(n=>n.studio?.turns??[]).find(t=>t.question===text);
      assert.ok(!turn?.error,turn?.error);
      if(turn?.result)return turn;
      await wait(60);
    }
    assert.fail('No completed turn for '+text);
  };
  const confirm=async()=>{await button('确认',picker).click();await picker.waitFor({state:'hidden'})};
  assert.deepEqual(await records(),[]);
  assert.deepEqual(await projects(),[]);
  let id;
  for(const text of [first,second]){
    const turn=await send(field,text);
    assert.equal(turn.memoryScope,'');
    assert.equal(turn.memoryOmitted,undefined);
    if(await button('所属项目').isVisible())await button('所属项目').click();
    else await page.locator('.projectName').click();
    await picker.waitFor();
    if(text===first){
      await button('新建项目或子项目',picker).click();
      await picker.getByLabel('新项目名称').fill(project);
      await button('创建并选中',picker).click();
      await picker.locator('.tree').getByRole('button',{name:project,exact:true,pressed:true}).waitFor();
    }else await button(project,picker).click();
    await picker.getByText(/从 1 轮问答中提取你的要求/).waitFor();
    await confirm();
    const snap=(await projects()).find(p=>p.project.name===project);
    id=snap.project.id;
    assert.equal(snap.project.notebookMemory.conversations.length,text===first?1:2);
    if(text===first)await homeButton.click();
  }
  // Two appointments in one private note. Only one is linked to this project.
  const before=await page.evaluate(()=>window.quandeckDesktop.readKnowledge());
  const library=JSON.parse(before);
  const iso=minutes=>new Date(Date.now()-minutes*60000).toISOString();
  const point=(minutes,text)=>({id:randomUUID(),at:iso(minutes),text});
  library.notes.push({id:randomUUID(),title:'展位布置',body:'灯架\n保温杯',createdAt:iso(40),updatedAt:iso(1),
    revision:1,attachments:[],expansions:[],history:[],todos:[
      {id:randomUUID(),text:'灯架',lineIndex:0,association:{projectId:id},createdAt:iso(40),dueAt:iso(-240),
        progress:[point(30,'灯架已经就位，等馆长有时间给他看。'),point(1,'馆长有空了，可以安排演示了。')]},
      {id:randomUUID(),text:'保温杯',lineIndex:1,createdAt:iso(40),dueAt:iso(-240),progress:[point(1,'私用水壶换了新瓶盖')]},
    ]});
  assert.ok(await page.evaluate(([a,b])=>window.quandeckDesktop.compareKnowledge(a,b),[before,JSON.stringify(library)]));
  const chat=page.getByLabel('向 Agent 提问',{exact:true});
  if(!await chat.isVisible()&&await button('对话').isVisible())await button('对话').click();
  const beforeAsk=(await observed()).length;
  assert.equal((await send(chat,follow)).result.work?.answer,marker);
  assert.equal((await observed()).length,beforeAsk+1);
  await homeButton.click();
  await button('所属项目',start).click();
  await button(project,picker).click();
  await confirm();
  assert.equal((await send(field,fresh)).result.work?.answer,marker);
  const observations=await observed();
  assert.equal(observations.length,beforeAsk+2);
  assert.ok(observations[beforeAsk].follow&&observations.at(-1).fresh);
  for(const seen of observations.slice(beforeAsk)){
    assert.ok(!seen.route&&seen.linked&&seen.one&&seen.two&&seen.latest&&seen.prior&&seen.tentative&&seen.timeline,JSON.stringify(seen));
  }
  assert.ok(!observations.some(seen=>seen.private));
  assert.deepEqual(errors,[]);
  if(output){
    await mkdir(output,{recursive:true});
    await writeFile(join(output,'recall.json'),JSON.stringify({version,synthetic:true,beforeAsk,observations,errors},null,2));
  }
  console.log('Project-first, create, merge and follow-up passed. One provider turn per scoped question, no unrelated appointments.');
}catch(error){
  console.error('Observed request flags',await observed().catch(()=>[]));
  throw error;
}finally{
  await app?.close();
  await rm(root,{recursive:true,force:true});
}
