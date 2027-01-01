// Open two blank forms before saving. Both windows use the same disposable
// profile and the same project store, just like two tabs in the web client.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const nameField=form=>form.getByLabel('项目名称');
const goalField=form=>form.getByPlaceholder('希望达成什么结果？');
const projects=page=>page.evaluate(()=>Object.values(
  JSON.parse(localStorage.getItem('quandeck.projects.v1')||'{}').projects??{}).map(p=>p.project.name).sort());

async function directory(page,reload=false){
  await openWorkspace(page,reload?undefined:origin);
  await button(page.getByRole('navigation',{name:'主导航'}),'帮你管').click();
  await page.locator('main.qdesk:visible').waitFor();
}
async function openForm(page){
  await button(page,'新建项目').first().click();
  const form=page.getByRole('main',{name:'新建项目'});
  await form.waitFor();
  return form;
}

await withIsolatedPage({viewport:{width:1280,height:820},reducedMotion:'reduce'},async first=>{
  const other=await first.context().newPage(),errors=[];
  await first.context().route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  for(const page of [first,other]){
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(12000);
    await directory(page);
  }
  const blue='交接蓝册',red='交接红册',goal='逐件核对编号，保留交接记录。';
  const a=await openForm(first),b=await openForm(other);
  await nameField(a).fill(blue);
  await nameField(b).fill(red);
  await b.locator('summary').click();
  await goalField(b).fill(goal);
  assert.deepEqual(await projects(first),[]);
  await button(a,'创建项目').click();
  await a.waitFor({state:'hidden'});
  assert.deepEqual(await projects(other),[blue]);
  await button(b,'创建项目').click();
  await b.getByText(/其他连接.*重新加载/).waitFor();
  assert.deepEqual(await projects(first),[blue]);
  assert.equal(await nameField(b).inputValue(),red);

  // Follow the recovery instruction without typing the name or goal again.
  await directory(other,true);
  const recovered=await openForm(other);
  assert.equal(await nameField(recovered).inputValue(),red);
  assert.equal(await goalField(recovered).inputValue(),goal);
  await button(recovered,'创建项目').click();
  await recovered.waitFor({state:'hidden'});
  await directory(first,true);
  for(const name of [red,blue])await button(first,'打开项目：'+name).first().waitFor();
  assert.deepEqual(await projects(first),[blue,red].sort());
  const next=await openForm(first);
  assert.equal(await nameField(next).inputValue(),'');
  assert.equal(await goalField(next).inputValue(),'');
  assert.deepEqual(errors,[]);
});
console.log('PASS independent project forms, stale commit rejection, draft recovery, fresh project list');
