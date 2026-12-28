import assert from 'node:assert/strict';
import {homedir} from 'node:os';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:homedir()+'/.codex/browser-tests/chromium'});
try{
  for(const width of [1280,375]){
    const context=await browser.newContext({viewport:{width,height:860},reducedMotion:'reduce'});
    try{
      const page=await context.newPage();
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('filechooser',()=>errors.push('unexpected modal file input'));
      await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
      await page.goto(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173');
      const area=page.locator('.qds-start.compact');
      await area.waitFor();
      const button=name=>area.getByRole('button',{name,exact:true});
      const field=area.getByLabel('写下想法',{exact:true});
      await field.fill('保留草稿');
      await page.evaluate(()=>{
        const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),x=>x.charCodeAt(0));
        window.calls=[];
        window.photo=(name,remaining)=>({bytes,name,type:'image/png',remaining});
        window.quandeckDesktop={pickNotePhotos:async(id,action)=>{
          window.calls.push({id,action});
          if(action==='cancel')return null;
          if(action==='next')return window.photo('二.png',0);
          if(window.ok)return window.photo('一.png',1);
          return new Promise(resolve=>{window.resume=resolve});
        }};
      });
      await button('快捷操作').click();
      await button('上传照片').click();
      const cancel=button('停止等待');
      await cancel.waitFor({timeout:3000});
      await field.fill('仍能编辑');
      await cancel.click();
      await page.evaluate(()=>window.resume(window.photo('已取消.png',0)));
      assert.equal(await field.inputValue(),'仍能编辑');
      assert.equal(await area.locator('.qn-paste-thumb').count(),0);
      await page.evaluate(()=>{window.ok=true});
      await button('快捷操作').click();
      await button('上传照片').press('Enter');
      await area.locator('.qn-paste-thumb').nth(1).waitFor({timeout:3000});
      assert.deepEqual(await area.locator('.qn-paste-thumb').evaluateAll(nodes=>nodes.map(n=>n.title)),['一.png','二.png']);
      assert.deepEqual(await page.evaluate(()=>window.calls.map(c=>c.action)),['open','cancel','open','next']);
      assert.equal(await cancel.count(),0);
      assert.equal(await field.evaluate(el=>el===document.activeElement),true);
      assert.deepEqual(errors,[]);
      console.log(width,'non-blocking selection, cancellation, stale result, retry and ordered photos passed');
    }finally{await context.close()}
  }
}finally{await browser.close()}
