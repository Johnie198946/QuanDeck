// Inspect the actual project picker with synthetic projects and both motion preferences.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
await withIsolatedPage({viewport:{width:1440,height:960},locale:'zh-CN',reducedMotion:'no-preference'},async page=>{
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(12000);
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await page.goto(origin,{timeout:45000});
 const home=page.locator('.qds-inline-owner');
 await home.waitFor();
 await page.evaluate(async()=>{
   const {localDataSource:api}=await import('/src/data/repository.ts');
   for(const name of ['沿岸勘察','城市影像计划','初夏 · 行程手册','工作坊与展厅联络']){
     const id=(await api.createProject({name})).projectId;
     if(name==='城市影像计划')await api.updateProjectPlanning(id,{kind:'subproject',action:'add',name:'选片',expectedRevision:0});
   }
 });
 await page.reload();
 await home.click();
 const dialog=page.getByRole('dialog',{name:'项目与参考资料'});
 const button=name=>dialog.getByRole('button',{name,exact:true});
 const add=button('在「城市影像计划」下新建子项目');
 const input=dialog.getByRole('textbox',{name:'子项目名称'});
 const send=button('创建并选中');
 const shot=async name=>{if(out)await page.screenshot({path:out+'/child-'+name+'.png',animations:'disabled'})};
 const saved=()=>page.evaluate(async()=>{
   const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
   const project=(await new LocalWorkdeckDataSource().listProjects()).find(s=>s.project.name==='城市影像计划');
   return project.projectPlanning.subprojects.map(s=>s.name);
 });
 const settle=()=>dialog.evaluate(async el=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   await Promise.allSettled(el.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
 });
 try{
   await add.waitFor();
   await settle();
   await page.mouse.move(5,5);
   await settle();
   assert.equal(await add.evaluate(el=>getComputedStyle(el).opacity),'0');
   await shot('list');
   await button('城市影像计划').hover();
   await settle();
   assert.equal(await add.evaluate(el=>getComputedStyle(el).opacity),'1');
   await shot('hover');
   await dialog.evaluate(el=>{
     window.entryAnimations=[];
     el.addEventListener('animationstart',event=>window.entryAnimations.push(event.animationName));
     el.addEventListener('transitionrun',event=>{
       if(event.target.matches('.projectSlot'))window.entryAnimations.push(event.propertyName);
     });
   });
   await add.click();
   await input.waitFor();
   await settle();
   const motion=await page.evaluate(()=>window.entryAnimations);
   for(const name of ['height','qd-child-branch','qd-child-appear'])assert.ok(motion.includes(name),name+': '+motion);
   assert.equal(await input.evaluate(el=>el===document.activeElement),true);
   assert.equal(await dialog.locator('form button').count(),0);
   assert.equal(await send.isDisabled(),true);
   await shot('empty');
   await input.fill('街角采风');
   await input.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true,bubbles:true,cancelable:true});
   assert.deepEqual(await saved(),['选片']);
   await shot('draft');
   await input.press('Escape');
   await input.waitFor({state:'hidden'});
   await settle();
   assert.equal(await add.evaluate(el=>document.activeElement===el),true);
   await add.press('Enter');
   await input.fill('选片');
   await input.press('Enter');
   await dialog.getByRole('alert').waitFor();
   await settle();
   assert.equal(await input.inputValue(),'选片');
   assert.equal(await input.evaluate(el=>document.activeElement===el),true);
   await shot('duplicate');
   await input.fill('街角采风');
   await settle();
   const position=await input.boundingBox();
   await input.press('Enter');
   const chosen=button('街角采风');
   await chosen.waitFor();
   await settle();
   assert.equal(await chosen.getAttribute('aria-pressed'),'true');
   assert.equal(await chosen.evaluate(el=>document.activeElement===el),true);
   const label=await chosen.locator('span').first().boundingBox();
   assert.ok(Math.abs(label.x-position.x)<2,'text should stay in place on commit');
   assert.deepEqual(await saved(),['选片','街角采风']);
   await shot('created');
   await page.emulateMedia({reducedMotion:'reduce'});
   for(const width of [320,768,1024,1440]){
     await page.setViewportSize({width,height:780});
     await page.evaluate(()=>{window.entryAnimations=[]});
     await add.click();
     await input.fill('取消这一行');
     await settle();
     const geometry=await dialog.evaluate(el=>{
       const box=el.querySelector('input[aria-label="子项目名称"]').getBoundingClientRect();
       return {overflow:[el,el.querySelector('.tree'),el.querySelector('.projectEntry')].some(x=>x.scrollWidth>x.clientWidth+1),
         size:box.width,animations:window.entryAnimations};
     });
     assert.ok(!geometry.overflow&&geometry.size>72,JSON.stringify({width,geometry}));
     assert.deepEqual(geometry.animations.filter(v=>v.startsWith('qd-child')||v==='height'),[]);
     if(width===320)await shot('narrow');
     await button('取消新建子项目').click();
     await input.waitFor({state:'hidden'});
   }
   await button('确认').click();
   await dialog.waitFor({state:'hidden'});
   assert.match(await home.getAttribute('aria-label'),/城市影像计划 \/ 街角采风/);
   assert.deepEqual(await saved(),['选片','街角采风']);
   assert.deepEqual(errors,[]);
   console.log('PASS parent affordance, branch drawing and reveal, IME, Escape, duplicate, inline commit, focus, 320/768/1024/1440 and reduced motion.');
 }catch(e){
   console.error((await dialog.innerText().catch(()=>'' )).slice(-450));await shot('error');throw e;
 }
});
