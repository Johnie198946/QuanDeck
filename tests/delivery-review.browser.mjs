/** Isolated local profile and synthetic project, no source calls or user database. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const output=process.env.QUANDECK_UI_OUTPUT||'output/delivery-review/ui';await mkdir(output,{recursive:true});
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4291';
const browser=await chromium.launch({headless:true,channel:'chrome'});
const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(15000);
await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
try{
  await page.goto(url);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  const fixture=await page.evaluate(async()=>{
    const {createDeliveryFixture}=await import('/tests/delivery-map.fixture.ts');
    const result=await createDeliveryFixture();
    return {leaf:result.binding('airport'),historic:result.historic,projectId:result.snapshot.project.id};
  });
  await page.reload();
  const results = async () => {
    await page.getByRole('navigation',{name:'主导航'}).waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('quandeck:show-results')));
    await page.getByRole('navigation',{name:'交付件地图'}).waitFor();
  };
  await results();
  const index=page.getByRole('navigation',{name:'交付件地图'});
  assert.equal(await index.getByRole('button',{name:/已验收/}).count(),1);
  await index.getByRole('button',{name:/凌晨抵达 · 路线与地图/}).click();
  const openReview = async()=>page.getByRole('button',{name:'去验收',exact:true}).click();
  await openReview();
  const form=page.getByRole('dialog',{name:'验收成果'});
  await form.waitFor();
  assert.equal(await form.count(),1);
  const accept=form.getByRole('button',{name:'验收通过',exact:true});
  assert(await accept.isEnabled(), 'a complete current delivery is ready immediately');
  assert.equal(await form.getByRole('checkbox').count(),0);
  assert.equal(await form.getByRole('textbox').inputValue(),'', 'no need to fill in a separate form');
  for(const width of [320,768,1440,1920]){await page.setViewportSize({width,height:1000});await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`overflow ${width}`);await page.screenshot({path:path.join(output,`review-${width}.png`),fullPage:true});}
  await accept.click();
  await accept.waitFor({state:'hidden'});
  if(await form.isVisible()) await page.keyboard.press('Escape');
  await form.waitFor({state:'hidden'});
  await index.getByRole('button',{name:/凌晨抵达 · 路线与地图.*已验收/}).waitFor();
  assert.equal(await index.getByRole('button',{name:/已验收/}).count(),2);
  assert.equal(await page.getByRole('button',{name:'去验收',exact:true}).count(),0,'accepted artifact has no duplicate review action');
  const accepted=await page.evaluate(()=>{const library=JSON.parse(localStorage.getItem('quandeck.projects.v1'));return library;});
  const project=Object.values(accepted.projects).find(s=>s.project.name==='曼谷与芭提雅 · 图文旅行');
  const latest=project.collaboration.reviews.at(-1),leaf=fixture.leaf;
  assert.equal(latest.key,leaf.key);assert(latest.criteria.every(c=>c.passed));assert.notEqual(project.collaboration.tasks[leaf.taskId].status,'done');
  assert.equal(latest.note,'', 'acceptance needs no invented user comment');
  const openHistoric = async () => {
    await results();
    await page.getByText(/查看任务成果地图 ·/).click();
    await page.getByRole('button',{name:'旧版资料备忘',exact:true}).click();
    await page.getByRole('region',{name:'任务成果汇总'}).getByRole('button',{name:/旧版路线记录/}).click();
  };
  await openHistoric();
  await openReview();
  await accept.waitFor();
  assert(await accept.isEnabled());
  await page.evaluate(async id=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const s=await api.load(), artifact=s.collaboration.artifacts.find(a=>a.key===id);
    const marked=await api.collaborate({projectId:s.project.id, type:'mark_stale', idempotencyKey:crypto.randomUUID(),
      payload:{artifactId:artifact.id,reason:'合成验收：外部来源已过期'}});
    if(!marked.ok)throw Error(marked.message);
  },fixture.historic);
  await page.reload();
  await openHistoric();
  await openReview();
  await form.getByText(/成果或引用来源已失效/).waitFor();
  assert(await accept.isDisabled(),'a stale result must not offer acceptance');
  const note=form.getByRole('textbox');
  assert(await form.getByRole('button',{name:'发送修改意见',exact:true}).isDisabled());
  const hash=await note.evaluate(async target=>{
    const canvas=document.createElement('canvas');
    canvas.width=20;canvas.height=20;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#94331a';ctx.fillRect(0,0,20,20);
    const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const transfer=new DataTransfer();
    transfer.items.add(new File([image],'review-evidence.png',{type:image.type}));
    target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
    const digest=await crypto.subtle.digest('SHA-256',await image.arrayBuffer());
    return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  });
  await form.getByRole('list',{name:'待提交验收截图'}).getByText('review-evidence.png').waitFor();
  assert.equal(await note.inputValue(),'');
  assert(await accept.isDisabled(),'a pasted screenshot cannot bypass freshness');
  await page.setViewportSize({width:320,height:960});
  await form.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>innerWidth===320 && document.documentElement.scrollWidth===innerWidth);
  assert.equal(await form.evaluate(node=>node.scrollWidth>node.clientWidth),false);
  await form.screenshot({path:path.join(output,'screenshot-only-return-320.png')});
  await form.getByRole('button',{name:'发送修改意见',exact:true}).click();
  await page.waitForFunction(key=>{const lib=JSON.parse(localStorage.getItem('quandeck.projects.v1'));return Object.values(lib.projects).some(project=>project.collaboration?.reviews.at(-1)?.key===key&&project.collaboration.reviews.at(-1).verdict==='needs_changes');},fixture.historic);
  const returned=await page.evaluate(()=>{const library=JSON.parse(localStorage.getItem('quandeck.projects.v1'));const p=Object.values(library.projects).find(s=>s.project.name==='曼谷与芭提雅 · 图文旅行');return p.collaboration.reviews.at(-1);});
  assert.equal(returned.verdict,'needs_changes');assert.equal(returned.key,fixture.historic);
  assert.equal(returned.attachments.length,1);
  assert.equal(returned.attachments[0].sha256,hash);
  await page.reload();
  await openHistoric();
  await page.getByText('验收截图 · 1 张',{exact:true}).click();
  await page.getByRole('button',{name:'review-evidence.png · 下载',exact:true}).scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(output,'retained-review-evidence-320.png')});
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'review-evidence.png · 下载',exact:true}).click();
  const file=await downloaded;
  assert.equal(file.suggestedFilename(),'review-evidence.png');
  assert.equal(createHash('sha256').update(await readFile(await file.path())).digest('hex'),hash);
  assert.deepEqual(errors,[]);await writeFile(path.join(output,'checks.json'),JSON.stringify({singleClickAcceptance:true,childScope:true,acceptedNoRepeat:true,blankAcceptance:true,screenshotOnlyReturn:true,downloadMatchesAfterReload:true,staleCannotAccept:true,widths:[320,768,1440,1920],errors},null,2));
  console.log('Delivery review browser: blank acceptance, stale guard, screenshot-only return, persisted download hash, exact child scope and responsive layout passed');
}catch(error){
  console.error((await page.locator('body').innerText()).slice(0,2500),errors);
  await page.screenshot({path:path.join(output,'failure.png')});
  throw error;
}finally{await browser.close();}
