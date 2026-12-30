import assert from 'node:assert/strict';
import {applyCollaboration,buildContextPackage,ensureCollaboration,deriveLedger,dispatchProjectMemory,type CollaborationCommand} from '../src/data/collaboration';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createEmptySnapshot,freshLibrary,LOCAL_PROJECTS_KEY} from '../src/data/projectStorage';
import {buildProjectRelayMemory,projectDispatchRecords,renderProjectRelayMemory,projectDiscussionRecords} from '../src/data/projectRelayMemory';
import {projectWorkFacts,writingExcerpt} from '../src/data/projectMemoryFacts';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {dispatchMemory} from '../src/data/projections/dispatchMemory';
import {projectGoal} from '../src/data/projectGoal';
import {hashText} from '../src/data/contentHash';
import {projectTodoProgress,todoLinksChanged} from '../src/data/projectTodoMemory';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';

const at='2035-01-02T07:10:00.000Z',later='2035-01-03T01:00:30.000Z';
const id='project-one';
const description='GPU 价格表（待查）：\n\nabcdef0123456789abcdef0123456789.png';
const s=createEmptySnapshot({id,name:'平台升级',description});
const profile=projectGoal(s.project);
assert.equal(profile.goal,'');
assert.equal(profile.reference,'GPU 价格表（待查）');
assert.equal(projectGoal({...s.project,description:'选段只有一句话',goalSource:'selection'}).goal,'');
assert.equal(projectGoal({...s.project,goalSource:'human'}).goal,description,'deliberately authored text is preserved');

let sequence=0;
function run(type:CollaborationCommand['type'],payload:Record<string,unknown>,taskId?:string){
  return applyCollaboration(s,{projectId:id,idempotencyKey:'memory-'+ ++sequence,
    expectedVersion:taskId?s.collaboration!.tasks[taskId].version:undefined,type,payload,taskId},{kind:'human'});
}
function save(type:CollaborationCommand['type'],payload:Record<string,unknown>,taskId?:string){
  const response=run(type,payload,taskId);
  assert.ok(response.ok,response.message);return response.resourceId!;
}
function create(title:string,goal=title,dependencies:string[]=[]){
  return save('create_task',{title,goal,criteria:['完成并交付 '+title],owner:'me',dependencies});
}
const first=create('内部洞察');
const peer=create('视觉升级','UNRELATED_GOAL');
const source=create('外部洞察');
const target=create('竞争分析','交付一份竞争分析报告',[source]);
save('record_decision',{kind:'constraint',text:'保留原始数据来源',expectedRevision:0});
save('record_decision',{kind:'constraint',text:'WITHDRAWN_RULE'});
const key=s.collaboration!.decisions.at(-1)!.decisionId;
assert.equal(run('record_decision',{kind:'constraint',text:'not saved',decisionId:key,expectedRevision:0}).code,'VERSION_CONFLICT');
save('record_decision',{kind:'constraint',text:'WITHDRAWN_RULE',decisionId:key,withdrawn:true,expectedRevision:1});
save('record_decision',{kind:'constraint',text:'OTHER_TASK_RULE'},peer);
save('write_task_annotation',{text:'OLD_ANNOTATION',expectedRevision:0},target);
save('write_task_annotation',{text:'保留预算假设',expectedRevision:1},target);
save('write_task_annotation',{text:'OTHER_TASK_ANNOTATION',expectedRevision:0},peer);
const handoff=save('submit',{title:'调研交付',body:'原始材料',handoff:{summary:'有两家可比较的服务商',completed:['外部调研'],
  decisions:[],remaining:[],nextSteps:['对比订阅方案']}},source);
save('review',{submissionId:handoff,verdict:'accepted',checks:[true],note:'逐条核对完成'},source);
s.tasks[peer].inputs=[{id:'private-input',text:'OTHER_TASK_INPUT',at}];
s.tasks[target].inputs=[{id:'n',text:'本次交接材料',at,noteSource:{noteId:'notebook',lineIndex:0,todoId:'todo'}},
  {id:'auto',text:'INTERNAL_CHECKPOINT',at,autoReviewCheckpointId:'background'}];
s.tasks[target].personalRecords=[{id:'private',text:'PRIVATE_MEMO',at},{id:'p',at,text:'首页写入的进展',
  progressOrigin:{kind:'home'},nextStep:'复核最新假设'}];
const notebook:KnowledgeNote={id:'notebook',title:'工作笔记',body:'私有笔记正文',revision:1,createdAt:at,updatedAt:at,
  attachments:[],history:[],expansions:[],todos:[{id:'todo',lineIndex:0,createdAt:at,dueAt:later,text:'核实假设',progress:[
    {id:'v1',at,text:'OLD_PROGRESS'},{id:'v2',at:later,text:'修正后的计价依据',correctsProgressId:'v1'}]}]};
const library={...freshLibrary(),projects:{[id]:s},activeProjectId:id};
assert.ok(projectTodoProgress(library,[notebook]));
assert.equal(projectTodoProgress(library,[notebook]),false,'no write on an unchanged projection');
const snapshot=library.projects[id];
const task=projectWorkFacts(snapshot,deriveLedger(snapshot)).get(target)!;
assert.equal(task.state,'updated');
assert.equal(task.latest?.text,'修正后的计价依据');
assert.equal(task.updates.length,3);
const writingView=savedProjectDiscussion(snapshot,[notebook],undefined,{noteId:'other-note'});
const material=JSON.stringify([writingView.writingTasks,writingView.recentProgress]);
assert.equal(material.split('修正后的计价依据').length,2);
assert.doesNotMatch(material,/PRIVATE_MEMO|OLD_PROGRESS|私有笔记正文|OTHER_TASK_INPUT/);
assert.equal(writingExcerpt('仅本机整理这项进展'),undefined);
assert.equal(writingExcerpt('密码是测试占位符'),undefined);
assert.doesNotMatch(writingExcerpt('见 [本地材料](</private/tmp/test note.html>)')!,/tmp|test note/);
assert.match(writingExcerpt('[下载](</private/tmp/test note.html>)\n\n### 章节二\n\n**简版**\n\n只确定了主讲人。')!,/只确定了主讲人/);
assert.equal(savedProjectDiscussion(snapshot,[notebook]).writingTasks,undefined);
assert.equal(task.nextStep,undefined,'a later note entry supersedes an older next step');
assert.equal(projectDiscussionRecords(id,[{...notebook,todos:[]}],snapshot).todoUpdates,undefined);
const archive=JSON.stringify(buildProjectRelayMemory(snapshot,id));
assert.match(archive,/OLD_ANNOTATION/);
assert.match(archive,/OLD_PROGRESS/);
const context=buildContextPackage(snapshot,target);
const packet=dispatchProjectMemory(snapshot,context);
assert.equal(context.projectIndexHash,hashText(packet));
assert.equal(packet,renderProjectRelayMemory(projectDispatchRecords(snapshot,target)));
for(const value of ['保留预算假设','首页写入的进展','修正后的计价依据','本次交接材料','保留原始数据来源','有两家可比较的服务商','视觉升级'])assert.ok(packet.includes(value),value);
assert.doesNotMatch(packet,/OTHER_TASK|UNRELATED_GOAL|PRIVATE_|OLD_|WITHDRAWN_RULE|INTERNAL_CHECKPOINT|私有笔记正文|abcdef01/);
assert.throws(()=>projectDispatchRecords(snapshot,'missing-scope'),/任务已移除/);
const accepted=projectDispatchRecords(snapshot,target).ledger.artifacts.find(a=>a.key===source)!;
assert.equal(accepted.authority,'accepted');
assert.match(JSON.stringify(context.projectInputPin?.memoryReceipt),/外部洞察 · 已验收.*有两家可比较的服务商/);
assert.ok(context.projectArtifactPins?.some(a=>a.id===accepted.id));
save('reopen',{reason:'来源重做'},source);
const changed=dispatchProjectMemory(s,undefined,target);
assert.doesNotMatch(changed,/有两家可比较的服务商|对比订阅方案/);

const other=createEmptySnapshot({id:'other',name:'另一个项目'});
other.tasks.first={...s.tasks[first],id:'first',inputs:s.tasks[target].inputs};
const ambiguous={...library,projects:{...library.projects,other}};
assert.ok(todoLinksChanged(library,ambiguous));
assert.ok(projectTodoProgress(ambiguous,[notebook]));
for(const p of Object.values(ambiguous.projects))assert.equal(p.project.notebookMemory?.todoUpdates,undefined);
assert.equal(projectTodoProgress(ambiguous,[notebook]),false);
assert.ok(projectTodoProgress(library,[{...notebook,archivedAt:later}]));
assert.equal(library.projects[id].project.notebookMemory?.todoUpdates,undefined);

const runAnswer=structuredClone(s);
const owner=runAnswer.tasks[first];
owner.inputs=[{id:'entry',text:'公开价格',at,noteSource:{noteId:'n',lineIndex:0}}];
owner.sessionIds=['public'];
runAnswer.sessions.public={id:'public',taskId:first,agentId:'codex',origin:'dispatch',title:'内部洞察',status:'waiting_reply',
  dispatchPhase:'acknowledged',startedAt:at,lastActivity:later,step:null,tokens:null,subAgents:[],
  runtime:{runId:'exec',dispatchId:'dispatch',purpose:'execution',projectId:id,taskId:first,relay:true,
    context:{taskTitle:'内部洞察',prompt:'PRIVATE_PROMPT',capturedAt:at},sequence:1,eventIds:[],
    connection:{tool:'codex',connectionId:'test',projectPath:''},taskInputIds:['entry'],finalReplyId:'turn'},
  rounds:[{id:'not-visible',at,reply:'PRIVATE_ROUND'},{id:'turn',at:later,reply:'公开的计价表已核对'}]};
const facts=()=>projectWorkFacts(runAnswer,deriveLedger(runAnswer)).get(first)!;
assert.equal(facts().state,'reply_pending');
const reading=()=>JSON.stringify(savedProjectDiscussion(runAnswer,[],undefined,{noteId:'writing'}).writingTasks);
assert.match(reading(),/公开的计价表已核对/);
assert.match(reading(),/"confirmed":false/);
assert.doesNotMatch(reading(),/PRIVATE_/);
const peerReceipt=()=>JSON.stringify(dispatchMemory(projectDispatchRecords(runAnswer,target)));
assert.match(peerReceipt(),/内部洞察 · 回复待确认.*待确认回复.*公开的计价表已核对/);
assert.doesNotMatch(peerReceipt(),/PRIVATE_/);
const returned=runAnswer.sessions.public.rounds[1];
const before=returned.reply;
returned.reply='### 分项支持\n\n**正文文案**\n\n开户资料待确认。\n\n**待核实问题**\n\n1. 实际进展和量化证据是什么？\n2. 何时交付？';
assert.match(reading(),/开户资料待确认.*实际进展和量化证据.*何时交付/);
const shortPublic=returned.reply;
const targeted=()=>JSON.stringify(savedProjectDiscussion(runAnswer,[],undefined,{noteId:'writing',query:'内部洞察还有哪些待核对问题？'}).writingTasks);
returned.reply='### 内部洞察\n\n'+('已记录候选人的公开反馈。'.repeat(42))+'\n\n5. 最终费用是否需要业务负责人批准？';
assert.match(targeted(),/最终费用是否需要业务负责人批准/);
assert.doesNotMatch(reading(),/最终费用/);
assert.ok(facts().reply!.excerpt.length<=421,'the shared ledger retains its original compact budget');
returned.reply='首次沟通的结论是保留设计。'+returned.reply.repeat(4);
assert.match(targeted(),/保留设计.*中段省略.*最终费用/);
assert.doesNotMatch(targeted(),/PRIVATE_/);
returned.reply+='\n\n口令为仅供测试';
assert.doesNotMatch(targeted(),/保留设计|最终费用|仅供测试/);
returned.reply=shortPublic+'\n\n口令为仅供测试';
assert.doesNotMatch(reading(),/开户资料|仅供测试/);
returned.reply=before;
runAnswer.sessions.public.runtime!.confirmedReplyId='turn';
assert.equal(facts().state,'reply_confirmed');
assert.match(peerReceipt(),/已确认回复.*公开的计价表已核对/);
assert.match(reading(),/"confirmed":true/);
assert.doesNotMatch(reading(),/"accepted"/);
assert.equal(facts().accepted,false);
assert.match(dispatchProjectMemory(runAnswer,undefined,first),/公开的计价表已核对/);
assert.doesNotMatch(dispatchProjectMemory(runAnswer,undefined,first),/PRIVATE_/);
owner.inputs.push({id:'new',at:'2036-01-01T01:01:00Z',text:'请提供最新报价'});
assert.equal(facts().reply,undefined);
assert.doesNotMatch(reading(),/公开的计价表已核对/);
assert.doesNotMatch(peerReceipt(),/公开的计价表已核对/);
owner.inputs.pop();
runAnswer.sessions.public.runtime!.projectId='other';
assert.equal(facts().reply,undefined);

// Child executions have independent attempt chains, not the root's session ids.
const unit=structuredClone(runAnswer);
unit.tasks[first].sessionIds=[];
unit.orchestrations[first]={taskId:first,label:'子项',startedAt:at,syncedAt:later,coordinationTokens:null,
  phases:['执行'],executors:{},itemOrder:['child'],capabilities:{subAgents:false,steps:false,tokens:false,permissionEvents:false},
  items:{child:{id:'child',rootTaskId:first,parentTaskId:first,title:'分析交付',phase:'执行',owner:'agent',
    status:'not_started',dependsOnTaskIds:[],attemptIds:['attempt']}},
  attempts:{attempt:{id:'attempt',workItemId:'child',executorId:'ex',sessionId:'public',parentSessionId:null,
    sourceLink:'',kind:'initial',status:'waiting_reply',startedAt:at,tokens:null,rounds:[]}}};
Object.assign(unit.sessions.public.runtime!,{projectId:id,workItemId:'child'});
ensureCollaboration(unit);
const branchFacts=()=>projectWorkFacts(unit,deriveLedger(unit));
assert.equal(branchFacts().get(first+'::child')?.reply?.roundId,'turn');
assert.equal(branchFacts().get(first)?.reply,undefined);
unit.orchestrations[first].attempts.attempt.sessionId='other';
assert.equal(branchFacts().get(first+'::child')?.reply,undefined);

async function persist(){
  const memory=new Map<string,string>([[LOCAL_PROJECTS_KEY,JSON.stringify(library)]]);
  Object.defineProperty(globalThis,'localStorage',{value:{
    getItem:(key:string)=>memory.get(key)??null,setItem:(key:string,value:string)=>memory.set(key,value),
    removeItem:(key:string)=>memory.delete(key)},configurable:true});
  const api=new LocalWorkdeckDataSource();
  const a=await api.updateProject(id,{description:'年度算力预算',expectedGoalRevision:0,goalSource:'human'});
  assert.ok(a.ok,a.message);
  const rejected=await api.updateProject(id,{description:'并发旧值',expectedGoalRevision:0});
  assert.equal(rejected.ok,false);
  const unsafe={name:'平台 2.0',goalRevision:123,goalHistory:[],id:'other',notebookMemory:{quotes:[{}]}};
  assert.ok((await api.updateProject(id,unsafe)).ok);
  const state=(await new LocalWorkdeckDataSource().listProjects()).find(p=>p.project.id===id)!;
  assert.equal(state.project.goalRevision,1);
  assert.equal(state.project.goalHistory?.[0].text,description);
  assert.equal(state.project.notebookMemory,undefined);
  assert.equal(state.project.name,'平台 2.0');
  const text=dispatchProjectMemory(state,undefined,first);
  assert.match(text,/年度算力预算/);
  assert.doesNotMatch(text,/并发旧值|abcdef01|goalHistory/);
  console.log('Project memory governance passed: versioned writes, scoped dispatch, accepted evidence, progress corrections and public replies.');
}
void persist().catch(error=>{console.error(error);process.exitCode=1;});
