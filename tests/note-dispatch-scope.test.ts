import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {newStudio} from '../src/data/studioStore';
import {arrangementAppointment,checkDispatchScope,dispatchProjects,noteDispatchScope} from '../src/data/projections/noteDispatchScope';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {dispatchSourceKey} from '../src/data/noteTaskSource';
import {reconcileNoteCheckpoint,renderNoteWorkBoundary} from '../src/data/noteWorkSharing';
import {checkOrganization} from '../src/data/subprojects';
import {checkBatch,intakeFingerprint,intakeTasks,type WorkBatch} from '../src/data/workIntake';
import {dispatchArrangement,prepareArrangement,syncArrangement} from '../src/data/workArrangement';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {plan,setup} from './parallel-fixture';

Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const at='2030-06-19T10:00:00.000Z';
const text='核对场地信息';
const first=createEmptySnapshot({id:'north',name:'北区'});
const other=createEmptySnapshot({id:'south',name:'南区'});
first.projectPlanning={revision:3,tasks:{},subprojects:[{id:'stage',name:'展台'},{id:'hall',name:'会场'}]};
first.tasks.survey={id:'survey',title:text,subprojectId:'stage',createdAt:at,manualLock:false,sessionIds:[],completion:null};
other.tasks.survey={...first.tasks.survey,subprojectId:undefined};
const projects=dispatchProjects(first,[other,{...first,projectPlanning:undefined},createEmptySnapshot()]);
assert.deepEqual(projects,[first,other]);
const owner={project:'north',sub:'stage'};
const note:KnowledgeNote={...blankNote(),id:'brief',title:'南区',body:text,studio:{...newStudio(text,false),work:{owner,refs:[]}}};
const free={...note,studio:undefined};
const hint=(n:KnowledgeNote,source:Parameters<typeof noteDispatchScope>[3]={})=>noteDispatchScope(n,projects,[n],source);
assert.deepEqual(hint(note).scope,owner);
assert.deepEqual(hint({...note,specProjectId:'south'}).scope,{project:'south'});
assert.deepEqual(hint({...free,id:analysisNoteId('north')}).scope,{project:'north'});
assert.ok(hint({...free,id:analysisNoteId('deleted')}).choose);
assert.deepEqual(hint(note,{preparation:{project:'south',sub:'other'}}).scope,{project:'south',sub:'other'});
assert.deepEqual(hint(note,{answerRef:{id:'answer',answerHash:'abc',scope:'full',projectId:'south'}}).scope,{project:'south'});
assert.deepEqual(hint(note,{continueFrom:{projectId:'north',artifactId:'out'}}).scope,owner);
assert.deepEqual(hint(free),{});
const appointment={id:'meeting',text,dueAt:at,createdAt:at,lineIndex:0,association:{projectId:'north',subprojectId:'stage'}};
const otherSlot={...appointment,id:'other',lineIndex:1,association:{projectId:'south'}};
const day={...free,todos:[appointment]};
const mixed={...day,body:text+'\n另一个安排',todos:[appointment,otherSlot]};
assert.deepEqual(hint(day).scope,owner);
const standalone={...appointment,scheduleLine:text,association:undefined,sourceNoteId:note.id};
const calendar={...day,id:'schedule-note-2030-06-19-example',title:'日程待办 · 2030-06-19',todos:[standalone]};
assert.deepEqual(arrangementAppointment(calendar),standalone);
assert.equal(arrangementAppointment({...calendar,body:'记录已编辑'}),undefined);
assert.equal(arrangementAppointment({...calendar,title:'自己的标题'}),undefined);
assert.equal(arrangementAppointment({...calendar,todos:[standalone,otherSlot]}),undefined);
assert.equal(arrangementAppointment({...calendar,todos:[{...standalone,completedAt:at}]}),undefined);
assert.deepEqual(noteDispatchScope(calendar,projects,[note,calendar]).scope,owner);
const twoSlots={...mixed,todos:[standalone,otherSlot]};
assert.equal(hint(twoSlots,{todoId:standalone.id}).choose,true);
assert.deepEqual(noteDispatchScope(twoSlots,projects,[note,twoSlots],{todoId:standalone.id}).scope,owner);
assert.equal(hint(mixed).choose,true);
assert.equal(hint(mixed,{lineIndex:0,selection:{quote:mixed.body,before:'',after:'',offset:0}}).choose,true);
const siblings={...mixed,todos:[appointment,{...otherSlot,association:{projectId:'north',subprojectId:'hall'}}]};
assert.deepEqual(hint(siblings),{scope:{project:'north'},via:'关联日程',chooseSub:true});
assert.throws(()=>checkDispatchScope(hint(siblings),{scope:{project:'north'}}),/关联项目/);
assert.throws(()=>checkDispatchScope(hint(day),hint(mixed)),/关联项目/);
assert.deepEqual(hint(mixed,{scopeTodoId:appointment.id,lineIndex:1}).scope,owner);
assert.deepEqual(hint(mixed,{lineIndex:0}).scope,owner);
assert.equal(hint(mixed,{localDraft:true,lineIndex:0}).choose,true);
assert.equal(hint(mixed,{scopeTodoId:'gone'}).choose,true);
assert.deepEqual(hint({...note,todos:mixed.todos},{lineIndex:1}).scope,{project:'south',sub:undefined});
assert.deepEqual(hint({...note,todos:mixed.todos},{lineIndex:1,prepared:true}).scope,owner);
assert.equal(hint({...day,todos:[{...appointment,association:{projectId:'north',subprojectId:'gone'}}]},{lineIndex:0}).choose,true);
const link={kind:'task' as const,project:'north',task:'survey'};
const linked={...free,relatedWork:[link]};
assert.deepEqual(hint(linked).scope,owner);
assert.equal(hint({...free,relatedWork:[link,{...link,project:'south'}]}).choose,true);
assert.equal(hint({...free,relatedWork:[{...link,task:'missing'}]}).choose,true);
assert.deepEqual(hint(free,{receiptSource:{receiptId:'r',projectId:'north',taskId:'missing',quote:text,offset:0}}),
  {scope:{project:'north'},via:'原任务',chooseSub:true});
const original=hint(linked);
first.tasks.survey.subprojectId='hall';
assert.throws(()=>checkDispatchScope(original,hint(linked)),/关联项目/);
const moved={project:'north',sub:'hall'};
assert.deepEqual(hint(linked).scope,moved);
assert.deepEqual(hint(note,{receiptSource:{receiptId:'r',projectId:'north',taskId:'survey',quote:text,offset:0}}).scope,moved);
assert.deepEqual(hint({...note,todos:[{...appointment,association:{...appointment.association,taskId:'survey'}}]},{lineIndex:0}).scope,moved);
assert.throws(()=>checkOrganization(first,{subprojectId:'stage',name:'会场',expectedRevision:3}),/子项目已变化/);
assert.throws(()=>checkOrganization(first,{subprojectId:'missing',name:'会场',expectedRevision:3}),/子项目已变化/);
assert.throws(()=>checkOrganization(first,{subprojectId:'hall',name:'会场',expectedRevision:2}),/项目内容已更新/);

async function samePassage(){
  const {api,projectId,driver,read}=await setup();
  try{
    const noteSource={noteId:free.id,lineIndex:0};
    const key=dispatchSourceKey(noteSource,text,'line');
    const origin={title:free.title,key,noteSource};
    const send=async(name?:string,agent=true)=>{
      const s=await read();
      const subprojectId=s.projectPlanning?.subprojects?.find(g=>g.name===name)?.id;
      return api.createTaskWithAttachments(text,[],projectId,{...origin,
        ...agent&&{dispatch:{agentId:'codex',logic:[]}},
        ...name&&{organization:{name,subprojectId,expectedRevision:s.projectPlanning?.revision??0}}});
    };
    const root=await send(),a=await send('展台'),b=await send('会场');
    for(const result of [root,a,b])assert.ok(result.ok&&result.taskId,result.message);
    assert.equal(new Set([root.taskId,a.taskId,b.taskId]).size,3);
    assert.equal((await send('展台')).taskId,a.taskId);
    assert.equal((await send('会场')).taskId,b.taskId);
    assert.equal((await send()).taskId,root.taskId);
    const working=await read();
    const task=working.tasks[a.taskId!];
    assert.deepEqual(reconcileNoteCheckpoint(working,task.id,[text]),[text]);
    assert.equal(task.noteWork?.shared.length,0);
    assert.ok(!renderNoteWorkBoundary(working,task.id).includes(b.taskId!));
    const c=await send('资料',false),d=await send('宣传',false);
    assert.ok(c.ok&&d.ok&&c.taskId!==d.taskId);
    assert.equal((await send('资料',false)).taskId,c.taskId);
    assert.equal(driver.records.length,0);
  }finally{api.dispose()}
}
async function mixedDispatch(){
  const {api,projectId,driver,read}=await setup();
  try{
    const batch:WorkBatch={project:projectId,title:'会场安排',request:'分项跟进',expectedRevision:(await read()).projectPlanning?.revision??0,
      newGroup:'现场',linked:[],jobs:[
        {title:'确认场地',agentId:'codex',parallel:plan},
        {title:'准备主持说明',agentId:'antigravity'},
        {title:'核对清单',agentId:'codex',automatic:true},
        {title:'预约门禁',due:{date:'2030-06-27',time:'10:00'}},
      ]};
    assert.notEqual(intakeFingerprint('note',batch),intakeFingerprint('note',{...batch,jobs:batch.jobs.map(j=>({...j,automatic:undefined}))}));
    assert.throws(()=>checkBatch(first,{...batch,project:'north',expectedRevision:3,jobs:[{...batch.jobs[0],automatic:true}]}),/自动安排/);
    const saved=await prepareArrangement(api,{blank:blankNote(),batch,refs:[],clips:[]});
    const receipt=await syncArrangement(api,saved);
    const [team,single,auto,personal]=intakeTasks(receipt.snapshot,saved.id);
    assert.equal(receipt.snapshot.projectPlanning?.subprojects?.find(g=>g.id===team.subprojectId)?.name,'现场');
    assert.ok([single,auto,personal].every(t=>t.subprojectId===team.subprojectId));
    assert.deepEqual(receipt.plans.get(team.id),plan);
    assert.deepEqual([...receipt.single],[single.id]);
    assert.deepEqual(receipt.dispatch,[team.id,single.id,auto.id]);
    const calls:string[][]=[];
    const result=await dispatchArrangement({...api,listProjects:api.listProjects,collaborate:api.collaborate,
      dispatchProjectTask:async(...args)=>{calls.push([args[1],args[2]??'',args[6]??'auto']);return {ok:true}},
      runParallelTask:async(_,task)=>{calls.push([task,'parallel']);return {ok:true}},
    },receipt);
    assert.deepEqual(calls,[[team.id,'parallel'],[single.id,'antigravity','single'],[auto.id,'codex','auto']]);
    assert.equal(result.failed.length,0);
    // This batch has already been acknowledged by the note. A stale second
    // submission cannot re-enter the outbox or relaunch its team.
    await assert.rejects(syncArrangement(api,saved),/笔记关联已有变化/);
    assert.equal(intakeTasks(await read(),saved.id).length,4);
    assert.equal(driver.records.length,0);
    assert.equal(auto.plannedAutomatic,true);
    assert.equal(single.plannedAutomatic,undefined);
    const automatic=await api.dispatchProjectTask(projectId,auto.id,'codex',undefined,false,undefined,'auto');
    assert.ok(automatic.ok,automatic.message);
    assert.equal((await read()).tasks[auto.id].routing?.master?.agentId,'codex');
    const pinned=await api.dispatchProjectTask(projectId,single.id,'antigravity');
    assert.ok(pinned.ok,pinned.message);
    const final=await read();
    assert.equal(final.tasks[single.id].routing?.mode,'single');
    assert.equal(final.tasks[single.id].routing?.master,undefined);
    assert.equal(final.tasks[personal.id].sessionIds.length,0);
    assert.deepEqual(driver.records.map(row=>row.agentId),['codex','antigravity']);
  }finally{api.dispose()}
}
samePassage().then(mixedDispatch).then(()=>console.log('PASS note destinations, linked appointments, project boundaries and mixed dispatch'));
