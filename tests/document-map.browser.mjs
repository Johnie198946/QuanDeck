import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'chrome',headless:true});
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
try {
  for(const mode of ['ready','quota','offline']) {
    const offline = mode === 'offline';
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const frameBody = mode === 'ready'
      ? '<!doctype html><style>body{margin:0;display:grid;place-items:center;height:100vh}</style><button onclick="parent.postMessage({stop:1},location.origin)">测试站 2</button><script>parent.postMessage({mapReady:true},location.origin)</script>'
      : '<!doctype html><script>parent.postMessage({mapFailed:"quota"},location.origin)</script>';
    await page.route('**/map-regression-frame',route=>route.fulfill({contentType:'text/html',body:frameBody}));
    await page.goto(base);
    await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
    await page.evaluate(n=>localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[n]})),note);
    await page.reload();
    await page.getByRole('button',{name:'帮你记',exact:true}).click();
    await page.getByRole('button',{name:title,exact:true}).waitFor();
    await page.evaluate(offline=>{
      window.mapCalls={frame:0,visual:0,legs:0,guides:[]};
      if(offline) Object.defineProperty(navigator,'onLine',{get:()=>false});
      window.quandeckDesktop={...window.quandeckDesktop,
        googleNoteMapFrame:async route=>{window.mapCalls[route.visual?'visual':'frame']++;return location.origin+'/map-regression-frame';},
        noteRouteChoices:async({from})=>{
          window.mapCalls.legs++;
          return from.label==='测试站 1'?{source:'Google Maps',routes:[{polyline:{geoJsonLinestring:{coordinates:[[135,34],[135.025,34.005],[135.03,34.02]]}}}]}:{routes:[],issue:'未取得线路'};
        },
        notePlaceGuide:async({label})=>{window.mapCalls.guides.push(label);return {title:label,items:[],photos:[],hours:[]};},
      };
    },offline);
    await page.getByRole('button',{name:title,exact:true}).click();
    const editor=page.getByRole('textbox',{name:'笔记正文'});
    await editor.getByRole('heading',{name:'沿河行程'}).waitFor();
    await editor.getByRole('heading',{name:'轮渡时刻表'}).waitFor();
    assert.equal(await editor.locator('iframe,.qd-travel-map').count(),0);
    assert.equal(await editor.getByRole('group',{name:'行程与时刻表'}).count(),2);
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    const map=page.getByRole('tabpanel',{name:'地图',exact:true});
    if (mode === 'ready') {
      const frame = map.locator('iframe[title="Google 地图"]');
      const marker = frame.contentFrame().getByRole('button',{name:'测试站 2'});
      await marker.waitFor();
      assert.equal(await map.getByRole('complementary',{name:'路线概览'}).count(),0);
      await marker.click();
      await map.getByRole('heading',{name:'测试站 2'}).waitFor();
      await page.getByRole('button',{name:'返回地图',exact:true}).click();
      await frame.waitFor();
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
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].body),body);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('Split editor map verified with a ready map frame plus quota and offline modes, including 11 pins, exact geometry count, multiple saved routes, selection, guide return and request counts.');
} finally {await browser.close();}
