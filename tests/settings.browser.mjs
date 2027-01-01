import assert from 'node:assert/strict';
import {createAgentApprovalSettings} from '../scripts/runtime/agent-approval-settings.mjs';
import {mkdir,readFile} from 'node:fs/promises';
import {settingsUI,sections} from './fixtures/settings.mjs';

import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/settings';
await mkdir(output,{recursive:true});
const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
await withIsolatedContexts(async newContext=>{
  const context=await newContext({viewport:{width:1320,height:860},locale:'zh-CN',reducedMotion:'reduce'});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(20000);
  const {button,launch,dialog,panel,tab,click,shown,toggle,press,snapshot,open,switchTo,close,fits}=settingsUI(page,output);
  const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.preferences.v1') || '{}'));
  const name=panel.getByLabel('显示名称');
  const top=page.locator('dialog[open]').last();
  const summary=(label,scope=panel)=>scope.locator('summary').filter({hasText:label}).first().click();

  async function web() {
    await page.goto(url);
    for (const label of sections) {
      await open(label);
      if(label==='提醒') assert.equal(await panel.getByRole('switch').count(),0);
      await close();
    }
    await open('个人资料');
    for (const [key,index] of [['ArrowUp',sections.length-1],['ArrowRight',0],['End',sections.length-1],['Home',0],['ArrowDown',1],['ArrowLeft',0]]) {
      await press(key);
      assert(await tab(sections[index]).evaluate(node=>node.matches(':focus[aria-selected=true]')),key);
    }
    await name.fill('  ');
    await shown('名称不能为空');
    assert(await button('保存',panel).isDisabled());
    await name.fill('  北辰  ');
    await switchTo('地图服务');
    await switchTo('个人资料');
    assert.equal(await name.inputValue(),'  北辰  ');
    await name.press('Enter');
    await shown('名称已保存');
    assert.equal((await prefs()).name,'北辰');
    const file=panel.getByLabel('选择头像');
    for (const [mimeType,buffer,problem] of [['text/plain',Buffer.from('txt'),'请选择 8 MB'],['image/png',Buffer.from('broken'),'无法读取图片'],['image/jpeg',Buffer.alloc(8*1024*1024+1),'请选择 8 MB']]) {
      await file.setInputFiles({name:'photo.png',mimeType,buffer});
      await shown(problem);
      assert.equal((await prefs()).avatar,undefined);
    }
    const photo=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      const ctx=canvas.getContext('2d'); ctx.fillStyle='teal';ctx.fillRect(0,0,300,150);
      return canvas.toDataURL().split(',')[1];
    });
    const chooser=page.waitForEvent('filechooser');
    await panel.locator('.qd-profile-initial').click();
    await (await chooser).setFiles({name:'photo.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
    await shown('头像已保存');
    assert.match((await prefs()).avatar,/^data:image\/jpeg/);
    await toggle('减弱动态效果').check();
    await shown('动态效果已更新');
    await page.waitForSelector('html[data-motion=reduced]');
    await summary('动效与许可');
    assert((await panel.locator('pre').innerText()).length>100);
    await close();
    await launch.locator('img').first().evaluate(image=>image.decode());
    await page.reload();
    await open('个人资料');
    assert.equal(await name.inputValue(),'北辰');
    assert(await toggle('减弱动态效果').isChecked());
    await click('恢复默认头像');
    await shown('已恢复默认头像');
    assert.equal((await prefs()).avatar,undefined);
    await name.fill('待保存');
    await page.evaluate(()=>{
      const k='quandeck.preferences.v1';
      localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),name:'另一窗口'}));
      window.dispatchEvent(new Event('quandeck:preferences'));
    });
    await click('使用最新名称');
    assert.equal(await name.inputValue(),'另一窗口');
    await switchTo('数据管理');
    const download=page.waitForEvent('download');
    await click('导出 JSON');
    const fileData=JSON.parse(await readFile(await (await download).path(),'utf8'));
    assert.equal(fileData.format,'quandeck-projects-v1');
    assert.deepEqual(fileData.projects,[]);
    assert.deepEqual(fileData.personalKnowledge.notes,[]);
    await click('关闭我的设置',dialog);
    await dialog.waitFor({state:'hidden'});
    console.log('PASS all 8 menu entries, keyboard, draft, validation, avatar, motion, reload, conflict and downloaded JSON');
  }

  // No access to a real account, keychain, installed tools, download folder or user files.
  async function installBridge() {
    const values=new Map();
    const approval=createAgentApprovalSettings({read:key=>values.get(key),write:(key,value)=>values.set(key,value)});
    await page.exposeFunction('readApprovals',approval.read);
    await page.exposeFunction('setApprovals',approval.setAll);
    await page.evaluate(()=>{
      const state=window.fixture={
        failures:{},calls:[],browser:'auto',access:false,mode:'manual',saved:false,folder:'/fixture/'+'项目目录'.repeat(35),
        maps:{configured:false,automatic:false},art:{enabled:false,stored:false},vault:{connected:false},
      };
      function record(action,value) {
        state.calls.push([action,value]);
        if(state.failures[action]) throw Error(action+' failed');
      }
      window.quandeckDesktop={
        platform:'darwin',
        comparePreference:async(key,expected,next)=>{
          record('compare');
          if(state.conflict||localStorage.getItem(key)!==expected)return false;
          state.saved=next;
          return true;
        },
        getCodexBrowserMode:async()=>{record('browser');return state.browser;},
        setCodexBrowserMode:async mode=>{record('setBrowser',mode);state.browser=mode;},
        getAgentApprovalSettings:async()=>{record('modes');return window.readApprovals();},
        setAllAgentApprovalMode:async mode=>{record('setMode',mode);return window.setApprovals(mode);},
        externalSelectionAccessibility:async prompt=>{record('access',prompt);return state.access;},
        listPendingPermissionRuns:async()=>{record('requests');return [];},
        googleMapsStatus:async()=>{record('maps');return state.maps;},
        googlePlaceFusion:async value=>{
          record(value===undefined?'readFusion':'saveFusion',value);
          if(value!==undefined)state.fusion=value;
          return state.fusion??false;
        },
        saveGoogleMapsKey:async key=>{record('saveMap',key.length);return state.maps={configured:!!key,automatic:false};},
        authorizeGoogleMaps:async()=>{record('mapAuth');return state.maps={configured:true,automatic:true};},
        clearGoogleMapsKey:async()=>{record('clearMap');state.fusion=false;return state.maps={configured:false,automatic:false};},
        openGoogleMapsPilot:async()=>record('pilot'),
        atlasArtStatus:async()=>{record('art');return state.art;},
        configureAtlasArt:async key=>{record('configureArt',key.length);return state.art={enabled:!!key||!!state.external,stored:!!key,external:state.external};},
        markdownVault:async(action,value)=>{
          record('vault-'+action,value);
          if(action==='choose'&&!state.cancel)state.vault={connected:true,folder:state.folder,count:4,automatic:value};
          if(action==='preview')state.vault={...state.vault,matches:[]};
          if(action==='automatic')state.vault.automatic=value;
          if(action==='disconnect')state.vault={connected:false};
          return structuredClone(state.vault);
        },
        projectFolder:async action=>{record('folder-'+action);return action==='choose'&&state.cancel?null:{custom:action==='choose',root:state.folder};},
        exportWorkspaceJson:async()=>{record('export');return state.cancel?null:'/fixture/records.json';},
        backupWorkspace:async()=>{record('backup');return state.cancel?null:{directory:'/fixture/backup',files:12};},
        restoreWorkspace:async()=>{record('restore');return state.cancel?null:{restored:true};},
        storageFootprint:async()=>{record('space');return {localBytes:0,toolBytes:null,applicationBytes:52428800,residentBytes:123,cacheBytes:1024,availableBytes:2147483648};},
        clearHttpCache:async()=>record('clear'),
        cleanInstallers:async()=>{record('installers');return {removed:['old'],freedBytes:1048576,skipped:1};},
      };
    });
  }
  const patch=next=>page.evaluate(next=>Object.assign(window.fixture,next),next);
  const fail=(...actions)=>patch({failures:Object.fromEntries(actions.map(k=>[k,true]))});
  const calls=action=>page.evaluate(key=>window.fixture.calls.filter(c=>c[0]===key).map(c=>c[1]),action);

  async function preferences() {
    await open('个人资料');
    await name.fill('星野');
    await fail('compare');
    await click('保存');
    await shown('设置未保存');
    assert.equal((await prefs()).name,'另一窗口');
    await fail();
    await patch({conflict:true});
    await click('保存');
    await shown('设置已在别处更新');
    await patch({conflict:false});
    await click('保存');
    await shown('名称已保存');
    assert.equal((await prefs()).name,'星野');
    await switchTo('提醒');
    const master=toggle('桌面提醒');
    const rowCursor=control=>control.evaluate(el=>getComputedStyle(el.closest('label')).cursor);
    assert.equal(await rowCursor(master),'pointer');
    const rows=['需要回复或授权','执行异常与切换','执行久未更新'].map(toggle);
    await fail('compare');
    await master.click();
    await shown('设置未保存');
    assert(await master.isChecked());
    await fail();
    for (const row of rows) {
      await row.uncheck();
      await shown('任务提醒已更新');
    }
    await master.uncheck();
    await shown('桌面提醒已更新');
    for(const row of rows){
      assert(await row.isDisabled());
      assert.notEqual(await rowCursor(row),'pointer');
    }
    await close();
    await open('提醒');
    await master.check();
    await shown('桌面提醒已更新');
    for (const row of rows) {
      assert(!await row.isChecked());
      assert.equal(await rowCursor(row),'pointer');
      await row.check();
      await shown('任务提醒已更新');
    }
    const persisted=await page.evaluate(()=>JSON.parse(window.fixture.saved));
    assert.deepEqual(await prefs(),persisted);
    console.log('PASS durable saves, error rollback, concurrent writes, master and individual notifications');
  }

  async function permissions() {
    await fail('browser');
    await switchTo('Agent 管理');
    await shown('未能读取浏览器设置');
    await fail('setBrowser');
    await click('重试');
    const select=panel.getByLabel('Codex 任务浏览器');
    await select.selectOption('ego-lite');
    await shown('请检查 AGENTS.md 和配置目录写入权限');
    assert.equal(await select.inputValue(),'auto');
    await fail();
    await select.selectOption('ego-lite');
    await shown('已更新 AGENTS.md，新会话生效');
    assert.equal(await select.inputValue(),'ego-lite');
    await fail('access','requests','modes');
    await click('管理工具授权');
    await shown('无法读取授权方式');
    await shown('暂时无法读取待授权操作');
    await shown('暂时无法读取权限状态');
    await fail('setMode');
    for (const message of ['暂时无法读取待授权操作','无法读取授权方式']) {
      await click('重试',panel.getByRole('alert').filter({hasText:message}));
    }
    await click('重新检查');
    await shown('当前没有待授权的操作');
    await shown('尚未统一设置');
    await click('启用辅助功能');
    await shown('如果没有弹窗');
    assert.equal((await calls('access')).at(-1),true);
    await patch({access:true});
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await shown('辅助功能权限已开启');
    assert.equal(await panel.getByLabel('选择授权 Agent').count(),0);
    const radios=panel.getByRole('radio');
    assert.equal(await radios.count(),3);
    assert(!await radios.first().isChecked());
    await snapshot('permissions-initial');
    await radios.first().click();
    await shown('未能保存授权方式');
    assert(!await radios.first().isChecked());
    await fail();
    for(const mode of ['ai','full','manual']){
      const radio=panel.locator('input[type=radio][value='+mode+']');
      if(mode==='manual')await radio.press('Space');
      else await radio.check();
      await shown('已保存，从下一轮生效');
      await panel.locator('input:checked[value='+mode+']').waitFor();
      assert.equal((await calls('setMode')).at(-1),mode);
      const stored=await page.evaluate(()=>window.readApprovals());
      assert.equal(stored.mode,mode);
      assert(stored.agents.every(row=>row.mode===(row.supportedModes.includes(mode)?mode:'manual')));
      if(mode==='ai')await shown(/Codex.*WorkBuddy.*Claude Code.*其他 Agent 仍由你审批/);
      if(mode==='full'){
        await snapshot('permissions-full');
        await fail('setMode');
        await radios.first().click();
        await shown('未能保存授权方式');
        assert(await radio.isChecked());
        assert.equal(await page.evaluate(()=>window.readApprovals().then(data=>data.mode)),'full');
        await fail();
      }
      await radio.click();
    }
    assert.deepEqual(await calls('setMode'),['manual','ai','full','manual','manual']);
    await switchTo('Agent 管理');
    assert.equal(await select.inputValue(),'ego-lite');
    await select.selectOption('auto');
    await click('管理工具授权');
    await radios.first().waitFor();
    assert(await radios.first().isChecked());
    console.log('PASS browser retry, all supported authorization modes, inherited vs explicit manual, pending retry, native access refresh');
  }

  async function maps() {
    await fail('maps','art');
    await switchTo('地图服务');
    const map=panel.locator('.qd-map-service').first();
    const art=panel.locator('.qd-map-service').last();
    await summary('路线插画');
    await shown('未能读取密钥状态');
    await shown('无法读取插画配置');
    await fail('saveMap','configureArt');
    for (const scope of [map,art]) {
      await click('重新读取',scope);
      const input=scope.locator('input[type=password]');
      await input.fill('A'.repeat(257));
      await shown('密钥不能超过',scope);
      assert(await button('保存密钥',scope).isDisabled());
      await input.fill('fixture-only');
      await input.press('Enter');
      await shown('保存失败',scope);
      assert.equal(await input.inputValue(),'fixture-only');
    }
    await fail('mapAuth','pilot');
    await click('保存密钥',map);
    await shown('自动加载尚未开启',map);
    assert(await button('启用地点检索',map).isDisabled());
    await click('授权自动加载',map);
    await shown('未能启用',map);
    await click('打开试跑页',map);
    await shown('试跑页未能打开',map);
    await fail();
    await click('授权自动加载',map);
    await shown('已启用自动加载地图',map);
    assert.equal(await button('启用地点检索',map).getAttribute('aria-pressed'),'false');
    assert.deepEqual(await calls('saveFusion'),[]);
    await fail('saveFusion');
    await click('启用地点检索',map);
    await shown('地点检索偏好未能更新',map);
    await fail();
    await click('启用地点检索',map);
    await shown('Google Places 会参与旅行地点检索',map);
    assert.equal(await button('停用地点检索',map).getAttribute('aria-pressed'),'true');
    assert.equal(await button('启用评分与营业时间',map).getAttribute('aria-pressed'),'false');
    await click('启用评分与营业时间',map);
    await shown('已启用 Google 评分与营业时间查询',map);
    assert.equal(await button('仅查基础信息',map).getAttribute('aria-pressed'),'true');
    await click('仅查基础信息',map);
    await shown('已恢复基础地点检索',map);
    await click('停用地点检索',map);
    await shown('已停止自动查询 Google Places',map);
    assert.deepEqual(await calls('saveFusion'),[true,true,'ratings',true,false]);
    assert.equal(await button('启用评分与营业时间',map).count(),0);
    await click('打开试跑页',map);
    await shown('试跑页已在浏览器打开',map);
    await click('保存密钥',art);
    await shown('本机插画密钥已保存',art);
    assert(!(await panel.innerText()).includes('fixture-only'));
    await snapshot('maps');
    for (const scope of [map,art]) {
      const input=scope.locator('input[type=password]');
      assert.equal(await input.inputValue(),'');
      await click('清除密钥',scope);
      await press('Escape');
      await dialog.waitFor();
      assert.equal(await page.locator('dialog[open]').count(),1);
      assert(await button('清除密钥',scope).isVisible());
      if(scope===art)await patch({external:true});
      await click('清除密钥',scope);
      await click('确认清除',top);
      await shown(scope===map?'本机保存的 API Key 已清除':'仍使用环境提供的密钥',scope);
      assert.equal(await button('清除密钥',scope).count(),0);
    }
    assert.equal((await calls('clearMap')).length,1);
    assert(await button('启用地点检索',map).isDisabled());
    assert(await button('打开试跑页',map).isDisabled());
    await summary('密钥与 Google API 配置说明');
    assert.equal(await map.getByRole('link').count(),2);
    console.log('PASS map and artwork read, retry, validation, saved vs authorized, pilot, cancel, clear, environment override');
  }

  async function vault() {
    await fail('vault-status');
    await switchTo('本地知识库');
    await shown('无法读取知识库设置');
    await fail('vault-path');
    await click('重新读取');
    await panel.getByLabel('知识库路径').fill('bad-path');
    await click('连接知识库');
    await shown('无法连接');
    await fail();
    await patch({cancel:true});
    await click('选择知识库文件夹');
    await shown('已取消连接');
    const auto=toggle('自动保存所有项目的新任务成果');
    await auto.uncheck();
    await patch({cancel:false});
    await click('选择知识库文件夹');
    await shown('已读取 4 篇');
    assert(!await auto.isChecked());
    await click('刷新索引');
    await shown('索引已刷新');
    await panel.getByLabel('试搜本地笔记').fill('未匹配的内容');
    await click('查看摘录');
    await shown('没有匹配的笔记');
    await patch({cancel:true});
    await click('更换文件夹');
    await shown('已读取 4 篇');
    await auto.check();
    await shown('已开启自动保存');
    await summary('哪些内容会被读取');
    await fail('vault-disconnect');
    await click('断开连接');
    await shown('没有完成操作');
    await fail();
    await click('断开连接');
    await shown('已断开');
    assert.equal(await panel.getByLabel('知识库路径').inputValue(),'');
    console.log('PASS vault read error, browse cancel, path error, refresh, no result, automation preference, disconnect retry');
  }

  async function maintenance() {
    await fail('folder-status');
    await switchTo('数据管理');
    await shown('folder-status failed');
    await fail();
    await click('重新读取');
    await click('选择保存位置');
    await shown('已取消选择');
    await patch({cancel:false});
    await click('选择保存位置');
    await shown('保存位置已更新');
    await click('打开项目文件夹位置');
    assert.equal((await calls('folder-open')).length,1);
    for (const [label,action,failure,cancelled,success] of [
      ['导出 JSON','export','导出失败','已取消导出','已保存到'],
      ['选择备份位置','backup','备份失败','已取消备份','已备份 12 个文件'],
      ['选择备份','restore','恢复未完成','已取消恢复','恢复已保存'],
    ]) {
      await fail(action);
      await click(label);await shown(failure);
      await fail();await patch({cancel:true});
      await click(label);await shown(cancelled);
      await patch({cancel:false});
      await click(label);await shown(success);
    }
    assert.equal((await calls('space')).length,0);
    await fail('space');
    await summary('本机存储与清理');
    await shown('暂时无法读取本机占用');
    await fail();
    await click('刷新');
    await shown('磁盘可用 2.0 GiB');
    await fail('space');
    await click('清理网页缓存');
    await shown('网页缓存已清理，占用读取失败');
    assert.equal(await panel.getByText(/磁盘可用/).count(),0);
    await fail('clear');
    await click('清理网页缓存');
    await shown('暂时无法清理网页缓存');
    await fail();
    await click('清理网页缓存');
    await shown('网页缓存已清理');
    await click('清理');
    await click('取消',top);
    assert.equal((await calls('installers')).length,0);
    await click('清理');
    await click('确认清理',top);
    await shown('已跳过 1 项');
    assert.equal((await calls('installers')).length,1);
    console.log('PASS empty project export, backup and restore, folder, cache failure after successful clear, installer confirmation');
  }

  async function layout() {
    for (const width of [1320,768,390,320]) {
      await page.setViewportSize({width,height:width===320?580:800});
      for (const [index,label] of sections.entries()) {
        await switchTo(label);
        if(label==='数据管理')await shown('项目文件夹');
        if(label==='工具授权')await shown('默认授权方式');
        await fits(width+' '+label);
        if(width===1320||width===320)await snapshot(width+'-'+index);
      }
    }
    await close();
    await click('展开导航',page);
    await click(/星野.*设置/,page.getByRole('dialog',{name:'工作台导航'}));
    await dialog.waitFor();
    assert.equal(await name.inputValue(),'星野');
    await switchTo('数据管理');
    await close();
    assert.deepEqual(errors,[]);
    console.log('PASS 8 panels at 4 widths and no uncaught errors');
  }
  try {
    await web();
    await installBridge();
    await preferences();
    await permissions();
    await maps();
    await vault();
    await maintenance();
    await layout();
  } catch (error) {
    console.error(errors,await page.locator('dialog[open]').allInnerTexts());
    await page.screenshot({path:output+'/settings-failure.png'});
    throw error;
  }
});
