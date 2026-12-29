import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, cp, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createClientInstallEvidence } from './app/client-install-evidence.mjs';
import { createCriterionVisualReviewer } from './app/criterion-visual-review.mjs';
import { previewTaskAttachment } from './app/attachment-preview.mjs';

test('installed proof is bound to the task build; same version and copied links cannot mask a different renderer', async t => {
  const root = await mkdtemp(path.join(tmpdir(),'qd-acceptance-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const installed = path.join(root,'installed'), projectPath = path.join(root,'workspace');
  const build = path.join(projectPath,'.quandeck','client-build');
  const paths = ['dist/index.html','runtime/driver.mjs','preload.cjs','main.mjs','workdeck-core.mjs','package.json'];
  for (const file of paths) {
    await mkdir(path.dirname(path.join(installed,file)),{recursive:true});
    await writeFile(path.join(installed,file),file === 'package.json' ? JSON.stringify({productName:'QuanDeck',name:'quandeck',version:'1'}) : file);
  }
  await mkdir(path.dirname(build),{recursive:true}); await cp(installed,build,{recursive:true});
  const store = new Map();
  const run = {runId:'r',projectId:'p',taskId:'t',projectPath};
  const api = createClientInstallEvidence({installedPath:installed,readRun:()=>run,store:{read:key=>store.get(key),write:(k,v)=>store.set(k,v)}});
  await api.captureClientBaseline('p','t');
  const same = await api.verifyClientInstall(run);
  assert.equal(same.installedHash,same.buildHash); assert.equal(same.installedHash,same.beforeHash);
  await writeFile(path.join(build,'dist/index.html'),'new build');
  await assert.rejects(api.verifyClientInstall(run),{code:'CLIENT_INSTALL_REQUIRED'});
  await writeFile(path.join(installed,'dist/index.html'),'new build');
  await api.captureClientBaseline('p','t');
  const changed = await api.verifyClientInstall(run); assert.notEqual(changed.installedHash,changed.beforeHash); assert.equal(changed.beforeHash,same.beforeHash);
  await rm(path.join(build,'main.mjs')); await link(path.join(installed,'main.mjs'),path.join(build,'main.mjs'));
  await assert.rejects(api.verifyClientInstall(run),/硬链接/);
  await assert.rejects(api.verifyClientInstall({...run,taskId:'other'}),{code:'DELIVERY_REVIEW_UNAVAILABLE'});
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z18kAAAAASUVORK5CYII=','base64');
const sha256 = createHash('sha256').update(png).digest('hex');
test('semantic review sees pinned reference and result bytes; a mismatched, missing or untrusted independent verdict cannot pass', async () => {
  const file = {path:'a.png',attachmentId:'a',bytes:png.length,sha256,mimeType:'image/png'};
  const input = {projectId:'p',taskId:'t',runId:'run',criteria:['按原图还原按钮'],files:[file],evidence:[{criterionIndex:0,path:'a.png',role:'after',observation:'完成'}]};
  const run = {projectId:'p',taskId:'t',connectionId:'c',tool:'codex',sessionId:'producer',dispatchId:'d'};
  const project = {tasks:{t:{attachments:[{id:'original',type:'image/png',size:png.length}]}},sessions:{s:{taskId:'t',runtime:{runId:'run',dispatchId:'d',preparedInputs:[{id:'original',sha256}]}}}};
  let verdict = 'visible', isolated=true, source='independent';
  const review = createCriterionVisualReviewer({readRun:()=>run, readProject:()=>project,readAttachment:()=>png,
    compactImage:({bytes,mime})=>'data:'+mime+';base64,'+bytes.toString('base64'),
    assist:async request=>{
      assert.equal(request.images.length,2);assert.match(request.prompt,/"originalReferenceImages":\[2\]/);
      return {...request,contextPolicy:isolated?'new-isolated-session':'unknown',toolPolicy:'read-only-isolated',sourceSessionId:source,output:{checks:[{criterionIndex:0,images:[1],observation:'图中显示按钮。',verdict}]}};
    }});
  assert.deepEqual((await review(input)).criterionIndexes,[0]);
  verdict='insufficient';await assert.rejects(review(input),{code:'DELIVERY_PREFLIGHT_MISMATCH'});
  isolated=false;await assert.rejects(review(input),{code:'DELIVERY_REVIEW_UNAVAILABLE'});
  isolated=true;source='producer';await assert.rejects(review(input),{code:'DELIVERY_REVIEW_UNAVAILABLE'});
  project.sessions={}; await assert.rejects(review(input),/原始参考图/);
});

test('a transient review failure retries only the failed read-only check on its frozen images, once while owned', async () => {
  const run = {projectId:'p',taskId:'t',connectionId:'c',tool:'codex',sessionId:'producer',dispatchId:'d',acceptance:'acknowledged',status:'waiting_reply',sequence:8};
  const task = {activeRunId:'claim',specRevision:1,claimEpoch:1,status:'running'};
  const project = {project:{id:'p'},tasks:{t:{}},sessions:{s:{taskId:'t',source:{sessionId:'producer'},
    runtime:{runId:'run',dispatchId:'d',collaboration:{runId:'claim',claimEpoch:1,specRevision:1}}}},collaboration:{tasks:{t:task}}};
  const file={path:'screen.png',attachmentId:'image',bytes:png.length,sha256,mimeType:'image/png'};
  const input={projectId:'p',taskId:'t',runId:'run',criteria:['左侧','右侧'],files:[file],
    evidence:[0,1].map(i=>({criterionIndex:i,path:'screen.png',role:'result',observation:'实际图'}))};
  let mode='network', reads=0;
  const calls=[];
  const review=createCriterionVisualReviewer({readRun:()=>({...run}),readProject:()=>project,readAttachment:()=>{reads++;return png;},
    compactImage:({bytes})=>'data:image/png;base64,'+bytes.toString('base64'),
    assist:async req=>{
      const {criterionIndex}=JSON.parse(req.prompt.split('\n').at(-1)); calls.push({index:criterionIndex,req});
      if (criterionIndex===1 && (calls.length===2 || mode==='persistent')) {
        if (mode==='stopped') run.status='paused';
        if (mode==='auth') throw Object.assign(Error('登录失效'),{code:'SYSTEM_PROVIDER_FAILED',incident:'login'});
        throw Object.assign(Error('暂时断线'),{code:'SYSTEM_PROVIDER_FAILED',incident:'network'});
      }
      return {...req,sourceSessionId:'independent',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',
        output:{checks:[{criterionIndex,images:[1],observation:'画面已展开',verdict:'visible'}]}};
    }});
  assert.deepEqual((await review(input)).criterionIndexes,[0,1]); assert.deepEqual(calls.map(c=>c.index),[0,1,1]);
  assert.equal(reads,1); assert.equal(calls[1].req.images,calls[2].req.images); assert.equal(calls[1].req.prompt,calls[2].req.prompt);
  assert.notEqual(calls[1].req.requestId,calls[2].req.requestId);
  for (mode of ['persistent','auth','stopped']) {
    run.status='waiting_reply'; calls.length=0;
    await assert.rejects(review(input),{code:'DELIVERY_REVIEW_UNAVAILABLE'});
    assert.equal(calls.length,mode==='persistent'?3:2,mode);
  }
});

test('input image preview accepts the owning task and denies a file in its sibling', async () => {
  const data={project:{id:'p'},tasks:{own:{attachments:[{id:'image',name:'a.png',size:png.length,sha256}]},other:{}}};
  const host = {snapshot:()=>data,attachment:()=>png};
  assert.equal((await previewTaskAttachment(host,'p','own','image')).kind,'image');
  await assert.rejects(previewTaskAttachment(host,'p','other','image'),/未登记/);
  await assert.rejects(previewTaskAttachment(host,'different','own','image'),/找不到/);
});

test('visual verification keeps the original criterion index and only the matching saved card at dispatch',async()=>{
  const criteria=['展示要求','交互要求'];
  const run={projectId:'p',taskId:'t',workItemId:'child',connectionId:'c',tool:'codex',sessionId:'producer',dispatchId:'d'};
  const card={original:criteria[0],title:'展台',summary:'设备',detail:'按六台设备分区',tags:['名单'],version:2};
  const pinned={id:'ctx',key:'t::child',runId:'claim',specRevision:1,criteria:[...criteria],taskRequirements:{plan:'核对六台设备',deliverable:'屏幕示意图',
    criterionNotes:[{original:criteria[1],detail:'另一条说明'},card]}};
  const review=createCriterionVisualReviewer({
    readRun:()=>run, readSavedDeliverable:()=>assert.fail('newer cards must not override the submitted version'),
    readProject:()=>({tasks:{t:{}},sessions:{s:{taskId:'t',runtime:{runId:'run',dispatchId:'d',collaboration:{contextPackageId:'ctx',runId:'claim',specRevision:1}}}},
      collaboration:{contextPackages:[pinned]}}),
    readAttachment:()=>png,compactImage:({bytes})=>'data:image/png;base64,'+bytes.toString('base64'),
    assist:async request=>{
      const payload=JSON.parse(request.prompt.split('\n').at(-1));
      assert.equal(payload.criterionIndex,0);
      assert.equal(payload.requirement,criteria[0]);
      assert.deepEqual(payload.criterionNote,card);
      assert.equal(payload.acceptancePlan,'核对六台设备');
      assert.equal(payload.savedDeliverable,'屏幕示意图');
      assert(!request.prompt.includes('另一条说明'));
      return {...request,contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',sourceSessionId:'independent',
        output:{checks:[{criterionIndex:0,images:[1],observation:'画面显示六处编号。',verdict:'visible'}]}};
    },
  });
  const input={projectId:'p',taskId:'t',workItemId:'child',runId:'run',criteria,
    files:[{path:'result.png',attachmentId:'image',bytes:png.length,sha256,mimeType:'image/png'}],
    evidence:[{criterionIndex:0,path:'result.png',role:'result',observation:'展示配置截图'}]};
  assert.deepEqual((await review(input)).criterionIndexes,[0]);
  card.detail='按原图核对设备。';
  await assert.rejects(review(input),/需要对照已绑定的原始参考图/);
  card.detail='按六台设备分区';
  pinned.runId='old-claim';
  await assert.rejects(review(input),/验收要求与本次派发不一致/);
  pinned.runId='claim';
  pinned.key='t';
  await assert.rejects(review(input),/验收要求与本次派发不一致/);
  pinned.key='t::child';
  pinned.criteria[0]='另一个版本';
  await assert.rejects(review(input),/验收要求与本次派发不一致/);
});

test('a saved HTML prototype brief grounds generic visual criteria while requiring the real HTML file', async () => {
  const scope = '可操作的 HTML 原型＋逐项核对记录。产品开发在用户确认原型后开始。';
  const criteria = ['按任务目标逐项核对，保留原文中的限制。'];
  const reference = {path:'result.png',attachmentId:'image',bytes:png.length,sha256,mimeType:'image/png'};
  const run = {projectId:'p',taskId:'t',connectionId:'c',tool:'codex',sessionId:'producer',dispatchId:'d'};
  const review = createCriterionVisualReviewer({
    readRun:()=>run,
    readProject:()=>({tasks:{t:{}},sessions:{s:{taskId:'t',runtime:{runId:'run',dispatchId:'d',collaboration:{contextPackageId:'ctx'}}}},
      collaboration:{contextPackages:[{id:'ctx',goal:'设计四个工作汇报模块。'}]}}),
    readSavedDeliverable:(_project,taskId)=>{assert.equal(taskId,'t');return scope;},
    readAttachment:()=>png,compactImage:({bytes})=>'data:image/png;base64,'+bytes.toString('base64'),
    assist:async request=>{
      const payload = JSON.parse(request.prompt.split('\n').at(-1));
      assert.equal(payload.requirement,criteria[0]);
      assert.equal(payload.savedDeliverable,scope);
      assert.equal(payload.taskGoal,'设计四个工作汇报模块。');
      assert.ok(payload.submittedFiles.includes('preview.html'));
      assert.match(request.prompt,/后续开发/);
      return {...request,contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',sourceSessionId:'independent',
        output:{checks:[{criterionIndex:0,images:[1],observation:'截图显示原型中的区域。',verdict:'visible'}]}};
    },
  });
  const input = {projectId:'p',taskId:'t',runId:'run',criteria,files:[reference],
    evidence:[{criterionIndex:0,path:'result.png',role:'result',observation:'原型的实际界面'}]};
  await assert.rejects(review(input), /HTML 原件/);
  assert.deepEqual((await review({...input,files:[reference,{path:'preview.html'},{path:'核对记录.md',prototypeFile:true,attachmentId:'checklist',bytes:png.length,sha256}]})).criterionIndexes,[0]);
});
