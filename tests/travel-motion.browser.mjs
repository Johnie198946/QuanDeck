// Only synthetic notes in an isolated browser. Animations must never submit a request.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:860},deviceScaleFactor:2,locale:'zh-CN',reducedMotion:'no-preference'},async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const workspace=page.locator('.qds-work[data-travel]');
  const project=workspace.locator('header > .qd-project-link');
  const picker=page.getByRole('dialog',{name:'项目与参考资料'});
  const right=workspace.locator('#qds-article');
  const tab=async (label,id)=>{
    await workspace.getByRole('tab',{name:label,exact:true}).click();
    await workspace.locator('#qds-article[data-view="'+id+'"]').waitFor();
  };
  const chipStyle=el=>{
    const s=getComputedStyle(el);
    return [s.backgroundColor,s.borderColor,s.borderRadius,s.fontSize,s.height,s.color];
  };
  const read=()=>page.evaluate(async()=>{
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const note=(await readKnowledge()).notes.find(n=>n.id==='motion-trip');
    return {plan:note.projectTripPlan,owner:note.studio.work?.owner,turns:note.studio.turns};
  });
  const shot=async name=>{
    if(!out)return;
    const box=await project.boundingBox();
    await page.screenshot({path:out+'/link-'+name+'.png',clip:{x:box.x-10,y:box.y-10,width:box.width+20,height:box.height+20}});
  };
  await page.goto(origin,{timeout:60000});
  const home=page.locator('.qds-inline-owner.qd-project-link');
  await home.waitFor({timeout:45000});
  const style=await home.evaluate(chipStyle);
  const id=await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {createStudio,setStudioPlan}=await import('/src/data/studioStore.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {projectId}=await api.createProject({name:'海岸观察'});
    const n=await createStudio(blankNote('motion-trip'),'海湾散步',true,false,undefined,[],undefined,undefined,
      {destination:'海湾',when:'2031-12-18',companions:'两人',start:'2031-12-18',days:5});
    await setStudioPlan(n,()=>{},{start:'2031-12-18',days:5});
    return projectId;
  });
  await page.reload();
  await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
  await page.getByText(/海湾.*旅行计划/).first().click();
  await project.waitFor();
  assert.deepEqual(await project.evaluate(chipStyle),style);
  assert.equal(await project.innerText(),'关联项目');
  const original=await read();
  await shot('ready');
  await project.hover();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.qds-trip-owner .qd-link-page')).translate==='1px -5px');
  await shot('hover');
  await project.press('Enter');
  await picker.waitFor();
  assert.equal(await project.getAttribute('aria-expanded'),'true');
  await page.keyboard.press('Escape');
  await picker.waitFor({state:'hidden'});
  assert(await project.evaluate(el=>el===document.activeElement));
  assert.deepEqual(await read(),original);

  await tab('想法','ideas');
  const ideas=right.locator('.qds-ideas');
  const transfer=await page.evaluateHandle(()=>{
    const data=new DataTransfer();
    data.setData('text/plain','海岸灯塔');
    return data;
  });
  await ideas.dispatchEvent('dragover',{dataTransfer:transfer});
  assert.equal(await ideas.getAttribute('data-trip-drop'),'ideas');
  await ideas.dispatchEvent('dragleave',{dataTransfer:transfer});
  assert.equal(await ideas.getAttribute('data-trip-drop'),null);
  await transfer.dispose();
  const grip=workspace.getByRole('separator',{name:'调整对话宽度'});
  await grip.press('ArrowRight');
  assert.equal(await grip.getAttribute('aria-valuenow'),'39');
  await grip.press('Enter');
  await workspace.getByRole('tab',{name:'批注',exact:true}).click();
  await workspace.getByRole('tab',{name:'对话',exact:true}).click();
  for(const [name,key] of [['探索','explore'],['行程','schedule'],['地图','map'],['日历','calendar'],
    ['预订','bookings'],['素材','sources'],['旅行手记','edition']]){
    await tab(name,key);
    if(key!=='map')continue;
    const search=right.getByRole('searchbox',{name:'搜索地图地点'});
    const open=button('搜索地图地点',right);
    await open.or(search).first().waitFor();
    if(await open.isVisible())await open.click();
    const result=await search.evaluate(el=>{
      const dataTransfer=new DataTransfer();
      dataTransfer.items.add(new File(['test'],'coast.png',{type:'image/png'}));
      const fire=type=>el.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true}));
      const accepted=!fire('dragover');
      const cue=el.dataset.tripDrop;
      fire('dragleave');
      return [accepted,cue,el.hasAttribute('data-trip-drop')];
    });
    assert.deepEqual(result,[true,'map',false]);
  }
  await tab('预订','bookings');
  const mode=async(name)=>{
    const which=button(name,right);
    await which.evaluate(el=>{
      window.changedService=undefined;
      const observer=new MutationObserver(()=>{
        if(el.getAttribute('aria-pressed')!=='true')return;
        observer.disconnect();
        const host=el.closest('.qds-bookings').querySelector('.qds-book-tip').nextElementSibling;
        window.changedService=host.getAnimations().some(a=>a.id==='qd-change-step');
      });
      observer.observe(el,{attributes:true,attributeFilter:['aria-pressed']});
    });
    await which.press('Enter');
    await page.waitForFunction(()=>window.changedService!==undefined);
    return page.evaluate(()=>window.changedService);
  };
  assert.equal(await mode('住宿'),true);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await mode('餐饮'),false);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
  assert.equal(await mode('交通'),false);
  await project.hover();
  assert.equal(await project.locator('.qd-link-page').evaluate(el=>getComputedStyle(el).translate),'none');
  await page.evaluate(()=>delete document.documentElement.dataset.motion);
  assert.deepEqual(await read(),original);
  await project.evaluate(el=>{
    const listener=new MutationObserver(()=>{
      if(el.dataset.link!=='linked')return;
      listener.disconnect();
      window.clasped=el.getAnimations({subtree:true}).some(a=>a.id==='qd-link-clasp');
    });
    listener.observe(el,{attributes:true,attributeFilter:['data-link']});
  });
  await project.click();
  await button('海岸观察',picker).click();
  await button('确认',picker).click();
  await picker.waitFor({state:'hidden'});
  await project.filter({hasText:'海岸观察'}).waitFor();
  assert.equal(await project.getAttribute('data-link'),'linked');
  assert.equal((await read()).owner.project,id);
  assert.equal(await page.evaluate(()=>window.clasped),true);
  await page.mouse.move(0,0);
  await project.evaluate(async el=>{el.blur();await Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished))});
  await shot('linked');
  for(const width of [1024,768,390,320]){
    await page.setViewportSize({width,height:810});
    const fits=await project.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.left>=0&&rect.right<=innerWidth&&el.querySelector('.qd-link-folder').offsetWidth>0
        &&el.parentElement.scrollWidth<=el.parentElement.clientWidth+1;
    });
    assert.ok(fits,'header at '+width);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS shared project capsule, hover, cancel, attach, drop cue, resize, all travel tabs and both motion preferences');
});
