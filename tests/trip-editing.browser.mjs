import {confirmTravelProject} from './fixtures/confirm-travel-project.mjs';
import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
await withIsolatedPage({viewport:{width:1440,height:870},locale:'zh-CN'},async page=>{
page.setDefaultTimeout(18000);
const key='quandeck.personal-knowledge.v1',errors=[],prompts=[];
const shot=async name=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/edit-'+name+'.png',animations:'disabled'})};
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const tab=name=>page.getByRole('tab',{name,exact:true}).click();
const right=page.locator('#qds-article');
const editor=page.getByRole('dialog',{name:'安排到哪天'});
const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.studio?.kind==='travel'),key);
const send=async text=>{const input=page.getByLabel('继续梳理',{exact:true});await input.fill(text);await input.press('Enter')};
const fit=async loc=>assert.ok(await loc.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'viewport overflow '+loc);
const tour=readTravelReceipt({title:'海湾两日',answer:'沿途慢行',area:'海湾',start:'2031-06-01',days:[
  {name:'古港',events:[['09:00','10:30','visit','海湾塔','','海湾塔','登高'],['14:00','15:00','visit','江心寺','','江心寺','乘渡船']]},
  {name:'沿江步道',events:[['09:00','10:00','visit','古桥','','古桥','步行']]}],
  places:[['p1','海湾塔','海湾','景点','登高','','海湾塔'],['p2','江心寺','海湾','景点','临江','','江心寺']]});
const ideas=readTravelReceipt({answer:'先看海湾塔',area:'海湾',places:tour.places});
const found=readTravelReceipt({answer:'素材提到了水门。',area:'海湾',places:[['p3','水门','海湾','景点','参观城门','','水门']]});
const noteText='记得核对渡船时间';
const place='海湾古寺',siteId='ExampleChosenPoi';
page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
try{
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.exposeFunction('answerTrip',input=>{
    prompts.push(input);
    const {mode,noteId,requestId,revision}=input;
    const shape=input.recognizeOriginal?found:mode==='plan'?tour:input.question.includes('备注')?readTravelReceipt({answer:noteText}):ideas;
    return {mode,noteId,revision,requestId,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],shape,stats:[],raw:''};
  });
  await page.goto(origin,{timeout:60000});
  await page.getByLabel('写下想法',{exact:true}).waitFor({timeout:45000});
  const host=({key,place,siteId})=>{
    let data;
    window.lookups=[];window.albums=[];window.guides=[];
    const files=new Map();
    window.quandeckDesktop={
      bootstrap:async()=>{const {localDataSource}=await import('/src/data/repository.ts');data=localDataSource;return {}},
      getConnection:async()=>({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:fn=>data.subscribe(fn),command:(name,args)=>data[name](...args),
      onExternalCollect:fn=>{window.collect=fn;return ()=>{if(window.collect===fn)delete window.collect}},
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
      onNoteAnswerProgress:()=>()=>{},composeStudio:input=>window.answerTrip(input),
      searchEgoNotePlaces:async q=>{window.lookups.push(q);return q.includes(place)?[
        {label:place,address:'海湾 · 古港',lat:11.21,lon:84.71,placeId:siteId},
        {label:place,address:'海湾 · 新城',lat:11.52,lon:84.93,placeId:'OtherPoi'}]:[]},
      readGoogleAtlasSummary:async query=>{
        window.lastRoute=query;
        return {options:[{eta:'18 分钟',length:'1.5 公里',notice:'此路线含有轮渡。'}],checkedAt:new Date().toISOString()};
      },
      googleNoteMapFrame:async()=>{throw Error('请先在「我的设置 → 地图服务」配置 Google 地图。')},
      notePlaceGuide:async p=>{
        window.guides.push(p);
        if(p.label==='海湾塔')return {title:p.label,lat:11.22,lon:84.69,items:[],photos:[]};
        if(p.placeId===siteId)return {title:place,summary:'古港的临江建筑群',items:[],photos:[]};
      },
      loadIdeaAlbum:async input=>{window.albums.push(input);return {...input,photos:[]}},
      travelPicture:async()=>'',
      saveAttachment:async(_,input)=>{const id=crypto.randomUUID();files.set(id,input);
        return {id,name:input.name,type:input.type,size:input.bytes.byteLength}},
      previewOutputAttachment:async()=>{throw Error('Trip materials are note attachments, not project outputs')},
      previewKnowledgeAttachment:async(noteId,id)=>{
        const f=files.get(id);
        const note=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===noteId);
        if(!f||!note?.attachments.some(a=>a.id===id)||!note.studio.collected.some(c=>c.fileId===id))
          throw Error('Missing attachment on the selected travel note');
        return {kind:f.type==='application/pdf'?'pdf':'image',name:f.name,mime:f.type,bytes:new Uint8Array(f.bytes)};
      },
      removeAttachment:async(_,id)=>files.delete(id),
      downloadAttachment:async(_,f)=>{window.savedName=files.get(f.id).name}
    };
  };
  await page.evaluate(host,{key,place,siteId});
  const start=page.getByLabel('写下想法',{exact:true});
  await start.waitFor();await start.fill('我想去海湾玩两天，推荐几个景点');await shot('home');await start.press('Enter');
  await confirmTravelProject(page,key);
  await button(right,'想去 · 海湾塔').first().waitFor();await shot('ideas');
  assert.ok((await read()).studio.work?.owner?.project);
  await button(right,'想去 · 海湾塔').first().click();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.favorites?.length===1,key);
  await send('帮我生成行程建议，先给我预览');
  await page.locator('.qds-thread .qds-receipt').last().click();
  assert.equal(await right.locator('.qds-proposal,.qds-trip-outline').count(),0);
  await button(page,'采用到行程').click();
  await button(page,'加一站').waitFor();await shot('schedule');
  const count=prompts.length;
  await button(page,'在 海湾塔 与 江心寺 之间加一站').click();
  assert.equal(await editor.getByLabel('开始时间',{exact:true}).inputValue(),'11:45');
  const field=editor.getByLabel('名称',{exact:true});
  await field.fill(place);
  // The test host has no online library. Never fall back to an automatic
  // third-party lookup, and let the user explicitly continue with the map.
  await editor.getByText('暂时连不上在线地点库',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.lookups.length),0);
  await button(editor,'继续查地图').click();
  const first=editor.getByRole('option',{name:/古港/});
  await first.waitFor();await shot('search');
  await button(editor,'仅记名称').waitFor();
  assert.equal(await editor.getByRole('option',{name:/新城/}).count(),1);
  await field.press('ArrowDown');await field.press('ArrowUp');await field.press('Enter');
  await editor.locator('.qds-picked-stop').getByText(/古港/).waitFor();
  await editor.getByLabel('开始时间',{exact:true}).fill('11:30');
  await editor.getByLabel('我的备注',{exact:true}).fill('进殿前换鞋');
  await shot('insert');
  await page.setViewportSize({width:540,height:690});
  await fit(editor);await fit(editor.locator('.qds-schedule-grid'));await shot('insert-narrow');
  await button(editor,'加入行程').click();
  await editor.waitFor({state:'hidden'});
  await page.setViewportSize({width:1440,height:870});
  const items=(await read()).projectTripPlan.days[0].items;
  assert.deepEqual(items.map(t=>t.visitTime.start),['09:00','11:30','14:00']);
  const item=items[1];
  assert.equal(item.map.from.placeId,siteId);assert.equal(item.map.from.lat,11.21);
  assert.equal(item.travelerNote,'进殿前换鞋');
  assert.equal(item.journey.placeKey,(await read()).studio.userPlaces[0].key);
  const url=await right.getByRole('link',{name:'查询 海湾塔 到 '+place+' 的路线'}).getAttribute('href');
  assert.match(url,/destination_place_id=ExampleChosenPoi/);
  await right.getByRole('link',{name:'查询 海湾塔 到 '+place+' 的路线'}).click();
  const route=page.getByRole('dialog',{name:'两站之间的路线'});
  await button(route,'步行').click();
  assert.match(await route.getByRole('link',{name:'在 Google 地图打开'}).getAttribute('href'),/travelmode=walking/);
  await button(route,'查路线用时').click();
  await route.getByText('此路线含有轮渡。').waitFor();
  const query=await page.evaluate(()=>window.lastRoute);
  assert.equal(query.mode,'walking');assert.equal(query.destinationPlaceId,siteId);
  assert.equal(query.destination,'11.21,84.71');
  await shot('directions');
  await button(route,'公交').click();
  assert.equal(await route.getByText('此路线含有轮渡。').count(),0);
  await button(route,'关闭路线').click();
  assert.deepEqual((await read()).projectTripPlan.days[0].items,items);
  await button(right,'添加备注 · 江心寺').click();
  await right.getByLabel('江心寺的备注',{exact:true}).fill(noteText);
  await right.getByLabel('江心寺的备注',{exact:true}).press('Control+Enter');
  await button(right,'编辑备注 · 江心寺').waitFor();
  await shot('noted');
  await right.locator('.qds-slot-info').filter({hasText:place}).first().click();
  const sheet=page.getByRole('dialog',{name:place+' · 地点详情'});
  await sheet.getByText('古港的临江建筑群').waitFor();await shot('details');
  assert.ok(await page.evaluate(id=>window.albums.some(a=>a.turnId===id&&!a.coverOnly),item.journey.turn));
  await button(sheet,'关闭详情').click();
  await tab('日历');await right.getByText(noteText).first().waitFor();await shot('calendar');
  await tab('地图');
  await button(right,'地点列表').click();
  const stops=right.getByRole('group',{name:'地图地点列表'});
  await stops.waitFor();
  assert.deepEqual(await stops.locator('.qds-map-option b').allTextContents(),['海湾塔',place,'江心寺']);
  await button(stops,'收起').click();
  await stops.waitFor({state:'hidden'});
  const card=right.locator('.qds-map-card');
  await button(card,'下一站').click();
  const reminder=card.getByText('进殿前换鞋',{exact:true});
  await reminder.waitFor();
  for(const width of [1440,1090,920,1440]){
    await page.setViewportSize({width,height:870});
    await page.waitForFunction(()=>{
      const card=document.querySelector('.qds-map-card');
      const caption=card?.querySelector('.qds-card-link strong'),note=card?.querySelector('.qds-map-note');
      return !!caption&&!!note&&caption.clientWidth>=60&&note.clientWidth>=60&&card.scrollWidth<=card.clientWidth+1;
    });
    if(width===920)await shot('day-compact');
  }
  await shot('day-reminder');
  await button(card,'下一站').click();
  await card.getByText(noteText,{exact:true}).waitFor();await shot('map');
  assert.equal(await card.getByText('进殿前换鞋',{exact:true}).count(),0);
  const outline=right.locator('.qd-route-outline');
  await outline.waitFor();
  const gaps=await outline.getAttribute('aria-description');
  assert.ok(gaps?.includes('海湾塔 → '+place)&&gaps.includes(place+' → 江心寺'),gaps);
  assert.equal(await outline.locator('footer details,.qr-unlocated-stops').count(),0);
  assert.equal(await outline.locator('polyline').count(),0);
  assert.equal(await outline.locator('.qd-outline-pin').count(),1);
  assert.equal(await right.locator('.qds-unknown').count(),0);
  assert.ok(await button(card,'补坐标 · 江心寺').isVisible());
  const clearMap=async()=>{
    const head=await right.locator('.qds-map-head').boundingBox();
    const info=await outline.locator('header').boundingBox();
    const footer=await outline.locator('footer').boundingBox();
    assert.ok(head.y+head.height<=info.y+1);
    // Only provider credits can remain in the footer. A map with no
    // attributions should not reserve space for the old warning sheet.
    if(footer)assert.ok(footer.y+footer.height<=(await card.boundingBox()).y+1);
    else assert.equal((await outline.locator('footer').textContent()).trim(),'');
  };
  await clearMap();
  await page.setViewportSize({width:560,height:650});
  await fit(card);await clearMap();await shot('map-narrow');
  await page.setViewportSize({width:1440,height:870});
  await tab('探索');await right.getByText(place,{exact:true}).first().waitFor();
  assert.equal(prompts.length,count);
  await tab('行程');await button(page,'生成文档').click();await button(page,'生成可编辑文档').click();
  await right.getByText(noteText).first().waitFor();await shot('guide');
  const linked=await read();
  assert.ok(linked.body.includes(noteText)&&linked.body.includes('11:30'));
  // The external capture listener attaches at startup in the desktop shell.
  await page.addInitScript(host,{key,place,siteId});
  await page.reload();
  await page.waitForFunction(()=>typeof window.collect==='function');
  const collect=async text=>{
    await page.evaluate(text=>window.collect({text}),text);
    const picker=page.getByRole('dialog',{name:'收藏到笔记'});
    await button(picker,linked.title).click();
    await picker.waitFor({state:'hidden'});await right.getByRole('heading',{name:'素材收集站'}).waitFor();
  };
  const raw='从别处摘抄 **水门** 与古桥 <b>原样留存</b>';
  await collect(raw);
  await collect(place);
  assert.equal((await read()).body,linked.body);
  assert.deepEqual((await read()).studio.collected[0].placeKeys,[item.journey.placeKey]);
  assert.equal((await read()).studio.collected[1].body,raw);
  assert.equal(prompts.length,count);
  await button(right,'添加素材').click();
  const picker=page.getByRole('dialog',{name:'添加素材'});
  await picker.getByLabel('网页链接').fill('https://www.google.com/maps/search/?api=1&query=河畔茶室&query_place_id=ExampleMapPoi');
  await button(picker,'保存原件').click();await picker.waitFor({state:'hidden'});
  await right.getByText('河畔茶室',{exact:true}).waitFor();
  await shot('sources');
  await tab('想法');await right.getByLabel('收集的想法').getByText('河畔茶室',{exact:true}).waitFor();
  await tab('行程');
  await send('我刚加的那一站和备注是什么？');
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes.some(n=>n.studio?.turns.at(-1)?.question.includes('备注')&&n.studio.turns.at(-1).result),key);
  assert.ok(prompts.at(-1).context.includes(noteText));
  assert.ok(prompts.at(-1).context.includes('11:30'));
  assert.ok(!prompts.at(-1).context.includes('从别处摘抄'));
  await tab('素材');
  await right.locator('.qds-original-open').filter({hasText:'从别处摘抄'}).click();
  const reader=page.getByRole('dialog',{name:'素材原件'});
  await button(reader,'让 Agent 识别').click();
  await reader.getByLabel('交给 Agent 的选段').fill('水门的城门');
  await button(reader,'发送并识别地点').click();
  await reader.waitFor({state:'hidden'});
  await right.getByText('水门',{exact:true}).first().waitFor();
  assert.ok(prompts.at(-1).recognizeOriginal);
  assert.match(prompts.at(-1).context,/水门的城门/);
  assert.doesNotMatch(prompts.at(-1).context,/原样留存|海湾古寺|渡船时间|河畔茶室/);
  await tab('素材');
  await button(right,'添加素材').click();
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await picker.getByLabel('添加原件').setInputFiles({name:'城门.png',mimeType:'image/png',buffer:image});
  await button(picker,'保存原件').click();await picker.waitFor({state:'hidden'});
  await right.locator('.qds-original-open').filter({hasText:'城门.png'}).click();
  await reader.getByRole('img',{name:'城门.png'}).waitFor();
  await reader.getByRole('button',{name:/下载原件/}).click();
  assert.equal(await page.evaluate(()=>window.savedName),'城门.png');
  await button(reader,'让 Agent 识别').click();
  await button(reader,'发送并识别地点').click();await reader.waitFor({state:'hidden'});
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes.some(n=>n.studio?.turns.at(-1)?.imageCount===1&&n.studio.turns.at(-1).result),key);
  assert.equal(prompts.at(-1).pictures[0],'data:image/png;base64,'+image.toString('base64'));
  assert.ok(!JSON.stringify(await read()).includes('base64,'));
  assert.equal((await read()).body,linked.body);
  const printer=await page.context().newPage();
  await printer.setContent('<p>Garden Pier</p><p style="break-before:page">Do not send page two</p>');
  const pdf=await printer.pdf();await printer.close();
  await tab('素材');
  await button(right,'添加素材').click();
  await picker.getByLabel('添加原件').setInputFiles({name:'码头.pdf',mimeType:'application/pdf',buffer:pdf});
  await button(picker,'保存原件').click();await picker.waitFor({state:'hidden'});
  await right.locator('.qds-original-open').filter({hasText:'码头.pdf'}).click();
  await button(reader,'识别这一页').click();
  const excerpt=await reader.getByLabel('交给 Agent 的选段').inputValue();
  assert.match(excerpt,/Garden Pier/);assert.doesNotMatch(excerpt,/page two/);
  await shot('page');
  await button(reader,'关闭').click();
  assert.equal((await read()).body,linked.body);
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await button(page,linked.title).first().click();
  await tab('行程');await button(right,'编辑备注 · 江心寺').waitFor();
  assert.equal((await read()).projectTripPlan.days[0].items[1].map.from.placeId,siteId);
  await tab('素材');await right.getByText('河畔茶室',{exact:true}).first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('Trip capture, search, location, directions, photos, note, day, guide, sharing, collection and reopen passed.');
} catch(e){
  await shot('failure');
  console.error((await page.locator('body').innerText()).slice(-700));
  throw e;
}
});
