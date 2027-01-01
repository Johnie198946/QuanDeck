import {bindTestLibrary,openProjectReading} from './fixtures/open-project-reading.mjs';
import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const stops=Array.from({length:11},(_,i)=>({id:'stop'+i,label:'测试站 '+(i+1),kind:'station',lat:34+i*.02,lon:135+i*.03}));
stops[4].label='贵船神社';
stops[5].label='出町柳站';
stops[6].label='很长的合成地点名称用于验证窄胶囊内的截断';
const published={line:'测试线',board:'东站',alight:'西站',source:'https://example.org/timetable',departure:'2026-12-01T09:00:00+09:00',arrival:'2026-12-01T09:20:00+09:00'};
const itinerary={version:1,title:'沿河行程',stops,legs:stops.slice(1).map((_,i)=>({from:stops[i].id,to:stops[i+1].id,mode:'transit',timetable:[published]}))};
const routeBlock=r=>'```quandeck-route\n'+JSON.stringify(r)+'\n```';
const saved={id:'legacy',roadTrip:false,stops:[{label:'旧港',travelMode:'transit'},{label:'新港'}]};
const link='https://www.google.com/maps/search/?api=1&query=A#qd-itinerary-v1='+Buffer.from(JSON.stringify(saved)).toString('base64url');
const savedFigure={version:1,title:'轮渡时刻表',stops:saved.stops.map(({label},i)=>({id:'p'+i,kind:'station',label})),legs:[{from:'p0',to:'p1',mode:'transit',timetable:[published]}]};
const body=['周末行程',routeBlock(itinerary),'[轮渡路线](<'+link+'>)','```text\nhttps://maps.google.com/?q=ignored\n```'].join('\n\n');
const title='分栏路线测试',at='2026-12-01T00:00:00Z';
const note={id:'map-test',title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[{id:'answer',at,question:'码头的时刻表',answer:routeBlock(savedFigure),sourceIds:[],insertedIntoBodyAt:at,selection:{offset:0,quote:'周末行程'}}]};
await withBrowser(async newPage=>{
  for(const mode of ['ready','locked','missing','quota','offline']) {
    const offline = mode === 'offline';
    const page=await newPage({viewport:{width:1440,height:900}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const frameBody = mode === 'ready' || mode === 'locked'
      ? '<!doctype html><style>body{margin:0;display:grid;place-items:center;height:100vh}</style><button onclick="parent.postMessage({stop:1,coordinate:{lat:34.02,lon:135.03,placeId:&quot;ChIJtest&quot;}},location.origin)">测试站 2</button><script>parent.postMessage({mapReady:true},location.origin)</script>'
      : '<!doctype html><script>parent.postMessage({mapFailed:"quota"},location.origin)</script>';
    const publicFrames=[];
    await page.route('https://maps.google.com/maps?**',route=>{
      publicFrames.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript(()=>{
      const NativeObserver=window.IntersectionObserver;
      window.IntersectionObserver=class extends NativeObserver {
        observe(element) {
          if(!element.matches('.qd-note-map-viewport'))super.observe(element);
        }
      };
    });
    await page.route('**/map-regression-frame',route=>route.fulfill({contentType:'text/html',body:frameBody}));
    const photo='https://lh3.googleusercontent.com/maps-detail-test';
    const googleGuide={title:'测试站 2',summary:'这是一份用于回归测试的合成地点简介。',summaryProvider:'Google Maps',
      address:'测试道路 12 号',category:'车站',official:'https://example.org/station',map:'https://maps.google.com/?cid=42',
      phone:'+00 1010',hours:['周一 09:00–18:00'],rating:4.2,reviews:21,items:[],
      attributions:[{name:'测试资料提供方',url:'https://example.org/data'}],
      photos:[{url:photo+'-broken',credit:'失效图片'},{url:photo,credit:'测试拍摄者',source:'https://maps.google.com/?photoid=test',authors:[{name:'测试拍摄者',url:'https://maps.google.com/?author=test'}]},{url:photo+'-second',credit:'第二位拍摄者'}]};
    await page.route(photo+'*',route=>route.request().url().endsWith('-broken')?route.abort():route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nWQAAAAASUVORK5CYII=','base64')}));
    let guideMode='rich';
    await page.route('**/guide-regression-frame',route=>{
      const reply=guideMode==='denied'?{guideError:'当前地图密钥未启用 Places API (New)。'}:
        {guide:guideMode==='empty'?{title:'测试站 2',photos:[],items:[],summaryProvider:'Google Maps'}:googleGuide};
      return route.fulfill({contentType:'text/html',body:'<!doctype html><script>parent.postMessage('+JSON.stringify(reply)+',location.origin)</script>'});
    });
    await page.goto(base);
    await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
    await page.evaluate(async n=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {projectId}=await api.createProject({name:'行程核对'});
      n.specProjectId=projectId;
      localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[n,{...n,id:'map-test-other',title:n.title+'副本'},{
      ...n,id:'map-test-public',title:'带批注的路线',expansions:[],annotations:[{id:'comment',at:n.updatedAt,text:'核对集合地点'}],
      body:['~~~quandeck-route-map',JSON.stringify({version:1,sources:['https://www.google.com/maps/dir/?api=1&origin=Port&destination=Park&travelmode=driving']}),'~~~'].join('\n'),
      }]}));
    },note);
    await page.reload();
    await page.getByRole('button',{name:'帮你记',exact:true}).click();
    await page.evaluate(({offline,mode})=>{
      window.mapSettingsAuthorized=false;
      window.mapCalls={frame:0,visual:0,legs:0,guides:[],unlocks:[]};
      if(offline) Object.defineProperty(navigator,'onLine',{get:()=>false});
      window.quandeckDesktop={...window.quandeckDesktop,
        googleNoteMapFrame:async(route,unlock)=>{
          if(route.purpose==='guide'){
            window.mapCalls.guideInput=route.from;
            if(route.from.label!=='测试站 2')throw Error('没有模拟的 Google 地点资料');
            if(window.lockDetails && !unlock)throw Error('点按「加载地图」以解锁本次使用的 Google 地图密钥。');
            if(unlock){window.lockDetails=false;window.mapCalls.detailUnlocks=(window.mapCalls.detailUnlocks||0)+1;}
            return location.origin+'/guide-regression-frame';
          }
          window.mapCalls[route.purpose==='preview'?'visual':'frame']++;
          if(route.purpose!=='preview')window.mapCalls.unlocks.push(!!unlock);
          if(mode==='locked' && !window.mapSettingsAuthorized)throw new Error('请在设置的地图服务中授权 QuanDeck 自动加载地图。');
          if(mode==='missing')throw Error('请先在「我的设置 → 地图服务」配置 Google 地图。');
          return location.origin+'/map-regression-frame';
        },
        noteRouteChoices:async({from})=>{
          window.mapCalls.legs++;
          return from.label==='测试站 1'?{source:'Google Maps',routes:[{polyline:{geoJsonLinestring:{coordinates:[[135,34],[135.025,34.005],[135.03,34.02]]}}}]}:{routes:[],issue:'未取得线路'};
        },
        notePlaceGuide:async({label})=>{window.mapCalls.guides.push(label);return {title:label,items:[],photos:[],hours:[]};},
      };
    },{offline,mode});
    await bindTestLibrary(page);
    await openProjectReading(page,title);
    const editor=page.getByRole('textbox',{name:'笔记正文'});
    await editor.getByRole('heading',{name:'沿河行程'}).waitFor();
    await editor.getByRole('heading',{name:'轮渡时刻表'}).waitFor();
    assert.equal(await editor.locator('iframe,.qd-travel-map').count(),0);
    assert.equal(await editor.getByRole('group',{name:'行程与时刻表'}).count(),2);
    assert.equal(await page.getByRole('tab',{name:'地图',exact:true}).getAttribute('aria-selected'),'true');
    const map=page.getByRole('tabpanel',{name:'地图',exact:true});
    if(mode==='locked' || mode==='missing') {
      const outline=map.getByRole('region',{name:'无底图路线预览'});
      await outline.getByText(mode==='locked'?'本机暂时无法读取已配置的 Google 底图密钥。':'尚未配置 Google 底图。').waitFor();
      assert.equal(await map.getByRole('button',{name:/解锁|授权|加载地图/}).count(),0);
      assert.deepEqual(publicFrames,[]);
      const link=outline.getByRole('link',{name:'在 Google 地图查看这段路线'});
      const href=new URL(await link.getAttribute('href'));
      assert.equal(href.pathname,'/maps/dir/');
      assert.equal(href.searchParams.get('origin'),'34,135');
      await outline.getByRole('button',{name:'测试站 2',exact:true}).waitFor();
      assert.equal(await outline.locator('.qd-outline-pin').count(),11);
      if(mode==='locked') {
        // A previous decision becomes readable when the user returns to QuanDeck.
        await page.evaluate(()=>{window.mapSettingsAuthorized=true; window.dispatchEvent(new Event('focus'));});
        const frame=map.locator('iframe[title="Google 地图"]');
        const marker=frame.contentFrame().getByRole('button',{name:'测试站 2'});
        await marker.waitFor();
        await marker.click();
        await map.getByRole('region',{name:'地点玩法攻略'}).getByText(googleGuide.address).waitFor();
        await page.getByRole('button',{name:'返回地图',exact:true}).click();
        await page.getByRole('button',{name:'返回笔记库'}).click();
        await openProjectReading(page,title);
        await marker.waitFor();
        assert.deepEqual(await page.evaluate(()=>window.mapCalls.unlocks),[false,false]);
      }
      assert.deepEqual(errors,[]);
      await page.close();
      continue;
    }
    if (mode === 'ready') {
      const frame = map.locator('iframe[title="Google 地图"]');
      const marker = frame.contentFrame().getByRole('button',{name:'测试站 2'});
      await marker.waitFor();
      assert.equal(await map.getByRole('complementary',{name:'路线概览'}).count(),0);
      await marker.click();
      const card=map.getByRole('region',{name:'地点玩法攻略'});
      await card.getByRole('heading',{name:'测试站 2'}).waitFor();
      await card.getByRole('img',{name:'测试站 2'}).waitFor();
      await card.getByText(googleGuide.summary).waitFor();
      await card.getByText(googleGuide.address).waitFor();
      await card.getByText(googleGuide.phone,{exact:false}).waitFor();
      await card.getByText('开放时间').click();
      await card.getByText(googleGuide.hours[0]).waitFor();
      assert.equal(await card.getByRole('link',{name:'地点官网'}).getAttribute('href'),googleGuide.official);
      assert.equal(await card.getByRole('link',{name:'测试拍摄者'}).getAttribute('href'),googleGuide.photos[1].authors[0].url);
      await card.getByRole('button',{name:'下一张地点照片'}).click();
      await card.getByText('第二位拍摄者').waitFor();
      assert.equal(await card.getByRole('link',{name:'测试资料提供方'}).getAttribute('href'),googleGuide.attributions[0].url);
      assert.equal(await page.evaluate(()=>window.mapCalls.guideInput.placeId),'ChIJtest');
      assert.equal(await card.locator('.qr-place-visual-placeholder').count(),0);
      assert.ok(await marker.isVisible(),'the live map still accepts marker selections alongside the guide');
      assert.equal(await map.locator('iframe[data-note-map-frame]').count(),1);
      await page.getByRole('button',{name:'返回地图',exact:true}).click();
      await page.evaluate(()=>{window.lockDetails=true;});
      await marker.click();
      // A saved guide opens without a live request. Refresh explicitly to exercise permission errors.
      await card.getByText(googleGuide.address).waitFor();
      await card.getByRole('button',{name:'更新地点资料'}).click();
      await card.getByText(/请在设置的地图服务中授权/).waitFor();
      assert.equal(await card.getByRole('button',{name:'解锁地点服务'}).count(),0);
      assert.equal(await page.evaluate(()=>window.mapCalls.detailUnlocks),undefined);
      await page.evaluate(()=>{window.lockDetails=false;});
      await card.getByRole('button',{name:'重新查找'}).click();
      await card.getByRole('button',{name:'更新地点资料'}).waitFor();
      await card.getByText(googleGuide.address).waitFor();
      await page.getByRole('button',{name:'返回地图',exact:true}).click();
      guideMode='denied';
      await marker.click();
      await card.getByRole('button',{name:'更新地点资料'}).click();
      await card.getByText(/当前地图密钥未启用 Places API/).waitFor();
      guideMode='empty';
      await card.getByRole('button',{name:'重新查找'}).click();
      await card.getByText(/未查到更新，已保留原资料/).waitFor();
      await card.getByText(googleGuide.address).waitFor();
      assert.equal(await card.getByRole('img').count(),0);
      guideMode='rich';
      await card.getByRole('button',{name:'重新查找'}).click();
      await card.getByText(googleGuide.address).waitFor();
      await page.getByRole('button',{name:'返回地图',exact:true}).click();
      await frame.waitFor();
      await frame.evaluate(el=>{el.contentWindow.savedView={zoom:13,center:[135,34]};});
      const back=page.getByRole('button',{name:'返回笔记库'});
      await back.click();
      await openProjectReading(page,title);
      await marker.waitFor();
      assert.deepEqual(await frame.evaluate(el=>el.contentWindow.savedView),{zoom:13,center:[135,34]},
        'reopening the note preserves the live map document and its view');
      assert.equal(await page.evaluate(()=>window.mapCalls.frame),1);
      await back.click();
      await openProjectReading(page,title+'副本');
      await marker.waitFor();
      assert.equal(await frame.evaluate(el=>el.contentWindow.savedView),undefined,'identical routes in separate notes have independent maps');
      assert.equal(await page.evaluate(()=>window.mapCalls.frame),2);
      await back.click();
      await openProjectReading(page,title);
      await marker.waitFor();
      assert.equal(await frame.evaluate(el=>el.contentWindow.savedView.zoom),13);
      await map.getByRole('combobox').selectOption({label:'2. 轮渡时刻表'});
      await page.waitForFunction(()=>window.mapCalls.frame===3);
      await marker.waitFor();
      assert.equal(await frame.evaluate(el=>el.contentWindow.savedView),undefined,'changing routes produces a new live map');
      await back.click();
      await openProjectReading(page,title);
      await marker.waitFor();
      // Let the editor's intersection callback settle before checking the user's selection.
      await page.waitForTimeout(300);
      assert.equal(await map.getByRole('combobox').locator('option:checked').textContent(),'2. 轮渡时刻表');
      assert.equal(await page.evaluate(()=>window.mapCalls.frame),3,'reopening restores the selected route session');
      await back.click();
      await openProjectReading(page,'带批注的路线');
      const routeFrame=map.locator('iframe[title="Google 行程地图"]');
      await routeFrame.contentFrame().getByRole('button',{name:'测试站 2'}).waitFor();
      await routeFrame.contentFrame().locator('body').evaluate(()=>parent.postMessage({routeDrawn:false},location.origin));
      await map.getByText('Google 暂未提供可绘制的路线路径。').waitFor();
      assert(await routeFrame.isVisible(),'the live map remains visible when a route has no returned geometry');
      assert.deepEqual(publicFrames,[]);
      assert.equal(await page.getByRole('tab',{name:'地图',exact:true}).getAttribute('aria-selected'),'true','public routes open directly even with annotations');
      await page.getByRole('tab',{name:'工作',exact:true}).click();
      assert.equal(await page.getByRole('tab',{name:'工作',exact:true}).getAttribute('aria-selected'),'true');
      assert.deepEqual(errors,[]);
      await page.close();
      continue;
    }
    const outline=map.getByRole('region',{name:'无底图路线预览'});
    await outline.getByRole('button',{name:'测试站 2',exact:true}).waitFor();
    assert.equal(await map.getByRole('complementary',{name:'路线概览'}).count(),0,'route details belong in the editor');
    const canvas=await outline.locator('.qd-route-outline-area').boundingBox();
    assert.ok(canvas.width>=180 && canvas.height>=180,JSON.stringify(canvas));
    assert.equal(await outline.locator('.qd-outline-pin').count(),11);
    const labelWidths=await outline.locator('.qd-outline-pin > span').evaluateAll(nodes=>nodes.slice(4,7).map(label=>({name:label.textContent,visible:label.clientWidth,full:label.scrollWidth})));
    assert.ok(labelWidths.slice(0,2).every(label=>label.full<=label.visible),JSON.stringify(labelWidths));
    assert.ok(labelWidths[2].full>labelWidths[2].visible,JSON.stringify(labelWidths));
    console.log(JSON.stringify(labelWidths));
    assert.equal(await map.getByRole('group',{name:'行程与时刻表'}).count(),0);
    assert.equal(await outline.locator('polyline').count(),offline?0:1);
    assert.doesNotMatch(await map.innerText(),/暂无路线|未取得线路/);
    const requests=await page.evaluate(()=>window.mapCalls);
    assert.deepEqual([requests.frame,requests.legs],[offline?0:1,offline?0:10]);
    assert(requests.guides.every(label=>!offline && ['测试站 11','新港'].includes(label)));
    await outline.getByRole('button',{name:'测试站 2',exact:true}).click();
    await map.getByRole('heading',{name:'测试站 2'}).waitFor();
    await page.getByRole('button',{name:'返回地图',exact:true}).click();
    await outline.getByRole('button',{name:'测试站 2',pressed:true}).waitFor();
    const afterGuide=await page.evaluate(()=>window.mapCalls);
    assert.equal(afterGuide.frame,offline?0:1,'returning from a short visit to the guide reuses the route map');
    if(offline) assert.deepEqual([afterGuide.visual,afterGuide.guides.length],[0,0],'the offline guide only shows saved place information');
    const chooser=map.getByRole('combobox');
    assert.deepEqual(await chooser.locator('option').allTextContents(),['1. 沿河行程','2. 轮渡时刻表']);
    await chooser.selectOption({label:'2. 轮渡时刻表'});
    await outline.getByRole('button',{name:'旧港'}).waitFor();
    assert.equal(await outline.locator('svg[aria-label$="段线路"]').count(),0,'No coordinate canvas when there are no positions');
    await outline.getByRole('button',{name:'新港'}).click();
    await map.getByRole('heading',{name:'新港'}).waitFor();
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id==='map-test').body),body);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('Split editor map verified with an automatically loaded authenticated map, retained authorization, unavailable credentials, quota and offline modes, including 11 pins, exact geometry count, multiple saved routes, selection, guide return and request counts.');
});
