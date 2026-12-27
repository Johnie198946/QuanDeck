// Run against the packaged app with QUANDECK_TEST_APP. The profile, projects,
// file picker, local agent, exported reports and all evidence are synthetic.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {createLocalStore} from '../desktop/app/local-store.mjs';

const {_electron} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const executablePath = process.env.QUANDECK_TEST_APP;
assert.ok(executablePath);
// Keep the disposable Mac registry on the actual home volume. Changing HOME
// can prevent the signed client from opening the OS-protected store.
const parent=process.platform==='darwin' ? join(homedir(),'Library','Caches') : tmpdir();
const root = await mkdtemp(join(await realpath(parent),'qd-native-folder-'));
const home = join(root,'home');
const [profile,base,next] = ['profile','年度工作','团队资料'].map(name=>join(home,name));
const binary = join(root,'project-folder-agent.mjs');
const output = process.env.QUANDECK_UI_OUTPUT;
const noteId=randomUUID(),requestId=randomUUID();
const errors=[];
let a,b;
const report = '半年度汇报';
const first = join(base,report);
const second = join(next,'年度总结');
try {
  await Promise.all([home,profile,base,next,join(home,'Downloads')].map(dir=>mkdir(dir,{recursive:true})));
  await copyFile(new URL('fixtures/project-folder-agent.mjs',import.meta.url),binary);
  // Seed the peer before the initial migration. Subsequent writes use the
  // same protected store and knowledge IPC as the installed client.
  const store=createLocalStore(join(profile,'workspace'));
  try {
    const agent={agentId:'codex',name:'Codex',tool:'codex',connectionId:'test-folder-connection',
      scope:'application',projectPath:home,nodePath:process.execPath,binary};
    for(const key of ['runtime.connections','quandeck.configured-agents.v1']) store.write(key,[agent]);
  } finally {store.close();}
  for(const round of [1,2,3]) {
    const app=await _electron.launch({executablePath,env:{...process.env,CODEX_HOME:home,
      QUANDECK_TEST_DATA:profile},timeout:30000});
    let page;
    try {
      assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
      console.log('Launch',round,await app.evaluate(({app})=>app.getVersion()));
      page=await app.firstWindow({timeout:25000});
      page.setDefaultTimeout(12000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.waitForURL('quandeck://app/**');
      await page.getByRole('button',{name:'设置',exact:true}).first().waitFor();
      await page.evaluate(()=>{
        window.folderErrors=[];
        window.quandeckDesktop.onStorageError(message=>window.folderErrors.push(message));
      });
      await app.evaluate(({BrowserWindow,shell})=>{
        for(const w of BrowserWindow.getAllWindows()){
          w.webContents.setBackgroundThrottling(false);
          w.setIgnoreMouseEvents(true);
          w.hide();
        }
        shell.openPath=async path=>{globalThis.openedFolder=path;return ''};
      });
      const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true}).first();
      const command=(name,...args)=>page.evaluate(([name,args])=>window.quandeckDesktop.command(name,args),[name,args]);
      const location=id=>page.evaluate(key=>window.quandeckDesktop.projectFolder('status',key),id);
      const save=()=>page.evaluate(projectId=>window.quandeckDesktop.saveProjectDocument({
        projectId,title:'项目进度',format:'html',text:'<h1>导出的进度</h1>',
      }),a);
      const ask=async number=>{
        const result=await page.evaluate(({noteId,number})=>window.quandeckDesktop.composeStudio({
          requestId:crypto.randomUUID(),noteId,revision:1,mode:'note',direct:true,question:'请生成 HTML 汇报（'+number+'）',
        }),{noteId,number});
        assert.match(result.raw,/已保存汇报/);
      };
      const settings=async()=>{
        await button('设置').click();
        await button('数据管理',page.locator('#qd-account-menu')).click();
        await page.locator('.qd-folder-path').waitFor();
      };
      const picker=path=>app.evaluate(({dialog},path)=>{
        dialog.showOpenDialog=async()=>({canceled:!path,filePaths:path?[path]:[]});
      },path);
      const snap=async name=>{if(output) await page.screenshot({path:join(output,'project-folders-'+name+'.png')});};
      // Change only the recorded device number in this disposable profile.
      // Cover both records written before the upgrade and later cold launches.
      const renumber=async legacy=>{
        if(process.platform!=='darwin')return;
        const owner=await app.evaluate(({app})=>app.getPath('home'));
        assert.ok(profile.startsWith(owner+sep));
        await app.evaluate(async ({app,safeStorage},{profile,legacy})=>{
          const fs=process.getBuiltinModule('fs').promises;
          if(app.getPath('userData')!==profile)throw Error('Wrong test profile');
          const config=process.getBuiltinModule('path').join(profile,'project-folders-v1.json');
          const bytes=await fs.readFile(config);
          if(bytes.subarray(0,4).toString()!=='QDF1')throw Error('Expected protected registry');
          const {result}=await safeStorage.decryptStringAsync(bytes.subarray(4));
          const prefix='folders-v1:';
          if(!result.startsWith(prefix))throw Error('Wrong registry format');
          const state=JSON.parse(result.slice(prefix.length));
          const shift=row=>{
            if(legacy)delete row.local;
            else if(!row.local?.born)throw Error('No stable identity');
            const [dev,ino]=row.identity.split(':');
            row.identity=String(BigInt(dev)+1n)+':'+ino;
          };
          shift(state);
          for(const entry of state.entries.filter(row=>row.root===state.root)){
            shift(entry);
            entry.parent=state.identity;
          }
          const protectedState=await safeStorage.encryptStringAsync(prefix+JSON.stringify(state));
          await fs.writeFile(config,Buffer.concat([Buffer.from('QDF1'),protectedState]));
        },{profile,legacy});
      };
      if(round===1) {
        assert.equal((await command('listProjects')).length,0);
        assert.deepEqual(await location(),{root:join(profile,'项目文件'),custom:false});
        a=(await command('createProject',{name:report})).projectId;
        assert.ok(a);
        assert.deepEqual(await readdir(join(profile,'项目文件')),[report]);
        await renumber(true);
        await button('新建').click();
        await button('新建项目',page.getByRole('dialog',{name:'新建',exact:true})).click();
        const form=page.getByRole('main',{name:'新建项目'});
        await form.getByRole('textbox',{name:'项目名称',exact:true}).fill('工作汇报');
        await button('创建项目',form).press('Enter');
        await form.waitFor({state:'hidden'});
        await page.getByText('项目已创建',{exact:true}).first().waitFor();
        await snap('created');
        assert.deepEqual(await page.evaluate(()=>window.folderErrors),[]);
        const rows=(await command('listProjects')).filter(row=>row.project.name==='工作汇报');
        assert.equal(rows.length,1);
        assert.equal((await location(rows[0].project.id)).directory,join(profile,'项目文件','工作汇报'));
        assert.equal((await location(a)).directory,join(profile,'项目文件',report));
        assert.deepEqual((await readdir(join(profile,'项目文件'))).sort(),[report,'工作汇报'].sort());
        console.log('Project creation via keyboard, original folder reuse and no storage error passed');
        await settings();
        await picker(null);
        await button('选择保存位置').click();
        await page.locator('.qd-project-folders[aria-busy=false]').waitFor();
        assert.equal((await location()).custom,false);
        await picker(await app.evaluate(({app})=>app.getPath('downloads')));
        await button('选择保存位置').press('Enter');
        await page.locator('.qd-project-folders [role=alert]').filter({hasText:'下载'}).waitFor();
        assert.equal((await location()).custom,false);
        await snap('downloads');
        await picker(base);
        await button('选择保存位置').click();
        await button('更换保存位置').waitFor();
        assert.equal((await location(a)).directory,first);
        await button('打开项目文件夹位置').click();
        await page.locator('.qd-project-folders[aria-busy=false]').waitFor();
        assert.equal(await app.evaluate(()=>globalThis.openedFolder),base);
        await snap('settings');
        b=(await command('createProject',{name:report})).projectId;
        assert.ok(b&&a!==b);
        assert.equal((await location(b)).directory,first+' (2)');
        assert.equal(await save(),join(first,'项目进度.html'));
        await renumber(false);
        console.log('Selection, cancel, Downloads refusal, open, duplicate and HTML export passed');
      } else if(round===2) {
        assert.equal((await location(a)).directory,first);
        assert.equal(await save(),join(first,'项目进度 (2).html'));
        const now=new Date().toISOString();
        const notes=[{
          id:noteId,title:'合成工作记录',body:'测试',revision:1,createdAt:now,updatedAt:now,attachments:[],history:[],expansions:[],
          studio:{kind:'note',turns:[],work:{owner:{project:a},refs:[]}},
        },{
          id:'project-analysis-'+createHash('sha256').update(a).digest('hex'),title:'项目分析',body:'项目汇报',
          revision:1,createdAt:now,updatedAt:now,attachments:[],history:[],expansions:[],
          projectAnalysisChat:[{id:randomUUID(),attempt:requestId,status:'working',question:'请生成 HTML 汇报（四）'}],
        }];
        assert.ok(await page.evaluate(async notes=>{
          const host=window.quandeckDesktop;
          const raw=await host.readKnowledge();
          const library=raw?JSON.parse(raw):{schema:1,notes:[],decisions:[]};
          library.notes=library.notes.filter(row=>!notes.some(note=>note.id===row.id)).concat(notes);
          return host.compareKnowledge(raw,JSON.stringify(library));
        },notes));
        await ask('一');
        assert.equal(await readFile(join(first,'汇报一.html'),'utf8'),'<h1>项目汇报</h1>');
        const projectReply=await page.evaluate(input=>window.quandeckDesktop.answerProjectChat(input),{projectId:a,requestId});
        assert.equal(projectReply.answer,'已保存汇报四');
        assert.equal(await readFile(join(first,'汇报四.html'),'utf8'),'<h1>项目汇报</h1>');
        const workspace=async (originProjectId,number)=>page.evaluate(({originProjectId,number})=>window.quandeckDesktop.askWorkspaceChat({
          originProjectId,requestId:crypto.randomUUID(),question:'请生成 HTML 汇报（'+number+'）',summary:'本轮测试',
          notes:[],projects:[],records:[],history:[],tools:[],date:'2026-12-21',allowLookup:false,
        }),{originProjectId,number});
        assert.equal((await workspace(a,'五')).answer,'已保存汇报五');
        assert.equal((await workspace(undefined,'六')).answer,'已保存汇报六');
        assert.equal(await readFile(join(base,'个人笔记','汇报六.html'),'utf8'),'<h1>项目汇报</h1>');
        console.log('Project chat, originating workspace and independent workspace destinations passed');
        assert.equal((await command('updateProject',a,{name:'年度总结'})).ok,true);
        assert.equal((await location(a)).directory,join(base,'年度总结'));
        await settings();
        await picker(next);
        await button('更换保存位置').press('Enter');
        await page.locator('.qd-folder-path').filter({hasText:next}).waitFor();
        await button('关闭我的设置').click();
        assert.equal((await location(a)).directory,second);
        await ask('二');
        assert.equal(await readFile(join(second,'汇报二.html'),'utf8'),'<h1>项目汇报</h1>');
        console.log('Restart, bound note agent, rename, new root and changed agent session passed');
      } else {
        await ask('三');
        assert.equal((await location(a)).directory,second);
        assert.equal(await readFile(join(first,'项目进度.html'),'utf8'),'<h1>导出的进度</h1>');
        assert.deepEqual((await readdir(first)).sort(),['汇报一.html','汇报四.html','汇报五.html','项目进度 (2).html','项目进度.html'].sort());
        assert.deepEqual((await readdir(second)).sort(),['汇报二.html','汇报三.html'].sort());
        assert.deepEqual(await readdir(join(home,'Downloads')),[]);
        console.log('Cold reopen, file retention, synthetic Downloads empty and no page errors passed');
      }
      assert.deepEqual(await page.evaluate(()=>window.folderErrors),[]);
    } catch(error) {
      if(page&&output)await page.screenshot({path:join(output,'project-folders-error.png')}).catch(()=>{});
      console.error(errors.slice(0,3));
      throw error;
    } finally {await app.close();}
    assert.deepEqual(errors,[]);
  }
} finally {await rm(root,{recursive:true,force:true,maxRetries:6});}
