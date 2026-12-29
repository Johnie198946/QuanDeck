// Run against a packaged client. All user data and dialog targets are isolated and disposable.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,realpath,mkdir,writeFile,readFile,readdir,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {settingsUI,sections} from './fixtures/settings.mjs';

const {_electron}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const executablePath=process.env.QUANDECK_TEST_APP;
assert(executablePath,'Set QUANDECK_TEST_APP to the packaged executable');
const root=await mkdtemp(join(await realpath(tmpdir()),'quandeck-settings-'));
const output=process.env.QUANDECK_UI_OUTPUT||'output/settings-native';
const dirs=Object.fromEntries(['profile','vault','downloads','backup','projects','appData','documents'].map(k=>[k,join(root,k)]));
for(const dir of [...Object.values(dirs),output]) await mkdir(dir,{recursive:true});
await writeFile(join(dirs.vault,'说明.md'),'# 行程\n\n在山脚集合，带齐装备。');
const errors=[];
const expected=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
const current='QuanDeck-'+expected+'-mac-arm64.dmg';
for(const file of ['QuanDeck-0.1.1-mac-arm64.dmg','QuanDeck-0.1.2-win-x64-Setup.exe',current,'QuanDeck-99.0.0-mac-arm64.dmg','personal.txt'])
  await writeFile(join(dirs.downloads,file),'example');
const topDialog=page=>page.locator('dialog[open]').last();

async function launch() {
  const env={...process.env,QUANDECK_TEST_DATA:dirs.profile};
  for(const key of ['OPENAI_API_KEY','GOOGLE_MAPS_API_KEY','QUANDECK_ATLAS_OPENAI_KEY'])delete env[key];
  const app=await _electron.launch({executablePath,env,timeout:60000});
  try {
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),dirs.profile);
    assert.equal(await app.evaluate(({app})=>app.getVersion()),expected);
    // Use the real preload/IPC and disk services. Replace only OS prompts, shells and relaunch.
    await app.evaluate(({app,dialog,shell,Notification},dirs)=>{
      for(const key of ['downloads','appData','documents'])app.setPath(key,dirs[key]);
      Notification.prototype.show=()=>{};
      const control=globalThis.settingsFixture={paths:[],confirm:false,cancel:true};
      shell.showItemInFolder=path=>{control.revealed=path;};
      shell.openPath=async path=>{control.paths.push(path);return '';};
      shell.openExternal=async url=>{control.external=url;};
      dialog.showOpenDialog=async(_,options)=>{
        if(control.cancel)return {canceled:true,filePaths:[]};
        const choice={
          '选择项目文件的保存位置':dirs.projects,
          '选择工作台备份位置':dirs.backup,
          '选择所有项目共用的 Obsidian 或 Markdown 知识库':dirs.vault,
          '选择 QuanDeck 备份文件夹':control.backup,
        }[options.title];
        if(!choice)throw Error('Unexpected directory picker');
        return {canceled:false,filePaths:[choice]};
      };
      dialog.showSaveDialog=async(_,options)=>{
        if(options.title!=='导出项目和个人笔记（未加密的 JSON 文件）')throw Error('Unexpected export');
        return control.cancel?{canceled:true}:{canceled:false,filePath:control.exportPath};
      };
      dialog.showMessageBox=async(_,opts)=>{
        if(opts.title==='保留上次恢复前的数据')return {response:1};
        if(opts.message==='导出可直接阅读的项目记忆？' && opts.detail.includes('未加密'))return {response:control.confirm?1:0};
        if(opts.title==='恢复工作台')return {response:control.confirm?1:0};
        if(opts.buttons?.[0]==='连接知识库')return {response:control.confirm?0:1};
        return {response:opts.cancelId??0};
      };
      dialog.showErrorBox=()=>{throw Error('Unexpected native error');};
      app.relaunch=()=>{};
    },dirs);
    assert.equal(await app.evaluate(({app})=>app.getPath('downloads')),dirs.downloads);
    const page=await app.firstWindow({timeout:45000});
    page.setDefaultTimeout(30000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.waitForURL('quandeck://app/**');
    await app.evaluate(({BrowserWindow})=>{
      for(const view of BrowserWindow.getAllWindows()) {
        view.webContents.setBackgroundThrottling(false);
        view.setIgnoreMouseEvents(true);
        view.hide();
      }
    });
    const ui=settingsUI(page,output);
    await ui.launch.waitFor();
    const set=params=>app.evaluate((_,p)=>Object.assign(globalThis.settingsFixture,p),params);
    const command=(method,...args)=>page.evaluate(([method,args])=>window.quandeckDesktop.command(method,args),[method,args]);
    const summary=label=>ui.panel.locator('summary').filter({hasText:label}).first().click();
    return {app,page,ui,set,command,summary};
  }catch(error){await app.close();throw error;}
}

async function exercise() {
  const {app,page,ui,set,command,summary}=await launch();
  const {open,switchTo,panel,button,click,shown,toggle,close,snapshot,fits}=ui;
  const top=topDialog(page);
  const follow=async (name,href)=>{
    const link=panel.getByRole('link',{name,exact:true});
    assert.equal(await link.getAttribute('href'),href);
    await link.click();
    for(let i=0;i<50;i++){
      if(await app.evaluate(()=>globalThis.settingsFixture.external)===new URL(href).href)return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.fail('External help was not handed to the system browser: '+name);
  };
  let closing=false;
  try {
    assert.deepEqual(await command('listProjects'),[]);
    await open('个人资料');
    const name=panel.getByLabel('显示名称');
    assert.equal(await name.inputValue(),'我的工作台');
    await name.fill('青山');
    await name.press('Enter');
    await shown('名称已保存');
    await toggle('减弱动态效果').check();
    await shown('动态效果已更新');
    await snapshot('mac-profile');
    await summary('动效与许可');
    await follow('Rare UI','https://rareui.com');
    await summary('动效与许可');
    await switchTo('提醒');
    await toggle('执行异常与切换').uncheck();
    await shown('任务提醒已更新');
    await toggle('桌面提醒').uncheck();
    await shown('桌面提醒已更新');
    await switchTo('Agent 管理');
    const mode=panel.getByLabel('Codex 任务浏览器');
    assert.equal(await mode.inputValue(),'auto');
    await mode.selectOption('ego-lite');
    await panel.locator('[role=alert],[role=status]').filter({hasText:/已更新 AGENTS.md，新会话生效|未找到 ego-browser/}).first().waitFor();
    if(await mode.inputValue()==='ego-lite') {
      assert.equal(await page.evaluate(()=>window.quandeckDesktop.getCodexBrowserMode()),'ego-lite');
      await mode.selectOption('auto');
      await shown('已更新 AGENTS.md，新会话生效');
    }
    await click('管理工具授权');
    await shown('当前没有待授权');
    const manual=panel.getByRole('radio',{name:/人工逐次审批/});
    await manual.waitFor();
    assert(!await manual.isChecked(),'untouched Codex relay inherits the source');
    await manual.check();
    await shown('已保存，从下一轮生效');
    const settings=await page.evaluate(()=>window.quandeckDesktop.getAgentApprovalSettings());
    assert.equal(settings.mode,'manual');
    assert.equal(settings.agents.length,6);
    assert(settings.agents.every(row=>row.mode==='manual' && !row.inheritsSource));
    await switchTo('地图服务');
    await shown('未配置');
    await shown('地形绘图');
    assert(await button('打开试跑页',panel).isDisabled());
    await summary('密钥与 Google API 配置说明');
    await follow('演示密钥说明','https://developers.google.com/maps/documentation/javascript/demo-key?hl=zh-cn');
    await follow('浏览器密钥设置','https://developers.google.com/maps/documentation/javascript/get-api-key?hl=zh-cn');
    console.log('PASS all 3 help links handed to the system browser without leaving settings');
    await switchTo('本地知识库');
    await shown('未连接');
    await click('选择知识库文件夹');
    await shown('已取消连接');
    await set({cancel:false});
    await click('选择知识库文件夹');
    await shown('已读取 1 篇笔记');
    await panel.getByLabel('试搜本地笔记').fill('山脚');
    await click('查看摘录');
    await shown('带齐装备');
    await toggle('自动保存所有项目的新任务成果').uncheck();
    await shown('已关闭自动保存');
    await click('刷新索引');
    await shown('已读取 1 篇笔记');
    await click('断开连接');
    await shown('已断开');
    await panel.getByLabel('知识库路径').fill(dirs.vault);
    await click('连接知识库');
    await shown('已取消连接');
    await set({confirm:true});
    await click('连接知识库');
    await shown('已读取 1 篇笔记');
    assert(!await toggle('自动保存所有项目的新任务成果').isChecked());
    console.log('PASS native profile, notifications, agent browser, authorization persistence, unconfigured maps, folder, real index and excerpts');

    await switchTo('数据管理');
    await set({cancel:true,confirm:false});
    await click('选择备份');
    await shown('已取消恢复');
    await click('导出 JSON');
    await shown('已取消导出');
    const json=join(dirs.documents,'workspace.json');
    await set({cancel:false,exportPath:json});
    await click('选择保存位置');
    await shown('已更新');
    await click('打开项目文件夹位置');
    assert.equal((await app.evaluate(()=>globalThis.settingsFixture.paths)).at(-1),dirs.projects);
    await click('导出 JSON');
    await shown('已保存到');
    assert.deepEqual(JSON.parse(await readFile(json,'utf8')).projects,[]);
    await summary('本机存储与清理');
    await shown('磁盘可用');
    await click('刷新');
    await shown('已更新本机占用');
    await click('清理网页缓存');
    await shown('网页缓存已清理');
    await click('清理');
    await click('取消',top);
    assert.equal((await readdir(dirs.downloads)).length,5);
    await click('清理');
    await click('确认清理',top);
    await shown('已清理 2 个安装包');
    assert.deepEqual((await readdir(dirs.downloads)).sort(),[current,'QuanDeck-99.0.0-mac-arm64.dmg','personal.txt'].sort());
    await close();
    console.log('PASS real IPC: empty workspace JSON, storage, cache, confirmed removal of only old fixture installers');

const now=new Date().toISOString();
    assert(await page.evaluate(async at=>{
      const h=window.quandeckDesktop,raw=await h.readKnowledge();
      const doc=JSON.parse(raw||'{"schema":1,"notes":[],"decisions":[]}');
      doc.notes.push({id:'example',title:'登山笔记',body:'带登山杖',createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]});
      return h.compareKnowledge(raw,JSON.stringify(doc));
    },now));
    const kept=(await command('createProject',{name:'登山计划'})).projectId;
    assert(kept);
    const removed=(await command('createProject',{name:'临时研究'})).projectId;
    assert(removed);
    assert((await command('switchProject',removed)).ok);
    await open('数据管理');
    await shown('临时研究');
    await summary('当前项目');
    await click('删除项目 临时研究');
    await click('取消',top);
    assert.equal((await command('listProjects')).length,2);
    await click('删除项目 临时研究');
    await click('删除',top);
    await shown('登山计划');
    assert.deepEqual((await command('listProjects')).map(p=>p.project.id),[kept]);
    await summary('当前项目');
    await set({confirm:true});
    await click('导出');
    await shown('已导出当前版本，请妥善保管副本。');
    await click('导出修订文件');
    await shown('已保存到');
    await click('导出 JSON');
    await shown('已保存到 '+json);
    const saved=JSON.parse(await readFile(json,'utf8'));
    assert.equal(saved.format,'quandeck-projects-v1');
    assert.deepEqual(saved.projects.map(p=>p.project.id),[kept]);
    assert(saved.personalKnowledge.notes.some(n=>n.title==='登山笔记'));
    await click('选择备份位置');
    await shown('个文件和校验清单');
    const [folder]=await readdir(dirs.backup);
    const backup=join(dirs.backup,folder);
    const manifest=JSON.parse(await readFile(join(backup,'manifest.json'),'utf8'));
    assert.equal(manifest.storage,'sqlite-protected-v4');
    assert.match(manifest.authentication,/^[a-f0-9]{64}$/);
    assert(manifest.files.some(f=>f.path==='workspace.sqlite'));
    for(const file of manifest.files) {
      const bytes=await readFile(join(backup,file.path));
      assert(!bytes.includes('登山笔记')&&!bytes.includes('登山计划'));
      assert.equal(bytes.length,file.size);
      assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);
    }
    await set({backup:dirs.documents,confirm:true});
    await click('选择备份');
    await shown('请选择包含 manifest.json');
    assert.equal((await command('listProjects')).length,1);
    const damaged=join(dirs.documents,'manifest.json');
    await writeFile(damaged,JSON.stringify({...manifest, files:[{path:'workspace.sqlite',size:1,sha256:'invalid'}]}));
    await writeFile(join(dirs.documents,'workspace.sqlite'),'x');
    await click('选择备份');
    await shown('备份校验失败');
    assert.equal((await command('listProjects')).length,1);
    await set({backup,confirm:false});
    await click('选择备份');
    await shown('已取消恢复');
    await switchTo('个人资料');
    await name.fill('恢复前');
    await click('保存');
    await shown('名称已保存');
    assert.equal(await name.inputValue(),'恢复前');
    await switchTo('数据管理');
    await fits('native data');
    await set({confirm:true});
    console.log('PASS isolated native deletion, project handoff, file export, snapshot contents, backup file digests and restore cancellation');
    // The real restore handler exits after preparing the rollback point. Restart explicitly in the same profile.
    const stopped=app.waitForEvent('close',{timeout:45000});
    await click('选择备份').catch(error=>{if(!page.isClosed())throw error;});
    await stopped;
    closing=true;
    const journal=JSON.parse(await readFile(join(dirs.profile,'workspace.restore.json'),'utf8'));
    assert.equal(journal.previous,join(dirs.profile,'workspace.before-restore'));
    assert((await stat(join(journal.stage,'workspace.sqlite'))).isFile());
  } catch(error) {
    if(!page.isClosed())console.error((await page.locator('dialog[open]').allInnerTexts()).map(t=>t.slice(-420)));
    throw error;
  } finally { if(!closing&&!page.isClosed())await app.close(); }
}
async function reopen() {
  const {app,page,ui,command,set}=await launch();
  const {open,switchTo,click,shown,panel,toggle,close,fits}=ui;
  try {
    assert((await stat(join(dirs.profile,'workspace.before-restore','workspace.sqlite'))).isFile());
    assert(!(await readdir(dirs.profile)).includes('workspace.restore.json'));
    assert.equal((await command('listProjects'))[0].project.name,'登山计划');
    await open('个人资料');
    assert.equal(await panel.getByLabel('显示名称').inputValue(),'青山');
    assert(await toggle('减弱动态效果').isChecked());
    for(const section of sections) {
      await switchTo(section);
      await fits('native '+section);
    }
    await shown('登山计划');
    await shown('更换保存位置');
    const [folder]=await readdir(dirs.backup);
    await set({backup:join(dirs.backup,folder),confirm:true,cancel:false});
    await click('选择备份');
    await shown('已取消恢复');
    assert.equal(await app.evaluate(()=>globalThis.settingsFixture.revealed),join(dirs.profile,'workspace.before-restore'));
    assert.equal((await command('listProjects')).length,1);
    await switchTo('提醒');
    assert(!await toggle('桌面提醒').isChecked());
    assert(!await toggle('执行异常与切换').isChecked());
    await switchTo('工具授权');
    assert(await panel.getByRole('radio',{name:/人工逐次审批/}).isChecked());
    await switchTo('本地知识库');
    await shown('已读取 1 篇笔记');
    assert(!await toggle('自动保存所有项目的新任务成果').isChecked());
    await click('断开连接');
    await shown('已断开');
    assert.match(await readFile(join(dirs.vault,'说明.md'),'utf8'),/带齐装备/);
    await close();
    assert.deepEqual(errors,[]);
    console.log('PASS QuanDeck',expected,'restored through desktop IPC, rollback retained, settings and project re-read after restart, original Markdown preserved');
  } finally {await app.close();}
}
try {
  await exercise();
  await reopen();
} finally {
  await rm(root,{recursive:true,force:true});
}
