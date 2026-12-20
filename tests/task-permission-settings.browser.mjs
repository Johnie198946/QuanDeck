import assert from 'node:assert/strict';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';
const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({channel:'chrome'});
try {
  const page = await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await seedNoteAgentSession(page);
  await page.goto(url);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  const permission = {id:'read',token:'ui-read-token',kind:'permission',permissionSource:'workbuddy',prompt:'读取测试行程表？',
    permissionOptions:[{id:'wb-allow',scope:'once',label:'允许本次',description:'只读取当前行程表'},{id:'wb-deny',scope:'deny',label:'拒绝本次',description:'跳过当前读取'}]};
  await page.evaluate(async request => {
    const {api, base, projectId, runs, emit} = window.inboxTest;
    const result = await api.createTaskWithAttachments('测试行程表',[],projectId);
    if (!result.ok) throw Error(result.message);
    const sent = await api.dispatchProjectTask(projectId,result.taskId,'codex');
    if (!sent.ok) throw Error(sent.message);
    const run = runs.at(-1);
    window.quandeckDesktop.listPendingPermissionRuns = async () => {
      const s = await base.getProjectSnapshot(projectId);
      const session = Object.values(s.sessions).find(s=>s.runtime?.runId===run.runId);
      const pendingPermissions = Object.values(session.runtime.requests ?? {}).filter(r=>r.kind==='permission');
      return pendingPermissions.length ? [{runId:run.runId,title:'测试行程表',projectId,taskId:result.taskId,tool:'workbuddy',pendingPermissions,events:[]}] : [];
    };
    window.quandeckDesktop.onRunEvent = () => () => {};
    window.quandeckDesktop.controlRun = async (id,action,payload) => {
      const s = await base.getProjectSnapshot(projectId);
      const session = Object.values(s.sessions).find(s=>s.runtime?.runId===id);
      window.inboxTest.replies = [...(window.inboxTest.replies || []),{id,action,payload}];
      return api.controlSession(session.id,action,payload);
    };
    emit(run,{status:'waiting_reply',request:{kind:'question',id:'platform',token:'platform-token',prompt:'选择发车站',questions:[{id:'station',question:'哪一站？',options:[{label:'京都站'}]}]}});
    emit(run,{status:'waiting_permission',request});
    await api.flushRuntime();
  },permission);
  const board = page.getByRole('region',{name:'任务管理',exact:true});
  await board.getByRole('button',{name:'展开任务管理',exact:true}).click();
  await board.getByRole('button',{name:'任务看板',exact:true}).click();
  await board.getByRole('button',{name:/查看任务 .*测试行程表/}).click();
  const drawer = page.locator('dialog.qps-task-drawer');
  const question = drawer.getByRole('region',{name:'Agent 提问'});
  await question.getByRole('radio',{name:'京都站'}).check();
  await drawer.getByRole('button',{name:'前往权限设置'}).click();
  const settings=page.getByRole('dialog',{name:'我的设置'}),approval=settings.getByRole('region',{name:'操作授权'});
  await approval.getByText(permission.prompt,{exact:true}).waitFor();
  assert(await settings.getByRole('tab',{name:'工具授权'}).getAttribute('aria-selected')==='true');
  await approval.getByRole('button',{name:'拒绝本次'}).click();
  await settings.getByText('当前没有待授权的操作。').waitFor();
  await settings.getByRole('button',{name:'关闭我的设置'}).click();
  await drawer.getByRole('button',{name:'前往权限设置'}).waitFor({state:'hidden'});
  await drawer.getByRole('heading',{name:'测试行程表',exact:true}).waitFor();
  assert(await question.getByRole('radio',{name:'京都站'}).isChecked());
  await question.getByRole('button',{name:'发送回答'}).click();
  await question.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.inboxTest.replies),[{id:'run0',action:'reply',payload:{requestId:'read',requestToken:'ui-read-token',approvalOptionId:'wb-deny'}}]);
  assert.deepEqual(errors,[]);
  console.log('PASS · home board → task drawer → focused permission settings → native one-time denial → same task updates.');
} finally { await browser.close(); }
