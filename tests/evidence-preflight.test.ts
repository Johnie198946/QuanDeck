import assert from 'node:assert/strict';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { SampleWorkdeckDataSource } from '../src/data/repository';
import { hashText, applyCollaboration, type CollaborationActor, type CollaborationCommandType } from '../src/data/collaboration';
import { assessCriterionEvidence, criterionEvidenceRequirements, verifyCriterionEvidence } from '../src/data/evidencePreflight';
import { boundClientInstallRequired, clientInstallRequired } from '../src/data/clientInstallEvidence';
import type { VerifiedDeliveryFile } from '../src/data/deliveryContract';

const snapshot = createEmptySnapshot({id:'isolated', name:'Evidence tests'});
let serial = 0;
function call(type: CollaborationCommandType, payload: Record<string,unknown>, key?: string, actor: CollaborationActor = {kind:'human'}) {
  return applyCollaboration(snapshot, {type, taskId:key, payload, projectId:snapshot.project.id,
    idempotencyKey:`evidence-test-${++serial}`, expectedVersion:key ? snapshot.collaboration?.tasks[key]?.version : undefined}, actor);
}
const spec = {goal:'修复设置页面',criteria:['提交修改前和修改后截图', '修复弹窗图片不显示', '复核字段约束']};
const roles = (goal: string, criteria = [goal]) => criterionEvidenceRequirements({goal,criteria}).map(r => r.roles);
assert.deepEqual(criterionEvidenceRequirements(spec).map(r => r.roles), [['before','after'],['result'],[]]);
assert.deepEqual(roles('对照设计稿还原页面'), [['result']]);
assert.deepEqual(roles('调整界面并提交改动前后对照',['修复设置页的按钮','修复弹窗图片']), [['before','after'],['result']]);
assert.deepEqual(roles('对比两种定价方案'), [[]]);
assert.deepEqual(roles('仅交付设置页面的线框原型，无需实现'), [[]]);
assert.deepEqual(roles('验收的成果没有对比，照片也不显示，需要重新设计'), [['before','after']]);
assert.deepEqual(roles('请求提供实际运行截图',['按原文要求核对结果']), [['result']]);
assert.deepEqual(roles('修改日志存储格式',['![输入截图](attachment:abc)','按任务目标逐项核对']), [[],[]]);
const created = call('create_task',{...spec,title:'设置页面',owner:'agent'}); assert.ok(created.ok,created.message);
const key = created.resourceId!;
const claim = call('claim',{executor:'codex',runId:'execution'},key,{kind:'service'}); assert.ok(claim.ok,claim.message);
const runtime: CollaborationActor = {kind:'runtime',runId:'execution',claimEpoch:claim.context!.claimEpoch};
const raw = [
  {criterionIndex:0,role:'before',path:'before.png',observation:'原先两列重叠'},
  {criterionIndex:0,role:'after',path:'after.png',observation:'两列间距正常'},
  {criterionIndex:1,role:'result',path:'dialog.png',observation:'弹窗完整显示商品照片'},
];
const files: VerifiedDeliveryFile[] = raw.map((r,i)=>({path:r.path,attachmentId:`stored-${i}`,name:r.path,
  bytes:('stored-'+i).length,sha256:hashText('stored-'+i),mimeType:'image/png',verifiedAt:new Date().toISOString(),imageSize:{width:900,height:600}}));
const base = {title:'交付',body:'界面调整及验证完成'};
assert.equal(call('submit',base,key,runtime).code,'EVIDENCE_REQUIRED');
assert.equal(call('submit',{...base,criterionEvidence:raw},key,runtime).code,'EVIDENCE_REQUIRED');
assert.equal(call('submit',{...base,criterionEvidence:raw,criterionVisualReview:{criterionIndexes:[0,1]}},key,runtime).code,'SCHEMA_INVALID');
assert.throws(()=>verifyCriterionEvidence(spec,raw,files.map(f=>({...f,sha256:files[0].sha256}))),/重复/);
assert.throws(()=>verifyCriterionEvidence(spec,raw,files.map(f=>({...f,imageSize:undefined}))),/解码/);
assert.throws(()=>verifyCriterionEvidence(spec,raw.map(r=>({...r,sha256:'fake'})),files),/须包含/);
assert.throws(()=>verifyCriterionEvidence(spec,raw.filter(r=>r.role!=='before'),files),/改动前实图/);
assert.deepEqual(verifyCriterionEvidence({goal:'核对说明',criteria:['列出结论']},undefined),[]);
const sameAfter = raw.map((r,i)=>i===2 ? {...r,path:raw[1].path} : r);
assert.equal(verifyCriterionEvidence(spec,sameAfter,files).length,3);
assert.throws(()=>verifyCriterionEvidence(spec,sameAfter.map((r,i)=>i===2?{...r,observation:raw[1].observation+'。'}:r),files),/具体变化/);
const payload = {...base,criterionEvidence:raw};
assert.equal(call('submit',payload,key,{...runtime,verifiedDeliveryFiles:files}).code,'DELIVERY_REVIEW_UNAVAILABLE');
const reviewer = {sourceSessionId:'readonly-vision',checkedAt:new Date().toISOString(),criterionIndexes:[0,1]};
assert.equal(call('submit',payload,key,{...runtime,verifiedDeliveryFiles:files,criterionVisualReview:{...reviewer,criterionIndexes:[0]}}).code,'EVIDENCE_REQUIRED');
assert.equal(snapshot.collaboration!.artifacts.length,0);
assert.equal(call('submit',{...base,criterionEvidence:sameAfter},key,{...runtime,verifiedDeliveryFiles:files,criterionVisualReview:reviewer}).code,'EVIDENCE_REQUIRED');
assert.equal(call('submit',payload,key,{...runtime,verifiedDeliveryFiles:files,criterionVisualReview:{...reviewer,sourceSessionId:runtime.runId!}}).code,'EVIDENCE_REQUIRED');
const candidate = call('submit',{...base,criterionEvidence:sameAfter},key,{...runtime,verifiedDeliveryFiles:files,
  criterionVisualReview:{...reviewer,sourceSessionIds:['vision-first','vision-second']}});
assert.ok(candidate.ok,candidate.message);
const artifact = snapshot.collaboration!.artifacts[0];
assert.equal(artifact.attachments?.length,2);
assert.equal(artifact.attachments?.[0].id,files[0].attachmentId);
assert.equal(assessCriterionEvidence(snapshot,artifact).ready,true);
const foreignProject = structuredClone(snapshot); foreignProject.project.id='foreign';
assert.equal(assessCriterionEvidence(foreignProject,artifact).ready,false);
const foreignAttachment = structuredClone(snapshot); foreignAttachment.outputs![artifact.outputId!].taskId='other';
assert.equal(assessCriterionEvidence(foreignAttachment,artifact).ready,false);
const missingVisual = structuredClone(artifact); delete missingVisual.criterionVisualReview;
assert.equal(assessCriterionEvidence(snapshot,missingVisual).ready,false);
const tampered = structuredClone(artifact); tampered.criterionEvidence![0].observation += '伪造结论';
assert.equal(assessCriterionEvidence(snapshot,tampered).ready,false);
const ordinary = {title:'术语说明',goal:'解释规则',criteria:['列出规则'],owner:'agent'};
const textTask = call('create_task',ordinary).resourceId!;
assert.equal(call('submit',base,textTask).ok,true);
const registered = snapshot.collaboration!.artifacts.find(a=>a.id===artifact.id)!;
const original = registered.criterionEvidence;
delete registered.criterionEvidence;  // old in-review result with only prose and attached files
const review = {submissionId:candidate.resourceId,verdict:'accepted',note:'核对',checks:[true,true,true]};
assert.equal(call('review',review,key).code,'EVIDENCE_REQUIRED');
registered.criterionEvidence = original;
assert.equal(call('review',review,key).code,'EVIDENCE_REQUIRED','a direct review command cannot bypass native blob readback');
const acceptanceSnapshot = structuredClone(snapshot);
assert.equal(call('review',review,key,{kind:'human',readableEvidence:files.map(f=>({attachmentId:f.attachmentId,sha256:f.sha256}))}).ok,true);
const historical = structuredClone(snapshot);
const oldVersion = historical.collaboration!.artifacts.find(row=>row.id===artifact.id)!;
delete oldVersion.criterionReviewHash; delete oldVersion.criterionVisualReview; delete oldVersion.criterionEvidence;
assert.equal(assessCriterionEvidence(historical,oldVersion).applicable,false,'a previous human acceptance retains its verdict');
const installRequested = (goal: string) => clientInstallRequired({goal,criteria:[goal]});
assert.equal(installRequested('改完后，更新本客户端，这一条作为项目要求'),true);
assert.equal(installRequested('帮我直接更新我本地的端，同步提交本地记录'),true);
assert.equal(installRequested('只交付设计稿，不用更新本机客户端'),false);
assert.equal(installRequested('如何更新本机客户端？请解释操作步骤'),false);
assert.equal(installRequested('更新同事的客户端'),false);
assert.equal(installRequested('请帮我更新同事的客户端'),false);
assert.equal(installRequested('独立核对候选 23 的证据：更新本机 QuanDeck 客户端。只提供复核意见，不能替用户验收。'),false);
assert.equal(boundClientInstallRequired(snapshot,{key:'other',goal:'更新本客户端',criteria:[]}),false,'generic local client in a foreign product is out of scope');
assert.equal(clientInstallRequired({...ordinary,reworkReview:{note:'请更新本机的 QuanDeck 客户端'}}),true);
assert.equal(clientInstallRequired({goal:'更新本客户端',criteria:['更新本客户端'],reworkReview:{note:'不用更新本客户端，我只要说明'}}),false);
const installSpec = {title:'本机升级',goal:'升级本机 QuanDeck 客户端',criteria:['更新本机客户端'],owner:'agent'};
const installTask = call('create_task',installSpec).resourceId!;
const installer = call('claim',{executor:'codex',runId:'install'},installTask,{kind:'service'});
const installerActor: CollaborationActor={kind:'runtime',runId:'install',claimEpoch:installer.context!.claimEpoch};
assert.equal(call('submit',base,installTask,installerActor).code,'CLIENT_INSTALL_REQUIRED');
const installed = {target:'QuanDeck' as const,installedVersion:'1.2.3',buildHash:'a'.repeat(64),installedHash:'b'.repeat(64),
  beforeHash:'a'.repeat(64),checkedAt:new Date().toISOString()};
assert.equal(call('submit',base,installTask,{...installerActor,clientInstallReceipt:installed}).code,'CLIENT_INSTALL_REQUIRED');
installed.installedHash = installed.buildHash;
const verifiedInstall = call('submit',base,installTask,{...installerActor,clientInstallReceipt:installed});
assert.ok(verifiedInstall.ok,verifiedInstall.message);
const installedArtifact = snapshot.collaboration!.artifacts.find(row=>row.key===installTask)!;
assert.equal(assessCriterionEvidence(snapshot,installedArtifact).rows[0].requiresInstall,true);
assert.equal(assessCriterionEvidence(snapshot,installedArtifact).ready,true);
delete installedArtifact.clientInstallReceipt;
assert.equal(call('review',{submissionId:verifiedInstall.resourceId,verdict:'accepted',note:'installed',checks:[true]},installTask).code,'EVIDENCE_REQUIRED');
async function testReadbacks() {
  const reviewCmd = {type:'review' as const,taskId:key,projectId:snapshot.project.id,payload:review,
    expectedVersion:acceptanceSnapshot.collaboration!.tasks[key].version,idempotencyKey:'read-acceptance'};
  let mode = 'missing', calls = 0;
  const api = new SampleWorkdeckDataSource({snapshot:acceptanceSnapshot,onPersist:()=>{},readEvidenceAttachment:async(_project,id)=>{
    calls++;
    if (mode === 'missing') throw Error('file unavailable');
    return new TextEncoder().encode(mode === 'changed' ? 'wrong---' : id);
  }});
  assert.equal((await api.collaborate(reviewCmd)).code,'EVIDENCE_REQUIRED');
  assert.match(api.peek().collaboration!.submissions.find(s=>s.id===review.submissionId)!.acceptanceEvidenceError!,/无法打开/);
  mode='changed'; assert.equal((await api.collaborate(reviewCmd)).code,'EVIDENCE_REQUIRED');
  assert.match(api.peek().collaboration!.submissions.find(s=>s.id===review.submissionId)!.acceptanceEvidenceError!,/内容已变化/);
  mode='ok'; calls=0;
  const ok = await api.collaborate(reviewCmd); assert.ok(ok.ok,ok.message); assert.equal(calls,2,'shared image is read once');
  mode='missing'; assert.ok((await api.collaborate(reviewCmd)).replayed); assert.equal(calls,2,'replay preserves the historical decision');
}
testReadbacks().catch(e=>{console.error(e);process.exitCode=1;});
console.log('Per-criterion evidence, decoded image identity, immutable visual review, legacy candidates and direct acceptance gates passed.');
