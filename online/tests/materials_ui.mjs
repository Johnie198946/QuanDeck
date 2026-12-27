// Synthetic project and private data only. A real temporary ASGI + SQLite
// store receives encrypted QDM1 bytes, not the filter, labels or file names.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createOnlineClient} from '../../desktop/app/online-client.mjs';
import {withIsolatedPage} from '../../tests/fixtures/isolated-chromium.mjs';
import {seedNoteAgentSession} from '../../tests/fixtures/note-agent-session.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const images=process.env.QUANDECK_UI_OUTPUT;
if(images)await mkdir(images,{recursive:true});
const root=await mkdtemp(path.join(os.tmpdir(),'qd-material-ui-'));
const child=spawn(process.env.PYTHON||'python3',['-B','-m','online.tests.interop'],{stdio:['pipe','pipe','inherit']});
const ended=once(child,'exit');
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
const files=['样本地点.json','样本花园.png','样本行程.mp4'];
const markers=['京都 祇园','奈良 公园','札幌 北海道'];
let pending=0,fullReads=0,requests=0;
const call=async payload=>{
  child.stdin.write(JSON.stringify(payload)+'\n');
  const next=await lines.next();
  if(next.done)throw Error('ASGI fixture closed');
  return JSON.parse(next.value);
};
const master=randomBytes(32);
const app=createOnlineClient({
  project:async()=>({name:'模拟旅行',root}),
  devices:{generate:async()=>Buffer.from(master),unlock:async()=>Buffer.from(master),exportKey:async()=>true},
  dialogs:{showOpenDialog:async()=>({filePaths:[path.join(root,files[pending++])]}),showMessageBox:async()=>({response:1})},
  fetcher:async(url,{method,headers,body})=>{
    const p=new URL(url).pathname;
    if(p==='/api/v1/auth/phone/login')return Response.json({success:true,token:'q'.repeat(32)});
    assert.ok(p==='/quandeck/v1/session'||p.startsWith('/quandeck/v1/materials'));
    if(p.startsWith('/quandeck/v1/materials/')&&method==='GET')fullReads++;
    requests++;
    const reply=await call({path:p,method,headers,body});
    return Response.json(reply.data,{status:reply.status});
  }
});
try{
  await writeFile(path.join(root,files[0]),JSON.stringify([{name:'模拟庭园',area:'东山',time:'清晨'}]));
  const ff=(filter,file,flags)=>execFileSync('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i',filter,'-an',...flags,path.join(root,file)]);
  ff('color=c=turquoise:s=360x240',files[1],['-frames:v','1']);
  ff('testsrc2=size=320x180:rate=12',files[2],['-t','0.8','-pix_fmt','yuv420p','-c:v','libx264','-movflags','+faststart']);
  await app.command({op:'login',phone:'13800000000',code:'000000'});
  const times=[];
  await withIsolatedPage({viewport:{width:1440,height:940},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)console.warn('UI load',r.status(),new URL(r.url()).pathname);});
    page.on('requestfailed',r=>{if(r.url().startsWith(origin))console.warn('UI load',r.failure()?.errorText,new URL(r.url()).pathname);});
    page.setDefaultTimeout(12000);
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await seedNoteAgentSession(page,{received:true});
    await page.exposeFunction('fixturePrivate',action=>app.command(action));
    await page.addInitScript(()=>{
      function set(target){target.onlineCommand=window.fixturePrivate;return target;}
      if(window.quandeckDesktop)set(window.quandeckDesktop);
      else Object.defineProperty(window,'quandeckDesktop',{configurable:true,set(value){
        Object.defineProperty(window,'quandeckDesktop',{value:set(value),writable:true,configurable:true});
      }});
    });
    const button=(name,base=page)=>base.getByRole('button',{name,exact:true});
    const shot=async n=>images&&page.screenshot({path:path.join(images,n+'.png'),animations:'disabled'});
    try{
      await page.goto(origin);
      await button('设置').waitFor({timeout:90000});
      await button('设置').click();
      await button('数据管理',page.locator('#qd-account-menu')).click();
      await page.getByText('在线服务与加密同步',{exact:true}).click();
      const row=page.locator('details.qd-online');
      const upload=button('选择文件上传',row);
      for(const [n,file] of files.entries()){
        await row.getByLabel(/地点和标签/).fill(markers[n]);
        await upload.click();
        await row.getByText(file,{exact:true}).waitFor();
      }
      assert.equal(fullReads,0);
      assert.equal((await call({op:'inspect',absent:[...files,...markers,'模拟庭园','东山','模拟旅行']})).data.ok,true);
      const openAt=performance.now();
      await button('查找我的资料').click();
      const panel=page.getByRole('dialog',{name:'我的资料',exact:true});
      const filter=panel.getByLabel('搜索我的资料');
      await panel.getByText('找到 3 份资料',{exact:true}).waitFor();
      const listMs=performance.now()-openAt;
      await shot('private-library');
      for(const [i,term] of ['东山','奈良','北海道'].entries()){
        const calls=requests;
        const start=performance.now();
        await filter.fill(term);
        const match=panel.locator('.qd-private-rows button');
        await panel.getByText('找到 1 份资料',{exact:true}).waitFor();
        assert.equal(await match.count(),1);
        assert.ok((await match.innerText()).includes(files[i]));
        assert.equal(requests,calls);
        const shown=performance.now();
        await match.click();
        if(i===0)await panel.locator('pre').filter({hasText:'模拟庭园'}).waitFor();
        if(i===1)await panel.locator('img').evaluate(el=>el.decode());
        if(i===2)await page.waitForFunction(()=>document.querySelector('.qd-private-detail video')?.videoWidth===320);
        times.push({type:files[i].split('.').at(-1),filter:Math.round(shown-start),preview:Math.round(performance.now()-shown)});
        assert.equal(fullReads,i+1);
        await shot('preview-'+i);
        await page.keyboard.press('Escape');
        await filter.waitFor();
        await page.waitForFunction(()=>document.activeElement?.matches('.qd-private-rows button'));
      }
      await page.setViewportSize({width:360,height:750});
      await filter.fill('');
      await panel.getByText('找到 3 份资料',{exact:true}).waitFor();
      await button('视频',panel).click();
      await page.waitForFunction(()=>document.querySelector('.qd-private-list button[aria-pressed=true]')?.innerText==='视频');
      assert.equal(await panel.locator('.qd-private-rows button').count(),1);
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await shot('private-small');
      await button('关闭我的资料').click();
      await panel.waitFor({state:'hidden'});
      await button('退出登录').click();
      await row.getByText('登录在线服务',{exact:true}).waitFor();
      assert.equal(await row.getByText(files[0],{exact:true}).count(),0);
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({listMs:Math.round(listMs),times,fullReads,errors}));
    }catch(e){
      await shot('private-error');
      console.error(errors.slice(0,3));
      console.error((await page.locator('dialog[open]').last().innerText({timeout:500}).catch(()=>'')).slice(-420));
      throw e;
    }
  });
} finally {
  app.logout();
  master.fill(0);
  child.stdin.end();
  await rm(root,{recursive:true,force:true});
  const [code]=await ended;
  assert.equal(code,0);
}
