import assert from 'node:assert/strict';
import {homedir} from 'node:os';
import {createAgentApprovalSettings} from '../scripts/runtime/agent-approval-settings.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:homedir()+'/.codex/browser-tests/chromium'});
const context=await browser.newContext({viewport:{width:1440,height:950}});
try {
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto((process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173')+'/tests/attention-rail.preview.html');
  const rail=page.getByRole('region',{name:'需要你处理的执行'});
  await rail.getByRole('heading',{name:'需要你处理'}).waitFor();
  const compact=page.getByRole('region',{name:'任务紧凑待办'});
  await compact.getByRole('button',{name:/回复：交付到哪里/}).click();
  const question=page.getByRole('dialog',{name:/需要你的回答/});
  const back=()=>question.getByRole('button',{name:'返回'}).click();
  await back();
  const expandReply=()=>rail.getByRole('button',{name:/回复：交付到哪里/}).click();
  const expandPermission=()=>rail.getByRole('button',{name:/查看授权：读取项目资料/}).click();
  await expandReply();
  await expandPermission();
  const reopen=scope=>scope.getByRole('button',{name:'回答问题'}).click();
  const settings=page.getByRole('dialog',{name:'我的设置'}), approval=settings.getByRole('region',{name:'操作授权'});
  await reopen(rail);
  await question.getByRole('radio',{name:'南京'}).check();
  await question.getByRole('button',{name:'发送回答'}).click();
  await question.getByRole('alert').waitFor();
  assert(await question.getByRole('radio',{name:'南京'}).isChecked());
  await back();
  await reopen(compact);
  assert(!(await question.getByRole('radio',{name:'南京'}).isChecked()),'independent radio groups');
  await back();
  await rail.getByRole('button',{name:'前往权限设置'}).click();
  await approval.getByRole('button',{name:/允许本次/}).click();
  await approval.waitFor({state:'detached'});
  await settings.getByRole('button',{name:'关闭我的设置'}).click();
  await reopen(rail);
  assert(await question.getByRole('radio',{name:'南京'}).isChecked());
  await question.getByRole('button',{name:'发送回答'}).click();
  await rail.waitFor({state:'detached'});
  assert.equal(await compact.getByRole('button').count(),0);
  const calls=await page.evaluate(()=>window.railControls);
  assert.deepEqual(calls.map(x=>[x.id,x.action,x.payload.requestId,x.payload.requestToken]),[
    ['s1','reply','q','question-token'],['s2','reply','p','permission-token'],['s1','reply','q','question-token']]);
  assert.equal(calls[1].payload.approvalOptionId,'p-once');
  assert.deepEqual(calls[2].payload.answer,{answers:{city:{answers:['南京']}}});
  // Native requests include a second project; source actions are scoped to the exact run and token.
  const values=new Map([['runtime.codexApprovalMode','full']]);
  const approvals=createAgentApprovalSettings({read:key=>values.get(key),write:(key,value)=>values.set(key,value)});
  await page.exposeFunction('readApprovals',approvals.read);
  await page.exposeFunction('setApprovals',approvals.setAll);
  await page.addInitScript(()=>{
    window.nativeCalls=[];
    const request=(id, permissionSource)=>({id,token:id+'-token',kind:'permission',permissionSource,prompt:'读取 '+id,permissionOptions:[
      {id:'allow',scope:'once',label:'允许本次',description:'只允许本次读取'},
      {id:'session',scope:'session',label:'允许整个会话',description:''},
      {id:'no',scope:'deny',label:'拒绝本次',description:''}]});
    const runs=[{runId:'run-s2',projectId:'first',title:'任务甲',tool:'codex',pendingPermissions:[request('p','codex')]},
      {runId:'run-other',projectId:'other',title:'任务乙',tool:'workbuddy',pendingPermissions:[request('p','workbuddy')]}];
    window.quandeckDesktop={
      onNavigate:()=>()=>{},onRunEvent:()=>()=>{},
      listPendingPermissionRuns:async()=>structuredClone(runs.filter(run=>run.pendingPermissions.length)),
      getAgentApprovalSettings:()=>window.readApprovals(),
      setAllAgentApprovalMode:mode=>{window.nativeCalls.push({mode});return window.setApprovals(mode);},
      controlRun:async(id,action,payload)=>{
        const group=runs.find(run=>run.runId===id);
        if(!group?.pendingPermissions.some(r=>r.id===payload.requestId && r.token===payload.requestToken))throw Error('请求已过期');
        group.pendingPermissions=[];
        window.nativeCalls.push({id,action,payload});return {ok:true};
      }
    };
  });
  await page.reload();
  await expandReply();
  await back();
  await expandPermission();
  await rail.getByRole('button',{name:'前往权限设置'}).click();
  await settings.getByRole('article',{name:'任务甲'}).waitFor();
  assert.equal(await settings.getByRole('article').count(),2);
  assert.equal(await settings.getByRole('button',{name:'允许整个会话'}).count(),0);
  await settings.getByText(/尚未统一设置.*Codex.*完全放开/).waitFor();
  assert.equal(await settings.getByRole('combobox',{name:'选择授权 Agent'}).count(),0);
  assert.equal(await settings.getByRole('radio',{checked:true}).count(),0);
  await settings.getByRole('radio',{name:/完全放开/}).check();
  await settings.getByText(/已保存，从下一轮生效/).waitFor();
  assert(approvals.read().agents.every(row=>row.mode==='full'));
  assert.equal(await settings.getByRole('article').count(),2);
  assert.deepEqual(await page.evaluate(()=>window.nativeCalls),[{mode:'full'}]);
  await settings.getByRole('article',{name:'任务乙'}).getByRole('button',{name:'拒绝本次'}).click();
  await settings.getByRole('article',{name:'任务乙'}).waitFor({state:'detached'});
  await settings.getByRole('article',{name:'任务甲'}).getByRole('button',{name:/允许本次/}).click();
  await settings.getByText('当前没有待授权的操作。').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.nativeCalls), [
    {mode:'full'},
    {id:'run-other',action:'reply',payload:{requestId:'p',requestToken:'p-token',approvalOptionId:'no'}},
    {id:'run-s2',action:'reply',payload:{requestId:'p',requestToken:'p-token',approvalOptionId:'allow'}}
  ]);
  await settings.getByRole('button',{name:'关闭我的设置'}).click();
  await reopen(rail);
  assert.equal(await question.getByRole('button',{name:'发送回答'}).count(),1);
  assert.deepEqual(errors,[]);
  console.log('PASS · cross-project allow/deny, global settings do not decide pending requests, structured answer, selection retained across settings, and cleared pending list.');
} finally { try { await context.close(); } finally { await browser.close(); } }
