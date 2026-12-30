// Submitted trip, real native receipt and local images. The deliberately
// incomplete Agent list and empty service catch both original failure modes.
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const output=process.env.QUANDECK_CHECK_DIR;
const repository=process.env.QUANDECK_UI_COMPILED?
  '/assets/'+readdirSync('dist/assets').find(name=>/^repository-[\w-]+\.js$/.test(name)):'/src/data/repository.ts';
assert(!repository.endsWith('undefined'));
const key='quandeck.personal-knowledge.v1';
const seed='日本冬日旅行，大阪和京都有哪些地方适合散步？';
const question='之前你推荐的路线不对。时间改到下周，做个环线。大阪-京都-金泽-高山-下吕-名古屋-大阪，看看沿线推荐。';
const another='沿途推荐这些地方的话，按大阪、京都、金泽这条线先后怎么走？';
const first=[['大阪城公园','日本·大阪府大阪市','公园'],['心斋桥','日本·大阪府大阪市','购物街区'],
  ['关西国际机场','日本·大阪府泉佐野市','机场'],['京都站','日本·京都府京都市','车站']];
const names=['兼六园','东茶屋街','近江町市场','长町武家屋敷迹','金泽21世纪美术馆'];
const last=[['金泽21世纪美术馆','日本·石川县金泽市','美术馆'],['东茶屋街','日本·金泽','老街']];
const allNames=[...first.map(([name])=>name),...names];
const fence=String.fromCharCode(96).repeat(3);
await withIsolatedPage({viewport:{width:1512,height:908},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(90000);
  const errors=[],calls=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)console.error('resource',r.status(),r.url().slice(0,140))});
  page.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(0,180))});
  await page.route(url=>url.origin!==origin,r=>{
    external.push(new URL(r.request().url()).hostname);
    return r.abort();
  });
  await page.exposeFunction('fixtureAnswer',async input=>{
    const route=input.question===question;
    calls.push(input.interpret?'select':input.question);
    const plain=input.question===another;
    const header=plain?'[[qd:answer]]\n':'[[qd:picks]]\n';
    const payload={area:'日本',picks:(route?last:first).map(([name,region,kind])=>[name,'留时间慢慢看',region,kind,name,'方便顺路停留'])};
    const lead=route?'金泽建议留一整天。上午先去 **兼六园**、东茶屋街，午餐选近江町市场。下午走长町武家屋敷迹，再到金泽21世纪美术馆。':'这几处可以按区域安排。';
    const answer=input.interpret?JSON.stringify({route:'consult'}):plain?header+'沿途可以依次到访 '+allNames.join('、')+'。':header+lead+'\n'+fence+'quandeck-travel\n'+JSON.stringify(payload)+'\n'+fence;
    return composeStudio(input,{connection:{tool:'codex',connectionId:'fixture'},trip:true,current:()=>true,
      signal:new AbortController().signal,discovery:{question:input.question,area:'日本',catalog:{search:async()=>({items:[]})}},
      assist:async(req,report)=>{
        if(!input.interpret)report({text:header});
        return {requestId:req.requestId,projectId:req.projectId,tool:'codex',connectionId:'fixture',
          contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'fixture',output:{answer}};
      }});
  });
  await page.addInitScript(({key,repository})=>{
    let data;
    window.quandeckDesktop={
      bootstrap:async()=>{data=(await import(repository)).localDataSource;return {}},
      getConnection:async()=>({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:fn=>data.subscribe(fn),command:(name,args)=>data[name](...args),
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
      onNoteAnswerProgress:()=>()=>{},composeStudio:input=>window.fixtureAnswer(input),
      travelPlaces:async()=>({rows:[]}),travelPicture:async()=>{throw Error('No remote fixture')}
    };
  },{key,repository});
  const nav=page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true});
  const paper=page.locator('#qds-article');
  const ideas=paper.locator('.qds-ideas [data-idea-key]');
  const recommendations=paper.locator('[aria-label="最新推荐"] [data-idea-key]');
  const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const saved=async i=>{
    await page.waitForFunction(([k,i])=>{
      const t=JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns[i];
      return t?.result||t?.error;
    },[key,i]);
    const t=(await note()).studio.turns[i];
    assert(t.result,t.error);
  };
  const decoded=async names=>{
    for(const name of names){
      const tile=ideas.filter({hasText:name}).first();
      await tile.scrollIntoViewIfNeeded();
      const img=tile.locator('img[data-ready]').first();
      await img.waitFor();
      const [w,h,url]=await img.evaluate(i=>[i.naturalWidth,i.naturalHeight,i.currentSrc]);
      assert(w>=(first.some(([label])=>label===name)?900:300)&&h>=180&&url.startsWith(origin+'/'),name+' '+w+'x'+h);
      console.log(name,w,h);
    }
  };
  const capture=async name=>{if(output)await page.screenshot({path:output+'/'+name+'.png'})};
  const titles=where=>where.locator('.qds-tile-open strong').allTextContents();
  try{
    console.log('Starting local client');
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    console.log('Waiting for notebook');
    await nav.click({timeout:180000});
    console.log('Opening test trip');
    await page.getByLabel('写下想法',{exact:true}).fill(seed);
    await page.getByRole('button',{name:'一起梳理',exact:true}).click();
    await saved(0);
    console.log('Initial response saved');
    await decoded(first.map(([name])=>name));
    await capture('landmarks');
    await ideas.filter({hasText:first[0][0]}).locator('.qds-tile-open').click();
    const detail=page.locator('dialog.qds-place-sheet[open]');
    await detail.locator('.qds-gallery img[data-ready]').first().waitFor();
    const attribution=detail.locator('.qds-gallery figcaption');
    assert.match(await attribution.innerText(),/PekePON/);
    assert.equal(await attribution.locator('a[href*="creativecommons.org/licenses/by-sa/3.0"]').count(),1);
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
    const prompt=page.getByLabel('继续梳理',{exact:true});
    await prompt.fill(question);await prompt.press('Enter');
    await saved(1);
    console.log('Route response saved');
    await recommendations.first().waitFor();
    assert.deepEqual(await titles(recommendations),names);
    assert.equal(await ideas.count(),9);
    const chat=page.locator('.qds-thread .qds-suggestions').last().locator('.qds-suggestion button[title]').filter({has:page.locator('.qds-visual')});
    assert.deepEqual(await chat.evaluateAll(nodes=>nodes.map(n=>n.title)),names.slice(0,3));
    await decoded(names);
    await recommendations.first().scrollIntoViewIfNeeded();
    await capture('kanazawa');
    await page.locator('#qds-tab-explore').click();
    const explore=paper.locator('.qds-explore [data-idea-key]');
    await explore.first().waitFor();
    assert.deepEqual((await titles(explore)).slice(0,names.length),names);
    await page.locator('#qds-tab-ideas').click();
    await page.emulateMedia({reducedMotion:'no-preference'});
    const observe=()=>page.evaluate(()=>{
      window.steps=[];
      new MutationObserver(changes=>{
        for(const change of changes)for(const node of change.addedNodes){
          if(node.classList?.contains('qds-favorite-pop')){
            window.steps.push(['pop',performance.now()]);
            if(window.holdPulse)node.getAnimations()[0].pause();
          }
          if(node.classList?.contains('qds-favorite-card')){
            window.steps.push(['fly',performance.now(),node.textContent,!!node.querySelector('canvas')]);
            const animation=node.getAnimations()[0];
            if(animation){animation.pause();animation.currentTime=225}
          }
        }
      }).observe(document.body,{childList:true,subtree:true});
    });
    await observe();
    const heart=(name,grid=ideas)=>grid.filter({hasText:name}).first().locator('.qds-fave');
    await page.evaluate(()=>{window.holdPulse=true});
    await heart(names[0]).click();
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.favorites.length===1,key);
    assert.deepEqual(await titles(recommendations),names);
    assert.equal(await heart(names[0]).getAttribute('aria-pressed'),'true');
    await page.locator('.qds-favorite-pop').evaluate(el=>el.getAnimations()[0].play());
    const card=page.locator('.qds-favorite-card');
    await card.waitFor();
    const [pop,fly]=await page.evaluate(()=>window.steps);
    assert.equal(pop[0],'pop');assert.equal(fly[0],'fly');assert(fly[1]-pop[1]>170);
    assert.equal(fly[2],names[0]);assert.equal(fly[3],true);
    assert.equal(await page.locator('.qds-favorite-land,.qds-favorite-receiver').count(),1);
    assert.equal((await note()).studio.favorites.length,1);
    const chip=page.locator('.qds-favorite-receiver');
    if(await chip.count())assert((await chip.boundingBox()).height<40);
    await capture('favorite');
    await card.evaluate(el=>el.getAnimations()[0].play());
    await page.locator('.qds-favorite-motion').waitFor({state:'detached'});
    console.log('Favorite saved, re-opening');
    await page.reload();
    await nav.waitFor();
    if(!await ideas.first().isVisible()){
      await nav.click();
      if(!await ideas.first().isVisible())await page.locator('button.qdir-open').filter({hasText:seed}).first().click();
    }
    await ideas.first().waitFor();
    console.log('Reopened',await titles(recommendations));
    assert.deepEqual(await titles(recommendations),names.slice(1));
    assert.equal(await heart(names[0]).getAttribute('aria-pressed'),'true');
    await heart(names[0]).click();
    await recommendations.filter({hasText:names[0]}).waitFor();
    assert.deepEqual(await titles(recommendations),names);
    await page.emulateMedia({reducedMotion:'reduce'});
    await heart(names[1]).click();
    await paper.locator('[data-favorite-target]').waitFor();
    assert.equal(await page.locator('.qds-favorite-motion').count(),0);
    // A visible heading is its own target, including on keyboard save.
    const heading=paper.locator('[data-favorite-target]');
    await heading.evaluate(h=>h.scrollIntoView({block:'start',behavior:'instant'}));
    await page.emulateMedia({reducedMotion:'no-preference'});
    await observe();
    const park=first[0][0];
    await heart(park).press('Space');
    await card.waitFor();
    const land=page.locator('.qds-favorite-land');
    await land.waitFor({state:'attached'});
    const center=async node=>node.evaluate(el=>{const r=el.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]});
    const [x,y]=await center(heading),[a,b]=await center(land);
    assert(Math.hypot(x-a,y-b)<3);
    assert.equal(await card.locator('.qds-favorite-title').innerText(),park);
    assert.equal((await note()).studio.favorites.length,2);
    // Reversing a save while the thumbnail is in flight removes it.
    await heart(park).click();
    await page.locator('.qds-favorite-motion').waitFor({state:'detached'});
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.favorites.length===1,key);
    await page.emulateMedia({reducedMotion:'reduce'});
    await heart(names[1]).click();
    await heading.waitFor({state:'hidden'});
    await prompt.fill(another);await prompt.press('Enter');
    await saved(2);
    await recommendations.nth(allNames.length-1).waitFor();
    assert.deepEqual(await titles(recommendations),allNames);
    assert.equal((await note()).studio.turns[2].result.shape.places.length,0);
    await page.locator('#qds-tab-explore').click();
    await explore.nth(allNames.length-1).waitFor();
    assert.deepEqual((await titles(explore)).slice(0,allNames.length),allNames);
    assert.deepEqual(calls,[seed,question,'select',another]);
    assert.equal((await note()).studio.turns[2].resolved,true);
    await page.locator('#qds-tab-ideas').click();
    for(const [index,name] of allNames.entries()){
      const button=heart(name,recommendations);
      if(index===0){
        await button.scrollIntoViewIfNeeded();
        await button.press('Enter');
      }else await button.click();
      await recommendations.filter({hasText:name}).waitFor({state:'detached'});
      if(index===0)assert(await heart(allNames[1],recommendations).evaluate(el=>el===document.activeElement));
    }
    assert.equal((await note()).studio.favorites.length,allNames.length);
    assert.deepEqual(await titles(ideas),allNames);
    console.log('Keyboard target, in-flight reversal, attribution and all nine plain-text places passed');
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log('route order, local covers, motion, undo and re-open confirmed',Math.round(fly[1]-pop[1])+'ms');
  }catch(error){
    console.error(error.message,{calls,errors,external});
    if(!page.isClosed()&&output)await page.screenshot({path:output+'/route-error.png',timeout:8000}).catch(()=>{});
    throw error;
  }
});
