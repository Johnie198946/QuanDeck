import assert from 'node:assert/strict';
import {assertTaskCheck} from './fixtures/task-check.mjs';
import {dialogueShape} from '../desktop/app/travel-dialogue.mjs';
import {createTripGuideReader} from '../desktop/app/trip-guide.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const shape=dialogueShape(JSON.stringify({area:'海湾',answer:'在北岸看过海，再去泡汤。',picks:[
  ['白沙温泉','看潮水漫过石滩','海湾·北岸','温泉','白沙温泉',''],
  ['海风温泉','沿松林步道去露天池','海湾·南岸','温泉','海風温泉',''],
  ['星野汤屋','夜晚在木屋泡汤','海湾·西岸','温泉','星野湯屋',''],
]}));
const requests=[],images=[];
const read=createTripGuideReader({resolve:async()=>[{address:'8.8.8.8',family:4}],fetchPage:async(url,_,signal,image)=>{
  if(image)return {bytes:Buffer.from(images[url.pathname==='/a.jpg'?0:1],'base64')};
  requests.push(url.pathname);
  if(url.pathname==='/bad')throw Error('blocked');
  if(url.hostname==='xhslink.com'&&url.pathname==='/o/collection')return {text:'<meta property="og:title" content="京都 - 小红书">'+
    '<meta property="og:description" content="❶ 青花寺：安静的院子，路过石桥。 ❷ 雪庭院：傍晚有灯光。 ❸ 南山小屋：林间喝茶。">'+
    '<meta property="og:image" content="https://image.xhscdn.com/a.jpg"><meta property="og:image" content="https://image.xhscdn.com/b.jpg">'};
  if(url.hostname==='xhslink.com')return {text:'<meta property="og:title" content="沿海周末游❷ - 小红书">'+
    '<meta property="og:description" content="这次分享我很喜欢的一处：南山小屋。南山小屋可以看到海边的松林，路上经过白沙温泉。">'+
    '<meta property="og:image" content="https://image.xhscdn.com/a.jpg">'};
  if(url.pathname==='/garden')return {text:'<meta property="og:title" content="海风庭园 | 旅行指南">'+
    '<meta property="og:description" content="在海岸边看松林倒映在浅池里。"><meta property="og:image" content="/a.jpg">'+
    '<article><p>地址：南岸路 15 号</p><p>开放时间：09:00–17:00</p><img src="/b.jpg"></article>'};
  const data={'@type':'Hotel',name:url.pathname==='/slow-match'?'月见温泉':url.pathname==='/other'?'海風温泉':'白沙温泉',
    address:{addressLocality:'海湾市',streetAddress:'北岸路 8 号'},openingHours:'09:00–20:00',
    geo:{latitude:33.4567,longitude:132.3456}};
  if(url.pathname==='/both'){data.name='松岛小馆';delete data.geo;delete data.address}
  return {text:'<title>住宿预订</title><script type="application/ld+json">'+JSON.stringify(data)+
    '</script><article><p>入浴料：800 円</p><img src="/a.jpg"><img src="/b.jpg"></article>'};
}});
await withIsolatedPage({viewport:{width:1440,height:910},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(6500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.hostname==='lh3.googleusercontent.com'&&url.pathname.startsWith('/p/test-Port'))
      return r.fulfill({contentType:'image/png',body:Buffer.from(images[url.pathname.includes('-0=')?2:3],'base64')});
    if(url.origin!==origin)return r.abort();
    if(url.pathname==='/__guide-test'){
      const id=url.searchParams.get('id');
      const guide={title:'松岛小馆',summaryProvider:'Google Maps',items:[],map:'https://www.google.com/maps/place/'+id,
        photos:[0,1].map(i=>({url:'https://lh3.googleusercontent.com/p/test-'+id+'-'+i+'=w760',credit:'示例作者 '+i,authors:[{name:'示例作者 '+i}]}))};
      return r.fulfill({contentType:'text/html',body:'<script>parent.postMessage('+JSON.stringify({guide})+',location.origin)</script>'});
    }
    if(url.pathname==='/__place-test')return r.fulfill({contentType:'text/html',body:
      '<script>parent.postMessage({results:[{label:"松岛小馆",address:"码头路 1 号",placeId:"Port1",lat:36,lon:132,url:"https://www.google.com/maps/place/example"},'+
      '{label:"松岛小馆",address:"北岸路 16 号",placeId:"Port2",lat:35,lon:133,url:"https://www.google.com/maps/place/other"}]'+
      '.map((r,i)=>({...r,thumbnail:{url:"https://lh3.googleusercontent.com/p/test-"+r.placeId+"-0=w80",credit:"示例图片",source:r.url}}))},location.origin)</script>'});
    return r.continue();
  });
  await page.exposeFunction('placeReader',(url,mode)=>read(url,mode,73));
  const snap=async name=>{
    if(!process.env.QUANDECK_CAPTURE_DIR)return;
    const path=process.env.QUANDECK_CAPTURE_DIR+'/'+name;
    await page.screenshot({path:path+'.png',animations:'disabled'});
    if(['where','where-selected','link','compact','combined'].includes(name)){
      await page.locator('.qds-map-find').screenshot({path:path+'-panel.png',animations:'disabled'});
    }
  };
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true}).first();
  const createStyle=async action=>{
    await page.mouse.move(0,0);
    const colors=()=>action.evaluate(async el=>{
      const css=getComputedStyle(el);
      await Promise.all(el.getAnimations().map(a=>a.finished));
      return [css.color,css.backgroundColor,getComputedStyle(el.querySelector('svg')).stroke];
    });
    const normal=await colors();
    assert.deepEqual(await action.evaluate(el=>{
      const css=getComputedStyle(el);
      return [css.borderTopWidth,css.outlineStyle,css.boxShadow];
    }),['0px','none','none']);
    await action.hover();
    const hover=await colors();
    assert.notEqual(hover[1],normal[1]);
    for(const color of [...normal,...hover]){
      const [r,g,b]=color.match(/\d+/g).map(Number);
      assert.ok(r===g&&g===b,'建地点 uses neutral workbench colors, got '+color);
    }
    return {normal,hover};
  };
  const field=name=>page.getByLabel(name,{exact:true});
  const form=page.getByRole('form',{name:'地点资料'});
  const search=page.getByRole('searchbox',{name:'搜索地图地点'});
  const showSearch=async()=>{
    const open=button('搜索地图地点');
    // Loading the map can briefly leave both the trigger and the field absent.
    await open.or(search).first().waitFor();
    if(await open.isVisible())await open.click();
    await search.waitFor();
  };
  const readNote=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const open=async()=>{
    await page.reload();
    await page.getByRole('navigation',{name:'主导航'}).waitFor({timeout:45000});
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
    await button('海湾假日').click();
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    await page.evaluate(k=>{
      window.lookups=[];
      window.quandeckDesktop={readTripGuide:async(url,mode)=>{
        if(mode!=='place'&&mode!=='place-images')throw Error('expected a place');
        if(url.includes('/slow'))await new Promise(resolve=>{window.resume=resolve});
        return window.placeReader(url,mode);
      },matchPlacePhotos:async input=>{
        const record=JSON.parse(localStorage.getItem(k)).notes[0].studio.photoMatching.at(-1);
        if(record.requestId!==input.requestId||record.status!=='pending'||!input.matchKey||
          Object.keys(input).sort().join()!=='matchKey,noteId,requestId')throw Error('invalid photo admission');
        window.matchRequest=input.requestId;
        return new Promise(resolve=>{
          window.completeMatch=()=>resolve({requestId:input.requestId,matches:record.photos.map((photo,i)=>
            i?{photo,cue:'context',confidence:62,place:record.places[0],reason:'普通山景'}:
              {photo,cue:'sign',confidence:96,place:record.places[0],reason:'示例牌匾'})});
        });
      },stopAssistant:async id=>{if(window.matchRequest===id)window.completeMatch();return {requestId:id,stopped:true}},
      googleNoteMapFrame:async request=>{
        if(request.purpose==='guide'&&/^Port[12]$/.test(request.from.placeId))return location.origin+'/__guide-test?id='+request.from.placeId;
        if(request.purpose!=='search')throw Error('offline map');
        window.lookups.push(request.from.label);
        if(!request.from.label.startsWith('松岛小馆'))throw Error('no matching result');
        return location.origin+'/__place-test';
      },saveAttachment:async(_,file)=>{
        const id=crypto.randomUUID();
        localStorage.setItem('attachment:'+id,JSON.stringify(Array.from(new Uint8Array(file.bytes))));
        return {id,name:file.name,type:file.type,size:file.bytes.byteLength};
      },removeAttachment:async(_,id)=>localStorage.removeItem('attachment:'+id),
      readKnowledgeImage:async(_,id)=>new Uint8Array(JSON.parse(localStorage.getItem('attachment:'+id))),
      composeStudio:async()=>{window.lookups.push('unexpected agent');throw Error('unexpected agent')
      },readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
      onNoteAnswerProgress:()=>()=>{}};
    },key);
    await showSearch();
  };
  const transfer=async(locator,value,event='paste')=>locator.evaluate((el,{value,event})=>{
    const data=new DataTransfer();
    data.setData('text/plain',value);
    if(event==='paste')el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    else el.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));
  },{value,event});
  try{
    await page.goto(origin);
    await page.getByRole('navigation',{name:'主导航'}).waitFor({timeout:45000});
    images.push(...await page.evaluate(()=>[0,1,2,3].map(i=>{
      const canvas=document.createElement('canvas');
      canvas.width=360;canvas.height=240;
      const c=canvas.getContext('2d');
      c.fillStyle=['#95cfcb','#e2af80','#bbc7dc','#cb9bad'][i];c.fillRect(0,0,360,240);
      c.beginPath();c.arc(74+90*i,64,40,0,2*Math.PI);c.fillStyle='#ffefbd';c.fill();
      for(let j=0;j<3;j++){
        c.fillStyle=['#88a197','#577f7a','#284b4d'][j];
        c.beginPath();c.moveTo(0,240);c.lineTo(0,90+42*j);
        c.quadraticCurveTo(80+j*30,210-i*28,360,50+j*55);c.lineTo(360,240);c.fill();
      }
      return canvas.toDataURL('image/png').split(',')[1];
    })));
    await page.getByRole('navigation',{name:'主导航'}).waitFor();
    await page.evaluate(async({key,shape})=>{
      const {newStudio}=await import('/src/data/studioStore.ts');
      const at=new Date().toISOString();
      const note={id:'quick-demo',title:'海湾假日',body:'原稿',revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
        studio:{...newStudio('海湾',true),trip:{destination:'海湾',days:3,when:'日期灵活',companions:'稍后决定'},turns:[{id:'q1',at,question:'小众温泉',mode:'ideas',dialogue:true,basedOnBrief:0,
          result:{noteId:'quick-demo',requestId:'q1',mode:'ideas',revision:1,at,shape,raw:shape.answer,sourceIds:['quick-demo@1'],stats:[],coverOnly:true}}]}};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{key,shape});
    await open();
    const base=(await readNote()).studio.turns;
    const card=name=>page.locator('.qds-suggestion button[title="'+name+'"]');
    const edit=async name=>{
      await card(name).click();
      await page.locator('.qds-place-sheet .qds-edit-venue').click();
      await form.waitFor();
    };
    const closeDetails=async()=>{
      await form.waitFor({state:'hidden'});
      await button('关闭详情').click();
      await page.locator('.qds-place-sheet').waitFor({state:'hidden'});
    };
    await card('白沙温泉').waitFor();
    assert.equal(await page.locator('.qds-supplement,.qds-suggestions .qds-text').count(),0);
    await snap('initial');
    await showSearch();await search.fill('篝火海滩');
    await button('存到想去',form).waitFor();
    await snap('quick');
    await search.press('Enter');
    await form.waitFor({state:'hidden'});
    let studio=(await readNote()).studio;
    assert.deepEqual(studio.favorites,[studio.userPlaces[0].key]);
    assert.equal(studio.userPlaces[0].name,'篝火海滩');
    assert.equal(studio.userPlaces[0].point.lat,undefined);
    await showSearch();await transfer(search,'https://reserve.example.org/client/8');
    await page.locator('input[aria-label="地点开放时间"][value="09:00–20:00"]').waitFor();
    await button('将第 2 张设为封面',form).click();
    await form.locator('.qds-capture-photo img').first().evaluate(el=>el.decode());
    await snap('link');
    assert.match(await field('保存到哪个地点').locator('option:checked').innerText(),/补到「白沙温泉」/);
    assert.equal(await field('地点费用').inputValue(),'800 円');
    await field('地点费用').fill('900 円');
    await button('存到想去',form).click();
    await form.waitFor({state:'hidden'});
    studio=(await readNote()).studio;
    assert.equal(studio.userPlaces.length,2);
    assert.equal(studio.userPlaces[1].profile.fee,'900 円');
    assert.equal(studio.userPlaces[1].capture.parent,true);
    assert.equal(studio.userPlaces[1].point.lon,132.3456);
    const saved=studio.userPlaces[1].capture.album;
    assert.equal(saved.photos.length,2);
    assert.equal(saved.cover,saved.photos[0].fileId);
    assert.equal((await readNote()).attachments.length,2);
    await page.locator('.qds-suggestion img[src^="blob:"]').first().waitFor();
    await edit('白沙温泉');
    await button('移除第 2 张照片').click();
    await button('撤销移除').click();
    await button('移除第 1 张照片').click();
    await form.locator('input[type=file]').setInputFiles({name:'own.png',mimeType:'image/png',buffer:Buffer.from(images[2],'base64')});
    await button('保存补充',form).click();
    await form.waitFor({state:'hidden'});
    await closeDetails();
    const edited=await readNote();
    assert.equal(edited.attachments.length,2);
    assert.equal(edited.attachments.some(f=>f.name==='own.png'),true);
    assert.equal(await page.evaluate(id=>localStorage.getItem('attachment:'+id),saved.cover),null);
    assert.notEqual(edited.studio.userPlaces[1].capture.album.cover,saved.cover);
    await transfer(card('海风温泉'),'地址：南岸路 7 号\n时间：10:00～17:00\n门票：500 円','drop');
    await field('粘贴地点资料').waitFor();
    await form.getByText('南岸路 7 号',{exact:true}).waitFor();
    assert.equal(await form.locator('.qds-capture-line').count(),2);
    await snap('supplement');
    await field('粘贴地点资料').press('Control+Enter');
    await form.waitFor({state:'hidden'});
    await transfer(card('星野汤屋'),'https://reserve.example.org/slow');
    await page.waitForFunction(()=>!!window.resume);
    await button('补资料',form).click();
    await field('地点备注').fill('看星星');
    await button('先存到想去',form).click();
    await form.waitFor({state:'hidden'});
    await page.evaluate(()=>window.resume());
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.userPlaces.length===4,key);
    await edit('星野汤屋');
    assert.equal(await field('地点备注').inputValue(),'看星星');
    assert.equal(await field('地点地址').count(),0);
    assert.equal(await form.locator('.qds-capture-line').count(),1);
    assert.equal(await field('粘贴地点资料').count(),0);
    await field('地点备注').fill('');
    await field('地点备注').fill('  ');
    await field('地点备注').blur();
    assert.equal(await field('地点备注').count(),0);
    await button('补资料',form).click();
    await field('地点备注').fill('看星星');
    await button('精简',form).click();
    assert.equal(await form.locator('.qds-capture-line').count(),1);
    await field('地点备注').fill('');
    await button('保存补充',form).click();
    await form.waitFor({state:'hidden'});
    await closeDetails();
    assert.equal((await readNote()).studio.userPlaces[3].profile.tips,'');
    await showSearch();await search.fill('https://reserve.example.org/bad');
    await button('重试',form).waitFor();
    await field('地点名称').fill('松岛小馆');
    assert.equal(await field('地点地址').count(),0);
    await form.getByText('码头路 1 号').waitFor();
    await snap('where');
    await form.getByText('北岸路 16 号').click();
    await button('更换地点 · 松岛小馆',form).waitFor();
    assert.equal(await form.getByRole('combobox',{name:'地点名称'}).count(),0);
    await button('更换地点 · 松岛小馆',form).click();
    await form.getByText('码头路 1 号').click();
    const googlePhotos=form.locator('.qds-capture-photo[data-origin=google]');
    await googlePhotos.nth(1).waitFor();
    await form.locator('.qds-where-card img').evaluate(el=>el.decode());
    await snap('where-selected');
    await button('清除地点',form).click();
    assert.equal(await field('地点名称').inputValue(),'');
    await field('地点名称').fill('松岛小馆');
    await form.getByText('北岸路 16 号').waitFor();
    await field('地点名称').press('ArrowDown');
    await field('地点名称').press('Enter');
    await form.getByText('北岸路 16 号').waitFor();
    await googlePhotos.nth(1).waitFor();
    assert.equal(await googlePhotos.count(),2);
    assert.equal(await form.locator('img[src*="test-Port1"]').count(),0);
    await button('补资料',form).click();
    await field('粘贴地点资料').fill('https://reserve.example.org/both');
    await form.locator('.qds-capture-photo[data-origin=link]').nth(1).waitFor();
    await button('精简',form).click();
    assert.equal(await form.locator('.qds-capture-photo').count(),4);
    await button('将第 4 张设为封面').click();
    await form.locator('.qds-capture-photo img').evaluateAll(nodes=>Promise.all(nodes.map(img=>img.decode())));
    const strip=form.locator('.qds-capture-pictures');
    assert.deepEqual(await strip.locator('.qds-capture-photo small').allTextContents(),['封面']);
    assert.doesNotMatch(await strip.innerText(),/Google|来源|来自/);
    await strip.locator('summary').click();
    assert.match(await strip.innerText(),/示例作者/);
    await strip.locator('summary').click();
    await snap('combined');
    await button('移除第 4 张照片').click();
    assert.equal(await googlePhotos.count(),1);
    assert.equal(await form.locator('.qds-capture-photo[data-origin=link]').count(),2);
    await button('存到想去',form).click();
    await form.waitFor({state:'hidden'});
    const searches=await page.evaluate(()=>window.lookups);
    assert.deepEqual(searches.filter(q=>!/^篝火海滩(?: 海湾)?$/.test(q)),['松岛小馆 海湾']);
    const pin=(await readNote()).studio.userPlaces[4].point;
    assert.equal(pin.placeId,'Port2');
    assert.equal(pin.address,'北岸路 16 号');
    assert.equal(pin.personalPin,undefined);
    const chosen=(await readNote()).studio.userPlaces[4].capture;
    assert.equal(chosen.google,true);
    assert.equal(chosen.album.photos.length,2);
    assert.match(chosen.album.cover,/^google:/);
    assert.match(chosen.album.hidden[0],/^google:/);
    await page.setViewportSize({width:1100,height:690});
    await showSearch();await transfer(search,'潮汐露台\n住所：码头路 8 号\n営業時間：09:00〜16:00\n料金：無料');
    await field('地点开放时间').waitFor();
    await button('更换地点 · 潮汐露台',form).waitFor();
    await button('补资料',form).click();
    await snap('compact');
    assert.equal(await form.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await button('存到想去',form).click();
    await form.waitFor({state:'hidden'});
    await open();
    await edit('白沙温泉');
    assert.equal(await field('地点费用').inputValue(),'900 円');
    assert.equal(await field('地点备注').count(),0);
    assert.equal(await field('地点交通').count(),0);
    assert.equal(await form.locator('.qds-capture-photo').count(),2);
    await form.locator('.qds-capture-photo img').first().evaluate(el=>el.decode());
    await snap('reopened');
    await button('取消填写').click();
    await closeDetails();
    const note=await readNote();
    assert.equal(note.studio.userPlaces.length,6);
    assert.equal(note.studio.favorites.length,6);
    assert.deepEqual(note.studio.turns,base);
    assert.equal(note.body,'原稿');
    assert.equal(note.projectTripPlan,undefined);
    assert.deepEqual(requests,['/client/8','/slow','/bad','/both']);
    assert.deepEqual(errors,[]);
    assert.equal(note.attachments.length,4);
    assert.equal(JSON.stringify(note).includes('googleusercontent.com'),false);
    await showSearch();await search.fill('https://reserve.example.org/slow-match');
    await page.waitForFunction(()=>!!window.resume);
    await field('地点名称').fill('月见温泉');
    await button('补资料',form).click();
    await field('地点费用').fill('本人填写');
    await button('先存到想去',form).click();
    await form.waitFor({state:'hidden'});
    assert.equal((await readNote()).studio.userPlaces[6].profile.address,'');
    await page.evaluate(()=>window.resume());
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].attachments.length===6,key);
    const late=await readNote();
    assert.equal(late.studio.userPlaces.length,7);
    assert.equal(late.studio.userPlaces[6].profile.fee,'本人填写');
    assert.equal(late.studio.userPlaces[6].profile.address,'海湾市 北岸路 8 号');
    assert.equal(late.studio.userPlaces[6].capture.album.photos.length,2);
    assert.deepEqual(late.studio.turns,base);
    const mapStyle=await createStyle(button('建地点'));
    await button('建地点').click();
    await transfer(field('地点名称'),'南山小屋\n营业时间：11:00–20:00');
    await button('更换地点 · 南山小屋',form).waitFor();
    assert.equal(await field('地点开放时间').inputValue(),'11:00–20:00');
    await form.getByText('手填地址或坐标').click();
    await field('地点地址').fill('山下路 17 号');
    await button('存到想去',form).click();
    await form.waitFor({state:'hidden'});
    const manual=(await readNote()).studio.userPlaces[7];
    assert.equal(manual.point.address,'山下路 17 号');
    assert.equal(manual.point.placeId,undefined);
    assert.equal(manual.point.lat,undefined);
    await page.setViewportSize({width:1440,height:880});
    const ideas=page.getByRole('tab',{name:'想法',exact:true});
    await ideas.click();
    const board=page.locator('.qds-ideas');
    await button('建地点',board).waitFor();
    await snap('ideas');
    assert.deepEqual(await createStyle(button('建地点',board)),mapStyle);
    await button('建地点',board).click();
    const source=field('粘贴地点资料');
    await source.fill('https://reserve.example.org/garden');
    await form.locator('.qds-capture-photo').nth(1).waitFor();
    assert.equal(await field('卡片标题').inputValue(),'海风庭园');
    assert.equal(await field('地点简介').inputValue(),'在海岸边看松林倒映在浅池里。');
    assert.equal(await field('地点开放时间').inputValue(),'09:00–17:00');
    const mini=form.locator('.qds-where-main .qr-place-visual img[data-ready]');
    await mini.waitFor({state:'visible'});
    const originalCover=await mini.getAttribute('src');
    await field('卡片标题').fill('海边散步的第一站');
    await field('地点简介').fill('和朋友从南门进，沿海岸边走到灯塔。');
    await button('将第 2 张设为封面',form).click();
    await page.waitForFunction(before=>{
      const img=document.querySelector('.qds-where-main .qr-place-visual img[data-ready]');
      return img&&img.src!==before&&img.naturalWidth>0&&getComputedStyle(img).visibility==='visible';
    },originalCover);
    await snap('ideas-link');
    await button('存到想去',form).click();
    const first=board.locator('.qds-tile').first();
    await first.getByText('海边散步的第一站').waitFor();
    await first.getByText('和朋友从南门进，沿海岸边走到灯塔。').waitFor();
    await first.locator('img[data-ready]').first().waitFor();
    await snap('ideas-saved');
    const custom=await readNote();
    assert.equal(custom.studio.userPlaces.length,9);
    assert.equal(custom.studio.userPlaces[8].name,'海风庭园');
    assert.equal(custom.studio.userPlaces[8].capture.album.photos.length,2);
    await button('编辑卡片 · 海边散步的第一站',board).click();
    await field('地点简介').fill('傍晚去看潮水。');
    await button('保存补充',form).click();
    await board.getByText('傍晚去看潮水。').waitFor();
    await open();
    await ideas.click();
    await board.getByText('傍晚去看潮水。').waitFor();
    await transfer(ideas,'https://reserve.example.org/garden');
    await button('保存补充',form).waitFor();
    assert.equal(await field('地点简介').inputValue(),'傍晚去看潮水。');
    await button('保存补充',form).click();
    await form.waitFor({state:'hidden'});
    const repeated=await readNote();
    assert.equal(repeated.studio.userPlaces.length,9);
    assert.equal(repeated.attachments.length,custom.attachments.length);
    assert.equal(repeated.studio.userPlaces[8].capture.title,'海边散步的第一站');
    assert.deepEqual(repeated.studio.turns,base);
    assert.equal(repeated.projectTripPlan,undefined);
    await transfer(board,'https://reserve.example.org/bad','drop');
    await button('重试',form).waitFor();
    await button('取消填写').click();
    assert.deepEqual((await readNote()).studio.userPlaces,repeated.studio.userPlaces);
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    const map=page.locator('.qds-atlas');
    await button('地点列表',map).click();
    await map.locator('.qds-map-option').filter({hasText:'海边散步的第一站'}).click();
    await map.locator('.qds-map-card').getByText('海边散步的第一站').waitFor();
    await snap('map-card');
    assert.equal(await map.locator('.qds-map-head, .qds-unknown').count(),0);
    await map.locator('.qds-map-pending').click();
    const pending=map.getByRole('group',{name:'地图地点列表'});
    await pending.getByText('海边散步的第一站',{exact:true}).waitFor();
    assert.ok(await pending.getByRole('button',{name:'补位置'}).count()>0);
    await button('收起',pending).click();
    await ideas.click();
    await button('编辑卡片 · 海边散步的第一站',board).click();
    await field('地点简介').fill('');
    await button('保存补充',form).click();
    await form.waitFor({state:'hidden'});
    await transfer(ideas,'https://reserve.example.org/garden');
    await form.locator('.qd-place-orbit').waitFor({state:'hidden'});
    assert.equal(await field('地点简介').inputValue(),'');
    await button('取消填写').click();
    console.log('PASS Ideas link → custom photo, title and intro → edit → reload → repeat and cancel → map card');
    const share='https://xhslink.com/o/local-fixture';
    const copy='我的周末出游笔记❷ 分享一个... '+share.replace('https:','https\\:')+' 先复制再打开【小红书】，查看更多。';
    const reopen=()=>button('编辑卡片 · 南山小屋',board).click();
    const beforeShare=await readNote();
    await reopen();
    await button('补资料',form).click();
    await source.fill(copy);
    await form.locator('.qds-capture-photo').first().waitFor();
    assert.match(await field('地点简介').inputValue(),/南山小屋/);
    assert.doesNotMatch(await form.innerText(),/资料与原卡不同/);
    await field('地点备注').fill('手写，等我核对');
    await field('地点备注').press('Escape');
    await form.waitFor({state:'hidden'});
    assert.deepEqual((await readNote()).studio.userPlaces,beforeShare.studio.userPlaces);
    assert.deepEqual((await readNote()).attachments,beforeShare.attachments);
    await open();
    await ideas.click();
    await reopen();
    await form.getByText(/已恢复未保存/).waitFor();
    await form.locator('.qds-capture-photo').first().waitFor();
    assert.equal(await source.inputValue(),share);
    assert.equal(await field('地点备注').inputValue(),'手写，等我核对');
    assert.match(await field('地点简介').inputValue(),/南山小屋/);
    await snap('restored');
    await button('取消填写').click();
    await page.evaluate(()=>{window.originalRead=window.quandeckDesktop.readTripGuide;window.quandeckDesktop.readTripGuide=async()=>{throw Error('offline')}});
    for(let attempt=0;attempt<2;attempt++){
      if(attempt)await button('取消填写').click();
      await reopen();
      await form.getByText(/已恢复上次识别的文字/).waitFor();
      assert.match(await field('地点简介').inputValue(),/南山小屋/);
      assert.equal(await field('地点备注').inputValue(),'手写，等我核对');
    }
    await page.evaluate(()=>{window.quandeckDesktop.readTripGuide=window.originalRead});
    await button('重试',form).click();
    await form.locator('.qds-capture-photo').first().waitFor();
    await field('地点简介').press('Control+Enter');
    await form.waitFor({state:'hidden'});
    const afterShare=await readNote();
    const cabin=afterShare.studio.userPlaces.find(p=>p.name==='南山小屋');
    assert.equal(cabin.capture.url,share);
    assert.equal(cabin.profile.tips,'手写，等我核对');
    assert.equal(cabin.profile.address,'山下路 17 号');
    assert.equal(cabin.capture.album.photos.length,1);
    assert.equal(afterShare.studio.userPlaces.length,beforeShare.studio.userPlaces.length);
    assert.deepEqual(afterShare.studio.turns,base);
    await reopen();
    assert.equal(await form.getByText(/已恢复未保存/).count(),0);
    await button('重新识别',form).click();
    await form.locator('.qd-place-orbit').waitFor({state:'hidden'});
    assert.equal(await form.locator('.qds-capture-photo').count(),1);
    await button('放弃草稿',form).click();
    await button('取消填写').click();
    await button('编辑卡片 · 海边散步的第一站',board).click();
    await button('补资料',form).click();
    await source.fill(copy);
    await form.getByText(/资料与原卡不同/).waitFor();
    await button('放弃草稿',form).click();
    await button('取消填写').click();
    await button('编辑卡片 · 海边散步的第一站',board).click();
    assert.equal(await form.getByText(/已恢复未保存/).count(),0);
    await button('取消填写').click();
    assert.deepEqual((await readNote()).studio.userPlaces,afterShare.studio.userPlaces);
    console.log('PASS social headline, subject, draft restore after reload and offline, retry, explicit save, mismatch and discard');
    const collection='https://xhslink.com/o/collection';
    await transfer(ideas,copy.replace('/o/local-fixture','/o/collection'));
    await form.getByText('识别到 3 个地点').waitFor();
    await button('放弃草稿',form).click();
    await button('取消填写').click();
    assert.deepEqual((await readNote()).studio.userPlaces,afterShare.studio.userPlaces);
    await reopen();
    await button('补资料',form).click();
    await source.fill(collection);
    await form.getByText('识别到 3 个地点').waitFor();
    await form.getByText('所选卡片共用 2 张原笔记配图').waitFor();
    await snap('post-collection');
    const snowChoice=form.getByRole('checkbox',{name:'保存地点 · 雪庭院'});
    await assertTaskCheck(snowChoice,true);
    assert.equal(await form.locator('.qh-check-icon[data-pop]').count(),0);
    const initialBox=await snowChoice.boundingBox();
    await form.getByText('雪庭院',{exact:true}).click();
    await assertTaskCheck(snowChoice,false);
    assert.deepEqual(await snowChoice.boundingBox(),initialBox,'The control stays under the pointer');
    assert.equal(await button('选图 · 雪庭院',form).isDisabled(),true);
    assert.equal(await form.locator('.qds-post-album[inert]').count(),1);
    await button('保存 2 个地点',form).waitFor();
    await snap('post-hollow');
    await snowChoice.press('Space');
    await assertTaskCheck(snowChoice,true);
    assert.equal(await snowChoice.locator('svg').evaluate(icon=>icon.getAnimations({subtree:true}).length),0);
    assert.notEqual(await snowChoice.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await snowChoice.press('Enter');
    await assertTaskCheck(snowChoice,false);
    await snowChoice.evaluate(el=>{
      el.addEventListener('animationstart',e=>{
        if(e.animationName==='qh-check-pop')el.dataset.popped='yes';
      },{once:true});
    });
    await snowChoice.click();
    await assertTaskCheck(snowChoice,true);
    assert.deepEqual(await snowChoice.boundingBox(),initialBox);
    assert.equal(await snowChoice.getAttribute('data-popped'),'yes');
    assert.equal(await form.locator('[data-check-motion],.qh-check-title,.qd-agent-halo').count(),0);
    assert.deepEqual(await form.locator('.qds-post-row strong').allTextContents(),['青花寺','雪庭院','南山小屋']);
    await page.emulateMedia({reducedMotion:'reduce'});
    await button('选图 · 青花寺',form).click();
    await button('青花寺 · 第 1 张',form).click();
    assert.equal(await button('青花寺 · 第 1 张',form).getAttribute('aria-pressed'),'false');
    await assertTaskCheck(button('青花寺 · 第 1 张',form),false);
    await assertTaskCheck(button('青花寺 · 第 2 张',form),true);
    const flowerChoice=form.getByRole('checkbox',{name:'保存地点 · 青花寺'});
    const openBox=await flowerChoice.boundingBox();
    await flowerChoice.uncheck();
    assert.deepEqual(await flowerChoice.boundingBox(),openBox);
    assert.equal(await form.locator('.qds-post-album[inert] .qds-post-grid').count(),1);
    await flowerChoice.check();
    await assertTaskCheck(button('青花寺 · 第 2 张',form),true);
    await form.getByRole('checkbox',{name:'保存地点 · 雪庭院'}).uncheck();
    await button('取消填写').click();
    assert.deepEqual((await readNote()).studio.userPlaces,afterShare.studio.userPlaces);
    await open();
    await ideas.click();
    await reopen();
    await form.getByText('识别到 3 个地点').waitFor();
    await button('选图 · 青花寺',form).click();
    assert.equal(await button('青花寺 · 第 1 张',form).getAttribute('aria-pressed'),'false');
    assert.equal(await button('青花寺 · 第 2 张',form).getAttribute('aria-pressed'),'true');
    assert.equal(await form.getByRole('checkbox',{name:'保存地点 · 雪庭院'}).isChecked(),false);
    await form.getByRole('checkbox',{name:'保存地点 · 雪庭院'}).check();
    await button('选图 · 青花寺',form).click();
    const magic=button('智能配图',form);
    await magic.hover();
    await form.getByRole('tooltip',{name:'智能配图'}).waitFor();
    await magic.click();
    await page.waitForFunction(()=>!!window.matchRequest);
    assert.equal(await form.locator('.qd-agent-halo').count(),0);
    const admitted=(await readNote()).studio.photoMatching.at(-1);
    assert.equal(admitted.places.length,2);
    assert.equal(admitted.photos.length,1);
    const cardFor=name=>form.locator('.qds-post-entries article').filter({has:page.getByText(name,{exact:true})});
    assert.equal(await cardFor('青花寺').getAttribute('data-matching'),null);
    assert.equal(await form.locator('article[data-matching]').count(),2);
    assert.equal(await button('保存 3 个地点',form).isDisabled(),true);
    await button('停止配图',form).click();
    await form.getByText(/已停止，保留原选择/).waitFor();
    assert.equal((await readNote()).studio.photoMatching.at(-1).status,'stopped');
    assert.equal(await button('撤销配图',form).count(),0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    // An empty hand selection also opts out. All hand-picked cards can
    // still be saved and have no animation, AI call or pending record.
    for(const name of ['雪庭院','南山小屋']){
      await button('选图 · '+name,form).click();
      await button('清空',form).click();
    }
    assert.equal(await magic.isDisabled(),true);
    assert.equal(await button('保存 3 个地点',form).isEnabled(),true);
    assert.equal(await form.locator('.qd-agent-halo,article[data-matching]').count(),0);
    assert.equal((await readNote()).studio.photoMatching.length,1);
    await button('还原',form).click();
    assert.equal(await magic.isEnabled(),true);
    await magic.click();
    await cardFor('南山小屋').locator('.qd-agent-halo').waitFor();
    assert.equal(await form.locator('.qd-agent-halo').count(),1);
    await button('清空',form).click();
    await form.getByText(/已停止，保留原选择/).waitFor();
    assert.equal(await form.locator('.qd-agent-halo,article[data-matching]').count(),0);
    assert.equal((await readNote()).studio.photoMatching.at(-1).status,'stopped');
    await button('还原',form).click();
    await button('选图 · 雪庭院',form).click();
    await button('还原',form).click();
    await button('选图 · 雪庭院',form).click();
    await magic.click();
    await form.locator('.qd-agent-halo').first().waitFor();
    await page.mouse.move(0,0);
    await page.waitForTimeout(470);
    assert.equal(await form.locator('.qd-agent-halo').count(),2);
    assert.equal(await cardFor('青花寺').locator('canvas').count(),0);
    assert.equal(await cardFor('青花寺').getAttribute('data-matching'),null);
    const canvas=form.locator('.qd-agent-halo').first();
    // Check actual paint order where the adjacent halo extends into the
    // manual card. Temporarily include the canvas in hit testing only.
    const manualInFront=()=>canvas.evaluate(el=>{
      const card=el.closest('article').previousElementSibling;
      const {left,width,bottom}=card.getBoundingClientRect();
      const pointer=el.style.pointerEvents;
      try{
        el.style.pointerEvents='auto';
        return el.getBoundingClientRect().top<bottom-1&&
          card.contains(document.elementFromPoint(left+width/2,bottom-1));
      }finally{el.style.pointerEvents=pointer}
    });
    assert.equal(await manualInFront(),true);
    const frame=await canvas.evaluate(c=>c.toDataURL());
    assert.ok(frame.length>3000);
    await snap('post-matching');
    // Capturing a screenshot is optional. Wait for a real paint either way.
    await page.waitForFunction(([el,before])=>el.isConnected&&el.toDataURL()!==before,
      [await canvas.elementHandle(),frame],{timeout:2000});
    assert.equal(await snowChoice.isDisabled(),true);
    assert.equal(await snowChoice.evaluate(el=>getComputedStyle(el.closest('label')).cursor),'default');
    await button('选图 · 南山小屋',form).click();
    await button('清空',form).click();
    assert.equal(await cardFor('南山小屋').locator('canvas').count(),0);
    assert.equal(await cardFor('南山小屋').getAttribute('data-matching'),null);
    assert.equal(await cardFor('雪庭院').locator('canvas').count(),1);
    await page.evaluate(()=>window.completeMatch());
    await form.getByText('撤销配图').waitFor();
    await form.locator('.qd-agent-halo[data-fading]').first().waitFor();
    assert.equal(await manualInFront(),true);
    await canvas.waitFor({state:'detached'});
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal((await readNote()).studio.photoMatching.at(-1).status,'ready');
    assert.equal(await form.getByText(/配图有变化/).count(),0);
    await button('选图 · 青花寺',form).click();
    assert.equal(await button('青花寺 · 第 1 张',form).getAttribute('aria-pressed'),'false');
    assert.equal(await button('青花寺 · 第 2 张',form).getAttribute('aria-pressed'),'true');
    await button('选图 · 雪庭院',form).click();
    assert.equal(await button('雪庭院 · 第 1 张',form).getAttribute('aria-pressed'),'true');
    assert.equal(await button('雪庭院 · 第 2 张',form).getAttribute('aria-pressed'),'false');
    await snap('post-matched');
    console.log('PASS home task ring, tick, pop and reduced motion, manual exclusions, all manual, immediate takeover, eligible-only fade');
    assert.deepEqual((await readNote()).studio.userPlaces,afterShare.studio.userPlaces);
    await form.getByRole('checkbox',{name:'保存地点 · 青花寺'}).uncheck();
    await button('保存 2 个地点',form).waitFor();
    await form.getByRole('checkbox',{name:'保存地点 · 青花寺'}).check();
    await button('保存 3 个地点',form).click();
    await form.waitFor({state:'hidden'});
    const afterPost=await readNote();
    const collectionCards=afterPost.studio.userPlaces.filter(p=>p.capture?.url===collection);
    assert.equal(collectionCards.length,3);
    assert.equal(afterPost.studio.userPlaces.length,afterShare.studio.userPlaces.length+2);
    assert.equal(afterPost.attachments.length,afterShare.attachments.length+2);
    const flower=collectionCards.find(p=>p.name==='青花寺'),snow=collectionCards.find(p=>p.name==='雪庭院');
    assert.match(flower.profile.intro,/安静的院子/);
    assert.doesNotMatch(flower.profile.intro,/灯光/);
    assert.equal(snow.profile.intro,'傍晚有灯光。');
    assert.equal(collectionCards.find(p=>p.name==='南山小屋').profile.tips,'手写，等我核对');
    assert.equal(flower.capture.album.photos.length,1);
    assert.equal(snow.capture.album.photos.length,1);
    assert.notEqual(flower.capture.album.photos[0].fileId,snow.capture.album.photos[0].fileId);
    assert.ok(flower.capture.album.photos.every(p=>p.source===collection&&p.shared));
    assert.equal(new Set(afterPost.attachments.map(p=>p.id)).size,afterPost.attachments.length);
    await transfer(ideas,collection);
    await button('选图 · 青花寺',form).click();
    assert.equal(await button('青花寺 · 第 1 张',form).getAttribute('aria-pressed'),'false');
    assert.equal(await button('青花寺 · 第 2 张',form).getAttribute('aria-pressed'),'true');
    assert.equal(await magic.isDisabled(),true);
    await button('还原',form).click();
    assert.equal(await magic.isEnabled(),true);
    await button('全部共用',form).click();
    // A full hand selection must remain distinguishable from default
    // sharing after save, even when both have the exact same files.
    await button('青花寺 · 第 1 张',form).click();
    await button('青花寺 · 第 1 张',form).click();
    await button('选图 · 青花寺',form).click();
    await cardFor('青花寺').getByText('手选 2').waitFor();
    assert.equal(await magic.isDisabled(),true);
    await button('保存 3 个地点',form).click();
    await form.waitFor({state:'hidden'});
    const repeatedPost=await readNote();
    assert.equal(repeatedPost.studio.userPlaces.length,afterPost.studio.userPlaces.length);
    assert.equal(repeatedPost.attachments.length,afterPost.attachments.length);
    const originalCabin=repeatedPost.studio.userPlaces.find(p=>p.name==='南山小屋');
    assert.equal(originalCabin.capture.album.photos.length,2);
    assert.ok(originalCabin.capture.album.photos.some(p=>p.fileId===cabin.capture.album.photos[0].fileId&&p.source===share));
    const albums=repeatedPost.studio.userPlaces.filter(p=>['青花寺','雪庭院'].includes(p.name)).map(p=>
      p.capture.album.photos.filter(i=>i.shared).map(i=>i.fileId).sort());
    assert.equal(albums[0].length,2);
    assert.deepEqual(albums[0],albums[1]);
    await transfer(ideas,collection);
    await cardFor('青花寺').getByText('手选 2').waitFor();
    assert.equal(await magic.isDisabled(),true);
    await button('选图 · 青花寺',form).click();
    await button('还原',form).click();
    assert.equal(await magic.isEnabled(),true);
    await button('保存 3 个地点',form).click();
    await form.waitFor({state:'hidden'});
    assert.equal((await readNote()).studio.userPlaces.find(p=>p.name==='青花寺').capture.album.manualSources,undefined);
    await button('编辑卡片 · 青花寺',board).click();
    await button('移除第 1 张照片',form).click();
    await button('保存补充',form).click();
    await form.waitFor({state:'hidden'});
    const unlinked=await readNote();
    assert.equal(unlinked.studio.userPlaces.find(p=>p.name==='青花寺').capture.album.photos.length,1);
    assert.equal(unlinked.studio.userPlaces.find(p=>p.name==='雪庭院').capture.album.photos.length,2);
    assert.equal(unlinked.attachments.length,afterPost.attachments.length);
    assert.deepEqual(unlinked.studio.turns,base);
    console.log('PASS one card per place, restored post, existing manual fields, shared image IDs, re-import, independent removal');
    assert.equal((await page.evaluate(()=>window.lookups)).includes('unexpected agent'),false);
    assert.deepEqual(errors,[]);
    console.log('PASS additive link + Google photos, Google cover and hide, slow links, keyboard reselection, no stored Maps thumbnails');
    console.log('PASS quick enter, paste, link gallery, cover, add/remove, drop, late mismatch, Google Maps, compact, reopen');
  }catch(e){
    await snap('failure');
    console.error(errors,await page.locator('body').innerText().then(s=>s.slice(-950)));
    throw e;
  }
});
