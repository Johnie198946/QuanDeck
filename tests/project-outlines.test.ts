import assert from 'node:assert/strict';
import {applyCollaboration,exportCollaboration} from '../src/data/collaboration';
import {noteQueryOutcome} from '../src/data/relayReply';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {projectDestination,projectIntent,readSubprojectPlan} from '../src/data/subprojects';
import {pendingOutlineCounts,pendingOutlines,planningContext,readOutlineResponse,type OutlineInput} from '../src/data/projectOutlines';
import {noteTaskKey} from '../src/data/noteTaskSource';
import {splitReviewRows} from '../src/data/splitReview';
import {startSubprojectTasks,startableSplit} from '../src/data/startSubprojectTasks';
import {homeBoardCards} from '../src/data/projections/homeBoardData';
import {scheduleEntries} from '../src/data/agendaSchedule';
import {projectDispatchRecords,buildProjectRelayMemory} from '../src/data/projectRelayMemory';
import {subprojectOverview} from '../src/data/projections/subprojects';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{memory.set(k,v);},removeItem:(k:string)=>memory.delete(k),
}});
async function test(){
  const api=new LocalWorkdeckDataSource();
  const text='我要完成AI Lab的升级工作';
  const unrelated=(await api.createProject({name:'旅行'})).projectId!;
  const intent=projectIntent(text);
  assert.equal(intent?.name,'AI Lab升级');
  assert.equal(projectDestination(intent,await api.listProjects()),'','do not reuse an unrelated last destination');
  assert.equal(projectIntent('我想知道是否需要升级工作'),undefined);
  assert.equal(projectIntent('分析“我要完成AI Lab的升级工作”'),undefined);
  const project=(await api.createProject({name:'AI Lab'})).projectId!;
  const get=async()=>(await api.getProjectSnapshot(project))!;
  assert.equal(projectDestination(intent,await api.listProjects()),project);
  const origin={key:noteTaskKey('n',0,text),title:'近期工作',noteSource:{noteId:'n',lineIndex:0}};
  const source={origin,text,agentId:'codex',attachments:[],instruction:'拆子项目'};
  const ask={understanding:'需要明确升级范围',questions:['请说明范围和交付物。'],groups:[]};
  const change=async(input:OutlineInput,rev?:number)=>api.updateProjectPlanning(project,
    {kind:'outline',expectedRevision:rev??(await get()).projectPlanning?.revision??0,...input});
  const propose=()=>change({action:'propose',source,response:ask});
  assert.throws(()=>readOutlineResponse({...ask,questions:['']}));
  assert.throws(()=>readOutlineResponse({...ask,questions:[]}));
  assert.equal((await change({action:'propose',source:{...source,text:'替换为其他笔记'},response:ask})).ok,false);
  assert.ok((await propose()).ok);
  assert.ok(!(await propose()).ok);
  const current=async()=> (await get()).projectPlanning!.outlines![0];
  const original=await current();
  const live=await get(),archived=structuredClone(live);
  archived.project.deletedAt=new Date().toISOString();
  const other=structuredClone(live);
  other.projectPlanning!.outlines!.push({...original,id:'not-linked',origin:undefined});
  const projects=[live,archived,other];
  assert.deepEqual([...pendingOutlineCounts(projects)],[['n',2]]);
  assert.equal(pendingOutlines(projects,'n').length,2);
  assert.equal(pendingOutlines(projects).length,3);
  const {id}=original;
  const confirmed=readSubprojectPlan({groups:['视觉','对比','演示','现场'].map((name,i)=>({name,
    tasks:Array.from({length:i===3?4:3},(_,j)=>({title:name+j,goal:'提交'+name+j,owner:j===1?'me':'agent'}))}))});
  const query=confirmed.groups[0].tasks[0];
  query.title='列出 3 条首屏体验检查要点';
  query.goal='只需文字回复 3 条要点，不联网、不读写文件，无需执行其他操作。';
  const content={...confirmed,questions:[],understanding:'仅对软件展示做调整',
    history:[{question:ask.questions[0],answer:'仅针对演示厅的软件展示。不改硬件。'}]};
  assert.equal((await change({action:'confirm',id,version:1,content})).ok,false);
  assert.equal((await change({action:'save',id,version:1,content:{...content,history:[]}})).ok,false);
  assert.equal((await change({action:'save',id,version:1,content},0)).ok,false);
  assert.ok((await change({action:'save',id,version:1,content})).ok);
  assert.equal((await change({action:'dismiss',id,version:1})).ok,false);
  assert.equal((await change({action:'confirm',id,version:2,content:{...content,history:[]}})).ok,false);
  assert.ok((await change({action:'save',id,version:2,content})).ok);
  assert.equal((await current()).version,3);
  const result=await get();
  assert.equal(Object.keys(result.tasks).length+Object.keys(result.sessions).length+result.plans.length,0);
  assert.equal(homeBoardCards([result],[],new Map(),Date.now()).length,0);
  assert.equal(scheduleEntries([],[result]).length,0);
  const invalid=structuredClone(content);
  invalid.groups[3].tasks[2].owner='me';
  invalid.groups[3].tasks[2].title='';
  assert.ok(!(await change({action:'confirm',id,version:3,content:invalid})).ok);
  assert.equal(Object.keys((await get()).tasks).length,0);
  assert.ok((await change({action:'confirm',id,version:3,content})).ok);
  assert.ok(!(await change({action:'confirm',id,version:3,content})).ok);
  assert.ok(!(await propose()).ok);
  const s=await get(),tasks=Object.values(s.tasks);
  assert.equal(tasks.length,13);
  assert.equal(s.projectPlanning!.outlines?.length,0);
  assert.equal(pendingOutlineCounts([s]).size,0);
  assert.deepEqual(s.projectPlanning!.approvedOutlines?.[0].history,content.history);
  for(const t of tasks){
    assert.equal(t.splitApproval?.outlineId,id);
    assert.ok(t.inputs![0].text.includes(content.history[0].answer));
    assert.ok(!t.inputs![0].text.includes(ask.questions[0]));
    assert.ok(startableSplit(s,t.id));
  }
  assert.equal(Object.keys((await api.getProjectSnapshot(unrelated))!.tasks).length,0);
  const relay=buildProjectRelayMemory(s,project).ledger;
  assert.equal(relay.automatic.find(row=>row.key===tasks[0].id&&!row.inputId)?.values.outOfScope,'不改硬件');
  assert.equal(relay.automatic.find(row=>!row.key)?.values.outOfScope,undefined,'work added to a project does not redefine the whole project');
  // A live relay can be running, waiting or closed while its collaboration
  // task remains ready. The current note, calendar, subgroup and board must agree.
  for(const fromNote of [true,false]){
    const copy=structuredClone(s);
    const task=copy.tasks[tasks[0].id],taskId=task.id;
    const input=task.inputs![0];
    if(!fromNote)delete input.noteSource;
    const at=new Date().toISOString(),title=task.title;
    task.sessionIds=['session'];
    copy.sessions.session={id:'session',taskId,agentId:'codex',origin:'dispatch',title,status:'running',
      dispatchPhase:'acknowledged',startedAt:at,lastActivity:at,step:null,tokens:null,subAgents:[],rounds:[],
      runtime:{runId:'run',dispatchId:'dispatch',purpose:'execution',projectId:project,taskId,relay:true,
        context:{taskTitle:title,prompt:'',capturedAt:at},sequence:1,eventIds:[],connection:{tool:'codex',connectionId:'test',projectPath:''},taskInputIds:[input.id]}};
    function states(){
      const group=subprojectOverview(copy).groups[0];
      const row=group.tasks.find(x=>x.task.id===taskId)!;
      const card=homeBoardCards([copy],[],new Map(),Date.now()).find(x=>x.taskId===taskId)!;
      const slot=scheduleEntries([],[copy]).find(x=>'taskId' in x&&x.taskId===taskId)!;
      assert.equal(slot.title,copy.tasks[taskId].title,'日程跟随当前任务标题');
      const ledger=JSON.parse(exportCollaboration(copy).json).taskRegister.rows.find((x:{key:string})=>x.key===taskId);
      return [row.label,card.state,slot.taskUpdate?.status,ledger.state,slot.done,row.done,group.running];
    }
    assert.deepEqual(states(),['进行中','running','进行中','running',false,false,1]);
    const session=copy.sessions.session;
    session.status='waiting_reply';
    session.runtime!.finalReplyId='reply';
    session.rounds.push({id:'reply',at,reply:'看清标题、辨认入口、确认加载反馈。'});
    assert.deepEqual(states(),['回复待确认','review','回复待确认','reply_pending',false,false,0]);
    const result=applyCollaboration(copy,{type:'confirm_relay_reply',projectId:project,taskId,expectedVersion:1,
      idempotencyKey:'ack',payload:{sessionId:session.id,runId:'run',roundId:'reply'}},{kind:'human'});
    assert.equal(result.ok,true,result.message);
    assert.deepEqual(states(),['已完成','done','已完成','query_complete',true,true,0]);
    // Reloading the desktop interrupts the waiting process, not the confirmed answer.
    const resumed=copy.sessions.session;
    resumed.status='paused';resumed.runtime!.reviewWaitInterrupted=true;resumed.runtime!.stoppedConfirmed=true;
    assert.equal(noteQueryOutcome(copy,taskId)?.confirmed,true);
    resumed.runtime!.taskInputIds=[];
    assert.equal(noteQueryOutcome(copy,taskId),undefined);
    resumed.runtime!.taskInputIds=[input.id];
    copy.tasks[taskId].title='制作现场演示文件';
    assert.equal(noteQueryOutcome(copy,taskId),undefined);
    assert.deepEqual(states(),['已确认回复 · 待交付','running','已确认回复 · 待交付','reply_confirmed',false,false,0]);
  }
  const sent:string[]=[];
  const runtime={listProjects:()=>api.listProjects(),collaborate:api.collaborate.bind(api),
    dispatchProjectTask:async(_:string,taskId:string)=>{sent.push(taskId);return {ok:false,message:'Agent 不可用'};}};
  const batch=await startSubprojectTasks(runtime,s,[tasks[0].id,tasks[1].id,tasks[1].id]);
  assert.deepEqual(batch.started,[tasks[1].id]);
  assert.deepEqual(batch.failed,[{id:tasks[0].id,message:'Agent 不可用'}]);
  assert.deepEqual(sent,[tasks[0].id]);
  assert.equal((await startSubprojectTasks(runtime,s,[tasks[1].id])).started.length,0,'stale selection');
  await assert.rejects(startSubprojectTasks(runtime,s,[]));
  api.mutateRuntimeProject(project,d=>{
    for(const [i,t] of tasks.entries()){
      delete d.tasks[t.id].splitApproval;
      if(i===0||i===2)d.tasks[t.id].sessionIds.push('existing-run-'+i);
      if(i===3)d.tasks[t.id].inputs!.push({id:'supplement',at:t.createdAt,text:'范围：保留这项'});
    }
    delete d.projectPlanning!.approvedOutlines;
  });
  const historical=await get(),held=splitReviewRows(historical);
  assert.equal(held.length,9);
  assert.deepEqual(planningContext(historical).groups,['视觉','对比']);
  assert.ok(!JSON.stringify(planningContext(historical)).includes(query.title));
  assert.equal(scheduleEntries([],[historical]).length,4);
  assert.equal(homeBoardCards([historical],[],new Map(),Date.now()).length,4);
  assert.equal(subprojectOverview(historical).groups.flatMap(g=>g.tasks).length,4);
  assert.equal(buildProjectRelayMemory(historical,project).ledger.tasks.length,13);
  const packet=projectDispatchRecords(historical,tasks[0].id);
  for(const t of held){
    assert.equal(startableSplit(historical,t.id),undefined);
    assert.ok(!packet.ledger.tasks.some(row=>row.key===t.id));
  }
  const keep={action:'review' as const,decision:'keep' as const,taskIds:[held[0].id]};
  assert.equal((await change({...keep,taskIds:[held[0].id,tasks[0].id]})).ok,false);
  assert.equal(splitReviewRows(await get()).length,9,'invalid batch is atomic');
  assert.ok((await change(keep)).ok);
  assert.equal((await change(keep)).ok,false);
  assert.ok((await change({...keep,decision:'archive',taskIds:held.slice(1).map(t=>t.id)})).ok);
  const done=await get();
  assert.equal(splitReviewRows(done).length,0);
  assert.equal(Object.keys(done.tasks).length,13,'archiving preserves evidence');
  assert.equal(homeBoardCards([done],[],new Map(),Date.now()).length,5);
  assert.equal(scheduleEntries([],[done]).length,5);
  console.log('PASS • scoped intent • clarify • versioned edits • approval • partial batch • legacy 13 / 4 / 9 • reversible archive');
}
void test();
