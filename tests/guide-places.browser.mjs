import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const out=process.env.QUANDECK_UI_OUTPUT;
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
await withIsolatedPage({viewport:{width:1490,height:980}},async page=>{
  const errors=[];
  page.setDefaultTimeout(6500);
  page.on('pageerror',error=>errors.push(error.message));
  const shot=async name=>out&&page.screenshot({path:out+'/'+name+'.png'});
  try {
    await page.context().route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin||['blob:','data:'].includes(url.protocol))return route.continue();
      if(url.origin==='https://img.example.org'&&!url.pathname.includes('broken')){
        const picture=url.pathname.includes('food')?'marina':'palm-marina-coast';
        return route.fulfill({path:fileURLToPath(new URL('../src/assets/receipt-scenes/'+picture+'.webp',import.meta.url)),contentType:'image/webp',headers:{'Access-Control-Allow-Origin':origin}});
      }
      return route.abort();
    });
    await page.goto(origin,{timeout:60000});
    await page.evaluate(async()=>{
      const {LOCAL_PROJECTS_KEY,createEmptySnapshot,freshLibrary}=await import('/src/data/projectStorage.ts');
      if(window.quandeckDesktop||localStorage.getItem(LOCAL_PROJECTS_KEY))throw Error('Requires an isolated browser profile');
      const snapshot=createEmptySnapshot({id:'venue-reader',name:'海岸行程',outcomeNoteTemplate:'travel'});
      localStorage.setItem(LOCAL_PROJECTS_KEY,JSON.stringify({...freshLibrary(),activeProjectId:snapshot.project.id,projects:{[snapshot.project.id]:snapshot}}));
      const {emptyKnowledge}=await import('/src/data/knowledgeNotes.ts');
      const {guideOwner}=await import('/src/data/projectOutcome.ts');
      const {mapRecord,travelCardClip}=await import('/src/data/maps/travelCardClip.ts');
      const library=emptyKnowledge(),owner=guideOwner(library,snapshot.project);
      const at='2026-12-17T03:00:00Z';
      owner.records=[mapRecord(snapshot.project,{id:'demo',title:'海边去哪里',at},travelCardClip({kind:'places',title:'海岸沿线',places:[
        {name:'海湾酒店',address:'海湾路 6 号',description:'房间朝向小渔港，适合看清晨的第一班船。',category:'hotel',lat:35,lon:133,
          stay:{room:'带露台的双床房',bath:'公共浴池',photos:[{url:'https://img.example.org/room.webp',kind:'room',sourceUrl:'https://example.org/rooms'}]}},
        {name:'港口食堂',category:'restaurant',description:'午市供应当日渔获，菜单随季节变化。',lat:35.02,lon:133.06},
        {name:'海岸步道',category:'attraction',description:'沿山坡缓缓向上，回头能看到整座港口。',lat:35.04,lon:133.08,
          photoUrl:'https://img.example.org/walk.webp',sourceUrl:'https://example.org/walk'},
      ]}))];
      owner.projectOutcome={id:'guide',template:'travel',title:'周末海岸漫步',body:'## 由海岸出发\n\n**步行** 连接三处地点。 [S1]',
        sources:[{id:'S1',title:'港口漫步',at,status:'收藏资料'}],at};
      localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify(library));
    });
    const reader=page.locator('.qsg-reader');
    const venues=reader.getByLabel('攻略地点');
    const press=name=>reader.getByRole('button',{name,exact:true}).click();
    async function enter(){
      await page.reload({timeout:60000});
      await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true}).click();
      await page.getByRole('button',{name:'打开项目：海岸行程'}).click();
      await page.getByRole('button',{name:'行程攻略',exact:true}).click();
      await venues.locator('.qgp-list').getByText('海湾酒店',{exact:true}).waitFor();
      assert.equal(await venues.locator('.qgp-name').count(),3);
    }
    await enter();
    await venues.getByText('房型与设施').click();
    await venues.getByText('带露台的双床房').waitFor();
    await venues.locator('.qgp-list').getByText('港口食堂',{exact:true}).click();
    await venues.locator('aside').getByText('2 · 港口食堂').waitFor();
    await page.evaluate(()=>{
      const key='quandeck.personal-knowledge.v1';
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);
          return true;
        },
        findGuidePhotos:async(projectId,ids,requestId)=>{
          if(projectId!=='venue-reader'||ids.length!==1||!requestId)throw Error('wrong photo scope');
          return [{id:ids[0],name:'港口食堂',photos:['food','broken'].map(key=>({
            url:'https://img.example.org/'+key+'.webp',source:'https://example.org/food',caption:'港口外观',credit:'海岸相册',
          }))}];
        },
      };
    });
    await press('为攻略配图');
    const picker=page.getByRole('dialog',{name:'为攻略配图'});
    assert.equal(await picker.locator('input:checked').count(),1);
    await picker.getByRole('button',{name:'查找图片 · 1 处'}).click();
    await picker.getByText('未能读取合适尺寸的图片').waitFor();
    await picker.getByRole('button',{name:'保存 1 张照片'}).waitFor();
    await shot('guide-pictures');
    await picker.getByRole('button',{name:'保存 1 张照片'}).click();
    await picker.waitFor({state:'hidden'});
    await enter();
    await venues.getByRole('link',{name:'海岸相册 ↗'}).waitFor();
    await venues.locator('.qgp-list').getByText('港口食堂',{exact:true}).click();
    await page.evaluate(()=>document.fonts.ready);
    await shot('guide-reader');
    await press('编辑章节「周末海岸漫步」');
    const editor=reader.getByRole('form',{name:'编辑章节'}).locator('textarea');
    const draft=(await editor.inputValue())+'\n\n保留我的改动。';
    await editor.fill(draft);
    await press('网页');
    const frame=reader.frameLocator('iframe.qd-html-document');
    await frame.getByRole('heading',{name:'地点与地图'}).waitFor();
    assert.equal(await frame.getByText('保留我的改动。').count(),0);
    await press('图文');
    assert.equal(await editor.inputValue(),draft);
    await press('保存章节');
    await reader.getByText('保留我的改动。',{exact:true}).waitFor();
    await press('网页');
    await frame.getByText('保留我的改动。',{exact:true}).waitFor();
    await frame.getByRole('heading',{name:'地点与地图'}).waitFor();
    assert.equal(await frame.locator('.places article').count(),3);
    assert.equal(await frame.locator('script').count(),0);
    await frame.locator('aside img').scrollIntoViewIfNeeded();
    await frame.locator('aside img').evaluate(el=>el.decode());
    await frame.getByRole('heading',{name:'海岸行程',exact:true}).scrollIntoViewIfNeeded();
    const lead=frame.locator('.hero img');
    await lead.evaluate(el=>el.decode());
    assert.equal(await lead.evaluate(el=>el.naturalWidth>150),true);
    await shot('guide-web');
    assert.match(await lead.getAttribute('src'),/^data:image\/webp;base64/);
    assert.equal(await frame.locator('.places article img[src^="data:"]').count(),3);
    await frame.locator('nav a[href$="#places"]').click();
    await frame.locator('#places').evaluate(el=>{if(el.ownerDocument.location.hash!=='#places')throw Error('internal navigation failed');});
    const [file]=await Promise.all([page.waitForEvent('download'),reader.getByText('保存 HTML').click()]);
    assert.equal(file.suggestedFilename(),'海岸行程.html');
    const html=await readFile(await file.path(),'utf8');
    assert.match(html,/^<!doctype html>/i);
    assert.match(html,/data:image\/png;base64/);
    assert.match(html,/https:\/\/example\.org\/food/);
    assert.doesNotMatch(html,/<img[^>]+src="https:/);
    assert.doesNotMatch(html,/broken\.webp|file:\/\/|<script|venue-reader|quandeck\.personal-knowledge/);
    await page.setViewportSize({width:393,height:850});
    await page.goto('about:blank');
    await page.setContent(html);
    await page.getByRole('heading',{name:'海岸行程'}).waitFor();
    await page.getByText('保留我的改动。',{exact:true}).waitFor();
    assert.equal(await page.locator('nav a').count()>=3,true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('.hero img').evaluate(el=>el.decode());
    await shot('guide-mobile');
    assert.deepEqual(errors,[]);
    console.log('PASS travel gallery, broken photo exclusion, source persistence, linked map, two readers, draft switching and standalone responsive HTML.');
  } catch(error){
    await shot('guide-error');
    console.error(errors,(await page.locator('body').innerText()).slice(-700));
    throw error;
  }
});
