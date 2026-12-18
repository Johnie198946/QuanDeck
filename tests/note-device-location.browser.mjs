import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const external=[];
  await page.route(/^https?:\/\//,route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin)return route.continue();
    external.push(url.href);return route.abort();
  });
  // Only synthetic coordinates are ever used in this test.
  await page.addInitScript(()=>{
    window.syntheticFix={latitude:35.6927,longitude:139.7541,accuracy:100};
    window.geoCalls=0;window.openedMap='';
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
      getCurrentPosition(done,fail){window.geoCalls++; const fix=window.syntheticFix;
        setTimeout(()=> typeof fix==='number' ? fail({code:fix}) : done({coords:fix}),10);
      },
    }});
    window.open=url=>{window.openedMap=url;return null;};
  });
  await page.goto(origin);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(()=>{
    const at='2026-12-12T00:00:00Z';
    const notes=['普通笔记','已有记录'].map((title,i)=>({id:'local-test-'+i,title,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[],
      body:i===0?'整理今天的想法。':'[海边公园](https://www.google.com/maps/search/?api=1&query=seaside+park)'}));
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,notes,decisions:[]}));
  });
  await page.reload();
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('帮你记').click();await button('普通笔记').click();
  const geography=page.getByRole('tab',{name:'地图',exact:true});
  await geography.click();
  await button('使用当前位置').waitFor();
  assert.equal(await page.evaluate(()=>window.geoCalls),0);
  await button('使用当前位置').click();
  const localMap=page.getByRole('region',{name:'当前位置区域地图'});
  await localMap.waitFor();
  await button('查看地点或路线 · 当前位置 · 东京附近').waitFor();
  await page.getByRole('tab',{name:'工作',exact:true}).click();
  await geography.click();
  await localMap.waitFor();
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await page.evaluate(()=>window.geoCalls),1);
  assert.equal(await localMap.locator('iframe,img').count(),0);
  assert.deepEqual(external,[]);
  const scale=()=>localMap.locator('svg > g').first().getAttribute('transform');
  const first=await scale();await button('放大区域地图').click();assert.notEqual(await scale(),first);
  await button('缩小区域地图').click();assert.equal(await scale(),first);
  await localMap.getByText('在线街道图',{exact:true}).click();assert.deepEqual(external,[]);
  await button('同意并打开 Google 地图').click();
  const online=new URL(await page.evaluate(()=>window.openedMap));
  assert.equal(online.hostname,'www.google.com');assert.equal(online.searchParams.get('query'),'35.7,139.8');
  await page.evaluate(()=>{window.syntheticFix={latitude:34.6922,longitude:135.5031,accuracy:1100};});
  await button('重新定位').click();
  await button('查看地点或路线 · 当前位置 · 大阪附近').waitFor();
  await localMap.getByRole('img',{name:'当前位置 · 大阪附近'}).waitFor();
  await page.evaluate(()=>{window.syntheticFix=1;});
  await button('重新定位').click();
  await page.getByText(/定位未获授权/).waitFor();
  assert.equal(await localMap.count(),0);
  const before=await page.evaluate(()=>window.geoCalls);
  await button('返回笔记库').click();await button('已有记录').click();
  await button('查看地点或路线 · 海边公园').waitFor();
  assert.equal(await page.evaluate(()=>window.geoCalls),before);
  await button('返回笔记库').click();
  await page.evaluate(()=>{window.syntheticFix=3;});await button('普通笔记').click();
  await geography.click();
  await button('使用当前位置').click();
  await page.getByText(/定位超时/).waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].body),'整理今天的想法。');
  console.log('PASS opt-in position, no outbound requests on open, local overview + zoom, shared header/map update, coarse opt-in link, denial, timeout, saved destination precedence and unchanged note.');
} finally {await browser.close();}
