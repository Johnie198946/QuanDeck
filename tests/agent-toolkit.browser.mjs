import assert from 'node:assert/strict';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { withIsolatedPage } from './fixtures/isolated-chromium.mjs';
import { withToolkitAgent } from './fixtures/toolkit-agent.mjs';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/toolkit';
await mkdir(output,{recursive:true});
await withToolkitAgent(async ({kit,runtime,events,report,link,version})=>{
  await withIsolatedPage({viewport:{width:1360,height:900},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await seedNoteAgentSession(page,{received:true});
    const methods={
      readAgentToolkit:kit.read,startAgentTool:kit.start,stopAgentTool:kit.stop,
      getAgentToolOffer:kit.offer,dismissAgentTool:kit.dismiss,setAgentToolSuggestions:kit.setSuggestions,
      listPendingPermissionRuns:()=>runtime.listPendingPermissionRuns(),controlRun:kit.control
    };
    for(const [name,fn] of Object.entries(methods)) await page.exposeFunction('test_'+name,fn);
    await page.addInitScript(names=>{
      const attach=host=>{
        for(const name of names) host[name]=window['test_'+name];
        host.onExternalCollect=listen=>{
          window.collectExcerpt=listen;
          return ()=>{if(window.collectExcerpt===listen)delete window.collectExcerpt;};
        };
        host.onAgentToolkit=listener=>{
          const fn=e=>listener(e.detail);
          window.addEventListener('test-tool',fn);
          return ()=>window.removeEventListener('test-tool',fn);
        };
        host.onRunEvent=listener=>{
          const fn=e=>listener(e.detail);
          window.addEventListener('test-run',fn);
          return ()=>window.removeEventListener('test-run',fn);
        };
        host.openRun=async id=>{window.openedRun=id;};
        return host;
      };
      if (window.quandeckDesktop) attach(window.quandeckDesktop);
      else Object.defineProperty(window,'quandeckDesktop',{configurable:true,set(value){
        Object.defineProperty(window,'quandeckDesktop',{configurable:true,writable:true,value:attach(value)});
      }});
    },Object.keys(methods));
    const emit=(name,value)=>void page.evaluate(([type,detail])=>window.dispatchEvent(new CustomEvent(type,{detail})),[name,value]).catch(()=>{});
    const listener=e=>emit('test-tool',e);
    events.add(listener);
    const off=runtime.subscribe(e=>emit('test-run',{runId:e.runId}));
    const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
    const settings=page.getByRole('dialog',{name:'我的设置'});
    const modal=page.locator('dialog.qd-tool-confirm[open]');
    const capture=async name=>page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
    async function open() {
      await button('设置').waitFor({timeout:90000});
      await button('设置').click();
      await button('工具库',page.locator('#qd-account-menu')).click();
      await settings.getByRole('tab',{name:'工具库',selected:true}).waitFor();
      await settings.getByRole('list',{name:'Agent 工具'}).waitFor();
    }
    const close=async()=>{await button('关闭我的设置',settings).click();await settings.waitFor({state:'hidden'});};
    async function decide(name) {
      await button('处理授权',settings).click();
      const region=settings.getByRole('region',{name:'操作授权'});
      await region.waitFor();
      await region.getByRole('button',{name:new RegExp('^'+name+'(?:\\s|$)')}).click();
      await page.waitForFunction(async()=>!(await window.quandeckDesktop.listPendingPermissionRuns()).length);
      await settings.getByRole('tab',{name:'工具库',exact:true}).click();
    }
    try {
      await page.goto(origin);
      await open();
      assert.deepEqual(await settings.getByRole('tab').allTextContents(),['个人资料','Agent 管理','工具库','工具授权','本地知识库','地图服务','提醒','数据管理']);
      assert.equal(await settings.locator('.qd-tool-item').count(),13);
      await settings.locator('.qd-toolkit-logo img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
      assert.equal(await settings.locator('.qd-toolkit-logo').count(),13);
      assert.equal(await settings.locator('.qd-toolkit-logo img').count(),4);
      assert.equal(await button('添加 jq',settings).evaluate(el=>getComputedStyle(el).borderWidth),'0px');
      await capture('01-tools');
      await button('添加 jq',settings).click();
      await modal.getByLabel('执行 Agent').selectOption('hermes');
      await capture('02-confirm');
      // A clipped instruction is note content. It cannot accept a pending
      // installation, submit a prompt or discard the chosen Agent.
      const excerpt='文档示例：安装并测试 jq';
      await page.evaluate(text=>window.collectExcerpt({text}),excerpt);
      const picker=page.getByRole('dialog',{name:'收藏到笔记'});
      await button('旅行准备',picker).click();
      await picker.waitFor({state:'hidden'});
      assert.ok(await page.evaluate(async text=>{
        const library=JSON.parse(await window.quandeckDesktop.readKnowledge());
        return library.notes.find(note=>note.id==='route').body.endsWith(text);
      },excerpt));
      assert.equal(await modal.getByLabel('执行 Agent').inputValue(),'hermes');
      assert.equal(runtime.listRuns().length,0);
      await modal.press('Escape');
      await modal.waitFor({state:'hidden'});
      assert.equal(runtime.listRuns().length,0);
      await button('添加 jq',settings).click();
      await modal.getByLabel('执行 Agent').selectOption('hermes');
      await button('安装并测试',modal).click();
      await settings.getByText('待你确认',{exact:true}).waitFor();
      await capture('03-permission');
      await decide('拒绝');
      await settings.getByText('未通过',{exact:true}).waitFor();
      assert.equal(await stat(link).catch(()=>null),null);
      await close();
      await report('unavailable');
      assert.equal(kit.offer(),null);
      await report('missing');
      await modal.getByText('Hermes 缺少 jq，要安装吗？').waitFor();
      await capture('04-suggest');
      await button('取消',modal).click();
      await modal.waitFor({state:'hidden'});
      await report('missing');
      assert.equal(kit.offer(),null);
      await open();
      const enable=settings.getByRole('switch',{name:/缺少工具/});
      await enable.uncheck();
      await close();await report('missing');assert.equal(kit.offer(),null);
      await open();await enable.check();await close();
      await report('missing');
      await button('安装并测试',modal).click();
      await modal.waitFor({state:'hidden'});
      await open();
      await settings.getByLabel('查看 Agent').selectOption('hermes');
      await decide('允许本次');
      await settings.getByLabel('查看 Agent').selectOption('hermes');
      await settings.getByText('可用 · '+version,{exact:true}).waitFor();
      assert.ok((await stat(link)).isFile());
      await capture('05-verified');
      await button('查看会话',settings).click();
      assert.equal(await page.evaluate(()=>window.openedRun),(await kit.read()).results[0].runId);
      await settings.getByLabel('查看 Agent').selectOption('local-a');
      await settings.locator('[data-tool="jq"]').first().locator('..').getByText('待测试',{exact:true}).waitFor();
      await button('测试 jq',settings).click();
      await button('开始测试',modal).click();
      await settings.getByText('可用 · '+version,{exact:true}).waitFor();
      assert.equal((await kit.read()).results.filter(r=>r.stage==='ready').length,2);
      await close();
      await page.reload();
      await open();
      await settings.getByText('可用 · '+version,{exact:true}).waitFor();
      await button('测试 食べログ',settings).click();
      await modal.getByText(/只检查已有连接/).waitFor();
      await button('取消',modal).click();
      await enable.uncheck();
      await close();await report('trip-missing');assert.equal(kit.offer(),null);
      await open();await enable.check();await close();
      await report('trip-paused');assert.equal(kit.offer(),null);
      await report('trip-missing');
      await modal.getByText('Hermes · 连接 Trip.com',{exact:true}).waitFor();
      assert.equal(await modal.getByLabel('执行 Agent').count(),0);
      await capture('07-trip-consent');
      await modal.press('Escape');await modal.waitFor({state:'hidden'});
      await report('trip-missing');assert.equal(kit.offer(),null);
      await open();
      await button('添加 Trip.com',settings).click();
      await modal.getByLabel('执行 Agent').selectOption('hermes');
      await modal.getByText(/密钥只在 Agent 端处理/).waitFor();
      await capture('07-mcp-confirm');
      await button('连接并测试',modal).click();
      await settings.getByText('服务暂不可用',{exact:true}).waitFor();
      await settings.getByText(/无需重新添加，服务恢复后可重新测试/).scrollIntoViewIfNeeded();
      assert.equal((await kit.read()).results.filter(r=>r.stage==='ready').length,2);
      await capture('08-trip-unavailable');
      await button('重新测试 Trip.com',settings).press('Enter');
      await modal.getByText(/不更改配置/).waitFor();
      await button('开始测试',modal).click();
      await settings.getByText('Agent 已验证 · 酒店与机票',{exact:true}).waitFor();
      await settings.getByText(/Agent 已核对酒店与机票查询工具/).scrollIntoViewIfNeeded();
      assert.equal((await kit.read()).results.filter(r=>r.stage==='ready').length,3);
      await capture('09-trip-verified');
      await capture('08-mcp-tools');
      assert.equal(await settings.locator('[data-tool="quandeck-places-mcp"] svg.qd-mark').count(),1);
      await button('测试 QuanDeck 云库 MCP',settings).press('Enter');
      await modal.getByText(/只读公开地点/).waitFor();
      await button('开始测试',modal).click();
      await settings.getByText('Agent 已验证 · 只读',{exact:true}).waitFor();
      await button('测试 OpenStreetMap MCP',settings).click();
      await modal.getByText(/只读本机快照/).waitFor();
      await button('开始测试',modal).click();
      await settings.getByText(/已核对本机 OpenStreetMap/).waitFor();
      await button('测试 Google Maps MCP',settings).click();
      await modal.getByText(/查地点可能计费/).waitFor();
      await button('开始测试',modal).click();
      await settings.getByText('已发现工具',{exact:true}).waitFor();
      assert.equal((await kit.read()).results.filter(r=>r.stage==='ready').length,5);
      await settings.getByText('QuanDeck 云库 MCP',{exact:true}).scrollIntoViewIfNeeded();
      await capture('10-travel-mcp');
      await settings.getByLabel('查看 Agent').selectOption('local-a');
      await button('添加 Trip.com',settings).waitFor();
      await page.setViewportSize({width:390,height:760});
      await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
      await settings.getByText('可用 · '+version,{exact:true}).scrollIntoViewIfNeeded();
      assert.ok(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      for(const width of [390,320,680]) {
        await page.setViewportSize({width,height:760});
        assert.ok(await settings.locator('.qd-tool-item').evaluateAll(rows=>{
          const boxes=rows.map(row=>row.getBoundingClientRect());
          return rows.every((row,i)=>row.scrollWidth<=row.clientWidth+1 && row.querySelector('strong').getBoundingClientRect().height<30 &&
            (!i || boxes[i-1].bottom<=boxes[i].top+1));
        }),'Tool rows should remain stacked and legible at '+width);
        if(width===390) await capture('06-narrow');
      }
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({nativeACPFixture:true,tripServiceRecovery:true,externalCollection:true,manualCancel:true,denied:true,autoReminder:true,duplicateSuppressed:true,linkedExecutable:version,selectAnother:true,reopened:true,mobile:true,errors}));
    } catch(error) {
      console.error(errors.slice(-4), (await page.locator('body').innerText()).slice(-820));
      await capture('failure');throw error;
    } finally {off();events.delete(listener);}
  });
});
