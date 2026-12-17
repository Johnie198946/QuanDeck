import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {emptyKnowledge} from '../src/data/knowledgeNotes';
import {managementAgenda,managementOverview} from '../src/data/projections/projectManagement';
import {currentProjectLog,recordProjectLog,type ProjectLogFields} from '../src/data/projectLog';
import {outcomeGuideSources,readOutcomeGuide,outcomeGuideRequest} from '../src/data/outcomeGuide';
import {guideOwner} from '../src/data/projectOutcome';
import {collectionTaskReference} from '../src/data/taskBriefFields';
import {materialTargets} from '../src/data/projectTaskMaterials';
import {settleTask} from '../src/data/taskDisposition';
import {hashText} from '../src/data/contentHash';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>memory.get(key)??null,setItem:(key:string,value:string)=>memory.set(key,value),removeItem:(key:string)=>memory.delete(key),
}});
async function test(){
  const api=new LocalWorkdeckDataSource();
  const library=emptyKnowledge();
  const projectId=(await api.createProject({name:'场馆开幕',outcomeNoteTemplate:'management'})).projectId!;
  const snapshot=async()=> (await api.getProjectSnapshot(projectId))!;
  const revision=async()=> (await snapshot()).projectPlanning?.revision??0;
  const source=async()=>outcomeGuideSources(await snapshot(),library);
  const other=(await api.createProject({name:'其它项目'})).projectId!;
  const outside=(await api.createTaskWithAttachments('其它项目的验收',[],other)).taskId!;
  const taskId=(await api.createTaskWithAttachments('核对动线',[],projectId)).taskId!;
  const dependent=(await api.createTaskWithAttachments('印刷导览图',[],projectId)).taskId!;
  const plan=async(end:string)=>api.updateProjectPlanning(projectId,{kind:'task',taskId,expectedRevision:await revision(),fields:{
    end,milestone:true,priority:'P0',deliverable:'入口复核表',
  }});
  assert((await plan('2028-02-28')).ok);
  assert((await plan('2028-03-01')).ok);
  const scheduled=await snapshot();
  scheduled.collaboration!.tasks[dependent].dependencies=[taskId];
  const model=managementOverview(scheduled,library);
  const before=Date.parse('2028-03-01T15:59:59Z');
  const shanghai=managementAgenda(model,'Asia/Shanghai',before);
  assert.equal(shanghai.milestones.length,1);
  const milestone=shanghai.milestones[0];
  assert.equal(milestone.days,0);
  assert.equal(milestone.evidence.firstEnd,'2028-02-28');
  assert.equal(milestone.evidence.slipDays,2);
  assert.ok(milestone.tags.includes('今天到期'));
  assert.deepEqual(shanghai.active.find(r=>r.taskId===dependent)?.evidence.waitingFor,['核对动线']);
  const key=outcomeGuideSources(scheduled,library).sourceKey;
  assert.ok(managementAgenda(model,'Asia/Shanghai',before+1000).milestones[0].tags.includes('逾期 1 天'));
  assert.equal(outcomeGuideSources(scheduled,library).sourceKey,key);
  const fields:ProjectLogFields={kind:'risk',subject:'场馆可能临时关闭',impact:'影响签收',action:'准备替代时间',
    taskId,owner:'现场组',due:'2028-02-29'};
  const write=async(data:ProjectLogFields,expectedRevision:number,previousEventId?:string)=>api.updateProjectPlanning(projectId,
    {kind:'log',id:'gate',operation:'save',fields:data,expectedRevision,previousEventId});
  const initial=await revision(),old=(await source()).sourceKey;
  assert.equal((await write({...fields,taskId:outside},initial)).ok,false);
  assert.equal((await write({...fields,due:'2027-02-29'},initial)).ok,false);
  assert.equal((await write({...fields,subject:' '},initial)).ok,false);
  const archived=await snapshot();
  archived.collaboration!.tasks[taskId].archived=true;
  assert.throws(()=>recordProjectLog(archived,{kind:'log',id:'archived',operation:'save',fields,expectedRevision:initial},
    'archive-test',new Date().toISOString()),/关联任务已移除/);
  assert.equal(await revision(),initial);
  assert.ok((await write(fields,initial)).ok);
  assert.equal((await write(fields,initial)).ok,false);
  assert.equal((await write(fields,await revision())).ok,false);
  const first=currentProjectLog(await snapshot())[0];
  const input=await source();
  assert.notEqual(input.sourceKey,old);
  const entry=input.sources.find(row=>row.logId==='gate')!;
  assert.equal(entry.taskId,taskId);
  assert.ok(entry.body.includes('准备替代时间'));
  const report=readOutcomeGuide({template:'management',title:'开幕准备',body:'场地有风险 ['+entry.id+']',sourceIds:[entry.id]},'one',input);
  assert.equal(report.sources[0].logId,'gate');
  assert.ok(!outcomeGuideRequest(scheduled.project,input).prompt.includes('其它项目的验收'));
  const close={kind:'log',operation:'resolve',id:'gate',expectedRevision:await revision(),previousEventId:first.eventId} as const;
  assert.equal((await api.updateProjectPlanning(projectId,{...close,resolution:' '})).ok,false);
  assert.ok((await api.updateProjectPlanning(projectId,{...close,resolution:'已确认替代时段',fields:{...fields,owner:'布展组'}})).ok);
  const second=currentProjectLog(await snapshot())[0];
  assert.equal(second.owner,'布展组');
  assert.equal(second.resolution,'已确认替代时段');
  assert.equal((await snapshot()).projectPlanning?.log?.[0].owner,'现场组');
  assert.equal((await snapshot()).collaboration!.tasks[taskId].status,scheduled.collaboration!.tasks[taskId].status);
  assert.equal(managementAgenda(managementOverview(await snapshot(),library),'Asia/Shanghai',before).pending.length,0);
  assert.ok((await api.updateProjectPlanning(projectId,{kind:'log',id:'gate',operation:'reopen',
    previousEventId:second.eventId,expectedRevision:await revision()})).ok);
  const reopened=(await new LocalWorkdeckDataSource().getProjectSnapshot(projectId))!;
  assert.equal(reopened.projectPlanning!.log!.length,3);
  assert.equal(currentProjectLog(reopened)[0].resolution,undefined);

  const file={id:'original',name:'核对表.txt',size:12,type:'text/plain',sha256:hashText('synthetic-a')};
  const otherFile={...file,id:'second',sha256:hashText('synthetic-b')};
  const owner=guideOwner(library,reopened.project);
  owner.records=[{id:'venue',project:reopened.project,title:'核对表',createdAt:'2028-02-01T08:00:00Z',body:'材料',
    attachments:[file]}];
  const reference=collectionTaskReference(projectId,{id:'record',title:'核对表',text:'材料',files:[file]});
  assert.notEqual(reference.fingerprint,collectionTaskReference(projectId,{id:'record',title:'核对表',text:'材料',files:[otherFile]}).fingerprint);
  const fieldsForTask={background:reference.background,materialRefs:[reference.fingerprint],materialRequestId:'draft-1',
    criteria:['逐项检查'],deliverable:'检查结果',plan:''};
  const create=(name:string)=>api.createTaskWithAttachments(name,[],projectId,undefined,'manual',fieldsForTask);
  const saved=await create('清点资料');
  assert.ok(saved.ok,saved.message);
  assert.equal((await create('清点资料')).taskId,saved.taskId);
  assert.equal((await create('另一个目标')).ok,false);
  const opts={expectedTaskVersion:reopened.collaboration!.tasks[taskId].version,materialRefs:[reference.fingerprint]};
  assert.equal((await api.addTaskInput(projectId,taskId,'核对','retry',[],{...opts,expectedTaskVersion:-1})).ok,false);
  assert.equal((await api.addTaskInput(projectId,taskId,'核对','retry',[],{...opts,materialRefs:['invalid']})).ok,false);
  const attachments=[{...file,id:'copy'},otherFile];
  const add=(text:string)=>api.addTaskInput(projectId,taskId,text,'retry',attachments,opts);
  const added=await add('核对');
  assert.ok(added.ok,added.message);
  assert.ok((await add('核对')).ok);
  assert.equal((await add('替换')).ok,false);
  assert.equal((await snapshot()).tasks[taskId].inputs?.length,1);
  const attached=(await source()).attachments.flatMap(group=>group.files);
  assert.equal(attached.length,2,'the same original is read once, identical filenames with different bytes remain separate');
  assert.equal(materialTargets(await snapshot()).find(row=>row.id===taskId)?.agent,undefined);
  await settleTask(api,await snapshot(),taskId,'complete');
  const done=await snapshot();
  assert.ok(!materialTargets(done).some(row=>row.id===taskId));
  assert.equal(managementOverview(done,library).info.accepted,0);
  assert.equal(managementOverview(done,library).info.manual,1);
  assert.equal((await api.addTaskInput(projectId,taskId,'再核对','next',[],opts)).ok,false);
  assert.ok((await add('核对')).ok,'a repeated receipt cannot create more work');
  console.log('Tracking: baseline, calendar boundary, dependency, history, ownership, closeout, source identity and replay passed');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
