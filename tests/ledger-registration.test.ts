import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {applyCollaboration,buildContextPackage,dispatchProjectMemory,ensureCollaboration,exportCollaboration,deriveBlackboard,
  type CollaborationCommand,type CollaborationActor} from '../src/data/collaboration';
import {recordProjectEdit,sealProjectCreation,projectOrigins} from '../src/data/projectOrigins';
import {fieldBasis,labelledInputs,readFieldDraft,workingFields} from '../src/data/ledgerFields';
import {validateTaskAttachments} from '../src/data/taskAttachments';
import {inputStamp} from '../src/data/ledgerInputs';
import {taskOutputMap} from '../src/data/ledgerMappings';
import {projectLedgerTable,renderLedgerTable} from '../src/data/projectLedgerTable';
import {buildProjectRelayMemory,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {noteDefaultDelivery} from '../src/data/noteRequirement';
import {homeBoardCards} from '../src/data/projections/homeBoardData';
import {noteQueryOutcome} from '../src/data/relayReply';

const projectId='p-local',title='核实供应商报价',at='2035-01-01T00:00:00.000Z',later='2035-01-02T00:00:00.000Z';
const file={id:'input-photo',type:'image/png',size:101,name:'现场图.png'};
const withDigest={...file,sha256:'1'.repeat(64)};
assert.deepEqual(validateTaskAttachments([withDigest]),[withDigest]);
assert.deepEqual(validateTaskAttachments([file]),[file]);
assert.throws(()=>validateTaskAttachments([{...file,sha256:'bad'}]));
const quote='价格依据\n![现场图](attachment:picture)';
const s=createEmptySnapshot({id:projectId,name:'预算评审',ownerName:'负责人',createdAt:at,
  description:'目标：明确预算范围',goalSource:'human',attachments:[file]});
s.project.creationRecord=sealProjectCreation(s.project,{requestId:'setup',tasks:[],
  origin:{noteId:'n',title:'年初评审',text:quote,line:2,offset:23},background:'现状：成本不明\n\n范围：采购',
  backgroundParts:{context:'现状：成本不明',supplement:'范围：采购'}});
ensureCollaboration(s);
const register=()=>projectLedgerTable(buildProjectRelayMemory(s,projectId));
assert.equal(register().rows.length,0);
assert.deepEqual(register().projectInputs.initialPaths,['attachments/p-local/input-photo']);
assert.equal(register().projectInputs.origin.supplement,'范围：采购');
assert(!register().files.some(f=>'bytes' in f));
assert.equal(register().projectInputs.extracts.find(r=>r.field==='outcome')?.value,'明确预算范围');
assert.throws(()=>sealProjectCreation(s.project,{requestId:'test',tasks:[],background:'text',backgroundParts:{context:'no',supplement:''}}));
const before=structuredClone(s.project);
s.project.ownerName='新负责人';
recordProjectEdit(before,s.project);
assert.equal(register().projectInputs.editions[0].owner,'负责人');
assert.equal(register().projectInputs.current.owner,'新负责人');
assert.equal(register().projectInputs.revision,1);
let call=0;
function exec(type:CollaborationCommand['type'],payload:Record<string,unknown>,taskId?:string,actor:CollaborationActor={kind:'human'}){
  return applyCollaboration(s,{type,payload,projectId,taskId,idempotencyKey:'unit'+ ++call,
    ...(taskId && {expectedVersion:s.collaboration!.tasks[taskId].version})},actor);
}
function save(type:CollaborationCommand['type'],payload:Record<string,unknown>,taskId?:string){
  const r=exec(type,payload,taskId);assert.ok(r.ok,r.message);return r.resourceId!;
}
const first=save('create_task',{title,goal:title,owner:'agent',criteria:[title]});
const other=save('create_task',{title:'演示',goal:'其他目标',owner:'me',criteria:['按设计完成']});
assert.equal(register().rows.find(r=>r.key===first)?.originRevision,1);
const manualRow=register().rows.find(r=>r.key===other)!;
assert.equal(manualRow.inputs.length,0);
assert.equal(manualRow.firstRequirement?.goal,'其他目标');
assert.equal(manualRow.requirement.goal,'其他目标');
assert.deepEqual(manualRow.coverage.find(source=>source.type==='requirement')?.availableTo,[]);
assert.ok(renderLedgerTable(register()).includes('其他目标'));
const noteSource={noteId:'n',lineIndex:2,selection:{quote,before:'SURROUNDING_PRIVATE',after:'DO_NOT_COPY',offset:23}};
const task=s.tasks[first];
task.inputs=[{id:'a',at,text:'预算：100\n目标：核实\n目标：比较',noteSource,attachments:[file]},
  {id:'b',at:later,text:'变更原因：税率更新\n影响范围：年度采购'}];
task.sessionIds=['public'];
task.brief={background:'',plan:'',criteria:[],deliverable:noteDefaultDelivery};
s.tasks[other].inputs=[{id:'a',at,text:'OTHER_SCOPE',attachments:[{...file,id:'other-only',name:'UNRELATED_FILE'}]}];
s.collaboration!.specs.find(row=>row.key===first)!.reason='note-requirement';
assert.equal(register().projectInputs.origin.relatedInput?.inputId,'a');
assert.equal(register().rows.find(t=>t.key===first)?.paths[0],'attachments/p-local/input-photo');
assert(!register().rows.find(t=>t.key===first)?.fileIds.includes('other-only'));
assert.equal(register().rows.find(t=>t.key===first)?.extracts.filter(f=>f.field==='outcome').length,2);
assert.equal(labelledInputs([{id:'i',text:'~~~\n背景：示例\n~~~\n网上说预算很多'}]).length,0);
assert.throws(()=>readFieldDraft({values:{bogus:'test'},metrics:[]}));
assert.throws(()=>readFieldDraft({values:{},metrics:[{name:'测试'}]}));
assert.throws(()=>readFieldDraft({values:{},metrics:[{name:'时间',target:'1'},{name:'时间',target:'2'}]}));
const fields={values:{audience:'采购团队'},metrics:[{name:'成本',baseline:'120',unit:'万元',target:'100'}],
  basis:fieldBasis(s),expectedRevision:0};
assert.equal(exec('save_ledger_fields',fields,undefined,{kind:'service',name:'Agent'}).code,'FORBIDDEN');
save('save_ledger_fields',fields);
assert.equal(exec('save_ledger_fields',fields).code,'VERSION_CONFLICT');
const firstVersion={inputId:'a',values:{budget:'100'},metrics:[],basis:fieldBasis(s,first,'a'),expectedRevision:0};
save('save_ledger_fields',firstVersion,first);
save('save_ledger_fields',{inputId:'b',basis:fieldBasis(s,first,'b'),values:{reason:'税率更新'},metrics:[],expectedRevision:0},first);
assert(!exec('save_ledger_fields',{...firstVersion,inputId:'missing'},first).ok);
assert.equal(workingFields(s).length,3);
const pack=buildContextPackage(s,first);
const prompt=dispatchProjectMemory(s,pack);
assert.doesNotMatch(prompt,/OTHER_SCOPE|UNRELATED_FILE|DO_NOT_COPY|SURROUNDING_PRIVATE/);
assert.match(prompt,/采购团队/);
assert.equal(pack.projectInputPin?.fieldIds.length,3);
assert.deepEqual(pack.projectInputPin?.inputIds,['a','b']);
assert.equal(pack.projectInputPin?.revision,1);
assert.equal(projectDispatchRecords(s,other).ledger.dimensions.length,1);
assert.equal(projectDispatchRecords(s,first).ledger.dimensions.length,3);
const after='2035-01-03T00:00:00Z';
const session=s.sessions.public={id:'public',taskId:first,agentId:'codex',origin:'dispatch',title,status:'waiting_reply',
  dispatchPhase:'acknowledged',startedAt:at,lastActivity:after,step:null,tokens:null,subAgents:[],
  runtime:{runId:'external',dispatchId:'dispatch',purpose:'execution',projectId,taskId:first,relay:true,
    context:{taskTitle:title,prompt:'PRIVATE_PROMPT',capturedAt:at},sequence:1,eventIds:[],
    connection:{tool:'codex',connectionId:'test',projectPath:''},taskInputIds:['a','b'],finalReplyId:'two',publicReplyIds:['one']},
  rounds:[{id:'private',at,reply:'PRIVATE_ROUND'},{id:'one',at,reply:'第一次答复'},{id:'two',at:after,reply:'公开的合计金额'}]};
const all=()=>taskOutputMap(s,first);
assert.equal(all().length,2);
const early=all().find(o=>o.roundId==='one')!;
assert.deepEqual(early.sent,['a']);
assert.equal(early.used.length,0);
assert.equal(deriveBlackboard(s).review.some(t=>t.key===first),true);
save('confirm_relay_reply',{sessionId:session.id,runId:session.runtime.runId,roundId:'two'},first);
assert.equal(homeBoardCards([s],[],new Map(),Date.now()).find(t=>t.taskId===first)?.state,'done');
assert(deriveBlackboard(s).completed.some(r=>r.key===first));
assert(!deriveBlackboard(s).ready.some(r=>r.key===first));
assert.equal(noteQueryOutcome(JSON.parse(JSON.stringify(s)),first)?.confirmed,true);
assert.equal(register().rows.find(r=>r.key===first)?.accepted,false);
const output=all().find(o=>o.roundId==='two')!;
assert.deepEqual(output.sent,['a','b']);
const link={outputId:early.id,hash:early.hash,expectedRevision:0,reason:'对照原始报价',locator:'表 1',
  inputs:[{id:'a',hash:inputStamp(s.tasks[first].inputs![0])}]};
assert(!exec('verify_ledger_use',link,other).ok);
assert(!exec('verify_ledger_use',{...link,sources:['file:other-only']},first).ok);
assert(!exec('verify_ledger_use',{...link,inputs:[{id:'b',hash:inputStamp(s.tasks[first].inputs![1])}]},first).ok);
assert(!exec('verify_ledger_use',{...link,hash:'old'},first).ok);
assert.equal(exec('verify_ledger_use',link,first,{kind:'service',name:'Agent'}).code,'FORBIDDEN');
assert(!exec('verify_ledger_use',{...link,inputs:[...link.inputs,...link.inputs]},first).ok);
save('verify_ledger_use',link,first);
assert(!exec('verify_ledger_use',link,first).ok);
assert.deepEqual(register().rows.find(r=>r.key===first)?.inputs[0].usedBy,[early.id]);
assert.match(renderLedgerTable(register()),/表 1/);
// Same body in a different turn must not promote yesterday's attribution.
{
  const saved=structuredClone(s);
  const second=s.sessions.public.rounds.find(row=>row.id==='two')!;
  second.reply=s.sessions.public.rounds.find(row=>row.id==='one')!.reply;
  assert.equal(projectDispatchRecords(s,first).ledger.outputLinks.length,0);
  const draft={id:'private-result',title:'草稿',body:'DRAFT_ONLY',taskId:first,status:'draft' as const,
    links:[],origin:'human' as const,createdAt:at,updatedAt:at};
  s.outputs={...s.outputs,[draft.id]:draft};
  assert(!all().some(o=>o.id==='output:'+draft.id));
  assert(!JSON.stringify(register()).includes('DRAFT_ONLY'));
  Object.assign(s,saved);
  delete s.outputs?.[draft.id];
}
{
  const saved=structuredClone(s);
  const a=workingFields(s).find(f=>f.inputId==='a')!;
  const b=workingFields(s).find(f=>f.inputId==='b')!;
  const correction={inputId:'b',basis:fieldBasis(s,first,'b'),expectedRevision:1,
    values:{reason:'新价格替代原口径',budget:'95'},metrics:[],supersedesId:a.id};
  assert(!exec('save_ledger_fields',{...correction,values:{budget:'95'}},first).ok);
  assert(!exec('save_ledger_fields',{...correction,supersedesId:b.id},first).ok);
  assert(!exec('save_ledger_fields',{...correction,inputId:'a',basis:a.basis,supersedesId:b.id},first).ok);
  assert(!exec('save_ledger_fields',{...correction,inputId:'a',expectedRevision:0,basis:fieldBasis(s,other,'a')},other).ok);
  save('save_ledger_fields',correction,first);
  assert(!exec('save_ledger_fields',{...firstVersion,expectedRevision:1},first).ok);
  const next=buildContextPackage(s,first);
  const text=dispatchProjectMemory(s,next);
  assert.match(text,/fieldsSuperseded/);
  assert(!next.projectInputPin?.fieldIds.includes(a.id));
  const latest=workingFields(s).find(f=>f.inputId==='b')!;
  assert.equal(workingFields(s).find(f=>f.inputId==='a')?.replacedBy,latest.id);
  const rt=s.sessions.public.runtime!;
  rt.projectInputPin=pack.projectInputPin;
  rt.controlDeliveries={
    'input:b':{status:'sent',at:later,sentAt:later,fingerprint:'v2',projectInputPin:next.projectInputPin},
    failed:{status:'failed',at:after,fingerprint:'failed',projectInputPin:pack.projectInputPin},
    future:{status:'sent',at:'2036-01-01T00:00:00Z',fingerprint:'future',projectInputPin:pack.projectInputPin},
  };
  const original=all().find(row=>row.roundId==='one')!;
  const changed=all().find(row=>row.roundId==='two')!;
  assert.equal(original.pin?.indexHash,pack.projectIndexHash);
  assert.equal(changed.pin?.indexHash,next.projectIndexHash);
  assert(original.sources.some(src=>src.type==='field'&&src.value==='100'));
  assert(!changed.sources.some(src=>src.type==='field'&&src.value==='100'));
  assert(changed.sources.some(src=>src.type==='metric'&&src.label.includes('成本')));
  assert(changed.sources.some(src=>src.type==='criterion'&&src.version===1));
  const budget=changed.sources.find(src=>src.value==='95')!;
  save('verify_ledger_use',{outputId:changed.id,hash:changed.hash,expectedRevision:0,
    inputs:[],sources:[budget.ref],locator:'总价',reason:'预算上限已使用'},first);
  assert.deepEqual(projectDispatchRecords(s,first).ledger.outputLinks[0]?.usedSources,[budget.ref]);
  const traced=register().rows.find(row=>row.key===first)!;
  const reverse=traced.coverage.find(ref=>ref.ref===budget.ref)!;
  assert.deepEqual(reverse.usedBy,[changed.id]);
  assert(!reverse.availableTo.includes(original.id));
  assert.deepEqual(traced.inputs.find(i=>i.id==='b')?.viaFields,[changed.id]);
  assert.equal(traced.inputs.find(i=>i.id==='b')?.usedBy.length,0,'using a field must not imply use of the whole input');
  s.tasks[first].inputs![1].text='changed after dispatch';
  const invalidated=all().find(o=>o.id===changed.id)!;
  assert(!invalidated.sent.includes('b'));
  assert.equal(invalidated.stale,true,'a verified metric or business field must follow its source revision');
  assert(!invalidated.sources.find(src=>src.ref===budget.ref)?.current);
  assert.deepEqual(invalidated.usedSources,[]);
  const historical=register().rows.find(row=>row.key===first)!.coverage.find(ref=>ref.ref===budget.ref)!;
  assert.deepEqual(historical.reviewFor,[changed.id]);
  assert(!historical.current);
  assert(!projectDispatchRecords(s,first).ledger.outputLinks.some(link=>link.id===changed.id));
  assert(!exec('verify_ledger_use',{outputId:changed.id,hash:changed.hash,expectedRevision:1,
    inputs:[],sources:[budget.ref],reason:'不能继续引用失效的预算'},first).ok);
  assert(!projectDispatchRecords(s,first).ledger.dimensions.some(d=>d.inputId==='a'||d.inputId==='b'));
  Object.assign(s,saved);
}

assert.doesNotMatch(JSON.stringify(register()),/PRIVATE_PROMPT|PRIVATE_ROUND|SURROUNDING_PRIVATE/);
s.tasks[first].inputs![0].text='已替换';
assert.equal(all().find(o=>o.id===early.id)?.stale,true);
assert(!all().find(o=>o.id===early.id)?.used.length);
assert.equal(workingFields(s).find(r=>r.inputId==='a')?.stale,true);
assert.equal(workingFields(s).find(r=>r.inputId==='b')?.stale,false);
assert.equal(projectDispatchRecords(s,first).ledger.dimensions.length,2);
save('verify_ledger_use',{...link,inputs:[],expectedRevision:1,reason:'原始报价已变更，撤销关联'},first);
assert.equal(register().useHistory.length,2);
assert.equal(JSON.parse(exportCollaboration(s).json).taskRegister.rows.find((r:{key:string})=>r.key===first)
  .evidence.find((o:{id:string})=>o.id===early.id).usage,'excluded');
for(const change of ['formal','revision','different-run','later','file'] as const){
  const other=structuredClone(s),task=other.tasks[first];
  if(change==='formal')task.brief!.deliverable='按选定方案完成交付';
  if(change==='revision')other.collaboration!.tasks[first].specRevision++;
  if(change==='different-run')other.sessions.public.runtime!.runId='new';
  if(change==='later')task.inputs!.push({id:'new',at:'2036-01-01T00:00:00Z',text:'新要求'});
  if(change==='file')task.inputs!.push({id:'more',at:later,text:'交付物：原始报告文件'});
  assert.equal(noteQueryOutcome(other,first),undefined,change);
}
const old=structuredClone(s);
delete old.project.creationRecord;
old.project.description=quote;
old.project.goalSource='selection';
assert.equal(projectOrigins(old).origin.relation,'exact-selection');
old.tasks[other].inputs![0].noteSource=noteSource;
assert.equal(projectOrigins(old).origin.relation,'ambiguous');
assert.equal(projectOrigins(old).origin.relatedInput,null);
assert.equal(projectLedgerTable(buildProjectRelayMemory(old,projectId)).projectInputs.initialPaths.length,0);
console.log('PASS ledger intake, scoped revisions, query closeout, evidence mapping and invalidation');
