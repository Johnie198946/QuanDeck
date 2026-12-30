import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {readVenue} from '../desktop/app/trip-map-browser.mjs';
import {mapLink} from '../desktop/app/trip-map-link.mjs';
import {readMapResult} from '../desktop/app/trip-map-results.mjs';
import {dialogueShape} from '../desktop/app/travel-dialogue.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const share='https://www.google.com/maps/place/'+encodeURIComponent('日本〒123-4567 海湾市北岸')+
  '/@33,130,10.5z/data=!4m6!3m5!1s0x123:0xabc!8m2!3d35.01234!4d135.02123';
const name=mapLink(share).place.label;
const cover='https://lh3.googleusercontent.com/grass-cs/ExampleCover=w426-h240';
const summary='这一带有长长的海岸线，沿岸分布着古老的木屋与小店。';
const options={viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'no-preference'};

// A limited district sheet can have a cover without a photo gallery.
// Its button opens another venue, so the reader must stay on the sheet.
await withIsolatedPage(options,async page=>{
  await page.route('**/*',route=>route.abort());
  await page.setContent('<main role="main"><div><div><h1>北岸</h1></div>〒123-4567 海湾市</div>'+
    '<button jsaction="x.heroHeaderImage" onclick="window.leftSheet=true"><img src="data:,"></button>'+
    '<div>概况</div><div>'+summary+'</div><div>当前仅展示了地图的部分信息。</div></main>');
  await page.evaluate(url=>setTimeout(()=>{document.querySelector('img').src=url},2650),cover);
  const raw=await readVenue(page);
  assert.equal(await page.evaluate(()=>!!window.leftSheet),false);
  const result=readMapResult(mapLink(share),{...raw,final:share});
  assert.equal(result.fields.name,name);
  assert.equal(result.fields.address,'〒123-4567 海湾市');
  assert.equal(result.fields.coordinates,'35.01234, 135.02123');
  assert.equal(result.fields.intro,summary.normalize('NFKC'));
  assert.equal(result.photos.length,1);
  assert.equal(result.photos[0].url,cover);
  assert.match(result.notice,/部分/);
  await page.evaluate(()=>{document.querySelector('img').src='data:,'});
  const missing=readMapResult(mapLink(share),{...await readVenue(page),final:share});
  assert.equal(missing.fields.intro,result.fields.intro);
  assert.equal(missing.photos.length,0);
  assert.match(missing.notice,/封面暂未加载/);
  assert.equal(await page.evaluate(()=>!!window.leftSheet),false);
  await page.evaluate(url=>setTimeout(()=>{
    document.querySelector('h1').innerText='另一处景点';
    document.querySelector('img').src=url;
  },250),cover);
  const moved=await readVenue(page);
  assert.equal(moved.name,'北岸');
  assert.equal(moved.images.some(i=>i.url===cover),false);
  console.log('PASS A delayed cover on a limited sheet stays with the selected place and its marker');
});

await withIsolatedPage(options,async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true}).first();
  const dialog=page.locator('dialog.qds-capture-dialog');
  const field=name=>dialog.getByLabel(name,{exact:true});
  const input=field('粘贴地点资料');
  const orbit=dialog.locator('.qd-place-orbit');
  const card=dialog.locator('.qds-where-card');
  const wait=(label)=>card.getByText(label,{exact:true}).waitFor();
  const snap=async name=>{
    if(process.env.QUANDECK_CAPTURE_DIR)await dialog.screenshot({path:process.env.QUANDECK_CAPTURE_DIR+'/'+name+'.png'});
  };
  const open=async()=>button('建地点',page.locator('.qds-ideas')).click();
  const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const shape=dialogueShape(JSON.stringify({area:'海湾',answer:'去北岸。',picks:[
    ['潮汐公园','观潮','海湾·北岸','公园','潮汐公园',''],
    ['白沙温泉','泡汤','海湾·南岸','温泉','白沙温泉',''],
  ]}));
  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor({timeout:90000});
  await page.evaluate(async({key,shape})=>{
    const {newStudio}=await import('/src/data/studioStore.ts');
    const at=new Date().toISOString();
    const note={id:'place-read',title:'海湾假日',body:'原稿',revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
      studio:{...newStudio('海湾',true),trip:{destination:'海湾',days:3,when:'日期灵活',companions:'稍后决定'},turns:[{id:'q1',at,question:'看海',mode:'ideas',dialogue:true,basedOnBrief:0,
        result:{noteId:'place-read',requestId:'q1',mode:'ideas',revision:1,at,shape,raw:shape.answer,sourceIds:['place-read@1'],stats:[],coverOnly:true}}]}};
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{key,shape});
  await page.reload();
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor({timeout:90000});
  await button('帮你记',nav).click();
  await button('海湾假日').click();
  await page.getByRole('tab',{name:'想法',exact:true}).click();
  await page.evaluate(k=>{
    window.pending=[];
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(k)!==before)return false;
        localStorage.setItem(k,after);return true;
      },
      onNoteAnswerProgress:()=>()=>{},
      readTripMap:url=>new Promise((done,fail)=>window.pending.push({url,done,fail})),
      readTripMapPhotos:()=>new Promise(done=>{window.photos=done}),
    };
  },key);
  const resolve=async(index,fields,extra={})=>{
    await page.waitForFunction(i=>window.pending[i]!==undefined,index);
    await page.evaluate(({index,fields,extra})=>{
      const {url,done,fail}=window.pending[index];
      if(!fields)fail(Error('unavailable'));
      else done({url,kind:'place',provider:'google',checkedAt:new Date().toISOString(),fields,...extra});
    },{index,fields,extra});
  };
  await open();
  await input.fill(share);
  await wait('正在解析地点，可先保存');
  assert.equal(await card.getAttribute('aria-busy'),'true');
  assert.doesNotMatch(await dialog.innerText(),/已在地图定位|已填入/);
  assert.equal(await button('先存到想去',dialog).isEnabled(),true);
  assert.equal(await orbit.getAttribute('aria-hidden'),'true');
  const animated=()=>orbit.evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.animationName));
  assert.ok((await animated()).includes('qd-pin-locate'));
  assert.ok(await orbit.evaluate(el=>el.getAnimations({subtree:true}).some(a=>
    a.animationName==='qd-load-turn'&&a.effect.getTiming().iterations===Infinity)));
  await snap('reading');
  await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
  assert.deepEqual(await animated(),[]);
  await page.evaluate(()=>delete document.documentElement.dataset.motion);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.deepEqual(await animated(),[]);
  await wait('正在解析地点，可先保存');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await field('卡片标题').fill('早上去海湾');
  await resolve(0,null);
  await button('重试',dialog).waitFor();
  assert.equal(await orbit.count(),0);
  assert.match(await dialog.innerText(),/暂时读不到地图/);
  assert.match(await card.innerText(),/已从链接提取坐标/);
  assert.equal(await field('地点坐标').inputValue(),'35.01234, 135.02123');
  await snap('failed');
  await button('重试',dialog).click();
  await wait('正在解析地点，可先保存');
  await resolve(1,{name,intro:summary,address:'〒123-4567 海湾市'},{photoKey:'synthetic',notice:'地图仅显示部分内容。'});
  await wait('正在读取地点照片，可先保存');
  assert.equal(await field('地点简介').inputValue(),summary);
  assert.equal(await field('卡片标题').inputValue(),'早上去海湾');
  assert.equal(await dialog.getByText('重试').count(),0);
  await snap('gallery');
  await page.evaluate(()=>{
    const image=document.createElement('canvas');
    image.width=120;image.height=90;
    image.getContext('2d').fillRect(0,0,120,90);
    window.photos({images:[image.toDataURL()],origins:[{credit:'Google Maps'}]});
  });
  await dialog.locator('.qds-capture-photo img').first().waitFor();
  assert.equal(await orbit.count(),0);
  assert.equal(await card.getAttribute('aria-busy'),'false');
  assert.match(await dialog.innerText(),/地图仅显示部分内容/);
  await snap('partial');
  await button('重试',dialog).click();
  await wait('正在解析地点，可先保存');
  assert.equal(await field('地点简介').inputValue(),summary);
  await resolve(2,null);
  await dialog.getByText(/已保留上次的地点资料/).waitFor();
  assert.equal(await dialog.locator('.qds-capture-photo img').count(),1);
  assert.equal(await field('地点简介').inputValue(),summary);
  await button('取消填写',dialog).click();
  assert.equal((await note()).studio.favorites.length,0);
  await open();
  await input.fill(share);
  await page.waitForFunction(()=>window.pending.length===4);
  await input.fill('https://www.google.com/maps/place/Harbour/data=!3d35.1234!4d135.2345');
  await resolve(3,{name,intro:'不能写入新地点'});
  await wait('正在解析地点，可先保存');
  assert.equal(await field('地点简介').inputValue(),'');
  await field('地点简介').fill('保留我的修改');
  await button('先存到想去',dialog).click();
  await dialog.waitFor({state:'hidden'}).catch(async error=>{console.error(await dialog.innerText());throw error});
  await page.getByText(/正在后台继续解析/).first().waitFor();
  await resolve(4,{name:'Harbour',intro:'地图简介',hours:'09:30–17:30',address:'海湾市北港路',coordinates:'35.1234, 135.2345'});
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.userPlaces[0].profile.hours==='09:30–17:30',key);
  await page.reload();
  await nav.waitFor({timeout:90000});
  const saved=(await note()).studio.userPlaces;
  assert.equal(saved.length,1);
  assert.equal(saved[0].name,'Harbour');
  assert.equal(saved[0].profile.intro,'保留我的修改');
  assert.equal(saved[0].profile.hours,'09:30–17:30');
  assert.equal(saved[0].point.address,'海湾市北港路');
  assert.deepEqual([saved[0].point.lat,saved[0].point.lon],[35.1234,135.2345]);
  assert.deepEqual(errors,[]);
  console.log('PASS Live place and gallery feedback, reduced motion, failure, retry, late response, early save and reopen');
});
