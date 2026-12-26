// Every tool and response is synthetic. No local executable, clipboard or account is used.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {settingsUI} from './fixtures/settings.mjs';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const output=process.env.QUANDECK_UI_OUTPUT || 'output/settings';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1280,height:840},locale:'zh-CN',reducedMotion:'reduce'});
const errors=[],requests=[];
page.on('pageerror',err=>errors.push(err.message));
page.setDefaultTimeout(25000);
const {button,launch,dialog,panel,click,shown,press,snapshot,open,switchTo,close,fits}=settingsUI(page,output);
const setup=page.getByRole('dialog',{name:'配置应用 Agent'});
const nav=setup.getByRole('navigation',{name:'选择 Agent'});
const connect=()=>setup.getByRole('tab',{name:'连接 Agent'}).click();
const entry=tool=>panel.locator('.qd-config-entry').filter({has:button('移除 '+tool+' 配置')});
const configs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.configured-agents.v1')||'[]'));
const configure=async()=>{await click('配置 Agent');await setup.waitFor();};
const agents=['Hermes','Codex','Antigravity','Claude Code','Cursor','OpenCode','WorkBuddy','DeepSeek Harness'];
const tools=['hermes','codex','antigravity','claude','cursor','opencode','workbuddy','dsh'];
const failures=new Set();
const checkedAt=new Date().toISOString();
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
await page.route('http://127.0.0.1:9099/**',async route=>{
  const request=route.request();
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const action=new URL(request.url()).pathname.split('/').at(-1);
  const input=request.postDataJSON()||{};
  requests.push({action,input});
  const reply=json=>route.fulfill({json,headers});
  if(failures.has(action))return route.fulfill({status:503,json:{error:'本机服务暂时不可用'},headers});
  if(action==='tools')return reply({tools:tools.map(tool=>({tool,installed:true,version:'1.2.3',binary:'/fixture/'+tool}))});
  if(action==='test') {
    const {tool}=input;
    const discussionOpen=['cursor','opencode'].includes(tool);
    const connectionId=(input.agentId||tool)+(input.dshModelSource?'-other':'-test');
    return reply({...input,connectionId,status:discussionOpen?'unsupported':'ready',discussionOpen,
      binary:input.binary||'/fixture/'+tool,login:'signed_in',cliVersion:'1.2.3',checkedAt,
      capabilities:{dispatch:!discussionOpen,resume:!discussionOpen,sourceOpen:true},note:'工具已响应'});
  }
  if(action==='probe')return reply({status:'connected',checkedAt,message:'收到模型回复'});
  if(action==='health')return reply({status:'ready',canStart:true,checkedAt,checks:[{key:'protocol',status:'passed',message:'已连接'}]});
  if(action==='connections')return reply({connections:[]});
  if(action==='dsh-models')return reply({sdk:{status:'configured',model:'原模型'},candidates:[
    {profile:'desktop',revision:'fixture-A',model:'研究模型',status:'available'},
    {profile:'web',revision:'fixture-B',model:'停用模型',status:'unavailable'},
  ]});
  return route.fulfill({status:404,headers,json:{error:'unexpected request'}});
});

try {
  await seedNoteAgentSession(page);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  await launch.waitFor();
  await page.evaluate(()=>{
    window.blocked=true;
    window.picker=['/fixture/custom.js','/fixture/node'];
    window.workMode='fail';
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copied=text;}}});
    Object.assign(window.quandeckDesktop,{
      getConnection:async()=>{
        if(window.blocked) throw Error('服务未就绪');
        return {baseUrl:'http://127.0.0.1:9099',token:'synthetic'};
      },
      agentSetupDirectory:async()=>'/fixture/setup',
      chooseExecutable:async()=>window.picker.shift() || null,
      comparePreference:async(k,expected)=>!window.rejectSave && (localStorage.getItem(k)??'[]')===expected,
      connectWorkBuddy:async()=>{
        if(window.workMode==='fail')throw Error('未能连接 WorkBuddy');
        if(window.workMode==='wait')return new Promise((_,reject)=>window.cancelFixture=reject);
        return {tool:'workbuddy',connectionId:'work-test',projectPath:'/fixture/setup',status:'ready',capabilities:{dispatch:true}};
      },
      cancelWorkBuddyConnection:async()=>{window.cancelled=true;window.cancelFixture?.(Error('已取消'));},
    });
  });
  await open('Agent 管理');
  await configure();
  await shown('无法读取本机服务',setup);
  await page.evaluate(()=>window.blocked=false);
  await click('重新连接本机服务',setup);
  await connect();
  await shown('自动检测到',setup);
  assert.equal(await nav.getByRole('button').count(),9);
  for(const agent of agents) {
    await click(agent,nav);
    assert.equal(await button(agent,nav).getAttribute('aria-current'),'true');
    await click('Windows',setup);
    if(agent==='WorkBuddy'){
      await click('连接 WorkBuddy',setup);
      await shown('未能连接 WorkBuddy',setup);
      await click('macOS',setup);
      continue;
    }
    if(agent==='DeepSeek Harness') {
      await click('企业 Web 版',setup);
      const address=setup.getByLabel('Web 界面地址');
      await address.fill('https://example.test/?private=1');
      assert(await button('复制接入信息',setup).isDisabled());
      await address.fill('https://example.test/app');
      await setup.getByLabel('产品名称 / 版本').fill('本地示例');
      await click('复制接入信息',setup);
      assert.match(await page.evaluate(()=>window.copied),/本地示例/);
      await click('桌面版 / 命令行',setup);
      await click('macOS',setup);
      continue;
    }
    await setup.getByRole('tab',{name:'安装与登录'}).click();
    await click('已完成安装，连接 Agent',setup);
    assert(await button('测试连接',setup).isEnabled(),'tutorial OS does not break desktop detection');
    await click('macOS',setup);
    await click('测试连接',setup);
    await setup.locator('.qd-connection-result').waitFor();
    await click('再检测',setup);
    if(agent==='Claude Code') {
      await click('试发一条消息（使用模型额度）',setup);
      await shown('收到模型回复',setup);
    }
    assert(await button('保存配置',setup).isEnabled());
  }
  assert.deepEqual(await configs(),[],'opening instructions and testing connections do not save profiles');
  await click('Codex',nav);
  await connect();
  await click('检测本机工具',setup);
  await shown('自动检测到',setup);
  await setup.getByLabel('Codex 网络连接').selectOption('system');
  failures.add('probe');
  await click('测试连接',setup);
  await setup.locator('.qd-connection-diagnosis').waitFor();
  assert(await button('保存配置',setup).isDisabled());
  await setup.locator('.qd-connection-diagnosis summary').click();
  await click('复制诊断摘要',setup);
  assert.doesNotMatch(await page.evaluate(()=>window.copied),/fixture|synthetic/);
  failures.clear();
  await click('测试连接',setup);
  await shown('模型试发通过',setup);
  await page.evaluate(()=>window.rejectSave=true);
  await click('保存配置',setup);
  await shown('设置已在别处更新',setup);
  assert.deepEqual(await configs(),[]);
  await page.evaluate(()=>window.rejectSave=false);
  await click('保存配置',setup);
  await entry('Codex').waitFor();
  assert((await configs())[0].codexSystemProxy);
  await click('测试连接',entry('Codex'));
  await shown('收到模型回复',entry('Codex'));
  await click('检查与设置',entry('Codex'));
  await shown('自动检测到',setup);
  assert.equal(await setup.getByLabel('Codex 网络连接').inputValue(),'system');
  await press('Escape');
  await dialog.waitFor();
  assert.equal(await page.locator('dialog[open]').count(),1);
  console.log('PASS all tool guides, OS switch, detection, handshakes, probe, copy, apply, host retry, conflict, saved retest and edit');

await configure();
  await click(/自定义连接/,nav);
  await setup.getByLabel('连接名称').fill('资料助手');
  await setup.getByLabel('兼容哪一种工具').selectOption('hermes');
  assert(await button('测试连接',setup).isDisabled());
  await click('选择程序',setup);
  await click('选择 Node',setup);
  await click('测试连接',setup);
  await shown('本地连接已验证',setup);
  await click('保存配置',setup);
  await entry('资料助手').waitFor();
  const custom=(await configs()).find(c=>c.displayName==='资料助手');
  assert.equal(custom.binary,'/fixture/custom.js');
  assert.equal(custom.nodePath,'/fixture/node');
  await configure();
  await click('DeepSeek Harness',nav);
  await click('一键连接并测试',setup);
  const dsh=entry('DeepSeek Harness');
  await dsh.waitFor();
  await click('使用已有模型配置',dsh);
  await shown('研究模型',dsh);
  assert(await dsh.getByRole('radio').first().isChecked());
  assert(await dsh.getByRole('radio').last().isDisabled());
  await click('重新读取',dsh);
  await click('使用此模型并检测',dsh);
  await shown('已使用选定模型',dsh);
  const source=()=>configs().then(items=>items.find(c=>c.tool==='dsh'));
  assert.equal((await source()).connectionId,'dsh-other');
  await click('撤销模型复用',dsh);
  await shown('已恢复原连接');
  assert.equal((await source()).connectionId,'dsh-test');
  await click('测试连接',dsh);
  await shown('已连通',dsh);
  await dsh.locator('summary').filter({hasText:'Windows'}).click();
  await dsh.locator('summary').filter({hasText:'Windows'}).click();
  await page.evaluate(()=>window.workMode='wait');
  await click('连接 WorkBuddy');
  await shown('正在验证连接',setup);
  await click('关闭连接设置',setup);
  await page.waitForFunction(()=>window.cancelled);
  await page.evaluate(()=>window.workMode='ready');
  await click('连接 WorkBuddy');
  await entry('WorkBuddy').waitFor();
  await click('重新连接',entry('WorkBuddy'));
  await setup.waitFor({state:'hidden'});
  assert.equal((await configs()).filter(c=>c.tool==='workbuddy').length,1);
  const def=panel.getByLabel('默认 Agent');
  await def.selectOption(custom.agentId);
  await shown('默认 Agent 已更新');
  assert.equal((await page.evaluate(async()=>await window.inboxTest.api.load())).defaultAgent,custom.agentId);
  await switchTo('个人资料');
  await switchTo('Agent 管理');
  assert.equal(await def.inputValue(),custom.agentId);
  await snapshot('agents');
  for (const width of [1280,768,390,320]) {
    await page.setViewportSize({width,height:700});
    await fits('configured agents '+width);
  }
  const confirm=page.getByRole('dialog',{name:'移除这个 Agent？'});
  await click('移除 资料助手 配置');
  await click('取消',confirm);
  assert.equal((await configs()).length,4);
  await click('移除 资料助手 配置');
  await page.evaluate(()=>window.rejectSave=true);
  await click('移除配置',confirm);
  await shown('未能移除',confirm);
  assert.equal((await configs()).length,4);
  await page.evaluate(()=>window.rejectSave=false);
  await click('移除配置',confirm);
  await shown('请重新选择默认 Agent');
  assert.equal((await configs()).length,3);
  assert(!(await configs()).some(c=>c.agentId===custom.agentId));
  await def.selectOption('codex');
  await shown('默认 Agent 已更新');
  await close();
  assert.deepEqual(errors,[]);
  assert(requests.filter(r=>r.action==='test').length>=10);
  console.log('PASS custom profile and pickers, model reuse and rollback, WorkBuddy cancellation and reconnect, default, removal and failure');
} catch(error) {
  console.error(errors,(await page.locator('dialog[open]').allInnerTexts()).map(t=>t.slice(-650)));
  await page.screenshot({path:output+'/settings-agent-failure.png'});
  throw error;
} finally {await browser.close();}
