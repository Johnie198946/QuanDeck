import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
import {installTravelRenderer} from './fixtures/travel-renderer.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const output=process.env.QUANDECK_UI_OUTPUT;
const places=['青岚山谷','北坡展望台','溪畔步道','港口公园纪念品商店 海上博物馆北码头三号楼分店'];
const images=['arashiyama','kiyomizu','fushimi','kyoto-station','osaka-castle','kyoto-tower','kansai-airport','tokyo-station'];
const shape=readTravelReceipt({area:'山城',answer:'沿河走过竹林，再到山顶看日落。',
  places:places.map((name,i)=>['p'+i,name,'山城','景点','沿着小路走到山谷深处，穿过林间的小桥。','',name]),
  profiles:places.map((_,i)=>({id:'p'+i,season:'春天可以沿河看花，秋天适合登高看红叶。',address:'北区山谷路 '+(i+1)+' 号',
    photos:images.slice(0,[3,8,0,1][i]).map((_,j)=>['https://example.org/'+i+'-'+j+'.jpg',
      'https://example.org/photo/'+i+'/'+j,['清晨的竹林','木造的观景台','山道旁的鸟居'][j]||'风景 '+(j+1),'山城旅行指南'])}))});
shape.profiles[0].fit={reason:'从车站步行就能到达。沿河边的小路往山里走，清晨的光线会从竹叶间透下来。走到桥头时，可以停下来看看两岸的景色。'};

await withBrowser(async newPage=>{
  for(const mode of ['normal','system','app']){
    const page=await newPage({viewport:{width:1440,height:840},locale:'zh-CN',reducedMotion:mode==='system'?'reduce':'no-preference'});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const snap=async name=>{if(output)await page.screenshot({path:output+'/'+mode+'-'+name+'.png'})};
    let release;
    const held=new Promise(resolve=>{release=resolve});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin)return route.continue();
      const match=url.hostname==='example.org'&&url.pathname.match(/^\/(\d)-(\d)\.jpg$/);
      if(!match||match[1]==='3')return route.abort();
      if(mode==='normal'&&url.pathname==='/0-2.jpg')await held;
      return route.fulfill({path:'ui/workbench/map/landmarks/'+images[+match[2]]+'.jpg',contentType:'image/jpeg'});
    });
    await installTravelRenderer(page,key,shape,{publicTiles:true});
    const button=(root,name)=>root.getByRole('button',{name,exact:true});
    const article=page.locator('#qds-article');
    const open=i=>button(article,'查看'+places[i]);
    const dialog=page.locator('dialog.qds-place-sheet[open]');
    const shot=dialog.locator('.qds-shot');
    const show=async(i,j)=>{
      await shot.locator('[data-layer=current] img[data-ready][src$="/'+i+'-'+j+'.jpg"]').waitFor();
      assert.equal(await dialog.locator('figcaption a').first().getAttribute('href'),'https://example.org/photo/'+i+'/'+j);
    };
    const settled=()=>dialog.evaluate(async d=>{await Promise.allSettled(d.getAnimations({subtree:true}).map(a=>a.finished))});
    const events=()=>page.evaluate(()=>window.placeMotion);
    try{
      if(mode==='app')await page.addInitScript(()=>{
        localStorage.setItem('quandeck.preferences.v1',JSON.stringify({reduceMotion:true}));
      });
      await page.goto(origin,{timeout:60000});
      const start=page.getByLabel('写下想法',{exact:true});
      await start.waitFor({timeout:60000});
      await page.waitForFunction(()=>document.querySelector('textarea[aria-label="写下想法"]')?.closest('[inert]')===null);
      if(mode==='app')assert.equal(await page.locator('html').getAttribute('data-motion'),'reduced');
      await page.evaluate(()=>{
        window.placeMotion=[];
        for(const type of ['animationstart','transitionrun'])document.addEventListener(type,e=>{
          if(e.target.closest('.qds-place-sheet'))window.placeMotion.push([e.animationName||e.propertyName,e.target.getAttribute('class')||'',e.pseudoElement]);
        },true);
        const answer=window.quandeckDesktop.composeStudio;
        window.quandeckDesktop.composeStudio=async arg=>{
          const result=await answer(arg);
          result.ground={media:result.shape.places.map(([id,name],i)=>({id,precise:true,xy:[135+0.005*i,35],
            matched:name,reference:'https://en.wikipedia.org/wiki/Example_'+i}))};
          return result;
        };
      });
      await start.fill('我想去山城玩');
      assert.equal(await start.inputValue(),'我想去山城玩');
      await start.press('Enter');
      await open(0).press('Enter');
      await show(0,0);await settled();await snap('open');
      const prev=button(dialog,'上一张照片'),next=button(dialog,'下一张照片');
      const thumb=i=>dialog.locator('.qds-strip button').nth(i);
      await next.click();await show(0,1);
      await settled();
      assert.equal(await thumb(1).getAttribute('aria-pressed'),'true');
      if(mode!=='normal'){
        await shot.click();await page.keyboard.press('Escape');
        await button(dialog,'放大照片').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('dialog.qds-place-sheet').waitFor({state:'detached'});
        assert.deepEqual(await events(),[]);
        assert.deepEqual(errors,[]);
        assert.ok(await open(0).evaluate(b=>b===document.activeElement));
        console.log('PASS immediate updates and focus restoration',mode);
        continue;
      }
      const played=await events();
      assert.ok(played.some(([name,,pseudo])=>name==='opacity'&&pseudo==='::backdrop'));
      assert.ok(played.some(([name,t])=>name==='scale'&&t.includes('qds-place-sheet')));
      assert.ok(played.some(([name])=>name==='qds-photo-enter'));
      assert.ok(played.some(([name])=>name==='qds-photo-leave'));
      assert.ok(played.some(([name,target,pseudo])=>name==='transform'&&target==='qds-strip'&&pseudo==='::after'));
      await next.click();await shot.locator('[data-layer=pending]').waitFor({state:'attached'});
      await show(0,1);
      assert.equal(await shot.getAttribute('aria-busy'),'true');
      await next.click();await show(0,0);release();
      await thumb(2).locator('img[data-ready]').waitFor();
      await show(0,0);
      await prev.click();await show(0,2);
      assert.equal(await dialog.locator('.qds-stage').getAttribute('data-direction'),'-1');
      await next.click();await show(0,0);
      assert.equal(await dialog.locator('.qds-stage').getAttribute('data-direction'),'1');
      await thumb(2).click();await show(0,2);
      await page.keyboard.press('ArrowLeft');await show(0,1);
      assert.ok(await thumb(1).evaluate(b=>b===document.activeElement));
      const size=()=>shot.evaluate(el=>{
        const img=el.querySelector('[data-layer=current] img');
        return [el.clientWidth,el.clientHeight,img.offsetWidth,img.offsetHeight,img.naturalWidth/img.naturalHeight];
      });
      await settled();
      const [w,h,iw,ih,ratio]=await size();
      assert.ok(Math.abs(iw-Math.max(w,h*ratio))<2&&Math.abs(ih-iw/ratio)<2);
      await shot.press('Enter');await button(dialog,'缩小照片').waitFor();
      await settled();await snap('zoom');
      const [zw,zh,ziw,zih]=await size();
      assert.ok(zh>h&&Math.abs(ziw-Math.min(zw,zh*ratio))<2&&Math.abs(zih-ziw/ratio)<2);
      assert.ok((await events()).some(([name,t])=>name==='height'&&t==='qds-stage'));
      await page.keyboard.press('Escape');await button(dialog,'放大照片').waitFor();
      await settled();assert.equal(await shot.locator('.qds-slide').count(),1);
      await button(dialog,'想去 · '+places[0]).click();
      await button(dialog,'取消想去 · '+places[0]).waitFor();await show(0,1);
      await button(dialog,'安排到哪天').click();
      await page.locator('dialog.qds-plan-editor[open]').waitFor();
      await page.keyboard.press('Escape');await dialog.waitFor();await show(0,1);
      await button(dialog,'关闭详情').click();
      assert.ok(await open(0).evaluate(b=>b===document.activeElement));
      await open(0).press('Enter');await show(0,0);await settled();
      await button(dialog,'取消想去 · '+places[0]).waitFor();
      const near=dialog.locator('.qds-near button').first();
      await near.scrollIntoViewIfNeeded();
      const top=await dialog.locator('.qds-dialog-scroll').evaluate(n=>n.scrollTop);
      await near.press('Enter');await show(1,0);
      await dialog.locator('.qds-facet').nth(3).waitFor();
      await settled();await snap('mosaic');
      await dialog.locator('.qds-facet').nth(2).press('Enter');await show(1,3);
      assert.ok(await shot.evaluate(b=>b===document.activeElement));
      for(const width of [1024,768,390,320]){
        await page.setViewportSize({width,height:740});
        await thumb(7).press('Enter');await show(1,7);
        await page.waitForFunction(()=>{
          const row=document.querySelector('.qds-strip'),active=row?.querySelector('[aria-pressed=true]');
          return active&&active.getBoundingClientRect().right<=row.getBoundingClientRect().right+1;
        });
        await settled();
        assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth));
        await snap('width-'+width);
        await page.keyboard.press('ArrowRight');await show(1,0);
      }
      await page.setViewportSize({width:1440,height:840});
      await page.keyboard.press('Escape');await dialog.locator('.qds-facet').first().waitFor();
      await page.keyboard.press('Escape');await show(0,0);
      assert.ok(await near.evaluate(b=>b===document.activeElement));
      assert.ok(Math.abs(await dialog.locator('.qds-dialog-scroll').evaluate(n=>n.scrollTop)-top)<2);
      await page.mouse.click(10,120);
      await page.locator('dialog.qds-place-sheet').waitFor({state:'detached'});
      assert.ok(await open(0).evaluate(b=>b===document.activeElement));
      for(const i of [2,3]){
        await open(i).click();await dialog.locator('.qds-empty-gallery').waitFor();
        assert.equal(await dialog.locator('.qds-stage').count(),0);
        if(i===3){
          await page.setViewportSize({width:320,height:680});
          await settled();
          const title=dialog.locator('header > strong');
          assert.equal(await title.innerText(),places[i]);
          assert.ok(await title.evaluate(t=>t.scrollWidth<=t.clientWidth+1&&t.scrollHeight<=t.clientHeight+1),
            'full branch name must remain readable in the place sheet');
          await button(dialog,'关闭详情').click({trial:true});
          await button(dialog,'安排到哪天').click({trial:true});
          await page.setViewportSize({width:1440,height:840});
        }
        await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
      }
      assert.ok((await events()).some(([name,t])=>name==='opacity'&&t.includes('qds-place-leaving')));
      await open(0).click();await show(0,0);await settled();
      await next.click();await show(0,1);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForFunction(()=>document.querySelectorAll('.qds-slide').length===1);
      assert.ok(await dialog.evaluate(d=>d.getAnimations({subtree:true}).length===0));
      await page.keyboard.press('Escape');
      await page.locator('dialog.qds-place-sheet').waitFor({state:'detached'});
      await page.emulateMedia({reducedMotion:'no-preference'});
      await open(0).click();await show(0,0);
      await button(dialog,'地图定位').click();
      await article.locator('.qds-map-card .qds-card-link').filter({hasText:places[0]}).click();
      await show(0,0);
      await page.keyboard.press('Escape');
      await page.locator('dialog.qds-place-sheet').waitFor({state:'detached'});
      assert.deepEqual(errors,[]);
      console.log('PASS layered gallery, failed and delayed photos, wrap, arrows, quick reopen, save, itinerary, mosaic, nested back, width and focus');
    }catch(e){
      console.error(mode,errors,await page.evaluate(()=>document.body.innerText.slice(-1100)));
      await snap('failure');throw e;
    }finally{release();await page.close()}
  }
});
