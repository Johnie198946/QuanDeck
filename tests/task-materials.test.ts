import assert from 'node:assert/strict';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {emptyKnowledge,KNOWLEDGE_FILES,KNOWLEDGE_STORAGE_KEY,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {attributedChoices,materialNotes,preparationSections,selectNoteFile,verifiedNoteFiles,verifyMaterialNotes} from '../src/data/taskExcerpts';
import {canPrepareMaterials,emptyMaterials,hasTaskSources,maskExcerpts,materialQuestion,materialText,readPreparedMaterials} from '../src/data/taskPreparation';
import {readTaskBriefFields} from '../src/data/taskBriefFields';
import {projectSpaceTaskActivity} from '../src/data/projections/projectSpaceTaskActivity';
import {confirmedDeliveryReply,currentRelayReply,relayTaskProgress} from '../src/data/relayReply';
import {boardCardStatus,homeBoardCards} from '../src/data/projections/homeBoardData';
import {taskCloseouts} from '../src/data/taskCloseout';
import {taskObjective} from '../src/data/taskRouting';
import {emptyProjectDraft,projectDraftInput} from '../src/data/projectIntake';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {projectCreationFingerprint} from '../src/data/projectStorage';
import {parallelScope} from '../src/data/parallelTask';
import {saveTaskMaterials,taskMaterialDraft,needsMaterialReview,toggleProjectSource,editMaterialDraft} from '../src/data/taskMaterialDraft';
import {getProjectSpaceCollection} from '../src/data/projections/projectSpaceCollection';
import {projectMaterialUsage} from '../ui/workbench/projectMaterialUsage';

const at='2026-09-01T00:00:00Z';
const bytes=new TextEncoder().encode('counts\n3\n');
const file={id:'counts',name:'counts.csv',type:'text/csv',size:bytes.length};
const line='现场有三台投影设备。';
const secret='仅供我自己查看的备忘';
const note:KnowledgeNote={id:'measurements',revision:2,title:'会场踏勘',createdAt:at,updatedAt:at,
  body:['# 设备',line,'',secret,'','[清点图](attachment:counts)','','## 补充','目标：只用 Codex','','# 会后','保留在笔记里的草稿'].join('\n'),
  todos:[{id:'todo',lineIndex:3,text:secret,dueAt:at,createdAt:at}],attachments:[file],expansions:[],history:[]};
const other:KnowledgeNote={...note,id:'inventory',title:'库存登记'};
const library=emptyKnowledge();
library.notes.push(note,other,{...note,id:analysisNoteId('field')},{...note,id:'old',archivedAt:at},{...note,id:'deleted'});
library.deletedNoteIds=['deleted'];
assert.deepEqual(materialNotes(library).map(n=>n.id),[note.id,other.id]);
assert.equal(attributedChoices({...note,todos:[],body:'[附件](<attachment:counts>)'}).length,0);
const rows=attributedChoices(note);
const chapter=preparationSections(rows)[0];
assert(!chapter.rows.some(row=>row.text.includes('attachment:')||row.text.includes(secret)));
const selected=chapter.rows.find(row=>row.text===line)!;
const matching=attributedChoices(other).find(row=>row.text===line)!;
assert.notEqual(selected.key,matching.key);
const data={...emptyMaterials(),method:'按场次归纳',excerpts:chapter.rows.map(row=>({...row,kind:'data' as const}))};
const prompt=materialText(data);
assert(prompt.includes('《会场踏勘》')&&prompt.includes('> 目标：只用 Codex'));
assert(!prompt.includes(secret)&&!prompt.includes('会后')&&!prompt.includes('attachment:')&&!prompt.includes(note.id));
assert.equal(readPreparedMaterials(emptyMaterials()),undefined);
assert.deepEqual(readPreparedMaterials({...data,raw:secret}),data);
assert.throws(()=>readPreparedMaterials({...data,excerpts:[...data.excerpts,data.excerpts[0]]}),/格式/);
assert.throws(()=>readPreparedMaterials({...data,data:'方法\n仅本机 不加入项目'}),/仅本机/);
assert.throws(()=>readPreparedMaterials({...data,excerpts:[{...data.excerpts[0],project:'other'}]},'field'),/格式/);
assert.doesNotThrow(()=>verifyMaterialNotes(data,library));
assert.throws(()=>verifyMaterialNotes(data,{...library,notes:[other]}),/变化/);
assert.throws(()=>verifyMaterialNotes(data,{...library,notes:[{...note,revision:3}]}),/变化/);
assert.throws(()=>verifyMaterialNotes(data,{...library,notes:[{...note,body:'新正文'}]}),/变化/);
const sensitive:KnowledgeNote={...note,id:'personal',title:'密码：fixture-only',body:'内部占位\npassword=fixture-only'};
const flagged={...emptyMaterials(),excerpts:attributedChoices(sensitive).map(row=>({...row,kind:'idea' as const}))};
assert.throws(()=>readPreparedMaterials(flagged),/凭据/);
const masked=maskExcerpts(flagged);
assert.doesNotThrow(()=>verifyMaterialNotes(masked,{...library,notes:[sensitive]}));
assert(!JSON.stringify(readPreparedMaterials(masked)).includes('fixture-only'));
const picked=selectNoteFile(note,file);
assert.deepEqual(verifiedNoteFiles(library,[picked]),[picked]);
assert.throws(()=>verifiedNoteFiles(library,[{...picked,file:{...file,id:'another'}}]),/变化/);
assert.throws(()=>verifiedNoteFiles(library,[{...picked,scope:'other'}]),/变化/);
assert.throws(()=>verifiedNoteFiles(library,[picked,picked]),/变化/);
const goal='根据我写的笔记整理一份踏勘总结';
assert.equal(materialQuestion(goal),'notes');
assert.equal(materialQuestion('将附件按场次做成表格'),'materials');
assert.equal(materialQuestion('直接拟一份计划，不需要提供任何素材'),undefined);
assert.equal(materialQuestion('起草邀请函'),undefined);
assert.equal(materialQuestion('Summarize my notes'),'notes');
assert.equal(materialQuestion('把这周写过的几篇周记梳理成工作汇报'),'notes');
assert.equal(materialQuestion('整理总结',{plan:'参考我最近的笔记'}),'notes');
assert.equal(materialQuestion('整理总结',{background:'参考我记录的会议纪要'}),'notes');
assert.equal(materialQuestion('不用附件，按我的笔记写总结'),'notes');
assert.equal(materialQuestion('不要参考任何笔记，直接写一份提纲'),undefined);
assert.equal(materialQuestion('帮我写一份会议纪要模板'),undefined);
assert.equal(materialQuestion('起草邀请函',{}, {...emptyMaterials(),data:'参考我的笔记'}),undefined);
assert.equal(materialQuestion('备注',{}, {...emptyMaterials(),method:'先阅读我的笔记'}),'notes');

Object.defineProperty(globalThis,'window',{configurable:true,value:{}});
const store=new Map<string,string>([[KNOWLEDGE_STORAGE_KEY,JSON.stringify(library)]]);
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>store.get(key)??null,setItem:(key:string,v:string)=>store.set(key,v),removeItem:(key:string)=>store.delete(key),
}});

async function run(){
  const reads:string[]=[],saved:string[]=[];
  const api=new LocalWorkdeckDataSource({
    progressNotes:()=>library.notes,
    readEvidenceAttachment:async(owner,id)=>{assert.equal(owner,KNOWLEDGE_FILES);reads.push(id);return bytes},
    storeProjectFile:async(id,input)=>{
      assert.ok(id.startsWith('project-'));
      assert.deepEqual(new Uint8Array(input.bytes),bytes);saved.push(input.name);
      return {...file,id:'project-copy'};
    },
  });
  const request=await projectDraftInput({...emptyProjectDraft(),name:'试映',firstTask:goal,
    firstTaskMaterials:{content:data,noteFiles:[picked],uploads:[]}},undefined,'quick');
  // A project's documents and the first task's private inputs have independent budgets.
  const full=structuredClone(request),small={name:file.name,type:file.type,bytes:bytes.buffer};
  full.setup!.files=Array.from({length:20},()=>small);
  full.setup!.firstTaskMaterials!.files=[small];
  assert.ok(await projectCreationFingerprint(full));
  full.setup!.firstTaskMaterials!.files=Array.from({length:20},()=>small);
  await assert.rejects(projectCreationFingerprint(full),/首项任务附件/);
  const first=await api.createProject(request);
  assert.ok(first.ok&&first.projectId);
  const id=first.projectId;
  assert.equal((await api.createProject(request)).projectId,id);
  assert.deepEqual(reads,[file.id]);assert.deepEqual(saved,[file.name]);
  const conflict=structuredClone(request);
  conflict.setup!.firstTaskMaterials!.preparation!.method='改为按日期汇总';
  assert.equal((await api.createProject(conflict)).conflictingProject?.id,id);
  const reload=async()=> (await api.getProjectSnapshot(id))!;
  const start=await reload();
  assert.equal(start.project.attachments,undefined);
  assert.equal(Object.keys(start.sessions).length,0);
  const [task]=Object.values(start.tasks);
  assert.equal(task.attachments![0].id,'project-copy');
  assert.equal(materialText(task.brief?.preparation),prompt);
  assert.equal(taskObjective(task),goal);
  assert.equal(start.project.description,'');
  assert(hasTaskSources(task));
  assert(canPrepareMaterials(start,task));
  assert(!canPrepareMaterials(start,{...task,sessionIds:['active']}));
  assert(!canPrepareMaterials(start,{...task,manualClosure:{at,manual:'complete'}}));
  assert(!await needsMaterialReview(start,task));

  const blank=readTaskBriefFields({background:'',plan:'',deliverable:'',criteria:[]});
  const result=await api.createTaskWithAttachments(goal,[],id,undefined,'manual',blank);
  const before=await reload(),old=before.tasks[result.taskId!];
  assert(await needsMaterialReview(before,old));
  assert(await needsMaterialReview(before,{...old,brief:{...blank,background:goal}}));
  const instructions={...emptyMaterials(),method:'先写结论，再列未解决的问题。'};
  const requirements={...blank,background:'给负责人看。',preparation:instructions};
  assert(await needsMaterialReview(before,{...old,brief:requirements}));
  assert(!await needsMaterialReview(before,{...old,brief:{...requirements,preparation:{...instructions,data:line}}}));
  assert(!await needsMaterialReview(before,{...old,brief:requirements,attachments:[file]}));
  assert(await needsMaterialReview(before,{...old,title:'汇总本周工作',originalTitle:'汇总本周工作',brief:{...blank,plan:'参考我最近的笔记'}}));
  const withNotes={...taskMaterialDraft(old),content:data};
  const scope=await saveTaskMaterials(api,before,old,withNotes);
  const next=await reload(),bound=next.tasks[old.id];
  assert.equal(scope,parallelScope(next,bound));
  assert.notEqual(scope,parallelScope(before,old));
  assert.equal(taskObjective(bound),goal);
  assert.equal(bound.originalTitle,goal);
  assert(!bound.inputs?.length);
  // A project task has no note dispatch input, even when it references a note.
  // Its real run and reply still have to be visible, independently of review.
  const copy=structuredClone(next);
  const direct=copy.tasks[bound.id],taskId=bound.id;
  direct.sessionIds=['local'];
  const now=new Date().toISOString();
  copy.sessions.local={id:'local',taskId,agentId:'codex',origin:'dispatch',title:goal,status:'running',
    dispatchPhase:'acknowledged',startedAt:now,lastActivity:now,step:null,tokens:null,subAgents:[],rounds:[],
    runtime:{runId:'run',dispatchId:'dispatch',purpose:'execution',projectId:id,taskId,relay:true,
      context:{taskTitle:goal,prompt:'',capturedAt:now},sequence:1,eventIds:[],connection:{tool:'codex',connectionId:'test',projectPath:''}}};
  const state=()=>{
    const card=homeBoardCards([copy],[],new Map(),Date.now()).find(row=>row.taskId===taskId)!;
    const close=taskCloseouts(copy).get(taskId)!.root;
    return [card.state,boardCardStatus(card),close.label,close.accepted];
  };
  assert.deepEqual(state(),['running','进行中','进行中',false]);
  const session=copy.sessions.local;
  session.status='waiting_reply';session.runtime!.finalReplyId='r1';
  session.rounds.push({id:'r1',at:now,reply:'首场共开放八十个座位。'});
  session.runtime!.progressUpdates=[
    {id:'stage',at:now,stage:'正在执行',label:'进展',amount:''},
    {id:'actual',at:now,stage:'核实首场座位数',label:'进展',amount:''},
  ];
  assert.deepEqual(projectSpaceTaskActivity(copy,taskId).filter(e=>e.kind==='progress').map(e=>e.title),['核实首场座位数']);
  assert.deepEqual(projectSpaceTaskActivity(copy,taskId).map(e=>e.kind).slice(-2),['progress','reply']);
  assert.deepEqual(state(),['review','回复待确认','回复待确认',false]);
  assert.equal(confirmedDeliveryReply(copy,taskId),undefined);
  session.runtime!.confirmedReplyId='r1';
  assert(currentRelayReply(copy,taskId)?.confirmed);
  assert.deepEqual(state(),['running','已确认回复 · 待交付','已确认回复 · 待交付',false]);
  assert.equal(confirmedDeliveryReply(copy,taskId)?.reply,session.rounds[0].reply);
  assert.equal(confirmedDeliveryReply(copy,taskId,'other'),undefined);
  direct.inputs=[{id:'update',at:new Date(Date.parse(now)+2000).toISOString(),text:'第二场需要单列。'}];
  assert.equal(confirmedDeliveryReply(copy,taskId),undefined);
  delete direct.inputs;
  const ledger=copy.collaboration!.tasks[taskId];
  ledger.latestSubmissionId='submitted';
  assert.equal(confirmedDeliveryReply(copy,taskId),undefined);
  delete ledger.latestSubmissionId;
  session.dispatchPhase='rejected';
  assert.equal(confirmedDeliveryReply(copy,taskId),undefined);
  session.dispatchPhase='acknowledged';
  session.runtime!.disconnected=true;
  assert.equal(relayTaskProgress(copy,taskId),undefined);
  delete session.runtime!.disconnected;
  session.linkedAsHistory=true;
  assert.equal(relayTaskProgress(copy,taskId),undefined);
  delete session.linkedAsHistory;
  session.runtime!.projectId='other';
  assert.equal(relayTaskProgress(copy,taskId),undefined);
  assert.equal(materialText(bound.brief?.preparation),prompt);
  await assert.rejects(()=>saveTaskMaterials(api,before,old,taskMaterialDraft()),/变化/);
  assert.equal(materialText((await reload()).tasks[old.id].brief?.preparation),prompt);
  const reopened=(await new LocalWorkdeckDataSource().getProjectSnapshot(id))!;
  assert.equal(materialText(reopened.tasks[old.id].brief?.preparation),prompt);
  await saveTaskMaterials(api,next,bound,taskMaterialDraft());
  const cleaned=await reload();
  assert(!cleaned.tasks[old.id].brief?.preparation);
  assert(await needsMaterialReview(cleaned,cleaned.tasks[old.id]));

  const quoted={...note,projectQuotes:[{id:'q',lineIndex:1,text:line,at,projectId:id}]};
  library.notes[0]=quoted;
  store.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify(library));
  const item=getProjectSpaceCollection(library,id,cleaned).find(i=>i.quoteId==='q')!;
  const draft=toggleProjectSource(taskMaterialDraft(),id,item,'data');
  assert(!toggleProjectSource(draft,id,item,'data').content.excerpts.length);
  const stored={...draft.content.excerpts[0],projectFiles:[file.id]};
  const shared={...stored,key:'e'.repeat(64)};
  const independent={...file,id:'manual'};
  const grouped={...taskMaterialDraft(),files:[file,independent],content:{...draft.content,excerpts:[stored,shared]}};
  assert.deepEqual(readPreparedMaterials(grouped.content,id),grouped.content);
  const one=editMaterialDraft(grouped,{excerpts:[stored]});
  assert.deepEqual(one.files,[file,independent]);
  assert.deepEqual(editMaterialDraft(one,{excerpts:[]}).files,[independent]);
  assert.throws(()=>readPreparedMaterials({...one.content,excerpts:[{...stored,projectFiles:['../invalid']}]},id),/格式/);
  assert.throws(()=>readPreparedMaterials({...one.content,excerpts:[{...stored,project:undefined}]},id),/格式/);
  await saveTaskMaterials(api,cleaned,cleaned.tasks[old.id],draft);
  const added=await reload();
  assert(projectMaterialUsage(item,added,library).some(usage=>usage.id===old.id));
  assert(!materialText(added.tasks[old.id].brief?.preparation).includes(secret));

  library.notes[0]={...note,revision:10};
  store.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify(library));
  assert(await needsMaterialReview(added,added.tasks[task.id]));
  await assert.rejects(()=>saveTaskMaterials(api,added,added.tasks[old.id],withNotes),/变化/);
  assert.equal((await reload()).tasks[old.id].brief?.preparation?.excerpts[0].project,id);
  const changed=await projectDraftInput({...emptyProjectDraft(),name:'场地',firstTask:goal,
    firstTaskMaterials:{content:data,uploads:[],noteFiles:[picked]}},undefined,'quick');
  assert.equal((await api.createProject(changed)).ok,false);
  assert.equal((await api.listProjects()).length,1);
  assert.deepEqual(reads,[file.id]);
  console.log('task materials: selection, scope, privacy, new and existing tasks, attachment ownership, retries and persistence passed');
}
void run().catch(error=>{console.error(error);process.exitCode=1});
