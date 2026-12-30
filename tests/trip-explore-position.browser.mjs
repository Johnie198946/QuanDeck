import assert from 'node:assert/strict';
import {dialogueShape} from '../desktop/app/travel-dialogue.mjs';
import {withBrowser} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const names=['风谷公园','北山步道','木桥','晨光港','蓝湾沙滩','云桥饭店','沙丘花田','森林温泉','海风邮局','望海台','小岛灯塔','旧街茶屋','云海之丘','蒲草湿地','夕阳海岸','海星水族馆'];
const shape=dialogueShape(JSON.stringify({area:'海湾',answer:'沿着海岸逛逛。',picks:names.map((name,i)=>
  [name,i%2?'沿着草木小径散步，看海鸥和归港的船。':'散步看海','海湾·北岸','景点',name,'适合午后停留'])}));
await withBrowser(async newPage=>{
  for(const width of [1512,1040]){
    const page=await newPage({viewport:{width,height:844},locale:'zh-CN',reducedMotion:width>1100?'no-preference':'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error'&&/TypeError|ReferenceError|same key/.test(m.text()))errors.push(m.text())});
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(90000);
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin);
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor({timeout:90000});
    await page.evaluate(async({key,shape})=>{
      const {newStudio}=await import('/src/data/studioStore.ts');
      const at=new Date().toISOString();
      const note={id:'coast',title:'海岸散步',body:'',revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
        studio:{...newStudio('海湾',true),turns:[{id:'t',at,question:'去海湾有哪些地方可以散步',mode:'ideas',dialogue:true,basedOnBrief:0,
          result:{noteId:'coast',requestId:'t',mode:'ideas',revision:1,at,shape,raw:shape.answer,sourceIds:['coast@1'],stats:[],coverOnly:true}}]}};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{key,shape});
    const right=page.locator('#qds-article');
    const grid=right.locator('.qds-grid[aria-label="探索地点"]');
    const cards=grid.locator('.qds-tile');
    const thread=page.locator('.qds-thread');
    const saved=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0],key);
    const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
    const open=async(exhausted=false)=>{
      await page.reload();
      await nav.waitFor({timeout:90000});
      await nav.getByRole('button',{name:'帮你记',exact:true}).click();
      await page.getByRole('button',{name:'海岸散步',exact:true}).first().click();
      if(exhausted)await right.getByRole('heading',{name:'想去',exact:true}).waitFor();
      else await grid.waitFor();
      await right.evaluate(async el=>{await document.fonts.ready;await Promise.allSettled(el.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished))});
      await settle();
    };
    const shot=async name=>{
      if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/explore-'+width+'-'+name+'.png',animations:'disabled'});
    };
    await open();
    assert.equal(await cards.count(),names.length);
    assert.equal(await thread.locator('.qds-supplement,.qds-suggestions>.qds-text').count(),0);
    assert.doesNotMatch(await thread.innerText(),/我来补|在地图上看这|看全部地点/);
    const align=async slot=>{
      await cards.nth(slot).evaluate(tile=>{
        const frame=tile.closest('.qds-scroll');
        frame.scrollTop+=tile.getBoundingClientRect().top-frame.getBoundingClientRect().top-80;
      });
      await settle();
    };
    const top=async loc=>(await loc.boundingBox()).y;
    const select=async(slot,keyboard=false)=>{
      const n=await cards.count(),tile=cards.nth(slot);
      const heart=tile.locator('.qds-fave');
      const id=await tile.getAttribute('data-idea-key');
      const y=await top(tile);
      if(keyboard)await heart.press('Enter');else await heart.click();
      await grid.locator('[data-idea-key="'+id+'"]').waitFor({state:'detached'});
      await settle();
      assert.equal(await cards.count(),n-1);
      assert.ok((await saved()).studio.favorites.includes(id));
      const next=n===1?grid.locator('[role=status]'):cards.nth(Math.min(slot,n-2));
      const delta=await top(next)-y;
      console.log({width,n,slot,delta});
      assert.ok(Math.abs(delta)<2,'reading slot moved '+delta+'px');
      if(keyboard)assert.equal(await next.locator('.qds-fave').evaluate(b=>document.activeElement===b),true);
    };
    await align(0);await shot('before');
    await select(0);await shot('saved');
    await select(1,true);
    await align(6);await select(6,true);
    // Saving from the conversation leaves the reader in the same right-hand row.
    const chat=thread.locator('.qds-suggestion .qds-fave[aria-pressed=false]').first();
    assert.equal(await chat.count(),1);
    {
      const old=await top(cards.nth(6));
      const count=await cards.count();
      await chat.focus();await chat.press('Enter');
      await cards.nth(count-1).waitFor({state:'detached'});await settle();
      const delta=await top(cards.nth(6))-old;
      console.log({width,chat:true,delta});
      assert.ok(Math.abs(delta)<2);
      assert.equal(await cards.count(),count-1);
    }
    const record=await saved();
    assert.equal(record.projectTripPlan,undefined);
    assert.equal(record.studio.turns.length,1);
    await open();
    assert.equal(await cards.count(),names.length-record.studio.favorites.length);
    assert.deepEqual((await saved()).studio.favorites,record.studio.favorites);
    await align(0);
    while(await cards.count())await select(0);
    await grid.getByText('这批地点都已加入想去。').waitFor();
    assert.equal((await saved()).studio.favorites.length,names.length);
    await shot('exhausted');
    await open(true);
    assert.equal(await grid.count(),0);
    assert.equal((await saved()).studio.favorites.length,names.length);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
