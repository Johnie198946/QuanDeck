import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1',title='海湾慢行 · 从旧港到灯塔';
const areas=['东港','白沙湾','风见山','西岸'];
const names=['潮汐庭园','海风书店','贝壳公园','山间艺廊','雪松步道','海角灯塔','旧港市场','海风美术馆','灯塔咖啡馆','日落沙滩','展望台'];
const chapters=['老港与晨光','渔船归来的地方','沿岸拾贝','薄雾里的画室','听松林里的风','海角日出','赶一场早市','海风与油画','灯塔下的午后','落日与海浪','再看一眼海湾'];
const sources=[
  ['a','海岸地理','https://ja.wikipedia.org/wiki/海岸'],
  ['b','沿海步道','https://www.openstreetmap.org/node/201'],
  ...Array.from({length:5},(_,i)=>['s'+i,'海湾散步 '+(i+1),'https://xhslink.com/synthetic-'+i]),
];
const shape=readTravelReceipt({answer:'沿东港出发，去海边和松林散步。每天留出看夕阳的时间。',title,area:'海湾',
  sources,places:names.map((name,i)=>['p'+i,name,areas[Math.floor(i/3)],'景点','留意潮汐变化，沿小路慢慢走。','a,b',name])});
const activities=['花园散步','吃早餐','沿海小路','旧街早市','海湾书摊','午餐','水彩画室','下午茶','工艺展','河边长廊','日落码头','晚餐','夜间步道','民宿'];
shape.days=names.map((name,i)=>({
  name:chapters[i],base:areas[Math.floor(i/3)],food:'尝当地料理',tip:'海边风大，记得带外套',
  events:activities.slice(0,i===5?14:13).map((part,j)=>{
    const hour=String(j+7).padStart(2,'0'),stop=j?name+' · '+part:name,area=areas[Math.floor(i/3)];
    return [hour+':00',hour+':40','visit',stop,'',stop,'沿途慢行，留意风景。',j?'':'p'+i,'a,b','plan','','','',area];
  }),
}));
const points=names.map((name,i)=>({name,labels:[name],matched:name,id:'p'+i,
  xy:[135.70+.011*i,34.84+.015*i],reference:'https://www.openstreetmap.org/node/'+(201+i)}));
const at='2030-01-02T09:00:00.000Z',requestId='schedule-a',id='travel-bay';
const result={mode:'plan',noteId:id,requestId,revision:1,at,sourceIds:[id+'@1'],raw:'',stats:[],shape,
  // This journey has no fixed calendar dates. Only the undated quote fits.
  budget:{prices:[{key:'admission',category:'ticket',day:'',i:1,k:0,label:names[1],unit:'person',
    low:780,high:780,currency:'JPY',source:'https://example.org/admission',note:'入场'},
    {key:'stale',category:'ticket',day:'2030-01-03',i:2,k:0,label:names[2],unit:'person',
    low:888,high:888,currency:'JPY',source:'https://example.org/stale',note:'过期报价'}],passes:[],missing:[]},
  planning:{total:11,selected:0,scheduled:0,fixed:0,sourced:7,area:'海湾',companions:'朋友',sample:false,flexible:true,
    route:'done',sources:'done',costs:'done'},ground:{points,media:[],rail:[],shuttles:[],windows:[],holidays:[]}};
const errors=[],requests=[];
await withIsolatedPage({viewport:{width:1500,height:960},locale:'zh-CN'},async page=>{
  page.setDefaultTimeout(17000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin===origin)return r.continue();
    requests.push(url.host);
    return r.abort();
  });
  const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const shot=async n=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/travel-journal-'+n+'.png',animations:'disabled'})};
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const reader=page.frameLocator('iframe[title="旅行手记阅读版"]');
  const article=page.locator('#qds-article');
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const open=async()=>{
    await page.reload({timeout:60000});
    await btn('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
    await btn(title).first().click();
    await article.locator('.qds-agenda-day').first().waitFor();
  };
  try{
    await page.goto(origin,{timeout:60000});
    await page.locator('.qds-start.compact').waitFor({timeout:45000});
    await page.evaluate(async({key,id,title,requestId,result,at})=>{
      const {newStudio}=await import('/src/data/studioStore.ts');
      const {tripOwner}=await import('/src/data/tripContinuity.ts');
      const body='喜欢海风和安静的小路，傍晚留些时间看落日。';
      const studio={...newStudio(body,true),trip:{destination:'海湾',when:'初夏',days:11,companions:'朋友'}};
      studio.turns=[{id:requestId,question:'先看看海湾十一天的行程建议',at,channel:'travel',mode:'plan',result,
        tripOwner:tripOwner(studio),basedOnPlan:0,basedOnBrief:0,selectedKeys:[]}];
      const note={id,title,body,revision:1,createdAt:at,updatedAt:at,studio,attachments:[],history:[],expansions:[]};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{key,id,title,requestId,result,at});
    await open();
    const draft=article.getByRole('group',{name:'行程草案'});
    await draft.waitFor();
    assert.match(await draft.innerText(),/11 天 · 144 项/);
    assert.equal(await article.locator('.qds-agenda-day').count(),11);
    assert.equal(await article.locator('.qds-slot').count(),144);
    assert.match(await article.locator('.qds-agenda-day').nth(1).locator('.qds-slot-cost').first().innerText(),/780/);
    assert.doesNotMatch(await article.locator('.qds-agenda-day').nth(2).innerText(),/888/);
    assert.equal((await read()).projectTripPlan,undefined);
    assert.equal(await article.locator('.qds-slot .qds-icon,.qds-slot .qds-stop-note').count(),0);
    const web=page.locator('.qd-web').first();
    if(await web.locator('.qd-web-summary').getAttribute('aria-expanded')!=='true')await web.locator('.qd-web-summary').click();
    await web.locator('.qd-web-more').waitFor();
    for(const [selector,count] of [['.qd-web-summary',4],['.qd-web-card',3],['.qd-web-more',4]]){
      const icons=web.locator(selector+' .qd-web-mark[data-site] img');
      assert.equal(await icons.count(),count);
      await icons.evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
    }
    assert.deepEqual(await web.locator('.qd-web-card [data-site]').evaluateAll(rows=>rows.map(r=>r.dataset.site)),
      ['wikipedia','openstreetmap','xiaohongshu']);
    assert(!requests.some(h=>/wikipedia|openstreetmap|xhslink|xiaohongshu|favicon/.test(h)));
    await page.waitForFunction(()=>{
      const el=document.querySelector('.qd-web-reveal');
      return el&&el.clientHeight>=el.scrollHeight-1;
    });
    await shot('agenda');
    await web.locator('.qd-web-more').click();
    await web.locator('.qd-web-card').nth(6).waitFor();
    assert.equal(await web.locator('.qd-web-card [data-site] img').count(),7);
    await tab('日历');
    await article.locator('.qds-column').first().waitFor();
    assert.equal(await article.locator('.qds-block').count(),144);
    await tab('地图');
    const map=article.locator('.qds-atlas');
    await map.locator('[data-itinerary=overview]').waitFor();
    await shot('map');
    await map.locator('.qds-map-tabs button').filter({hasText:/^D6$/}).click();
    await map.locator('[data-itinerary=day]').waitFor();
    assert.equal((await read()).projectTripPlan,undefined);
    await tab('旅行手记');
    await reader.getByText(/旅行手记 · 草案/).first().waitFor();
    assert.equal(await reader.locator('article[id^=day]').count(),11);
    assert.equal(await reader.locator('section[id*="-item"]').count(),144);
    assert.equal(await btn('导出',article).count(),0);
    await tab('行程');
    await btn('自己安排',article).click();
    assert.equal(await article.locator('.qds-slot').count(),0);
    await btn('查看行程草案',article).click();
    await btn('填入行程',article).click();
    await draft.waitFor({state:'hidden'});
    assert.deepEqual((await read()).projectTripPlan.days.map(d=>d.items.length),[13,13,13,13,13,14,13,13,13,13,13]);
    assert.equal(await article.locator('.qds-slot').count(),144);
    await btn('调整 '+names[0],article).click();
    const edit=page.getByRole('dialog',{name:'安排到哪天'});
    await edit.waitFor();
    assert(!await edit.locator('.qds-stop-options').evaluate(el=>el.open));
    await edit.getByLabel('停留分钟',{exact:true}).fill('22.5');
    assert.equal(await edit.getByLabel('预计结束时间').innerText(),'—');
    assert(await edit.locator('button.qr-primary-action').last().isDisabled());
    await btn('30 分钟',edit).click();
    assert.equal(await edit.getByLabel('预计结束时间').innerText(),'07:30');
    const start=edit.getByLabel('开始时间',{exact:true});
    await start.press('Shift+ArrowUp');
    assert.equal(await start.inputValue(),'07:15');
    await btn('增加 15 分钟',edit).click();
    assert.equal(await edit.getByLabel('预计结束时间').innerText(),'08:00');
    await btn('减少 15 分钟',edit).click();
    await edit.getByLabel('我的备注').fill('重点，记得带画册');
    await edit.locator('summary').filter({hasText:'费用'}).first().click();
    await edit.getByLabel('自填费用',{exact:true}).fill('420');
    await edit.locator('summary').filter({hasText:'费用'}).first().click();
    await shot('edit');
    await btn('保存调整',edit).click();
    await edit.waitFor({state:'hidden'});
    const saved=(await read()).projectTripPlan;
    assert.equal(saved.days[0].items[0].visitTime.start,'07:15');
    await tab('旅行手记');
    await reader.locator('.field-mist').waitFor();
    await reader.locator('.mast').evaluate(async el=>{
      await el.ownerDocument.fonts.ready;
      await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished));
    });
    await shot('field-reader');
    await btn('导出',article).click();
    const [download]=await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button',{name:/网页手册 · HTML/}).click()
    ]);
    const downloaded=await readFile(await download.path(),'utf8');
    for(const text of ['data-layout="field"','data:font/woff2;base64,','--forest:url(','#contents','记得带画册','07:15–07:45']){
      assert.ok(downloaded.includes(text),'missing from downloaded journal: '+text);
    }
    assert.equal(downloaded.match(/<section id="day\d+-item\d+"/g)?.length,144);
    assert.ok(!downloaded.includes('旅行手记 · 草案'));
    assert.match(downloaded,/@keyframes field-lens/);
    assert.doesNotMatch(downloaded,/<script/);
    // The reader is a sandboxed document. Check the app preference even if
    // the operating system permits motion. The saved copy stays portable.
    await page.emulateMedia({reducedMotion:'no-preference'});
    await reader.locator('.field-pause').waitFor();
    await reader.locator('.field-pause input').press('Space');
    assert.equal(await reader.locator('.field-mist').evaluate(el=>getComputedStyle(el).animationPlayState),'paused');
    await reader.locator('.field-pause input').press('Space');
    assert.equal(await reader.locator('.field-mist').evaluate(el=>getComputedStyle(el).animationPlayState),'running');
    await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
    await reader.locator('.field-pause').waitFor({state:'detached'});
    await reader.locator('.field-mist').waitFor();
    assert.equal(await reader.locator('.cover').evaluate(el=>el.getAnimations({subtree:true}).length),0);
    await reader.locator('.field-menu').press('Enter');
    await reader.locator('#chapters:target .field-days a[href="about:srcdoc#day10"]').click();
    await reader.locator('#day10:target').waitFor();
    assert.ok(await reader.locator('#day10 h2').evaluate(el=>el.getBoundingClientRect().top<150&&getComputedStyle(el).opacity==='1'));
    await page.evaluate(()=>document.documentElement.dataset.motion='system');
    await reader.locator('.field-pause').waitFor();
    const picker=article.locator('.journal-switch');
    await picker.click();
    for(const [label,layout] of [['山野图志','field'],['可爱海岛','island'],['禅意山水','zen'],['日系治愈','rail'],['胶片漫游','film']]){
      const choice=btn(label,article);
      if(layout==='rail')await choice.press('Enter');else await choice.click();
      await reader.locator('body[data-layout='+layout+']').waitFor();
      if(layout==='field'){
        await reader.locator('.field-mist').waitFor();
        assert.equal(await reader.locator('.field-menu[href="about:srcdoc#chapters"]').count(),1);
        assert.equal(await reader.locator('.field-edge[href="about:srcdoc#overview"]').count(),1);
      }
      await reader.locator('#day0-item0').getByText(/记得带画册/).waitFor({state:'attached'});
      const stop=await reader.locator('#day0-item0').innerText();
      assert.match(stop,/07:15–07:45/);
      assert.match(stop,/420/);
      assert.equal(await reader.locator('#day0 .day-lead a[href="about:srcdoc#day0-item0"]').count(),1);
      assert.equal(await reader.locator('section[id*="-item"]').count(),144);
      assert.deepEqual((await read()).projectTripPlan,saved);
      assert(await reader.locator('body').evaluate(el=>el.scrollWidth<=el.ownerDocument.documentElement.clientWidth+2));
      await shot(layout);
      if(layout==='field'){
        await reader.locator('.field-edge').click();
        await reader.locator('#overview:target').waitFor();
        assert.equal(await reader.locator('#overview').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
        await shot('field-map');
        await reader.locator('#day0 header a').click();
        await reader.locator('#contents:target').waitFor();
        await reader.locator('#contents a[href="about:srcdoc#day5"]').click();
        await reader.locator('#day5:target').waitFor();
        await shot('field-day');
      }
    }
    await btn('胶片漫游',article).press('Escape');
    assert(await picker.evaluate(e=>document.activeElement===e));
    await reader.locator('nav a[href="about:srcdoc#day5"]').first().click();
    await reader.locator('#day5').evaluate(el=>{if(el.getBoundingClientRect().top>70)throw Error('章节没有定位')});
    await shot('inside');
    await reader.locator('#day5 .day-route').click();
    const legs=reader.locator('#route5');
    assert(await legs.evaluate(el=>el.getBoundingClientRect().top<70));
    await legs.locator('summary').click();
    assert.equal(await legs.locator('.stop-links[open] li').count(),14);
    await legs.locator('a[href="about:srcdoc#day5-item7"]').last().click();
    assert(await reader.locator('#day5-item7').evaluate(el=>el.getBoundingClientRect().top<70));
    await open();
    assert.equal(await article.locator('.qds-slot').count(),144);
    await tab('旅行手记');
    await reader.locator('body[data-layout=film]').waitFor();
    const html=await page.evaluate(async k=>(await import('/src/data/studioExport.ts')).exportStudio(JSON.parse(localStorage.getItem(k)).notes[0],'html',new Map()),key);
    assert.match(html,/data-layout="film"/);
    assert.match(html,/重点，记得带画册/);
    assert.doesNotMatch(html,/<script|<iframe/);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:425,height:790});
    await tab('旅行手记');
    await picker.click();
    await btn('禅意山水',article).click();
    await reader.locator('body[data-layout=zen]').waitFor();
    await shot('narrow');
    assert(await reader.locator('body').evaluate(el=>el.scrollWidth<=el.ownerDocument.documentElement.clientWidth+2));
    await tab('行程');
    await btn('调整 '+names[0],article).click();
    await edit.waitFor();
    await btn('1 小时',edit).click();
    assert.equal(await edit.locator('.qds-stay-time').evaluate(el=>el.getAnimations({subtree:true}).length),0);
    assert(await edit.locator('.qds-schedule-grid').evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    await shot('narrow-edit');
    await btn('取消',edit).click();
    assert.deepEqual((await read()).projectTripPlan,saved);
    assert.deepEqual(errors,[]);
    console.log('Passed site icons, 11-day proposal, 144 activities, maps, calendar, adoption, visit editor, five layouts, saved HTML, keyboard, mobile and reduced motion');
  }catch(e){
    await shot('failure');
    console.log(errors,(await article.innerText({timeout:1200}).catch(()=>'' )).slice(0,330));
    throw e;
  }
});
