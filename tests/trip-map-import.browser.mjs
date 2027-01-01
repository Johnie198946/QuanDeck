import assert from 'node:assert/strict';
import {assertTravelVehicles} from './fixtures/travel-glyphs.mjs';
import {dialogueShape} from '../desktop/app/travel-dialogue.mjs';
import {mapLink} from '../desktop/app/trip-map-link.mjs';
import {readMapResult} from '../desktop/app/trip-map-results.mjs';
import {createTripMapSync} from '../desktop/app/trip-map-sync.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {readAmap} from '../desktop/app/trip-amap.mjs';
import {amapPanel} from '../desktop/app/trip-map-browser.mjs';
import {pasteShares,pois,service,shares} from './fixtures/amap-service.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const shape=dialogueShape(JSON.stringify({area:'海湾',answer:'先乘车到海湾。',picks:[
  ['潮汐公园','看潮水漫过石滩','海湾·北岸','公园','潮汐公园',''],
  ['松林步道','沿松林步道去露天池','海湾·南岸','步道','松林步道',''],
  ['夕照桥','夜晚在港边看灯','海湾·西岸','桥','夕照橋',''],
]}));

const placeURL='https://www.google.com/maps/place/Sea+Bath/@31,132,11z/data=!3d34.73!4d135.45';
const routeURL='https://www.google.com/maps/dir/South/North/data=!1d135.50!2d34.7!1d135.76!2d34.985!3e3';
const amapURL='https://uri.amap.com/marker?position=116.407,39.904&name=北岸公园';
const imageUrl='https://lh3.googleusercontent.com/p/test-123456=w320';
const place=readMapResult(mapLink(placeURL),{name:'Sea Bath',description:'Private baths by the sea',address:'Bay 7',
  images:[{url:imageUrl,credit:'Sea Bath'}]});
const route=readMapResult(mapLink(routeURL),{cards:[0,1].map(i=>{
  const time='10:0'+i+' – 10:4'+i;
  return {text:time+'\n40 分钟\n快速\nJP¥'+(500+i*10),expanded:{heading:time,detail:'成人单程票价 JP¥'+(500+i*10),
    steps:[...i?[{mode:'walking',info:['步行'],duration:'4 分钟',style:{vehicle:'步行',icon:'https://maps.gstatic.com/mapfiles/transit/iw2/svg/walk.svg'}}]:[],
      {style:{color:i?'rgb(68, 113, 81)':'#1073C0',vehicle:i?'地铁':'火车',icon:'https://maps.gstatic.com/mapfiles/transit/iw2/svg/example/A.svg'},from:{name:'South',time:'10:0'+i,platform:'1 站台'},to:{name:'North',time:'10:4'+i},
      info:['海湾快线 '+(i+1)],mode:'rail',duration:'40 分钟',number:'40'+i+'M',
      source:'https://timetable.jr-odekake.net/train-timetable/123?date=20261229',stops:[{name:'Bay',time:'10:25'}]}]}};
}),heading:'探索北站周边',nearby:[{name:'北站公园',rating:4.4,image:imageUrl},{name:'海湾水族馆'}]});
const motorcycle=shares[6].replace('type=0&policy=1','type=4&policy=0');
const bike=motorcycle.replace('type=4','type=3');
const nightURL='https://www.google.com/maps/dir/海湾站/北岸站/data=!1d135.50!2d34.7!1d135.76!2d34.985!3e3';
const night=readMapResult(mapLink(nightURL),{cards:[
  ['23:53','05:11','5 小时 18 分钟','6,280','海湾夜行巴士 18 号','23:55','05:10'],
  ['23:19','05:05','5 小时 46 分钟','6,600','滨海快巴 S10','23:21','05:04'],
  ['00:19','05:15','4 小时 56 分钟','6,900','北岸直达巴士 A12','00:21','05:14'],
  ['05:46','06:48','1 小时 02 分钟','7,080','海湾快线 101 号','05:48','06:47'],
  ['06:25','07:36','1 小时 11 分钟','7,550','海湾快线 103 号','06:27','07:35'],
  ['07:31','08:35','1 小时 04 分钟','7,080','海湾快线 105 号','07:33','08:34'],
].map(([a,b,eta,cost,name,from,to],i)=>{
  const time=a+' – '+b;
  return {text:time+'\n'+eta+'\n'+name+'\nJP¥'+cost+'起',expanded:{heading:time,detail:'12月29日周二\n成人单程票价 JP¥'+cost+'起',steps:[
    {mode:'walking',info:['步行'],duration:'2 分钟、120 米'},
    {mode:i<3?'bus':'rail',style:{color:i<3?'#bf5720':'#146cbc',vehicle:i<3?'公交':'火车'},info:[name],from:{name:'海湾站东口',time:from},to:{name:'北岸中央广场',time:to},duration:['5 小时 15 分钟','5 小时 43 分钟','4 小时 53 分钟','59 分钟','1 小时 08 分钟','1 小时 01 分钟'][i]},
    {mode:'walking',info:['步行'],duration:'1 分钟、85 米'},
  ]}};
}),heading:'探索北岸站周边',nearby:[{name:'北岸公园'},{name:'海湾水族馆'},{name:'滨水步道'}]});
function twoWheeler(input){
  const moto=input.mode==='motorcycling';
  return readMapResult(input,{cards:[0,1].map(i=>({web:true,selected:input.mode,
    text:(moto?21+i*2:33+i*10)+'分钟',length:i?'6.5公里':'5.2公里',via:i?'林荫大道 → 海湾机场路':'沿海路 → 海湾机场路',
    shape:{drive:[[116.39,39.87],[116.395,39.876],[116.398,39.88],[116.41,39.88],[116.41,39.895],[116.42,39.92]],
      instructions:['直行进入沿海路','在路口右转','沿海湾机场路行驶至终点']}}))});
}

const first=route.options[0].steps[0];
first.railway={company:'示例',line:'海湾快线',edition:'N02-25',points:[[135.50,34.7],[135.63,34.96],[135.76,34.985]]};
Object.assign(first.from,{lat:34.7,lon:135.5,rail:true});
Object.assign(first.to,{lat:34.985,lon:135.76,rail:true});
const photoData=undefined;

await withIsolatedPage({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(10500);
  page.setDefaultNavigationTimeout(90000);
  const errors=[],calls=[],frames=[],agentCalls=[];
  await page.exposeFunction('rejectAgent',method=>{agentCalls.push(method);throw Error('unexpected Agent call '+method)});
  // Drive the same CAS -> map outbox that the desktop bridge uses. No
  // account, network or data from the user's normal profile is involved.
  let queue={},current,commits=0;
  const sync=createTripMapSync({online:{mapAccount:()=>undefined},readKnowledge:()=>current,
    readQueue:()=>structuredClone(queue),writeQueue:rows=>{queue=structuredClone(rows)},
    commitSave:(value,rows)=>{current=JSON.parse(value);queue=structuredClone(rows);commits++},
    notify:()=>{}});
  await page.exposeFunction('mapCommit',(a,b,reason)=>{
    if(reason?.mapSave)sync.save(reason.mapSave,JSON.parse(a),JSON.parse(b),b);
  });
  await page.exposeFunction('mapStatus',id=>sync.status(id));
  page.on('requestfailed',r=>{if(r.url().startsWith(origin)&&/script|document/.test(r.resourceType()))console.error('load',r.url().slice(0,110),r.failure()?.errorText)});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  let returns=0,release,paused;
  const pause=()=>{
    paused=new Promise(resolve=>{release=()=>{paused=undefined;resolve()}});
  };
  await page.exposeFunction('focusTestMap',()=>{returns++});
  await page.exposeFunction('readTestMap',async (url,action)=>{
    assert.equal(action,undefined);
    calls.push(url);
    const input=mapLink(url);
    if(input?.kind==='short'&&input.provider==='amap')return {...twoWheeler(mapLink(motorcycle)),returned:true};
    if(input?.kind==='short')return route;
    if(input?.kind==='route'&&url.includes('policy=3'))throw Error('reader unavailable');
    if(url===mapLink(routeURL).url)return route;
    if(url===mapLink(nightURL).url)return night;
    if(url===motorcycle){
      await paused;
      return {...twoWheeler(input),returned:true,themes:['停车','充电','加油','景点','酒店']};
    }
    if(url===bike)return twoWheeler(input);
    if(url===mapLink(placeURL).url){
      const {photos,...preview}=place;
      return {...preview,photoCount:photos.length,photoKey:'sample-gallery'};
    }
    if(input?.provider==='amap'&&url.includes('/ssr/')){
      if(url.includes('policy=2'))return readMapResult(input,{});
      const {photos,venue,...preview}=await readAmap(input,'example-only',service);
      return photos?.length?{...preview,photoKey:'example-'+input.place.poi}:preview;
    }
    if(input?.provider==='amap')return readMapResult(input,{name:input.place.label,description:'滨水绿地'});
    return readMapResult(input,{name:input.place.label,address:'北岸 3 号',description:'在站外散步'});
  });
  await page.exposeFunction('testFrame',data=>frames.push(data));
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true}).first();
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
    await page.getByRole('navigation',{name:'主导航'}).waitFor({timeout:90000});
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
    await button('海湾假日').click();
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    await page.evaluate(({k,credit,source,photoData})=>{
      const picture=document.createElement('canvas');
      picture.width=120;picture.height=80;
      picture.getContext('2d').fillRect(10,10,60,20);
      window.quandeckDesktop={
        readTripMap:window.readTestMap,focusTripMap:window.focusTestMap,
        readTripMapPhotos:async ticket=>{
          if(ticket.startsWith('example-')){
            picture.getContext('2d').fillStyle='#286479';
            picture.getContext('2d').fillRect(0,0,120,80);
            const first=picture.toDataURL('image/png');
            picture.getContext('2d').fillStyle='#e06322';
            picture.getContext('2d').fillRect(10,20,85,30);
            return {images:[first,picture.toDataURL('image/png')],origins:[{credit:'高德地图 · 商家'},{credit:'高德地图 · 访客实拍'}]};
          }
          if(ticket!=='sample-gallery')throw Error('bad ticket');
          return {images:[photoData||picture.toDataURL('image/png')],origins:[{credit,source}]};
        },
        googleNoteMapFrame:async request=>{await window.testFrame(request);throw Error('offline map')},
        saveAttachment:async(_,file)=>{
          const id=crypto.randomUUID();
          const b=new Blob([file.bytes],{type:file.type});
          const value=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(b)});
          localStorage.setItem('file:'+id,value);
          return {id,name:file.name,type:file.type,size:file.bytes.byteLength};
        },removeAttachment:async(_,id)=>localStorage.removeItem('file:'+id),
        readKnowledgeImage:async(_,id)=>new Uint8Array(await (await fetch(localStorage.getItem('file:'+id))).arrayBuffer()),
        composeStudio:()=>window.rejectAgent('composeStudio'),
        prepareConversation:()=>window.rejectAgent('prepareConversation'),
        askWorkspaceChat:()=>window.rejectAgent('askWorkspaceChat'),
        startAgentTool:()=>window.rejectAgent('startAgentTool'),
        composeSentence:()=>window.rejectAgent('composeSentence'),
        readKnowledge:async()=>localStorage.getItem(k),
        tripMapSync:window.mapStatus,
        onTripMapSync:cb=>{window.addEventListener('test-map-sync',cb);return ()=>window.removeEventListener('test-map-sync',cb)},
        compareKnowledge:async(a,b,reason)=>{
          if(localStorage.getItem(k)!==a)return false;
          await window.mapCommit(a,b,reason);
          localStorage.setItem(k,b);window.dispatchEvent(new Event('test-map-sync'));return true
        },
        onNoteAnswerProgress:()=>()=>{}};
    },{k:key,credit:place.photos[0].credit,source:place.url,photoData});
    await showSearch();
  };
  const paste=(where,text)=>where.evaluate((node,text)=>{
    const data=new DataTransfer();data.setData('text/plain',text);
    node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },text);
  const snap=async name=>{
    if(!process.env.QUANDECK_CAPTURE_DIR)return;
    const path=process.env.QUANDECK_CAPTURE_DIR+'/'+name;
    await page.screenshot({path:path+'.png',animations:'disabled'});
    if(await page.locator('.qds-map-find').count())await page.locator('.qds-map-find').screenshot({path:path+'-panel.png',animations:'disabled'});
  };
  try{
    await page.goto(origin);
    await page.getByRole('navigation',{name:'主导航'}).waitFor({timeout:90000});
    await page.evaluate(async({key,shape})=>{
      const {newStudio}=await import('/src/data/studioStore.ts');
      const at=new Date().toISOString();
      const note={id:'map-demo',title:'海湾假日',body:'原稿',revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
        studio:{...newStudio('海湾',true),trip:{destination:'海湾',days:3,when:'日期灵活',companions:'稍后决定'},turns:[{id:'q1',at,question:'看海',mode:'ideas',dialogue:true,basedOnBrief:0,
          result:{noteId:'map-demo',requestId:'q1',mode:'ideas',revision:1,at,shape,raw:shape.answer,sourceIds:['map-demo@1'],stats:[],coverOnly:true}}]}};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{key,shape});
    await open();
    const initial=(await readNote()).studio.turns;
    // The ideas dialog is a separate entry point from the inline map editor.
    const ideas=page.getByRole('tab',{name:'想法',exact:true});
    await ideas.click();
    await button('建地点',page.locator('.qds-ideas')).click();
    const create=page.locator('.qds-capture-dialog').first();
    const inDialog=create.locator('.qds-ride-options article>button');
    const reads=calls.length;
    // Native snapshots are in-memory views. The dialog warms one before
    // opening the map, and a later zoom can fall back to the vector layer.
    await page.evaluate(()=>{
      window.mapViews=[];
      window.quandeckDesktop.routeMapFrame=async view=>{
        window.mapViews.push(view);
        const backing=document.createElement('canvas');
        backing.width=view.width;backing.height=view.height;
        backing.getContext('2d').fillRect(0,0,view.width,view.height);
        return backing.toDataURL();
      };
    });
    await paste(create.getByLabel('粘贴地点资料'),shares[7]);
    await create.getByText(/请在旅行地图的搜索框|个方案|仅起终点/).first().waitFor();
    await page.waitForFunction(()=>window.mapViews.length>0);
    assert.deepEqual(await page.evaluate(()=>Object.keys(window.mapViews[0]).sort()),['height','lat','lon','width','zoom']);
    await snap('dialog-route');
    assert.doesNotMatch(await create.innerText(),/请在旅行地图的搜索框/);
    assert.equal(await inDialog.count(),2);
    assert.equal(await create.getAttribute('aria-label'),'导入路线');
    assert.equal(await button('存到想去',create).count(),0);
    assert.match(await create.innerText(),/我的位置 → 海湾机场T2航站楼/);
    assert.match(await inDialog.first().innerText(),/¥6/);
    await inDialog.nth(1).press('Enter');
    await create.locator('.qds-ride-detail [data-vehicle=bus]').waitFor();
    await button('在地图上查看',create).click();
    await create.waitFor({state:'hidden'});
    await page.locator('.qds-map[data-import=route] path[stroke="#e06322"]').waitFor({state:'attached'});
    assert.equal(await page.locator('.qds-ride-options article>button').nth(1).getAttribute('aria-pressed'),'true');
    assert.equal(calls.length,reads+1,'hand off the snapshot, not another provider request');
    await page.locator('[data-base=apple] .qd-apple-map').first().waitFor();
    assert.equal(await page.evaluate(()=>window.mapViews.length),1,'same overview reuses the prepared image');
    await page.evaluate(()=>{
      window.quandeckDesktop.routeMapFrame=async()=>undefined;
      window.vectorReads=[];
      window.quandeckDesktop.atlasArtTile=async tile=>{
        window.vectorReads.push(tile);
        // Empty but valid synthetic Mapbox Vector Tile layer.
        return {vector:btoa(String.fromCharCode(26,9,10,5,119,97,116,101,114,120,2))};
      };
    });
    await button('放大地图').click();
    await page.locator('[data-base=vector] canvas.leaflet-tile-loaded').first().waitFor();
    await page.locator('.qd-apple-map').waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>window.vectorReads.every(v=>v.vectorOnly)),true);
    assert.match(await page.locator('.qd-public-trip .qr-map-source').innerText(),/OpenFreeMap/);
    await page.evaluate(()=>{
      delete window.quandeckDesktop.routeMapFrame;
      delete window.quandeckDesktop.atlasArtTile;
    });
    assert.equal(commits,0);
    assert.equal((await readNote()).studio.mapRoutes,undefined);
    await button('清除地图搜索').click();
    await showSearch();
    await button('建地点').click();
    const inner=page.locator('.qds-capture-where [role=combobox]');
    await paste(inner,'['+placeURL+']('+placeURL+')【地点】；['+routeURL+']('+routeURL+')【路线】');
    await page.locator('.qds-map-batch').waitFor();
    await form.locator('.qds-capture-photo img').first().evaluate(el=>el.decode());
    assert.equal(await field('地点简介').inputValue(),place.fields.intro);
    await snap('map-place');
    assert.equal((await readNote()).attachments.length,0);
    await button('存到想去',form).click();
    await page.locator('.qds-ride-options article').first().waitFor();
    let note=await readNote();
    const added=note.studio.userPlaces[0];
    assert.equal(added.name,place.fields.name);
    assert.equal(added.profile.intro,place.fields.intro);
    assert.equal(added.capture.album.photos[0].credit,place.photos[0].credit);
    assert.equal(note.attachments.length,1);
    assert.equal(note.studio.mapRoutes,undefined);
    assert.equal(await page.locator('.qds-ride-options article').count(),route.options.length);
    assert.deepEqual(note.studio.favorites,[added.key]);
    assert.equal(commits,1);
    const detail=page.locator('.qds-ride-detail');
    assert.ok((await detail.innerText()).includes(first.number));
    assert.ok((await page.locator('.qds-ride').innerText()).includes(route.options[0].fare));
    assert.equal(await page.locator('.qds-ride-near button').count(),route.nearby.length);
    await page.locator('.qds-map[data-import=route] .qtrip-map-select select').waitFor({state:'attached'});
    await page.waitForFunction(()=>/国土交通省|重试底图|底图暂时无法载入|离线地图/.test(document.querySelector('.qds-map[data-import=route]')?.innerText||''));
    const onMap=page.locator('.qds-map[data-import=route] .qtrip-vehicle [data-vehicle]');
    await onMap.first().waitFor({state:'attached'});
    assert.equal(await onMap.first().getAttribute('data-vehicle'),first.style.vehicle);
    assert.ok(first.style.icon,'fixture has a valid provider image');
    await assertTravelVehicles(onMap);
    await assertTravelVehicles(page.locator('.qds-ride [data-vehicle]'));
    const strokes=await page.locator('.qds-map[data-import=route] .leaflet-overlay-pane path').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('stroke')));
    assert.ok(strokes.includes(first.style.color));
    await snap('map-route');
    const choice=route.options.findIndex((o,i)=>i&&o.steps.length>1);
    const selected=choice>0?choice:1;
    await page.locator('.qds-ride-options article>button').nth(selected).click();
    assert.equal(await page.locator('.qds-ride-options article>button').nth(selected).getAttribute('aria-pressed'),'true');
    await button('保存路线').click();
    await button('已保存',page.locator('.qds-ride')).waitFor();
    await snap('map-alternative');
    assert.equal(commits,2);
    assert.equal(sync.status('map-demo').pending,2);
    const syncButton=page.getByRole('button',{name:/地图同步详情 · 本机已存/});
    await syncButton.click();
    const status=page.getByRole('dialog',{name:'地图同步详情'});
    await status.waitFor();
    await snap('map-sync');
    assert.match(await status.innerText(),/2 项待同步/);
    await status.press('Escape');await status.waitFor({state:'hidden'});
    note=await readNote();
    assert.equal(note.studio.mapRoutes[0].selected,selected);
    assert.equal(note.studio.mapRoutes[0].options.length,route.options.length);
    assert.deepEqual(note.studio.turns,initial);
    assert.deepEqual(note.studio.mapRoutes[0].options[selected].steps.map(s=>s.style),route.options[selected].steps.map(s=>s.style));
    assert.doesNotMatch(JSON.stringify(note),/googleusercontent|sample-gallery|data:image/);
    assert.equal(note.projectTripPlan,undefined);
    await page.locator('.qds-ride-near button').first().click();
    await page.getByRole('dialog',{name:'创建地点'}).waitFor();
    const dialog=page.getByRole('dialog',{name:'创建地点'});
    await page.waitForFunction(()=>document.querySelector(':is(dialog,[role=dialog]) [aria-label="地点简介"]')?.value==='在站外散步');
    await button('存到想去',dialog).click();
    await dialog.waitFor({state:'hidden'});
    const near=(await readNote()).studio.userPlaces.at(-1);
    assert.equal(near.name,route.nearby[0].name);
    const cards=async (tab,again=true)=>{
      await page.getByRole('tab',{name:tab,exact:true}).click();
      const tile=place=>page.locator('[data-idea-key="'+place.key+'"]');
      await tile(added).waitFor();
      assert.equal(await tile(added).count(),1);
      assert.equal(await tile(added).locator('.qds-tile-open strong > svg[data-place-icon]').count(),1);
      assert.ok((await tile(added).innerText()).includes(place.fields.intro.slice(0,18)));
      await tile(added).locator('img').first().evaluate(el=>el.decode());
      assert.equal(await tile(near).count(),1);
      const card=page.locator('.qds-route-cards article button');
      if(!again){assert.equal(await card.count(),0);return}
      await card.waitFor();
      assert.equal(await card.count(),1);
      const option=route.options[selected];
      assert.ok((await card.innerText()).includes(option.fare));
      await assertTravelVehicles(card.locator('[data-vehicle]'));
      assert.deepEqual(await card.locator('[data-vehicle]').evaluateAll(nodes=>nodes.map(x=>x.dataset.vehicle)),
        option.steps.slice(0,5).map(s=>s.style.vehicle));
      if(process.env.QUANDECK_CAPTURE_DIR){
        await page.getByText(/已保存路线和备选方案|已存到想去|已加入想去/).first().waitFor({state:'hidden'});
        await page.screenshot({path:process.env.QUANDECK_CAPTURE_DIR+'/'+tab+'.png',animations:'disabled'});}
      const before=calls.length;
      if(tab==='想法')await card.press('Enter');else await card.click();
      await page.locator('.qds-ride-options article').first().waitFor();
      assert.equal(await page.locator('.qds-ride-options article>button').nth(selected).getAttribute('aria-pressed'),'true');
      assert.equal(calls.length,before,'reopen the snapshot without another map request');
      assert.deepEqual(await page.locator('.qds-ride-detail .qds-line-symbol').evaluateAll(nodes=>nodes.map(el=>el.style.borderColor)),
        option.steps.map(s=>'rgb('+s.style.color.slice(1).match(/../g).map(x=>parseInt(x,16)).join(', ')+')'));
    };
    await cards('想法');
    await cards('探索');
    const count=calls.length;
    await open();
    await button('已存路线 1').click();
    await page.locator('.qds-ride-shelf button').click();
    await page.locator('.qds-ride-options article').first().waitFor();
    assert.equal(calls.length,count,'a saved route should not refresh by itself');
    assert.equal(await page.locator('.qds-ride-options article>button').nth(selected).getAttribute('aria-pressed'),'true');
    await page.setViewportSize({width:1000,height:730});
    await snap('map-narrow');
    assert.equal(await page.locator('.qds-map-options').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    assert.doesNotMatch(await page.locator('.qds-ride footer').innerText(),/高德地图|移除路线|重新查询/);
    await button('移除路线').click();
    await page.locator('.qds-ride-headline').getByRole('button',{name:'取消',exact:true}).click();
    assert.equal(await button('确认移除').count(),0);
    await button('移除路线').press('Enter');await button('确认移除').click();
    await page.locator('.qds-ride').waitFor({state:'hidden'});
    assert.equal((await readNote()).studio.mapRoutes,undefined);
    await showSearch();
    await paste(search,amapURL);
    await page.waitForFunction(()=>document.querySelector('[aria-label="地点简介"]')?.value==='滨水绿地');
    assert.equal(await field('地点简介').inputValue(),'滨水绿地');
    await button('存到想去',form).click();
    await form.waitFor({state:'hidden'});
    note=await readNote();
    assert.equal(note.studio.userPlaces.length,3);
    assert.equal(commits,5);
    assert.equal(sync.status('map-demo').pending,3);
    assert.equal(note.studio.userPlaces[2].name,'北岸公园');
    assert.ok(Math.abs(note.studio.userPlaces[2].point.lon-116.401)<.002);
    await open();
    await cards('想法',false);
    await cards('探索',false);
    assert.equal(await page.locator('[data-idea-key="'+note.studio.userPlaces[2].key+'"]').count(),1);
    await page.setViewportSize({width:1440,height:900});
    await open();
    await button('建地点').click();
    await paste(inner,pasteShares(shares));
    const links=page.locator('.qds-map-batch button');
    await links.first().waitFor();
    assert.equal(await links.count(),8);
    const places=[];
    for(const [i,poi] of pois.entries()){
      if(i===0){
        assert.equal(await form.getByText(/去高德验证|我已验证/).count(),0);
        assert.equal((await readNote()).studio.userPlaces.length,3);
      }
      await page.waitForFunction(name=>document.querySelector('[aria-label="卡片标题"]')?.value===name,poi.name);
      await form.locator('.qds-capture-photo img').first().evaluate(el=>el.decode());
      assert.ok((await field('地点简介').inputValue()).includes('高德地图'));
      if(i===5)await snap('amap-terminal');
      await button('存到想去',form).click();
      await page.waitForFunction(n=>document.querySelectorAll('.qds-map-batch button').length===n,7-i);
      const p=(await readNote()).studio.userPlaces.at(-1);
      assert.equal(p.name,poi.name);
      assert.equal(p.capture.album.photos.length,2);
      places.push(p);
    }
    const rides=page.locator('.qds-ride-options article>button');
    await rides.first().waitFor();
    assert.equal(await rides.count(),2);
    assert.match(await rides.first().innerText(),/过路费 ¥8/);
    assert.equal(await page.locator('.qds-ride-near,.qds-amap-topics,.qds-ride-source').count(),0);
    assert.doesNotMatch(await page.locator('.qds-ride').innerText(),/重新查询|路线仅账号可见|周边|去高德验证/);
    await page.locator('.qds-ride-detail summary').first().click();
    assert.match(await detail.innerText(),/右转进入机场路/);
    await onMap.first().waitFor({state:'attached'});
    assert.equal(await onMap.first().getAttribute('data-vehicle'),'driving');
    await assertTravelVehicles(onMap);
    await assertTravelVehicles(page.locator('.qds-ride-detail [data-vehicle]'));
    await snap('amap-drive');
    await button('保存路线').click();await button('已保存').waitFor();
    await links.nth(1).click();
    await page.locator('.qds-ride-detail [data-vehicle=subway]').waitFor();
    assert.match(await rides.first().innerText(),/¥6/);
    assert.match(await detail.innerText(),/本站首班 06:05 · 末班 22:50/);
    assert.match(await detail.innerText(),/打车参考 ¥52/);
    // Both access walks have only a pair of endpoints. Show their directions
    // in the list and draw just the subway's verified four-vertex geometry.
    assert.equal(await onMap.count(),1);
    assert.equal(await onMap.first().getAttribute('data-vehicle'),'subway');
    assert.equal(await page.locator('.qds-map[data-import=route] .leaflet-overlay-pane path').count(),2);
    assert.equal(await page.locator('.qds-map[data-import=route] path[stroke="#00876e"]').count(),1);
    await snap('amap-subway');
    await rides.nth(1).press('Enter');
    await page.locator('.qds-map[data-import=route] path[stroke="#e06322"]').waitFor({state:'attached'});
    await button('保存路线').click();await button('已保存').waitFor();
    await button('清除地图搜索').click();await showSearch();
    await paste(search,shares[6].replace('policy=1','policy=2'));
    await button('仅存起终点').waitFor();
    assert.equal(await page.getByText(/去高德验证|我已验证/).count(),0);
    assert.equal((await readNote()).studio.mapRoutes.length,2);
    await button('仅存起终点').waitFor();
    assert.equal(await rides.count(),0);
    assert.equal(await onMap.count(),0);
    await button('仅存起终点').click();await button('已保存').waitFor();
    assert.equal((await readNote()).studio.mapRoutes.length,3);
    assert.ok(!frames.some(x=>x.stops?.some(s=>s.label===pois[5].name)&&x.stops.some(s=>s.label==='我的位置')));
    await open();
    const before=calls.length;
    for(const tab of ['想法','探索']){
      await page.getByRole('tab',{name:tab,exact:true}).click();
      const rows=page.locator('.qds-route-cards article button');
      await rows.first().waitFor();
      assert.equal(await rows.count(),3);
      for(const p of places)assert.equal(await page.locator('[data-idea-key="'+p.key+'"]').count(),1);
      assert.match(await rows.first().innerText(),/仅起终点/);
      assert.match(await rows.nth(1).innerText(),/¥7/);
      assert.match(await rows.nth(2).innerText(),/过路费 ¥8/);
      if(tab==='想法'){
        await rows.first().press('Enter');
        await page.getByText(/已保存起终点。/).waitFor();
        assert.equal(await rides.count(),0);
      }else{
        await rows.nth(1).click();
        await page.locator('.qds-ride-detail [data-vehicle=bus]').waitFor();
        assert.equal(await rides.nth(1).getAttribute('aria-pressed'),'true');
      }
    }
    assert.equal(calls.length,before);
    console.log('PASS AMap web shares · 6 POIs · 12 photos · driving/transit alternatives · fares and tolls · real overlay strokes · endpoint-only private card · 想法/探索 replay');
    await ideas.click();
    await button('建地点',page.locator('.qds-ideas')).press('Enter');
    const source=create.getByLabel('粘贴地点资料');
    await create.getByLabel('地点简介',{exact:true}).fill('保留的地点草稿');
    await paste(create.locator('[role=combobox]').first(),shares[6]);
    await inDialog.first().waitFor();
    assert.match(await inDialog.first().innerText(),/过路费 ¥8/);
    await button('返回填写地点',create).press('Enter');
    assert.equal(await create.getByLabel('地点简介',{exact:true}).inputValue(),'保留的地点草稿');
    await source.fill(shares[7].replace('policy=0','policy=3'));
    await button('仅存起终点',create).waitFor();
    assert.equal(await inDialog.count(),0);
    assert.match(await create.innerText(),/暂无完整路线/);
    await snap('dialog-endpoints');
    await button('返回填写地点',create).click();
    await source.fill('https://maps.app.goo.gl/TestRoute');
    await inDialog.first().waitFor();
    assert.match(await create.innerText(),/探索北站周边/);
    await create.locator('.qds-ride-near button').first().click();
    const nearDialog=page.getByRole('dialog',{name:'创建地点'});
    await nearDialog.waitFor();
    await nearDialog.press('Escape');
    await nearDialog.waitFor({state:'hidden'});
    await inDialog.first().waitFor();
    await create.press('Escape');
    await create.waitFor({state:'hidden'});
    const beforeSave=await readNote(),savedCount=commits;
    const transit=shares[7].replace('policy=0','policy=1');
    await paste(ideas,transit);
    await inDialog.nth(1).click();
    await button('保存路线',create).press('Enter');
    await button('已保存',create).waitFor();
    await snap('dialog-saved');
    const afterSave=await readNote();
    assert.equal(commits,savedCount+1);
    assert.equal(afterSave.studio.mapRoutes.length,beforeSave.studio.mapRoutes.length+1);
    assert.equal(afterSave.studio.mapRoutes[0].selected,1);
    assert.equal(afterSave.studio.mapRoutes[0].options[1].fare,'¥7');
    assert.deepEqual(afterSave.studio.userPlaces,beforeSave.studio.userPlaces);
    assert.deepEqual(afterSave.studio.favorites,beforeSave.studio.favorites);
    assert.deepEqual(afterSave.studio.turns,initial);
    await button('取消填写',create).click();
    await open();
    const reopened=calls.length;
    for(const tab of ['想法','探索']){
      await page.getByRole('tab',{name:tab,exact:true}).click();
      const rows=page.locator('.qds-route-cards article button');
      await rows.first().waitFor();
      assert.equal(await rows.count(),4);
      assert.match(await rows.first().innerText(),/¥7/);
      await rows.first().click();
      await page.locator('.qds-ride-detail [data-vehicle=bus]').waitFor();
      assert.equal(await rides.nth(1).getAttribute('aria-pressed'),'true');
    }
    assert.equal(calls.length,reopened);
    await ideas.click();
    const composer=page.locator('.qds-compose textarea').first();
    await composer.fill(shares[7]);
    await button('预览地图链接').waitFor();
    await composer.press('Enter');
    await inDialog.first().waitFor();
    await button('更新路线',create).click();
    await button('已保存',create).waitFor();
    await create.press('Escape');
    assert.equal(await composer.inputValue(),'');
    assert.equal((await readNote()).studio.mapRoutes.length,4,'updating a share should not duplicate it');
    await button('建地点',page.locator('.qds-ideas')).click();
    await paste(source,pasteShares([shares[5],shares[6],shares[7]]));
    const tabs=create.locator('.qds-map-batch button');
    await tabs.nth(2).waitFor();
    await page.waitForFunction(name=>document.querySelector('dialog [aria-label="卡片标题"]')?.value===name,pois[5].name);
    await tabs.nth(2).click();
    await inDialog.first().waitFor();
    await inDialog.nth(1).click();
    await snap('dialog-batch');
    await button('在地图上查看',create).click();
    await page.locator('.qds-map[data-import=route] path[stroke="#e06322"]').waitFor({state:'attached'});
    assert.equal(await links.count(),3);
    assert.equal(await links.nth(2).getAttribute('aria-pressed'),'true');
    assert.equal(commits,savedCount+2);
    assert.deepEqual((await readNote()).studio.turns,initial);
    console.log('PASS local share detection · mixed paste · no Agent calls or extra saves');
    console.log('PASS 创建地点 · paste + lower field + canvas · preview handoff · draft back · endpoint fallback · short link · nearby · explicit private save · both tabs replay');
    // Replay the reported sequence: an existing Google route owns focus
    // when the next share is pasted, without going back to the search box.
    const baseline=commits;
    await paste(rides.nth(1),nightURL);
    await rides.nth(5).waitFor();
    assert.equal(await rides.count(),6);
    assert.match(await rides.first().innerText(),/次日/);
    assert.equal(await page.locator('.qds-ride-trace .qds-line-symbol').count(),3);
    assert.equal(await page.locator('.qds-ride').evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('qds-ticket')).length),0);
    await snap('night');
    const fastest=page.getByRole('button',{name:/^最快/});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{
      window.ticketAnimation=[];
      document.addEventListener('animationstart',e=>{if(e.animationName.startsWith('qds-'))window.ticketAnimation.push(e.animationName)});
    });
    await fastest.click();
    await page.waitForFunction(()=>window.ticketAnimation.includes('qds-trace-draw'));
    assert.equal(await page.evaluate(()=>window.ticketAnimation.includes('qds-transfer')),false);
    assert.ok(await page.locator('.qds-ride-options [aria-expanded=true] .qds-ride-trace>span').first()
      .evaluate(el=>parseFloat(getComputedStyle(el,'::before').animationDuration)>=.7));
    assert.equal(await rides.nth(3).getAttribute('aria-expanded'),'true');
    await page.locator('.qds-ride-detail [data-vehicle=train]').waitFor();
    await rides.nth(3).press('Enter');
    assert.equal(await rides.nth(3).getAttribute('aria-expanded'),'false');
    await page.evaluate(()=>document.documentElement.setAttribute('data-motion','reduced'));
    await page.getByRole('button',{name:/^最低起价/}).click();
    assert.equal(await rides.first().getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('.qds-ride-trace').evaluate(n=>n.getAnimations({subtree:true}).length),0);
    await page.evaluate(()=>document.documentElement.removeAttribute('data-motion'));
    await page.emulateMedia({reducedMotion:'reduce'});
    // Use only the shared vector interface, as on Windows.
    await page.evaluate(()=>{
      window.vectorReads=[];
      window.quandeckDesktop.atlasArtTile=async tile=>{
        window.vectorReads.push(tile);
        return {vector:btoa(String.fromCharCode(26,9,10,5,119,97,116,101,114,120,2))};
      };
    });
    pause();
    await paste(rides.first(),pasteShares([motorcycle]));
    const waiting=page.locator('.qds-import-wait');
    await waiting.waitFor();
    await snap('login');
    assert.match(await waiting.innerText(),/摩托车/);
    assert.doesNotMatch(await waiting.innerText(),/验证|登录|Ego|打开原链接/);
    assert.equal(await page.locator('.qds-ride,.qds-ride-gate').count(),0);
    assert.equal(await onMap.count(),0);
    assert.equal(commits,baseline);
    assert.equal(returns,0);
    await page.locator('[data-base=vector] canvas.leaflet-tile-loaded').first().waitFor();
    assert.equal(await page.evaluate(()=>window.vectorReads.every(v=>v.vectorOnly)),true);
    const mapBeforeRead=await page.locator('[data-base=vector] .leaflet-map-pane').elementHandle();
    release();
    await onMap.first().waitFor({state:'attached'});
    assert.equal(await onMap.first().getAttribute('data-vehicle'),'motorcycle');
    assert.equal(returns,1);
    assert.ok(await mapBeforeRead.evaluate(el=>el.isConnected),'the pending viewport survives login');
    const inView=await page.evaluate(()=>{
      const edge=document.querySelector('.qds-map-find').getBoundingClientRect().right;
      return [...document.querySelectorAll('.qr-map-marker')].every(el=>el.getBoundingClientRect().left>edge);
    });
    assert.equal(inView,true,'the route remains visible beside the floating panel');
    for(const width of [1090,940,1440]){
      await page.setViewportSize({width,height:width===1440?900:720});
      await page.waitForFunction(()=>{
        const sheet=document.querySelector('.qds-map-find')?.getBoundingClientRect();
        const pins=[...document.querySelectorAll('.qr-map-marker')];
        return sheet&&pins.length>=2&&pins.every(el=>{
          const pin=el.getBoundingClientRect();
          return (pin.left>=sheet.right||pin.top>=sheet.bottom)&&pin.bottom<=innerHeight&&pin.right<=innerWidth;
        });
      });
      if(width!==1440)await snap('viewport-'+width);
    }
    assert.doesNotMatch(await page.locator('.qds-ride').innerText(),/重新查询|路线仅账号可见|周边|验证|登录|仅起终点/);
    assert.equal(await page.locator('.qds-amap-topics,.qds-ride-source,.qds-ride-gate').count(),0);
    await page.evaluate(()=>{window.firstCanvas=document.querySelector('[data-import=route] .leaflet-map-pane')});
    await assertTravelVehicles(onMap);
    await assertTravelVehicles(page.locator('.qds-ride-detail [data-vehicle]'));
    assert.equal(await rides.count(),2);
    assert.match(await rides.first().innerText(),/21分钟/);
    await page.locator('.qds-ride-detail summary').click();
    await snap('motorcycle');
    await button('改查自行车').click();
    await page.locator('.qds-ride-detail [data-vehicle=cycling]').waitFor();
    assert.equal(await onMap.first().getAttribute('data-vehicle'),'cycling');
    await assertTravelVehicles(onMap);
    await assertTravelVehicles(page.locator('.qds-ride-detail [data-vehicle]'));
    assert.equal(calls.at(-1),bike);
    assert.match(await rides.first().innerText(),/33分钟/);
    await snap('cycling');
    await paste(page.locator('.qds-map[data-import=route]'),motorcycle);
    await page.locator('.qds-import-wait').waitFor({state:'hidden'});
    await page.locator('.qds-ride-detail [data-vehicle=motorcycle]').waitFor();
    assert.equal(commits,baseline);
    await rides.nth(1).press('Enter');
    assert.ok(await page.evaluate(()=>window.firstCanvas&&window.firstCanvas===document.querySelector('[data-import=route] .leaflet-map-pane')));
    await button('保存路线').click();
    await button('已保存',page.locator('.qds-ride')).waitFor();
    const record=(await readNote()).studio.mapRoutes[0];
    assert.equal(record.mode,'motorcycling');
    assert.equal(record.selected,1);
    assert.equal(record.verification,undefined);
    assert.equal(record.returned,undefined);
    assert.equal(record.url,motorcycle);
    assert.ok(record.options[1].steps[0].coordinates.length>2);
    for(const tab of ['想法','探索']){
      await page.getByRole('tab',{name:tab,exact:true}).click();
      const card=page.locator('.qds-route-cards article button').first();
      await card.locator('[data-vehicle=motorcycle]').waitFor();
      await card.click();
      await page.locator('.qds-ride-detail [data-vehicle=motorcycle]').waitFor();
      assert.equal(await rides.nth(1).getAttribute('aria-pressed'),'true');
    }
    await paste(page.locator('body'),bike);
    await page.locator('.qds-ride-detail [data-vehicle=cycling]').waitFor();
    await paste(rides.first(),'https://surl.amap.com/demo');
    await page.locator('.qds-ride-detail [data-vehicle=motorcycle]').waitFor();
    assert.equal(calls.at(-1),'https://surl.amap.com/demo','the native reader owns short link expansion and login');
    assert.equal(returns,3);
    await button('改查自行车').click();
    await page.locator('.qds-ride-detail [data-vehicle=cycling]').waitFor();
    const old=calls.length;
    await paste(page.locator('.qds-compose textarea').first(),motorcycle);
    await paste(rides.first(),'请比较一下 '+motorcycle);
    assert.equal(await page.locator('.qds-ride-detail [data-vehicle=cycling]').count(),1);
    assert.equal(calls.length,old);
    assert.deepEqual((await readNote()).studio.turns,initial);
    assert.equal(commits,baseline+1);
    pause();
    await paste(rides.first(),motorcycle);
    await page.locator('.qds-import-wait').waitFor();
    await page.waitForFunction(()=>document.querySelector('.qds-import-wait[aria-busy=true]'));
    await page.waitForTimeout(350);
    assert.equal(calls.at(-1),motorcycle);
    await button('清除地图搜索').click();
    release();
    await page.waitForTimeout(180);
    assert.equal(returns,3,'late results after dismissal do not switch window focus');
    assert.equal(await page.locator('.qds-ride').count(),0);
    console.log('PASS native preloading · Windows vector path · Apple unavailable · dismissal during login');
    console.log('PASS overnight · ranking · motion preferences · map/card paste · same-link verification · cycle/motorcycle · private save and replay');

    assert.deepEqual(agentCalls,[],'map readers must not delegate extraction or fallback to an Agent');
    assert.deepEqual(errors,[]);
    sync.close();
    console.log('PASS 想法 + 探索 place/nearby/route cards, keyboard + pointer replay, colors, icons, map paste, batch, credited attachment, overview, '+route.options.length+' options, '+route.nearby.length+' nearby, switch, save, reopen, remove, AMap, frames '+frames.length);
  }catch(e){
    await snap('map-error').catch(()=>{});
    console.error('last page',await page.locator('.qds-atlas').innerText({timeout:500}).catch(()=>''),errors);
    throw e;
  }
});

await withIsolatedPage({viewport:{width:900,height:720}},async page=>{
  await page.route('**/*',r=>r.abort());
  await page.setContent('<section class="poi-detail"><h1>滨海乐园</h1><p class="address">海湾路</p><p class="merchant"></p><p class="review"></p><p class="avatar"></p></section>');
  await page.evaluate(()=>document.querySelectorAll('p:not(.address)').forEach(p=>{
    p.style.cssText='width:110px;height:86px;background-image:url(https://store.is.autonavi.com/showpic/'+p.className+'.jpg)';
  }));
  const info=await page.evaluate(amapPanel);
  assert.equal(info.name,'滨海乐园');
  assert.equal(info.images.length,2);
  assert.equal(info.images[0].business,true);
  assert.equal(info.images[1].credit,'用户评价');
  await page.evaluate(()=>document.body.append('打开高德APP扫码登录'));
  assert.deepEqual(await page.evaluate(amapPanel),{partial:true});
});
