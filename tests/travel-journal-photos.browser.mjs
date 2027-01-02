import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

// Exercise the production HTML renderer with a bundled illustration standing
// in for the captured image. No visit to a picture host or real notebook.
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const sample=await readFile(new URL('../src/assets/route-landmarks/gion.webp',import.meta.url));
const out=process.env.QUANDECK_UI_OUTPUT;
await withIsolatedPage({viewport:{width:920,height:784},locale:'zh-CN'},async page=>{
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin===origin)return r.continue();
    requests.push(url.host);
    return r.abort();
  });
  await page.goto(origin,{timeout:60000});
  await page.locator('.qds-start.compact').waitFor({timeout:45000});
  const copies=await page.evaluate(async image=>{
    const {newStudio}=await import('/src/data/studioStore.ts');
    const {planFromResult}=await import('/src/data/travelStudio.ts');
    const {exportStudio}=await import('/src/data/studioExport.ts');
    const {journalLayouts}=await import('/src/data/travelJournal.ts');
    const {fieldPaper}=await import('/ui/workbench/studio/fieldPaper.ts');
    const title='京都散步 · 沿白川走到黄昏',at='2031-05-04T00:00:00Z';
    const studio=newStudio(title,true);
    Object.assign(studio,{trip:{destination:'京都',days:1,when:'初夏',companions:'独行'},activePlanId:'day',planning:true});
    const url='https://img.example.org/gion.webp',page='https://example.org/album/gion';
    const result={mode:'plan',requestId:'day',noteId:'journal',revision:1,at,sourceIds:['journal@1'],raw:'',stats:[],
      shape:{title,area:'京都',start:'2031-05-05',answer:'沿河散步',assumptions:[],check:[],document:'',
        places:[['p','祇园白川','日本·京都','街区','沿河散步','s','祇園白川',null,null,'','']],
        profiles:[{id:'p',address:'京都市东山区',intro:'小桥与垂柳',history:'',play:'看夕阳',season:'春',fee:'',transport:'',hours:'',booking:'',tips:'',
          photos:[{url,page,caption:'祇园白川 · 示例插画',credit:'随包插画样本'}],links:[],sources:'s'}],
        sources:[['s','散步图册',page]],legs:[],tables:[],flights:[],
        days:[{name:'垂柳与石桥',base:'京都',tip:'',food:'',events:[['16:00','17:30','visit','祇园白川','','','顺着河边慢慢走','p','s','plan','','']]}]}};
    studio.turns=[{id:'day',at,question:'请排一日行程',mode:'plan',applied:true,result}];
    const note={id:'journal',title,body:'散步时想留点时间画画。',revision:1,createdAt:at,updatedAt:at,studio,attachments:[],history:[],expansions:[],
      projectTripPlan:planFromResult(result,undefined,studio)};
    return journalLayouts.map(({id})=>{
      studio.journalLayout=id;
      return [id,exportStudio(note,'html',new Map([[url,image]]),undefined,undefined,fieldPaper)];
    });
  },'data:image/webp;base64,'+sample.toString('base64'));
  assert.equal(copies.length,5);
  requests.length=0;
  for(const [layout,html] of copies){
    assert.equal(html.includes('data:font/woff2;base64,'),layout==='field',layout+' ink');
    assert.equal(html.includes('--forest:url('),layout==='field',layout+' forest');
    assert.match(html,/随包插画样本/);
    assert.match(html,/https:\/\/example.org\/album\/gion/);
    assert.doesNotMatch(html,/#site-1|<img [^>]*src="https?:|<script/);
    await page.setViewportSize({width:920,height:784});
    await page.evaluate(()=>history.replaceState(null,'',location.pathname));
    await page.setContent(html);
    await page.locator('.cover img').evaluate(img=>img.decode());
    if(layout==='field'){
      assert.equal(await page.locator('.field-columns span').count(),2);
      assert.equal(await page.locator('.field-menu[href="#chapters"]').count(),1);
      assert.equal(await page.locator('#contents').count(),1);
      assert.deepEqual(await page.evaluate(async()=>{
        await document.fonts.ready;
        return [...document.fonts].map(f=>[f.family,f.status]);
      }),[['FieldInk','loaded']]);
    }
    assert.equal(await page.locator('.cover').count(),1);
    assert.equal(await page.locator('body .journal-art').count(),['field','film'].includes(layout)?0:1);
    const inset=['island','zen','rail'].includes(layout);
    assert.equal(await page.locator('.cover a.keepsake').count(),Number(inset),layout);
    for(const width of [920,390,320]){
      await page.setViewportSize({width,height:784});
      await page.evaluate(async()=>{
        window.scrollTo(0,0);
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      const valid=await page.locator('.cover').evaluate(el=>{
        const img=el.querySelector('img').getBoundingClientRect();
        const {width}=el.getBoundingClientRect();
        const card=el.querySelector('a.keepsake')?.getBoundingClientRect();
        const title=el.querySelector('h1').getBoundingClientRect();
        const zoom=el.closest('[data-layout=field]')&&getComputedStyle(el).overflow==='hidden';
        return img.top<innerHeight&&img.bottom>0&&img.width>=52&&img.height>=39&&
          el.querySelector('img').clientWidth<=width+3&&img.width<=width*(zoom?1.15:1)+3&&
          document.documentElement.scrollWidth<=innerWidth+1&&
          (!card||card.bottom<=title.top||card.right<=title.left||card.left>=title.right);
      });
      assert(valid,layout+' at '+width);
      if(out&&width!==320)await page.screenshot({path:out+'/journal-photo-'+layout+'-'+width+'.png',animations:'disabled',fullPage:true});
    }
    assert(await page.locator('#site0').evaluate(el=>el.getBoundingClientRect().top>=innerHeight));
    await page.locator('.cover a[href="#site0"]').click();
    assert(await page.locator('#site0').evaluate(el=>el.getBoundingClientRect().top<innerHeight));
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('Passed five offline photo covers at 320, 390 and 920 px with provenance and working place links.');
});
